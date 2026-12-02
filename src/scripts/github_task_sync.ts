import { execFileSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  lintTaskBatch,
  readJsonInput,
  TASK_KEY_MARKER_REGEX,
  type TaskLintResult,
} from './task_lint.js';

export const REPO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
export const OWNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

export const DEFAULT_LABEL_SPECS: Record<string, { color: string; description: string }> = {
  'tier-1': { color: '0e8a16', description: 'Low-risk vertical slice' },
  'tier-2': { color: 'fbca04', description: 'Medium-risk slice — Gate 2 human review' },
  'tier-3': { color: 'd93f0b', description: 'High-risk / security / core slice — Gate 2 human review' },
};

const FALLBACK_LABEL_SPEC = { color: 'ededed', description: 'Task label' };

export interface ExistingGitHubIssue {
  number: number;
  url: string;
  body: string;
  state: 'open' | 'closed';
  stateReason: string | null;
}

export interface GitHubClient {
  getRepoNameWithOwner(): string;
  verifyProjectAccess(owner: string, projectNumber: number): void;
  listIssues(repo: string): ExistingGitHubIssue[];
  listLabels(repo: string): string[];
  createLabel(repo: string, name: string, color: string, description: string): void;
  createIssue(
    repo: string,
    input: { title: string; body: string; labels: string[] },
  ): {
    number: number;
    url: string;
  };
  addProjectItem(owner: string, projectNumber: number, issueUrl: string): void;
}

export interface TaskSyncOptions {
  mode: 'dry-run' | 'apply';
  repo?: string;
  owner?: string;
  projectNumber?: number;
  requireProject?: boolean;
  client?: GitHubClient;
}

export interface TaskSyncResult {
  mode: 'dry-run' | 'apply';
  passed: boolean;
  lint: TaskLintResult;
  created: Array<{
    taskKey: string;
    issueNumber: number;
    url: string;
    addedToProject: boolean;
  }>;
  skippedExisting: Array<{
    taskKey: string;
    issueNumber: number;
    url: string;
    addedToProject: boolean;
  }>;
  failed?: {
    taskKey?: string;
    stage: 'preflight' | 'label_ensure' | 'issue_create' | 'project_add';
    error: string;
  };
}

interface RawGraphqlIssueNode {
  number?: unknown;
  url?: unknown;
  body?: unknown;
  state?: unknown;
  stateReason?: unknown;
}

interface RawGraphqlIssuesPage {
  data?: {
    repository?: {
      issues?: {
        nodes?: unknown;
      };
    };
  };
}

