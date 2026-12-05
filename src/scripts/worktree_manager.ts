import { execFileSync, spawnSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ISSUE_NUMBER_PATTERN = /^[1-9]\d*$/;
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,40}$/;

export interface WorktreeInfo {
  path: string;
  head: string;
  branch: string | null;
  isMain: boolean;
  isLocked: boolean;
  isPrunable: boolean;
}

export interface ListWorktreesResult {
  passed: boolean;
  mainRepoRoot?: string;
  worktrees: WorktreeInfo[];
  error?: string;
}

export interface CreateWorktreeOptions {
  issueNumber: number;
  slug: string;
  baseRef?: string;
  skipInstall?: boolean;
}

export interface CreateWorktreeResult {
  passed: boolean;
  branchName?: string;
  worktreePath?: string;
  installedDeps?: boolean;
  error?: string;
}

export interface CleanWorktreeOptions {
  issueNumber: number;
  deleteBranch?: boolean;
  force?: boolean;
}

export interface CleanWorktreeResult {
  passed: boolean;
  removedPath?: string;
  deletedBranch?: string;
  error?: string;
}

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function normalizeForFsCompare(absPath: string): string {
  const resolved = path.resolve(absPath);
  return process.platform === 'win32' || process.platform === 'darwin'
    ? resolved.toLowerCase()
    : resolved;
}

function isSameOrInside(candidate: string, parentDir: string): boolean {
  const candNorm = normalizeForFsCompare(candidate);
  const parentNorm = normalizeForFsCompare(parentDir);
  if (candNorm === parentNorm) return true;
  const withSep = parentNorm.endsWith(path.sep) ? parentNorm : `${parentNorm}${path.sep}`;
  return candNorm.startsWith(withSep);
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function runNpmCiPreferOffline(worktreePath: string): { ok: boolean; error?: string } {
  const npmExecPath = process.env.npm_execpath;
  let result: ReturnType<typeof spawnSync>;

  if (npmExecPath && fsSync.existsSync(npmExecPath)) {
    result = spawnSync(process.execPath, [npmExecPath, 'ci', '--prefer-offline'], {
      cwd: worktreePath,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 300_000,
    });
  } else if (process.platform === 'win32') {
    result = spawnSync('npm.cmd', ['ci', '--prefer-offline'], {
      cwd: worktreePath,
      encoding: 'utf8',
      shell: true,
      maxBuffer: 10 * 1024 * 1024,
      timeout: 300_000,
    });
  } else {
    result = spawnSync('npm', ['ci', '--prefer-offline'], {
      cwd: worktreePath,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 300_000,
    });
  }

  if (result.error) {
    return { ok: false, error: result.error.message };
  }
  if (result.status !== 0) {
    const tail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().slice(-800);
    return { ok: false, error: `npm ci 실패(exit=${result.status ?? 1}): ${tail}` };
  }
  return { ok: true };
}

export function parseWorktreePorcelain(output: string): {
  worktrees: WorktreeInfo[];
  hasBareMain: boolean;
} {
  const blocks = output
    .replace(/\r\n/g, '\n')
    .split(/\n\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  const worktrees: WorktreeInfo[] = [];
  let hasBareMain = false;

  for (const [idx, block] of blocks.entries()) {
    const lines = block.split('\n');
    let wtPath = '';
    let head = '';
    let branch: string | null = null;
    let isBare = false;
    let isLocked = false;
    let isPrunable = false;

    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        wtPath = line.slice('worktree '.length).trim();
      } else if (line.startsWith('HEAD ')) {
        head = line.slice('HEAD '.length).trim();
      } else if (line.startsWith('branch ')) {
        branch = line.slice('branch '.length).trim();
      } else if (line === 'bare') {
        isBare = true;
      } else if (line === 'locked' || line.startsWith('locked ')) {
        isLocked = true;
      } else if (line === 'prunable' || line.startsWith('prunable ')) {
        isPrunable = true;
      }
    }

    if (idx === 0 && isBare) {
      hasBareMain = true;
    }

    if (wtPath && !isBare) {
      worktrees.push({
        path: isPrunable ? path.resolve(wtPath) : resolveCanonicalPath(wtPath),
        head,
        branch,
        isMain: worktrees.length === 0 && !hasBareMain,
        isLocked,
        isPrunable,
      });
    }
  }

  return { worktrees, hasBareMain };
}

