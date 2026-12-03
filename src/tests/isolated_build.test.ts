import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  parseProofCliArgs,
  redactSensitiveOutput,
  renderProofMarkdown,
  runProofOfWork,
  validateSafeOutPath,
} from '../scripts/proof_of_work.js';
import {
  cleanWorktree,
  createWorktree,
  listWorktrees,
  parseWorktreeCliArgs,
} from '../scripts/worktree_manager.js';

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function createTempGitProject(
  scripts: Record<string, string> = {
    ok: 'node -e "console.log(\'hello-proof\')"',
    fail: 'node -e "console.error(\'boom-failure\'); process.exit(2)"',
    'secret-echo':
      'node -e "console.log(\'AIzaSyDummySecretKey1234567890123456\'); console.log(\'GOOGLE_GENAI_API_KEY=my-secret-val\')"',
    'fence-echo': 'node -e "console.log(\'```bash\\necho hi\\n```\')"',
    'mutate-file': 'node -e "require(\'node:fs\').writeFileSync(\'README.md\', \'changed\')"',
    'bad-cmd': 'rm -rf /',
    'indirect-recur': 'npm run proof:run',
  },
): Promise<{ parentDir: string; repoDir: string }> {
  const parentDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-iso-'));
  const repoDir = path.join(parentDir, 'sample-repo');
  await fs.mkdir(path.join(repoDir, '.agents'), { recursive: true });
  await fs.mkdir(path.join(repoDir, 'node_modules'), { recursive: true });

  await fs.copyFile(
    path.join(process.cwd(), '.agents/hooks.json'),
    path.join(repoDir, '.agents/hooks.json'),
  );
  await fs.writeFile(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'sample-repo', version: '1.0.0', scripts }, null, 2),
  );
  await fs.writeFile(path.join(repoDir, 'README.md'), '# sample\n');
  await fs.writeFile(path.join(repoDir, '.gitignore'), 'node_modules/\n');

  runGit(repoDir, ['init', '-b', 'main']);
  runGit(repoDir, ['config', 'user.email', 'tester@example.com']);
  runGit(repoDir, ['config', 'user.name', 'Iso Tester']);
  runGit(repoDir, ['add', '.']);
  runGit(repoDir, ['commit', '-m', 'chore: init']);
  return { parentDir, repoDir };
}

