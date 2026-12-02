import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  type ExistingGitHubIssue,
  type GitHubClient,
  parseSyncCliArgs,
  syncTasks,
} from '../scripts/github_task_sync.js';
import {
  lintTaskBatch,
  MAX_TASKS_PER_BATCH,
  type TaskBatchInput,
} from '../scripts/task_lint.js';

const APPROVED_SPEC = `# LLD-03: Sample Approved Spec

- **상태**: \`Approved\`

## 1. 파일 경로 및 역할
- \`src/example.ts\`

## 2. 입출력 스키마
- \`Sample\`

## 3. 예외 · 실패
- exit 1

## 4. 검증 방법
- \`npm test\`
`;

async function createTempSpecRepo(specContent = APPROVED_SPEC): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-task-mgmt-'));
  await fs.mkdir(path.join(dir, 'docs/specs'), { recursive: true });
  await fs.mkdir(path.join(dir, '.agents'), { recursive: true });
  await fs.mkdir(path.join(dir, 'src/scripts'), { recursive: true });
  await fs.copyFile(
    path.join(process.cwd(), '.agents/hooks.json'),
    path.join(dir, '.agents/hooks.json'),
  );
  await fs.writeFile(path.join(dir, 'docs/specs/03-sample.md'), specContent);
  return dir;
}

function makeValidBatch(overrides: Partial<TaskBatchInput> = {}): TaskBatchInput {
  return {
    version: 1,
    specId: 'LLD-03',
    specPath: 'docs/specs/03-sample.md',
    tasks: [
      {
        id: 'T-01',
        title: 'Task Lint 스키마 검증 및 단위 테스트 구현',
        goal: '승인된 LLD 기반 수직 슬라이스 배치 입력을 Zod로 검증하고 마크다운 이슈를 렌더링한다.',
        estimatedLines: 120,
        riskTier: 'tier-1',
        targetFiles: ['src/scripts/task_lint.ts', 'src/tests/task_management.test.ts'],
        acceptanceCriteria: [
          '유효한 배치가 통과하고 task-key 마커가 본문 끝에 포함된다.',
          '200줄 초과 또는 미승인 LLD 입력 시 exit 1로 차단된다.',
        ],
        verificationCommand: 'npm test',
        outOfScope: ['기존 Sonar 도메인 파일 수정 금지'],
        labels: ['enhancement'],
      },
      {
        id: 'T-02',
        title: 'GitHub 동기화 CLI 및 Dry-Run 구현',
        goal: 'Task Lint를 통과한 배치를 Dry-Run으로 미리보고 --apply 시 멱등하게 등록한다.',
        estimatedLines: 140,
        riskTier: 'tier-2',
        targetFiles: ['src/scripts/github_task_sync.ts', 'src/tests/task_management.test.ts'],
        acceptanceCriteria: [
          '--dry-run 시 GitHub 쓰기 호출이 0건이다.',
          '--apply 재실행 시 기존 task-key 이슈를 중복 생성하지 않는다.',
        ],
        verificationCommand: 'npm test',
        dependsOn: ['T-01'],
      },
    ],
    ...overrides,
  };
}

interface MockGitHubRecorder {
  client: GitHubClient;
  createdLabels: Array<{ name: string; color: string; description: string }>;
  createdIssues: Array<{ title: string; body: string; labels: string[]; number: number; url: string }>;
  addedProjectItems: Array<{ owner: string; projectNumber: number; issueUrl: string }>;
  verifiedProjects: Array<{ owner: string; projectNumber: number }>;
}

