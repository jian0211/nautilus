import { execFileSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadHooksConfig,
  matchBlockedCommand,
  matchBlockedFile,
  normalizeRepoPath,
} from './hooks_config.js';

export interface GuardViolation {
  id: string;
  target: string;
  reason: string;
}

export interface GuardResult {
  passed: boolean;
  violations: GuardViolation[];
}

export async function checkCommand(rootDir: string, command: string): Promise<GuardResult> {
  if (command.trim().length === 0) {
    return {
      passed: false,
      violations: [
        {
          id: 'EMPTY_COMMAND',
          target: '<empty>',
          reason: '검사할 셸 명령 인자가 비어 있습니다 (Fail-Closed).',
        },
      ],
    };
  }

  const loaded = await loadHooksConfig(rootDir);
  if (!loaded.ok) {
    return {
      passed: false,
      violations: [
        {
          id: 'HOOKS_CONFIG_INVALID',
          target: '.agents/hooks.json',
          reason: loaded.error,
        },
      ],
    };
  }

  const match = matchBlockedCommand(loaded.config, command);
  if (match) {
    return {
      passed: false,
      violations: [{ id: match.id, target: command, reason: match.reason }],
    };
  }

  return { passed: true, violations: [] };
}

export function getStagedFiles(rootDir: string): string[] {
  const output = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'],
    { cwd: rootDir, encoding: 'utf8' },
  );
  return output
    .split('\0')
    .filter((entry) => entry.length > 0)
    .map((entry) => normalizeRepoPath(entry));
}

export async function checkStagedFiles(
  rootDir: string,
  stagedPaths?: string[],
): Promise<GuardResult> {
  const loaded = await loadHooksConfig(rootDir);
  if (!loaded.ok) {
    return {
      passed: false,
      violations: [
        {
          id: 'HOOKS_CONFIG_INVALID',
          target: '.agents/hooks.json',
          reason: loaded.error,
        },
      ],
    };
  }

  let files: string[];
  if (stagedPaths !== undefined) {
    files = stagedPaths.map((item) => normalizeRepoPath(item));
  } else {
    try {
      files = getStagedFiles(rootDir);
    } catch (err: unknown) {
      return {
        passed: false,
        violations: [
          {
            id: 'GIT_STAGED_READ_ERROR',
            target: 'git diff --cached',
            reason: `Git 스테이징 목록을 읽지 못했습니다: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }
  }

  const violations: GuardViolation[] = [];
  for (const filePath of files) {
    const match = matchBlockedFile(loaded.config, filePath);
    if (match) {
      violations.push({
        id: match.id,
        target: filePath,
        reason: match.reason,
      });
    }
  }

  return {
    passed: violations.length === 0,
    violations,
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
  const args = process.argv.slice(2);
  const rootDir = process.cwd();

  let result: GuardResult;
  if (args.length === 1 && args[0] === '--pre-commit') {
    result = await checkStagedFiles(rootDir);
  } else if (args.length === 2 && args[0] === '--check-cmd') {
    result = await checkCommand(rootDir, args[1]);
  } else {
    console.error(
      '[LOCAL_GUARD] 사용법 오류 (Fail-Closed): --pre-commit 또는 --check-cmd "<command>" 만 허용됩니다.',
    );
    process.exitCode = 1;
    return;
  }

  if (!result.passed) {
    console.error(`=== Local Guard BLOCKED (${result.violations.length}건) ===`);
    for (const v of result.violations) {
      console.error(`  - [${v.id}] ${v.target}: ${v.reason}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('PASS: Local Guard 검사를 통과했습니다.');
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] local_guard 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