const LIST_ISSUES_GRAPHQL = `query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 100, after: $endCursor, states: [OPEN, CLOSED]) {
      nodes { number url body state stateReason }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

function runGh(args: string[], stdinText?: string): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    input: stdinText,
  });
}

export function createRealGitHubClient(): GitHubClient {
  return {
    getRepoNameWithOwner(): string {
      return runGh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
    },

    verifyProjectAccess(owner: string, projectNumber: number): void {
      runGh(['project', 'view', String(projectNumber), '--owner', owner, '--format', 'json']);
    },

    listIssues(repo: string): ExistingGitHubIssue[] {
      const [owner, name] = repo.split('/');
      const raw = runGh([
        'api',
        'graphql',
        '--paginate',
        '--slurp',
        '-f',
        `owner=${owner}`,
        '-f',
        `name=${name}`,
        '-f',
        `query=${LIST_ISSUES_GRAPHQL}`,
      ]);
      const parsed: unknown = JSON.parse(raw);
      const pages = Array.isArray(parsed) ? (parsed as RawGraphqlIssuesPage[]) : [];
      const issues: ExistingGitHubIssue[] = [];

      for (const page of pages) {
        const nodes = page?.data?.repository?.issues?.nodes;
        if (!Array.isArray(nodes)) continue;
        for (const rawNode of nodes) {
          if (!rawNode || typeof rawNode !== 'object') continue;
          const node = rawNode as RawGraphqlIssueNode;
          if (typeof node.number !== 'number' || typeof node.url !== 'string') {
            continue;
          }
          const state = node.state === 'CLOSED' ? 'closed' : 'open';
          const stateReason =
            typeof node.stateReason === 'string' ? node.stateReason.toLowerCase() : null;
          issues.push({
            number: node.number,
            url: node.url,
            body: typeof node.body === 'string' ? node.body : '',
            state,
            stateReason,
          });
        }
      }
      return issues;
    },

    listLabels(repo: string): string[] {
      const raw = runGh(['label', 'list', '--repo', repo, '--limit', '1000', '--json', 'name']);
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const names: string[] = [];
      for (const item of parsed) {
        if (item && typeof item === 'object' && 'name' in item && typeof item.name === 'string') {
          names.push(item.name);
        }
      }
      return names;
    },

    createLabel(repo: string, name: string, color: string, description: string): void {
      const normalizedColor = color.replace(/^#/, '');
      runGh([
        'label',
        'create',
        '--repo',
        repo,
        '--color',
        normalizedColor,
        '--description',
        description,
        '--',
        name,
      ]);
    },

    createIssue(
      repo: string,
      input: { title: string; body: string; labels: string[] },
    ): { number: number; url: string } {
      const args = ['issue', 'create', '--repo', repo, '--title', input.title, '--body-file', '-'];
      for (const label of input.labels) {
        args.push('--label', label);
      }
      const url = runGh(args, input.body).trim();
      const match = url.match(/\/issues\/(\d+)\s*$/);
      if (!match) {
        throw new Error(`gh issue create 출력에서 이슈 번호를 파싱할 수 없습니다: ${url}`);
      }
      return {
        number: Number(match[1]),
        url,
      };
    },

    addProjectItem(owner: string, projectNumber: number, issueUrl: string): void {
      runGh([
        'project',
        'item-add',
        String(projectNumber),
        '--owner',
        owner,
        '--url',
        issueUrl,
        '--format',
        'json',
      ]);
    },
  };
}

function collectActiveTaskKeys(
  issues: ExistingGitHubIssue[],
): { ok: true; map: Map<string, ExistingGitHubIssue> } | { ok: false; error: string } {
  const map = new Map<string, ExistingGitHubIssue>();

  for (const issue of issues) {
    // Explicitly ignore rolled-back issues closed as "not_planned" so --apply can cleanly recreate them.
    if (issue.state === 'closed' && issue.stateReason === 'not_planned') {
      continue;
    }

    const body = issue.body ?? '';
    const matches = Array.from(body.matchAll(new RegExp(TASK_KEY_MARKER_REGEX.source, 'g')));
    if (matches.length === 0) continue;

    if (matches.length > 1) {
      return {
        ok: false,
        error: `이슈 #${issue.number}(${issue.url}) 본문에 task-key 마커가 ${matches.length}개 중복 존재합니다 (Fail-Closed).`,
      };
    }

    const key = matches[0][1];
    const existing = map.get(key);
    if (existing) {
      return {
        ok: false,
        error: `동일한 task-key(${key})를 가진 활성 이슈가 충돌합니다: #${existing.number} vs #${issue.number} (Fail-Closed).`,
      };
    }
    map.set(key, issue);
  }

  return { ok: true, map };
}