describe('Stage 03 Isolated Build: worktree_manager', () => {
  it('Worktree 생성, 내부 재실행 시 mainRepoRoot 기준 형제 경로 생성, issue-1 vs issue-10 비충돌을 검증한다', async () => {
    const { parentDir, repoDir } = await createTempGitProject();
    try {
      const wt1 = createWorktree(repoDir, {
        issueNumber: 1,
        slug: 'first-slice',
        skipInstall: true,
      });
      assert.equal(wt1.passed, true, wt1.error ?? '');
      assert.equal(wt1.branchName, 'feat/issue-1-first-slice');
      assert.equal(path.basename(wt1.worktreePath ?? ''), 'sample-repo-wt-issue-1');

      // Calling createWorktree from INSIDE wt1 must still place wt10 beside mainRepoRoot (not nested)
      const wt10 = createWorktree(wt1.worktreePath ?? repoDir, {
        issueNumber: 10,
        slug: 'tenth-slice',
        skipInstall: true,
      });
      assert.equal(wt10.passed, true, wt10.error ?? '');
      assert.equal(path.dirname(wt10.worktreePath ?? ''), path.dirname(wt1.worktreePath ?? ''));
      assert.equal(path.basename(wt10.worktreePath ?? ''), 'sample-repo-wt-issue-10');

      const listed = listWorktrees(repoDir);
      assert.equal(listed.passed, true);
      assert.equal(listed.worktrees.length, 3);
      assert.equal(listed.worktrees[0]?.isMain, true);

      // Duplicate issue #1 blocked even with different slug
      const dup1 = createWorktree(repoDir, {
        issueNumber: 1,
        slug: 'other-slug',
        skipInstall: true,
      });
      assert.equal(dup1.passed, false);

      // Clean issue #1 must NOT affect issue #10
      const clean1 = cleanWorktree(repoDir, { issueNumber: 1, deleteBranch: true });
      assert.equal(clean1.passed, true, clean1.error ?? '');
      const afterClean1 = listWorktrees(repoDir);
      assert.equal(afterClean1.worktrees.length, 2);
      assert.ok(afterClean1.worktrees.some((w) => path.basename(w.path) === 'sample-repo-wt-issue-10'));
    } finally {
      await fs.rm(parentDir, { recursive: true, force: true });
    }
  });

  it('CWD 내부 삭제 차단, 미커밋 차단, 미머지 브랜치 Preflight 차단(Worktree 보존), prunable 정리를 검증한다', async () => {
    const { parentDir, repoDir } = await createTempGitProject();
    try {
      const wt = createWorktree(repoDir, {
        issueNumber: 7,
        slug: 'guard-check',
        skipInstall: true,
      });
      assert.equal(wt.passed, true, wt.error ?? '');
      const wtPath = wt.worktreePath ?? '';

      // 1. CWD inside target worktree -> blocked
      const cwdBlocked = cleanWorktree(wtPath, { issueNumber: 7 });
      assert.equal(cwdBlocked.passed, false);
      assert.ok(cwdBlocked.error?.includes('CWD'));

      // 2. Dirty file -> blocked without --force
      await fs.writeFile(path.join(wtPath, 'uncommitted.txt'), 'wip');
      const dirtyBlocked = cleanWorktree(repoDir, { issueNumber: 7 });
      assert.equal(dirtyBlocked.passed, false);
      assert.ok(dirtyBlocked.error?.includes('미커밋'));

      // 3. Commit on feature branch (unmerged to main) -> --delete-branch Preflight blocks BEFORE removing worktree
      runGit(wtPath, ['add', 'uncommitted.txt']);
      runGit(wtPath, ['commit', '-m', 'feat: unmerged commit']);
      const unmergedBlocked = cleanWorktree(repoDir, { issueNumber: 7, deleteBranch: true });
      assert.equal(unmergedBlocked.passed, false);
      assert.ok(unmergedBlocked.error?.includes('머지되지 않았습니다'));
      // Verify worktree was NOT destroyed on preflight failure
      assert.equal(
        listWorktrees(repoDir).worktrees.some((w) => path.basename(w.path) === 'sample-repo-wt-issue-7'),
        true,
      );

      // 4. Force delete cleans both worktree and unmerged branch
      const forced = cleanWorktree(repoDir, { issueNumber: 7, deleteBranch: true, force: true });
      assert.equal(forced.passed, true, forced.error ?? '');
      assert.equal(forced.deletedBranch, 'feat/issue-7-guard-check');

      // 5. Manually deleted worktree (isPrunable === true) cleans safely via prune
      const wt8 = createWorktree(repoDir, { issueNumber: 8, slug: 'prunable-case', skipInstall: true });
      assert.equal(wt8.passed, true);
      await fs.rm(wt8.worktreePath ?? '', { recursive: true, force: true });
      const prunableClean = cleanWorktree(repoDir, { issueNumber: 8, deleteBranch: true });
      assert.equal(prunableClean.passed, true, prunableClean.error ?? '');
    } finally {
      await fs.rm(parentDir, { recursive: true, force: true });
    }
  });

  it('잘못된 CLI 인자를 Fail-Closed로 차단한다', () => {
    assert.equal(parseWorktreeCliArgs([]).ok, false);
    assert.equal(parseWorktreeCliArgs(['list', '--extra']).ok, false);
    assert.equal(parseWorktreeCliArgs(['create', '--issue', '0', '--slug', 'ok-slug']).ok, false);
    assert.equal(parseWorktreeCliArgs(['create', '--issue', '1', '--slug', '../bad']).ok, false);
    assert.equal(
      parseWorktreeCliArgs(['create', '--issue', '1', '--slug', 'ok-slug', '--base', '-bad']).ok,
      false,
    );
    assert.equal(parseWorktreeCliArgs(['clean', '--issue', 'abc']).ok, false);

    const ok = parseWorktreeCliArgs(['create', '--issue', '12', '--slug', 'add-proof', '--skip-install']);
    assert.equal(ok.ok, true);
  });
});