export function listWorktrees(cwd: string): ListWorktreesResult {
  try {
    const isBareOut = runGit(cwd, ['rev-parse', '--is-bare-repository']).trim();
    if (isBareOut === 'true') {
      return {
        passed: false,
        worktrees: [],
        error: 'Bare 저장소에서는 worktree_manager를 실행할 수 없습니다 (Fail-Closed).',
      };
    }

    const porcelain = runGit(cwd, ['worktree', 'list', '--porcelain']);
    const { worktrees, hasBareMain } = parseWorktreePorcelain(porcelain);
    if (hasBareMain || worktrees.length === 0) {
      return {
        passed: false,
        worktrees: [],
        error: '유효한 non-bare 메인 저장소 Worktree를 찾을 수 없습니다.',
      };
    }

    const mainRepoRoot = worktrees[0].path;
    return {
      passed: true,
      mainRepoRoot,
      worktrees,
    };
  } catch (err: unknown) {
    return {
      passed: false,
      worktrees: [],
      error: `Git Worktree 목록을 읽을 수 없습니다: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function issueBranchRegex(issueNumber: number): RegExp {
  return new RegExp(`^refs/heads/feat/issue-${issueNumber}-[a-z0-9-]+$`);
}

function worktreeDirBasename(mainRepoRoot: string, issueNumber: number): string {
  return `${path.basename(mainRepoRoot)}-wt-issue-${issueNumber}`;
}

export function createWorktree(cwd: string, options: CreateWorktreeOptions): CreateWorktreeResult {
  if (!Number.isInteger(options.issueNumber) || options.issueNumber < 1) {
    return { passed: false, error: `유효하지 않은 이슈 번호입니다: ${options.issueNumber}` };
  }
  if (!SLUG_PATTERN.test(options.slug)) {
    return {
      passed: false,
      error: `slug는 소문자/숫자/하이픈 2~41자(kebab-case)여야 합니다: "${options.slug}"`,
    };
  }

  const baseRef = (options.baseRef ?? 'main').trim();
  if (baseRef.length === 0 || baseRef.startsWith('-')) {
    return { passed: false, error: `유효하지 않은 --base ref입니다: "${baseRef}"` };
  }

  const listed = listWorktrees(cwd);
  if (!listed.passed || !listed.mainRepoRoot) {
    return { passed: false, error: listed.error ?? '메인 저장소 루트를 해석할 수 없습니다.' };
  }
  const mainRepoRoot = listed.mainRepoRoot;

  // Verify baseRef resolves cleanly
  try {
    runGit(mainRepoRoot, ['rev-parse', '--verify', `${baseRef}^{commit}`]);
  } catch {
    return { passed: false, error: `존재하지 않는 기준 ref(--base)입니다: ${baseRef}` };
  }

  const branchName = `feat/issue-${options.issueNumber}-${options.slug}`;
  const targetDirName = worktreeDirBasename(mainRepoRoot, options.issueNumber);
  const worktreePath = path.join(path.dirname(mainRepoRoot), targetDirName);

  // Check existing worktree path or directory collision
  if (fsSync.existsSync(worktreePath)) {
    return {
      passed: false,
      error: `대상 Worktree 디렉터리가 이미 존재합니다: ${worktreePath}`,
    };
  }
  if (listed.worktrees.some((wt) => path.basename(wt.path) === targetDirName)) {
    return {
      passed: false,
      error: `이슈 #${options.issueNumber}에 대한 Worktree가 이미 등록되어 있습니다 (${targetDirName}).`,
    };
  }

  // Check any existing local branch for the same issue number (issue-1 vs issue-10 boundary safe)
  const existingRefsOut = runGit(mainRepoRoot, ['for-each-ref', '--format=%(refname)', 'refs/heads']);
  const issuePattern = issueBranchRegex(options.issueNumber);
  const matchingBranch = existingRefsOut
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((ref) => issuePattern.test(ref) || ref === `refs/heads/${branchName}`);
  if (matchingBranch) {
    return {
      passed: false,
      error: `이슈 #${options.issueNumber} 관련 로컬 브랜치가 이미 존재합니다: ${matchingBranch}`,
    };
  }

  // Create worktree
  try {
    runGit(mainRepoRoot, ['worktree', 'add', '-b', branchName, worktreePath, baseRef]);
  } catch (err: unknown) {
    try {
      runGit(mainRepoRoot, ['worktree', 'prune']);
    } catch {
      // best effort cleanup
    }
    if (fsSync.existsSync(worktreePath)) {
      fsSync.rmSync(worktreePath, { recursive: true, force: true });
    }
    return {
      passed: false,
      error: `git worktree add 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Bootstrap dependencies unless --skip-install
  let installedDeps = false;
  const hasLockFile = fsSync.existsSync(path.join(worktreePath, 'package-lock.json'));
  if (!options.skipInstall && hasLockFile) {
    const installRes = runNpmCiPreferOffline(worktreePath);
    if (!installRes.ok) {
      // Atomic rollback: remove worktree, prune, and delete the newly created branch
      try {
        runGit(mainRepoRoot, ['worktree', 'remove', '--force', worktreePath]);
      } catch {
        if (fsSync.existsSync(worktreePath)) {
          fsSync.rmSync(worktreePath, { recursive: true, force: true });
        }
      }
      try {
        runGit(mainRepoRoot, ['worktree', 'prune']);
      } catch {
        // best effort
      }
      try {
        runGit(mainRepoRoot, ['branch', '-D', branchName]);
      } catch {
        // best effort
      }
      return {
        passed: false,
        error: `의존성 설치 실패로 Worktree 및 브랜치(${branchName})를 원상 복구했습니다: ${installRes.error}`,
      };
    }
    installedDeps = true;
  }

  return {
    passed: true,
    branchName,
    worktreePath: resolveCanonicalPath(worktreePath),
    installedDeps,
  };
}

export function cleanWorktree(cwd: string, options: CleanWorktreeOptions): CleanWorktreeResult {
  if (!Number.isInteger(options.issueNumber) || options.issueNumber < 1) {
    return { passed: false, error: `유효하지 않은 이슈 번호입니다: ${options.issueNumber}` };
  }

  const listed = listWorktrees(cwd);
  if (!listed.passed || !listed.mainRepoRoot) {
    return { passed: false, error: listed.error ?? '메인 저장소 루트를 해석할 수 없습니다.' };
  }
  const mainRepoRoot = listed.mainRepoRoot;
  const expectedDirName = worktreeDirBasename(mainRepoRoot, options.issueNumber);

  const target = listed.worktrees.find((wt) => path.basename(wt.path) === expectedDirName);
  if (!target) {
    return {
      passed: false,
      error: `이슈 #${options.issueNumber}에 해당하는 Worktree(${expectedDirName})를 찾을 수 없습니다.`,
    };
  }
  if (target.isMain) {
    return {
      passed: false,
      error: '메인 저장소 Worktree는 삭제할 수 없습니다 (Fail-Closed).',
    };
  }

  // Preflight 1 & 2 (skip CWD / git status only when prunable directory is already gone)
  if (!target.isPrunable) {
    const canonicalCwd = resolveCanonicalPath(cwd);
    const canonicalTarget = resolveCanonicalPath(target.path);
    if (isSameOrInside(canonicalCwd, canonicalTarget)) {
      return {
        passed: false,
        error:
          '현재 작업 디렉터리(CWD)가 삭제 대상 Worktree 내부입니다. 메인 저장소 루트로 이동한 뒤 다시 실행하세요.',
      };
    }

    if (!options.force) {
      try {
        const statusOut = runGit(canonicalTarget, ['status', '--porcelain']).trim();
        if (statusOut.length > 0) {
          return {
            passed: false,
            error: `대상 Worktree에 미커밋 변경사항이 있습니다. 커밋하거나 --force 옵션을 명시하세요 (${canonicalTarget}).`,
          };
        }
      } catch (err: unknown) {
        return {
          passed: false,
          error: `대상 Worktree 상태 확인 실패: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  }

  // Preflight 3: validate branch deletion BEFORE removing worktree (atomic check)
  let branchShortToDelete: string | undefined;
  if (options.deleteBranch) {
    const pattern = issueBranchRegex(options.issueNumber);
    if (!target.branch || !pattern.test(target.branch)) {
      return {
        passed: false,
        error: `대상 Worktree 브랜치(${target.branch ?? 'detached HEAD'})가 이슈 #${options.issueNumber} 규약과 일치하지 않아 --delete-branch를 차단했습니다.`,
      };
    }
    branchShortToDelete = target.branch.replace(/^refs\/heads\//, '');

    if (!options.force) {
      const mergeCheck = spawnSync(
        'git',
        ['merge-base', '--is-ancestor', branchShortToDelete, 'HEAD'],
        { cwd: mainRepoRoot, encoding: 'utf8' },
      );
      if (mergeCheck.status !== 0) {
        return {
          passed: false,
          error: `브랜치(${branchShortToDelete})가 현재 main HEAD에 머지되지 않았습니다. 로컬 main을 git pull하거나, Squash/Rebase 머지 확인 후 --force로 삭제하세요.`,
        };
      }
    }
  }

  // Execute removal strictly from mainRepoRoot
  try {
    if (target.isPrunable) {
      runGit(mainRepoRoot, ['worktree', 'prune']);
    } else {
      const removeArgs = ['worktree', 'remove'];
      if (options.force) removeArgs.push('--force');
      removeArgs.push(target.path);
      runGit(mainRepoRoot, removeArgs);
    }
  } catch (err: unknown) {
    return {
      passed: false,
      error: `Worktree 제거 실패 (수동 복구: git worktree prune / remove): ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  if (branchShortToDelete) {
    try {
      runGit(mainRepoRoot, ['branch', options.force ? '-D' : '-d', branchShortToDelete]);
    } catch (err: unknown) {
      return {
        passed: false,
        removedPath: target.path,
        error: `Worktree는 제거되었으나 브랜치(${branchShortToDelete}) 삭제에 실패했습니다: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    }
  }

  return {
    passed: true,
    removedPath: target.path,
    deletedBranch: branchShortToDelete,
  };
}

export type ParsedWorktreeCommand =
  | { kind: 'list' }
  | { kind: 'create'; options: CreateWorktreeOptions }
  | { kind: 'clean'; options: CleanWorktreeOptions };

export function parseWorktreeCliArgs(
  argv: string[],
): { ok: true; command: ParsedWorktreeCommand } | { ok: false; error: string } {
  const [sub, ...rest] = argv;
  if (!sub) {
    return { ok: false, error: '서브커맨드(create | list | clean)가 필요합니다.' };
  }

  if (sub === 'list') {
    if (rest.length > 0) {
      return {
        ok: false,
        error: `worktree:list는 추가 플래그를 허용하지 않습니다: ${rest.join(' ')}`,
      };
    }
    return { ok: true, command: { kind: 'list' } };
  }

  if (sub === 'create') {
    let issueRaw: string | undefined;
    let slug: string | undefined;
    let baseRef: string | undefined;
    let skipInstall = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (arg === '--issue') {
        issueRaw = rest[i + 1];
        i += 1;
      } else if (arg === '--slug') {
        slug = rest[i + 1];
        i += 1;
      } else if (arg === '--base') {
        baseRef = rest[i + 1];
        i += 1;
      } else if (arg === '--skip-install') {
        skipInstall = true;
      } else {
        return { ok: false, error: `알 수 없는 플래그 (Fail-Closed): ${arg}` };
      }
    }

    if (!issueRaw || !ISSUE_NUMBER_PATTERN.test(issueRaw)) {
      return { ok: false, error: '--issue는 양의 정수여야 합니다.' };
    }
    if (!slug || !SLUG_PATTERN.test(slug)) {
      return { ok: false, error: '--slug는 소문자/숫자/하이픈 2~41자(kebab-case)여야 합니다.' };
    }
    if (baseRef !== undefined && (baseRef.trim().length === 0 || baseRef.startsWith('-'))) {
      return { ok: false, error: `유효하지 않은 --base 값입니다: ${baseRef}` };
    }

    return {
      ok: true,
      command: {
        kind: 'create',
        options: {
          issueNumber: Number(issueRaw),
          slug,
          baseRef,
          skipInstall,
        },
      },
    };
  }

  if (sub === 'clean') {
    let issueRaw: string | undefined;
    let deleteBranch = false;
    let force = false;

    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (arg === '--issue') {
        issueRaw = rest[i + 1];
        i += 1;
      } else if (arg === '--delete-branch') {
        deleteBranch = true;
      } else if (arg === '--force') {
        force = true;
      } else {
        return { ok: false, error: `알 수 없는 플래그 (Fail-Closed): ${arg}` };
      }
    }

    if (!issueRaw || !ISSUE_NUMBER_PATTERN.test(issueRaw)) {
      return { ok: false, error: '--issue는 양의 정수여야 합니다.' };
    }

    return {
      ok: true,
      command: {
        kind: 'clean',
        options: {
          issueNumber: Number(issueRaw),
          deleteBranch,
          force,
        },
      },
    };
  }

  return { ok: false, error: `지원하지 않는 서브커맨드입니다: ${sub}` };
}