function createMockGitHubClient(config: {
  repo?: string;
  existingIssues?: ExistingGitHubIssue[];
  existingLabels?: string[];
  failProjectPreflight?: boolean;
  failCreateIssueAtIndex?: number;
  failProjectAddAtIndex?: number;
} = {}): MockGitHubRecorder {
  const repo = config.repo ?? 'jian0211/nautilus';
  const createdLabels: MockGitHubRecorder['createdLabels'] = [];
  const createdIssues: MockGitHubRecorder['createdIssues'] = [];
  const addedProjectItems: MockGitHubRecorder['addedProjectItems'] = [];
  const verifiedProjects: MockGitHubRecorder['verifiedProjects'] = [];
  let nextIssueNum = 100;
  let createCalls = 0;
  let projectAddCalls = 0;

  const client: GitHubClient = {
    getRepoNameWithOwner: () => repo,
    verifyProjectAccess: (owner, projectNumber) => {
      verifiedProjects.push({ owner, projectNumber });
      if (config.failProjectPreflight) {
        throw new Error('project scope missing');
      }
    },
    listIssues: () => config.existingIssues ?? [],
    listLabels: () => config.existingLabels ?? ['enhancement'],
    createLabel: (_r, name, color, description) => {
      createdLabels.push({ name, color, description });
    },
    createIssue: (_r, input) => {
      const idx = createCalls;
      createCalls += 1;
      if (config.failCreateIssueAtIndex === idx) {
        throw new Error('simulated network timeout');
      }
      const num = nextIssueNum;
      nextIssueNum += 1;
      const url = `https://github.com/${repo}/issues/${num}`;
      createdIssues.push({ ...input, number: num, url });
      return { number: num, url };
    },
    addProjectItem: (owner, projectNumber, issueUrl) => {
      const idx = projectAddCalls;
      projectAddCalls += 1;
      if (config.failProjectAddAtIndex === idx) {
        throw new Error('simulated project add failure');
      }
      addedProjectItems.push({ owner, projectNumber, issueUrl });
    },
  };

  return { client, createdLabels, createdIssues, addedProjectItems, verifiedProjects };
}