export async function syncTasks(
  rootDir: string,
  rawInput: unknown,
  options: TaskSyncOptions,
): Promise<TaskSyncResult> {
  const lint = await lintTaskBatch(rootDir, rawInput);
  if (!lint.passed) {
    return {
      mode: options.mode,
      passed: false,
      lint,
      created: [],
      skippedExisting: [],
    };
  }

  if (options.mode === 'dry-run') {
    return {
      mode: 'dry-run',
      passed: true,
      lint,
      created: [],
      skippedExisting: [],
    };
  }

  // Apply mode — Fail-Closed Preflight before creating any issue
  const client = options.client ?? createRealGitHubClient();

  if (options.requireProject && options.projectNumber === undefined) {
    return {
      mode: 'apply',
      passed: false,
      lint,
      created: [],
      skippedExisting: [],
      failed: {
        stage: 'preflight',
        error: '--require-project 옵션이 켜져 있으나 프로젝트 번호(--project / GITHUB_PROJECT_NUMBER)가 지정되지 않았습니다.',
      },
    };
  }

  let repo: string;
  try {
    repo = options.repo?.trim() || client.getRepoNameWithOwner();
    if (!REPO_PATTERN.test(repo)) {
      throw new Error(`유효하지 않은 저장소 형식입니다: ${repo}`);
    }
  } catch (err: unknown) {
    return {
      mode: 'apply',
      passed: false,
      lint,
      created: [],
      skippedExisting: [],
      failed: {
        stage: 'preflight',
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  const owner = options.owner?.trim() || repo.split('/')[0];
  if (!OWNER_PATTERN.test(owner)) {
    return {
      mode: 'apply',
      passed: false,
      lint,
      created: [],
      skippedExisting: [],
      failed: {
        stage: 'preflight',
        error: `유효하지 않은 owner 형식입니다: ${owner}`,
      },
    };
  }

  // Preflight 1: verify project access if projectNumber provided
  if (options.projectNumber !== undefined) {
    try {
      client.verifyProjectAccess(owner, options.projectNumber);
    } catch (err: unknown) {
      return {
        mode: 'apply',
        passed: false,
        lint,
        created: [],
        skippedExisting: [],
        failed: {
          stage: 'preflight',
          error: `Projects v2 보드(#${options.projectNumber}, owner=${owner}) 접근 확인 실패: ${
            err instanceof Error ? err.message : String(err)
          }`,
        },
      };
    }
  }

  // Preflight 2: list all issues and verify task-key uniqueness
  let existingMap: Map<string, ExistingGitHubIssue>;
  try {
    const existingIssues = client.listIssues(repo);
    const collected = collectActiveTaskKeys(existingIssues);
    if (!collected.ok) {
      return {
        mode: 'apply',
        passed: false,
        lint,
        created: [],
        skippedExisting: [],
        failed: {
          stage: 'preflight',
          error: collected.error,
        },
      };
    }
    existingMap = collected.map;
  } catch (err: unknown) {
    return {
      mode: 'apply',
      passed: false,
      lint,
      created: [],
      skippedExisting: [],
      failed: {
        stage: 'preflight',
        error: `기존 이슈 조회 실패: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  // Preflight 3: ensure missing labels only (never overwrite existing labels with --force)
  const requiredLabels = new Map<string, string>();
  for (const rendered of lint.renderedIssues) {
    for (const label of rendered.labels) {
      if (!requiredLabels.has(label.toLowerCase())) {
        requiredLabels.set(label.toLowerCase(), label);
      }
    }
  }

  if (requiredLabels.size > 0) {
    try {
      const existingLabels = new Set(client.listLabels(repo).map((name) => name.toLowerCase()));
      for (const [lowerName, originalName] of requiredLabels.entries()) {
        if (!existingLabels.has(lowerName)) {
          const spec = DEFAULT_LABEL_SPECS[lowerName] ?? FALLBACK_LABEL_SPEC;
          client.createLabel(repo, originalName, spec.color, spec.description);
        }
      }
    } catch (err: unknown) {
      return {
        mode: 'apply',
        passed: false,
        lint,
        created: [],
        skippedExisting: [],
        failed: {
          stage: 'label_ensure',
          error: `누락 라벨 생성 실패: ${err instanceof Error ? err.message : String(err)}`,
        },
      };
    }
  }

  // Apply loop
  const created: TaskSyncResult['created'] = [];
  const skippedExisting: TaskSyncResult['skippedExisting'] = [];

  for (const rendered of lint.renderedIssues) {
    const existing = existingMap.get(rendered.taskKey);
    if (existing) {
      let addedToProject = false;
      if (options.projectNumber !== undefined) {
        try {
          client.addProjectItem(owner, options.projectNumber, existing.url);
          addedToProject = true;
        } catch (err: unknown) {
          return {
            mode: 'apply',
            passed: false,
            lint,
            created,
            skippedExisting,
            failed: {
              taskKey: rendered.taskKey,
              stage: 'project_add',
              error: `기존 이슈(#${existing.number}) 보드 연결 실패: ${
                err instanceof Error ? err.message : String(err)
              }`,
            },
          };
        }
      }
      skippedExisting.push({
        taskKey: rendered.taskKey,
        issueNumber: existing.number,
        url: existing.url,
        addedToProject,
      });
      continue;
    }

    let createdIssue: { number: number; url: string };
    try {
      createdIssue = client.createIssue(repo, {
        title: rendered.title,
        body: rendered.body,
        labels: rendered.labels,
      });
    } catch (err: unknown) {
      return {
        mode: 'apply',
        passed: false,
        lint,
        created,
        skippedExisting,
        failed: {
          taskKey: rendered.taskKey,
          stage: 'issue_create',
          error: `이슈 생성 실패: ${err instanceof Error ? err.message : String(err)}`,
        },
      };
    }

    let addedToProject = false;
    if (options.projectNumber !== undefined) {
      try {
        client.addProjectItem(owner, options.projectNumber, createdIssue.url);
        addedToProject = true;
      } catch (err: unknown) {
        created.push({
          taskKey: rendered.taskKey,
          issueNumber: createdIssue.number,
          url: createdIssue.url,
          addedToProject: false,
        });
        return {
          mode: 'apply',
          passed: false,
          lint,
          created,
          skippedExisting,
          failed: {
            taskKey: rendered.taskKey,
            stage: 'project_add',
            error: `신규 이슈(#${createdIssue.number}) 보드 연결 실패: ${
              err instanceof Error ? err.message : String(err)
            }`,
          },
        };
      }
    }

    created.push({
      taskKey: rendered.taskKey,
      issueNumber: createdIssue.number,
      url: createdIssue.url,
      addedToProject,
    });
  }

  return {
    mode: 'apply',
    passed: true,
    lint,
    created,
    skippedExisting,
  };
}

export interface ParsedSyncCliArgs {
  inputPath: string;
  mode: 'dry-run' | 'apply';
  repo?: string;
  owner?: string;
  projectNumber?: number;
  requireProject: boolean;
}

export function parseSyncCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; value: ParsedSyncCliArgs } | { ok: false; error: string } {
  let inputPath: string | undefined;
  let sawDryRun = false;
  let sawApply = false;
  let repo = env.GITHUB_REPO?.trim() || undefined;
  let owner = env.GITHUB_PROJECT_OWNER?.trim() || undefined;
  let projectRaw = env.GITHUB_PROJECT_NUMBER?.trim() || undefined;
  let requireProject = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input') {
      const val = argv[i + 1];
      if (!val || (val !== '-' && val.startsWith('-'))) {
        return { ok: false, error: '--input 값이 누락되었거나 유효하지 않습니다.' };
      }
      inputPath = val;
      i += 1;
    } else if (arg === '--dry-run') {
      sawDryRun = true;
    } else if (arg === '--apply') {
      sawApply = true;
    } else if (arg === '--require-project') {
      requireProject = true;
    } else if (arg === '--repo') {
      const val = argv[i + 1];
      if (!val || val.startsWith('-')) {
        return { ok: false, error: '--repo 값이 누락되었거나 유효하지 않습니다.' };
      }
      repo = val;
      i += 1;
    } else if (arg === '--owner') {
      const val = argv[i + 1];
      if (!val || val.startsWith('-')) {
        return { ok: false, error: '--owner 값이 누락되었거나 유효하지 않습니다.' };
      }
      owner = val;
      i += 1;
    } else if (arg === '--project') {
      const val = argv[i + 1];
      if (!val || val.startsWith('-')) {
        return { ok: false, error: '--project 값이 누락되었거나 유효하지 않습니다.' };
      }
      projectRaw = val;
      i += 1;
    } else {
      return { ok: false, error: `알 수 없는 플래그 (Fail-Closed): ${arg}` };
    }
  }

  if (sawDryRun && sawApply) {
    return { ok: false, error: '--dry-run과 --apply는 동시에 지정할 수 없습니다.' };
  }
  if (!inputPath || inputPath.trim().length === 0) {
    return {
      ok: false,
      error: '필수 옵션 --input <path.json|->가 누락되었습니다.',
    };
  }
  if (repo !== undefined && !REPO_PATTERN.test(repo)) {
    return { ok: false, error: `유효하지 않은 --repo 형식입니다: ${repo}` };
  }
  if (owner !== undefined && !OWNER_PATTERN.test(owner)) {
    return { ok: false, error: `유효하지 않은 --owner 형식입니다: ${owner}` };
  }

  let projectNumber: number | undefined;
  if (projectRaw !== undefined) {
    if (!/^[1-9]\d*$/.test(projectRaw)) {
      return { ok: false, error: `--project는 양의 정수여야 합니다: ${projectRaw}` };
    }
    projectNumber = Number(projectRaw);
  }

  return {
    ok: true,
    value: {
      inputPath,
      mode: sawApply ? 'apply' : 'dry-run',
      repo,
      owner,
      projectNumber,
      requireProject,
    },
  };
}

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

async function main(): Promise<void> {
  const parsedArgs = parseSyncCliArgs(process.argv.slice(2));
  if (!parsedArgs.ok) {
    console.error(`[TASK_SYNC] CLI 오류: ${parsedArgs.error}`);
    process.exitCode = 1;
    return;
  }

  const cli = parsedArgs.value;
  let rawInput: unknown;
  try {
    rawInput = await readJsonInput(cli.inputPath);
  } catch (err: unknown) {
    console.error(
      `[TASK_SYNC] JSON 입력을 읽거나 파싱하지 못했습니다: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exitCode = 1;
    return;
  }

  const result = await syncTasks(process.cwd(), rawInput, {
    mode: cli.mode,
    repo: cli.repo,
    owner: cli.owner,
    projectNumber: cli.projectNumber,
    requireProject: cli.requireProject,
  });

  console.log(`=== Stage 02 GitHub Task Sync (mode=${result.mode}) ===`);
  if (result.lint.warnings.length > 0) {
    console.log(`Warnings (${result.lint.warnings.length}건):`);
    for (const w of result.lint.warnings) {
      console.log(`  - ${w}`);
    }
  }

  if (!result.lint.passed) {
    console.error(`\nTASK LINT FAIL (${result.lint.errors.length}건):`);
    for (const err of result.lint.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  if (result.mode === 'dry-run') {
    console.log(
      `\n[DRY-RUN] GitHub 쓰기 0건. 총 ${result.lint.renderedIssues.length}개 이슈 미리보기:\n`,
    );
    for (const issue of result.lint.renderedIssues) {
      console.log(`----------------------------------------`);
      console.log(`Title:  ${issue.title}`);
      console.log(`Labels: ${issue.labels.join(', ')}`);
      console.log('');
      console.log(issue.body);
      console.log('');
    }
    console.log('PASS: Dry-Run 미리보기 완료 (--apply 옵션을 지정하면 실제 GitHub에 반영됩니다).');
    return;
  }

  console.log(
    `Created: ${result.created.length}, Skipped(Existing): ${result.skippedExisting.length}`,
  );
  for (const item of result.created) {
    console.log(
      `  [CREATED] ${item.taskKey} -> #${item.issueNumber} (${item.url}) [project=${item.addedToProject}]`,
    );
  }
  for (const item of result.skippedExisting) {
    console.log(
      `  [SKIPPED] ${item.taskKey} -> #${item.issueNumber} (${item.url}) [project=${item.addedToProject}]`,
    );
  }

  if (!result.passed && result.failed) {
    console.error(
      `\nFAIL [${result.failed.stage}${result.failed.taskKey ? `:${result.failed.taskKey}` : ''}]: ${result.failed.error}`,
    );
    process.exitCode = 1;
    return;
  }

  console.log('\nPASS: GitHub 이슈 및 Projects v2 동기화를 완료했습니다.');
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] github_task_sync 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