function main(): void {
  const parsed = parseWorktreeCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[WORKTREE] CLI 오류: ${parsed.error}`);
    process.exitCode = 1;
    return;
  }

  const cwd = process.cwd();
  const cmd = parsed.command;

  if (cmd.kind === 'list') {
    const res = listWorktrees(cwd);
    if (!res.passed) {
      console.error(`[WORKTREE] FAIL: ${res.error}`);
      process.exitCode = 1;
      return;
    }
    console.log(`=== Active Git Worktrees (main=${res.mainRepoRoot}) ===`);
    for (const wt of res.worktrees) {
      const tags = [
        wt.isMain ? 'main' : 'linked',
        wt.isLocked ? 'locked' : '',
        wt.isPrunable ? 'prunable' : '',
      ]
        .filter(Boolean)
        .join(',');
      console.log(`  - ${wt.path} [${wt.branch ?? 'detached'}] (${tags})`);
    }
    return;
  }

  if (cmd.kind === 'create') {
    const res = createWorktree(cwd, cmd.options);
    if (!res.passed) {
      console.error(`[WORKTREE] FAIL: ${res.error}`);
      process.exitCode = 1;
      return;
    }
    console.log('PASS: 격리 Worktree 생성 완료');
    console.log(`  Branch:   ${res.branchName}`);
    console.log(`  Path:     ${res.worktreePath}`);
    console.log(`  Deps:     ${res.installedDeps ? 'npm ci 완료' : '건너뜀'}`);
    console.log(`  Next:     cd "${res.worktreePath}"`);
    return;
  }

  const res = cleanWorktree(cwd, cmd.options);
  if (!res.passed) {
    console.error(`[WORKTREE] FAIL: ${res.error}`);
    process.exitCode = 1;
    return;
  }
  console.log('PASS: Worktree 정리 완료');
  console.log(`  Removed:  ${res.removedPath}`);
  if (res.deletedBranch) {
    console.log(`  Branch:   ${res.deletedBranch} 삭제됨`);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