describe('Stage 03 Isolated Build: proof_of_work', () => {
  it('민감정보 6종 마스킹 및 동적 코드펜스 탈출 방어를 검증한다', () => {
    const raw = [
      'AIzaSyDummySecretKey1234567890123456',
      'github_pat_11ABCDEF1234567890_secretvalue',
      'Authorization: Bearer abcdef123456+/=TOKEN',
      'https://x-access-token:ghs_secret123@github.com/o/r.git',
      'GOOGLE_GENAI_API_KEY=',
      'SAFE_NEXT_LINE=visible',
      '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq',
    ].join('\n');

    const redacted = redactSensitiveOutput(raw);
    assert.ok(!redacted.includes('AIzaSyDummySecretKey'));
    assert.ok(!redacted.includes('github_pat_11ABCDEF'));
    assert.ok(!redacted.includes('abcdef123456+/=TOKEN'));
    assert.ok(!redacted.includes('ghs_secret123'));
    assert.ok(!redacted.includes('MIIEvQIBADANBgkq'));
    // Blank env var must NOT swallow the next line
    assert.ok(redacted.includes('SAFE_NEXT_LINE=visible'));

    const md = renderProofMarkdown({
      git: { branch: 'feat/test', commitSha: 'abc1234', isDirty: false },
      generatedAt: '2026-12-02T00:00:00.000Z',
      steps: [
        {
          script: 'fence-echo',
          command: 'npm run --silent fence-echo',
          exitCode: 0,
          durationMs: 12,
          passed: true,
          outputTail: '````bash\necho hi\n````',
        },
      ],
    });
    // Must use 5 backticks because outputTail contains 4 backticks
    assert.ok(md.includes('`````text'));
  });

  it('정상 실행, 실패 캡처, 민감정보 마스킹, 프로토타입 키·재귀·위험 스크립트·node_modules 부재·strict-clean 차단을 검증한다', async () => {
    const { parentDir, repoDir } = await createTempGitProject();
    const outFile = path.join(parentDir, 'proof-outside.md');
    try {
      const okRes = await runProofOfWork(repoDir, {
        scripts: ['ok', 'secret-echo', 'fence-echo'],
        strictClean: true,
        outPath: outFile,
      });
      assert.equal(okRes.passed, true, okRes.error ?? '');
      assert.equal(okRes.writtenPath ? true : false, true);
      assert.ok(okRes.markdown.includes('hello-proof'));
      assert.ok(!okRes.markdown.includes('AIzaSyDummySecretKey'));
      assert.ok(!okRes.markdown.includes('my-secret-val'));
      const saved = await fs.readFile(outFile, 'utf8');
      assert.ok(saved.includes('### Execution Proof (Showboat-Style)'));

      // Failing script returns passed=false and still captures error output
      const failRes = await runProofOfWork(repoDir, { scripts: ['fail'] });
      assert.equal(failRes.passed, false);
      assert.equal(failRes.steps[0]?.exitCode, 2);
      assert.ok(failRes.markdown.includes('boom-failure'));

      // Prototype key ("constructor"), indirect recursion, blocked command
      const protoRes = await runProofOfWork(repoDir, { scripts: ['constructor'] });
      assert.equal(protoRes.passed, false);

      const recurRes = await runProofOfWork(repoDir, { scripts: ['indirect-recur'] });
      assert.equal(recurRes.passed, false);

      const badCmdRes = await runProofOfWork(repoDir, { scripts: ['bad-cmd'] });
      assert.equal(badCmdRes.passed, false);

      // Post-execution dirty mutation caught by --strict-clean
      const mutateRes = await runProofOfWork(repoDir, {
        scripts: ['mutate-file'],
        strictClean: true,
      });
      assert.equal(mutateRes.passed, false);
      assert.ok(mutateRes.error?.includes('--strict-clean'));

      // Pre-execution dirty fail-fast caught by --strict-clean
      const preDirtyRes = await runProofOfWork(repoDir, { scripts: ['ok'], strictClean: true });
      assert.equal(preDirtyRes.passed, false);
      assert.equal(preDirtyRes.steps.length, 0);

      // Missing node_modules -> Fail-Closed
      await fs.rm(path.join(repoDir, 'node_modules'), { recursive: true, force: true });
      const noDepsRes = await runProofOfWork(repoDir, { scripts: ['ok'] });
      assert.equal(noDepsRes.passed, false);
      assert.ok(noDepsRes.error?.includes('node_modules'));
    } finally {
      await fs.rm(parentDir, { recursive: true, force: true });
    }
  });

  it('--out 경로의 저장소 내부, 조상 심볼릭 링크 탈출, 디렉터리, 다른 Worktree 교차 쓰기를 차단한다', async () => {
    const { parentDir, repoDir } = await createTempGitProject();
    try {
      // Inside main repo
      assert.equal(validateSafeOutPath(repoDir, path.join(repoDir, 'proof.md')).ok, false);
      // Existing directory
      assert.equal(validateSafeOutPath(repoDir, parentDir).ok, false);
      // Ancestor symlink pointing into repo
      const symParent = path.join(parentDir, 'sneaky-link');
      await fs.symlink(repoDir, symParent);
      assert.equal(validateSafeOutPath(repoDir, path.join(symParent, 'nested', 'proof.md')).ok, false);

      // Cross-worktree write blocked
      const wt = createWorktree(repoDir, { issueNumber: 2, slug: 'cross-wt', skipInstall: true });
      assert.equal(wt.passed, true);
      assert.equal(
        validateSafeOutPath(repoDir, path.join(wt.worktreePath ?? '', 'proof.md')).ok,
        false,
      );

      // Legitimate sibling outside path passes
      assert.equal(validateSafeOutPath(repoDir, path.join(parentDir, 'safe-proof.md')).ok, true);

      // CLI parsing checks
      assert.equal(parseProofCliArgs(['--scripts', 'typecheck,,lint']).ok, false);
      const unknownFlag = parseProofCliArgs(['--unknown']);
      assert.equal(unknownFlag.ok, false);
      if (!unknownFlag.ok) {
        assert.ok(unknownFlag.error.includes('--scripts'));
        assert.ok(unknownFlag.error.includes('--strict-clean'));
        assert.ok(unknownFlag.error.includes('--out'));
      }
      assert.equal(parseProofCliArgs(['--scripts', 'typecheck,lint', '--strict-clean']).ok, true);
    } finally {
      await fs.rm(parentDir, { recursive: true, force: true });
    }
  });
});