describe('Stage 02 Task Management: Task Lint', () => {
  it('유효한 배치는 통과하고 outOfScope 및 task-key 마커를 포함한 마크다운 본문을 렌더링한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const res = await lintTaskBatch(dir, makeValidBatch());
      assert.equal(res.passed, true, `Unexpected errors: ${res.errors.join(', ')}`);
      assert.equal(res.warnings.length, 0);
      assert.equal(res.renderedIssues.length, 2);
      assert.equal(res.renderedIssues[0]?.title, '[LLD-03/T-01] Task Lint 스키마 검증 및 단위 테스트 구현');
      assert.deepEqual(res.renderedIssues[0]?.labels, ['tier-1', 'enhancement']);
      assert.ok(res.renderedIssues[0]?.body.includes('## Out of Scope (Do Not Touch)'));
      assert.ok(res.renderedIssues[0]?.body.endsWith('<!-- task-key: LLD-03/T-01 -->'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('151~200줄과 targetFiles > 6은 소프트 경고를 출력하며 통과하고, 201줄 이상은 하드 차단한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const warnBatch = makeValidBatch({
        tasks: [
          {
            ...makeValidBatch().tasks[0],
            estimatedLines: 180,
            targetFiles: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts', 'g.ts'],
          },
        ],
      });
      const warnRes = await lintTaskBatch(dir, warnBatch);
      assert.equal(warnRes.passed, true);
      assert.ok(warnRes.warnings.some((w) => w.includes('[SIZE_WARN]')));
      assert.ok(warnRes.warnings.some((w) => w.includes('[FILE_SPREAD_WARN]')));

      const overBatch = makeValidBatch({
        tasks: [{ ...makeValidBatch().tasks[0], estimatedLines: 201 }],
      });
      const overRes = await lintTaskBatch(dir, overBatch);
      assert.equal(overRes.passed, false);
      assert.ok(overRes.errors.some((e) => e.includes('[SIZE_LIMIT]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('specId↔specPath 번호 불일치, Draft/중복 상태 LLD, 심볼릭 링크 LLD를 차단한다', async () => {
    const dir = await createTempSpecRepo(APPROVED_SPEC.replace('`Approved`', '`Draft`'));
    try {
      const draftRes = await lintTaskBatch(dir, makeValidBatch());
      assert.equal(draftRes.passed, false);
      assert.ok(draftRes.errors.some((e) => e.includes('[SPEC_NOT_APPROVED]')));

      await fs.writeFile(path.join(dir, 'docs/specs/01-approved.md'), APPROVED_SPEC);
      const mismatchRes = await lintTaskBatch(
        dir,
        makeValidBatch({ specId: 'LLD-03', specPath: 'docs/specs/01-approved.md' }),
      );
      assert.equal(mismatchRes.passed, false);
      assert.ok(mismatchRes.errors.some((e) => e.includes('[SPEC_MISMATCH]')));

      await fs.writeFile(
        path.join(dir, 'docs/specs/03-sample.md'),
        `${APPROVED_SPEC}\n- **상태**: \`Draft\`\n`,
      );
      const dupStatusRes = await lintTaskBatch(dir, makeValidBatch());
      assert.equal(dupStatusRes.passed, false);
      assert.ok(dupStatusRes.errors.some((e) => e.includes('[SPEC_STATUS]')));

      await fs.unlink(path.join(dir, 'docs/specs/03-sample.md'));
      await fs.symlink(
        path.join(dir, 'docs/specs/01-approved.md'),
        path.join(dir, 'docs/specs/03-sample.md'),
      );
      const symRes = await lintTaskBatch(dir, makeValidBatch());
      assert.equal(symRes.passed, false);
      assert.ok(symRes.errors.some((e) => e.includes('[SPEC_SYMLINK]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('자기 참조/순환 의존성, targetFiles 이탈, 마커 오염, 위험 verificationCommand, 배치 과다를 차단한다', async () => {
    const dir = await createTempSpecRepo();
    const outsideFile = path.join(os.tmpdir(), `outside-link-${Date.now()}.txt`);
    await fs.writeFile(outsideFile, 'secret');
    await fs.symlink(outsideFile, path.join(dir, 'src/escaped.ts'));

    try {
      const baseTask = makeValidBatch().tasks[0];
      const badBatch = makeValidBatch({
        tasks: [
          {
            ...baseTask,
            id: 'T-01',
            title: 'Bad <!-- task-key: LLD-03/T-99 --> title',
            targetFiles: ['../secret.ts', 'src\\win.ts', '.git/config', 'src/escaped.ts'],
            verificationCommand: 'rm -rf /',
            dependsOn: ['T-01', 'T-02'],
          },
          {
            ...baseTask,
            id: 'T-02',
            dependsOn: ['T-01'],
          },
        ],
      });
      const res = await lintTaskBatch(dir, badBatch);
      assert.equal(res.passed, false);
      assert.ok(res.errors.some((e) => e.includes('[MARKER_POLLUTION]')));
      assert.ok(res.errors.some((e) => e.includes('[TARGET_FILE]')));
      assert.ok(res.errors.some((e) => e.includes('[VERIFY_CMD_BLOCKED]')));
      assert.ok(res.errors.some((e) => e.includes('[SELF_DEP]')));
      assert.ok(res.errors.some((e) => e.includes('[CYCLE_DEP]')));

      const hugeTasks = Array.from({ length: MAX_TASKS_PER_BATCH + 1 }, (_, i) => ({
        ...baseTask,
        id: `T-${String(i + 1).padStart(2, '0')}`,
      }));
      const hugeRes = await lintTaskBatch(dir, makeValidBatch({ tasks: hugeTasks }));
      assert.equal(hugeRes.passed, false);
      assert.ok(hugeRes.errors.some((e) => e.includes('[BATCH_SIZE]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
      await fs.rm(outsideFile, { force: true });
    }
  });
});

describe('Stage 02 Task Management: GitHub Sync (Mock GitHubClient)', () => {
  it('--dry-run 모드는 GitHub 쓰기를 0건 수행하고 정상 통과한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const mock = createMockGitHubClient();
      const res = await syncTasks(dir, makeValidBatch(), {
        mode: 'dry-run',
        projectNumber: 1,
        client: mock.client,
      });
      assert.equal(res.passed, true);
      assert.equal(res.mode, 'dry-run');
      assert.equal(mock.createdIssues.length, 0);
      assert.equal(mock.createdLabels.length, 0);
      assert.equal(mock.addedProjectItems.length, 0);
      assert.equal(mock.verifiedProjects.length, 0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('--apply Preflight 실패 시 고아 이슈를 0건 생성하고, 성공 시 누락 라벨만 생성 후 이슈·보드를 연동한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const failMock = createMockGitHubClient({ failProjectPreflight: true });
      const failRes = await syncTasks(dir, makeValidBatch(), {
        mode: 'apply',
        projectNumber: 7,
        client: failMock.client,
      });
      assert.equal(failRes.passed, false);
      assert.equal(failRes.failed?.stage, 'preflight');
      assert.equal(failMock.createdIssues.length, 0);

      const okMock = createMockGitHubClient({ existingLabels: ['enhancement'] });
      const okRes = await syncTasks(dir, makeValidBatch(), {
        mode: 'apply',
        projectNumber: 7,
        client: okMock.client,
      });
      assert.equal(okRes.passed, true);
      assert.equal(okRes.created.length, 2);
      assert.equal(okRes.skippedExisting.length, 0);
      // Existing "enhancement" label must NOT be overwritten; only missing tier-1/tier-2 created
      assert.deepEqual(
        okMock.createdLabels.map((l) => l.name),
        ['tier-1', 'tier-2'],
      );
      assert.equal(okMock.addedProjectItems.length, 2);
      assert.ok(okRes.created.every((c) => c.addedToProject));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('중복 task-key는 스킵+보드 멱등 복구하고, closed+not_planned 롤백 이슈는 제외해 정상 재생성한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const existingIssues: ExistingGitHubIssue[] = [
        {
          number: 10,
          url: 'https://github.com/jian0211/nautilus/issues/10',
          body: 'Existing active issue\n\n<!-- task-key: LLD-03/T-01 -->',
          state: 'open',
          stateReason: null,
        },
        {
          number: 11,
          url: 'https://github.com/jian0211/nautilus/issues/11',
          body: 'Rolled back issue\n\n<!-- task-key: LLD-03/T-02 -->',
          state: 'closed',
          stateReason: 'not_planned',
        },
      ];
      const mock = createMockGitHubClient({ existingIssues });
      const res = await syncTasks(dir, makeValidBatch(), {
        mode: 'apply',
        projectNumber: 3,
        client: mock.client,
      });
      assert.equal(res.passed, true);
      assert.equal(res.skippedExisting.length, 1);
      assert.equal(res.skippedExisting[0]?.taskKey, 'LLD-03/T-01');
      assert.equal(res.skippedExisting[0]?.addedToProject, true);
      assert.equal(res.created.length, 1);
      assert.equal(res.created[0]?.taskKey, 'LLD-03/T-02');
      // Both skippedExisting(#10 recovery) and created(T-02) added idempotently to project
      assert.equal(mock.addedProjectItems.length, 2);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('기존 이슈 마커 충돌 및 부분 실패 시 Fail-Closed로 즉시 중단하고 stage를 정확히 보고한다', async () => {
    const dir = await createTempSpecRepo();
    try {
      const conflictIssues: ExistingGitHubIssue[] = [
        {
          number: 20,
          url: 'https://github.com/jian0211/nautilus/issues/20',
          body: '<!-- task-key: LLD-03/T-01 -->',
          state: 'open',
          stateReason: null,
        },
        {
          number: 21,
          url: 'https://github.com/jian0211/nautilus/issues/21',
          body: '<!-- task-key: LLD-03/T-01 -->',
          state: 'closed',
          stateReason: 'completed',
        },
      ];
      const conflictMock = createMockGitHubClient({ existingIssues: conflictIssues });
      const conflictRes = await syncTasks(dir, makeValidBatch(), {
        mode: 'apply',
        client: conflictMock.client,
      });
      assert.equal(conflictRes.passed, false);
      assert.equal(conflictRes.failed?.stage, 'preflight');
      assert.equal(conflictMock.createdIssues.length, 0);

      const partialMock = createMockGitHubClient({ failCreateIssueAtIndex: 1 });
      const partialRes = await syncTasks(dir, makeValidBatch(), {
        mode: 'apply',
        client: partialMock.client,
      });
      assert.equal(partialRes.passed, false);
      assert.equal(partialRes.created.length, 1);
      assert.equal(partialRes.failed?.stage, 'issue_create');
      assert.equal(partialRes.failed?.taskKey, 'LLD-03/T-02');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('잘못된 CLI 플래그, --dry-run+--apply 동시 지정, 선행 - 인자를 Fail-Closed로 차단한다', () => {
    assert.equal(parseSyncCliArgs([], {}).ok, false);
    assert.equal(parseSyncCliArgs(['--input', '/tmp/a.json', '--dry-run', '--apply'], {}).ok, false);
    assert.equal(parseSyncCliArgs(['--input', '/tmp/a.json', '--unknown'], {}).ok, false);
    assert.equal(parseSyncCliArgs(['--input', '/tmp/a.json', '--project', '0'], {}).ok, false);
    assert.equal(parseSyncCliArgs(['--input', '/tmp/a.json', '--repo', '-bad/repo'], {}).ok, false);
    assert.equal(parseSyncCliArgs(['--input', '/tmp/a.json', '--owner', '-bad'], {}).ok, false);

    const valid = parseSyncCliArgs(['--input', '-', '--apply', '--project', '5'], {});
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.value.inputPath, '-');
      assert.equal(valid.value.mode, 'apply');
      assert.equal(valid.value.projectNumber, 5);
    }
  });
});
