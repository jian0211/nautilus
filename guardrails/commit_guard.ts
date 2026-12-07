import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const HooksConfigSchema = z.object({
  version: z.literal(1),
  blockedCommandPatterns: z.array(
    z.object({
      id: z.string().min(1),
      pattern: z.string().min(1),
      reason: z.string().min(1),
    }),
  ),
  blockedFilePatterns: z.array(
    z.object({
      id: z.string().min(1),
      pattern: z.string().min(1),
      allowExact: z.array(z.string().min(1)).optional(),
      reason: z.string().min(1),
    }),
  ),
  protectedConfigPaths: z.array(z.string().min(1)).optional(),
});

export type HooksConfig = z.infer<typeof HooksConfigSchema>;

export interface GuardViolation {
  ruleId: 'BLOCKED_COMMAND' | 'BLOCKED_FILE' | 'BYPASS_DIRECTIVE' | 'SKIPPED_TEST' | 'AGENTS_MD_TOO_LONG';
  target: string;
  detail: string;
}

export interface GuardResult {
  passed: boolean;
  violations: GuardViolation[];
}

export const MAX_AGENTS_MD_LINES = 100;

const BYPASS_COMMENT_REGEX =
  /@ts-ignore\b|@ts-expect-error\b|@ts-nocheck\b|\bbiome-ignore(?:-all|-start|-end)?\b/;
const SKIP_OR_ONLY_REGEX =
  /\b(?:it|test|describe|suite)\.(?:skip|only|todo)\b|\{\s*(?:skip|only|todo)\s*:|\bt\.skip\s*\(/;

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

export async function loadHooksConfig(repoRoot: string): Promise<HooksConfig> {
  const raw = await fs.readFile(path.join(repoRoot, '.agents', 'hooks.json'), 'utf8');
  return HooksConfigSchema.parse(JSON.parse(raw));
}

export function checkCommand(command: string, config: HooksConfig): GuardResult {
  const trimmed = command.trim();
  if (!trimmed) {
    return {
      passed: false,
      violations: [{ ruleId: 'BLOCKED_COMMAND', target: '<empty>', detail: '빈 명령은 허용되지 않습니다.' }],
    };
  }
  const violations: GuardViolation[] = [];
  for (const rule of config.blockedCommandPatterns) {
    if (new RegExp(rule.pattern, 'i').test(trimmed)) {
      violations.push({
        ruleId: 'BLOCKED_COMMAND',
        target: rule.id,
        detail: rule.reason,
      });
    }
  }
  return { passed: violations.length === 0, violations };
}

export function checkFilePaths(files: string[], config: HooksConfig): GuardResult {
  const violations: GuardViolation[] = [];
  for (const rawPath of files) {
    const rel = normalizePath(rawPath);
    const relLower = rel.toLowerCase();
    for (const rule of config.blockedFilePatterns) {
      const allowed = (rule.allowExact ?? []).some((ex) => normalizePath(ex).toLowerCase() === relLower);
      if (allowed) continue;
      if (new RegExp(rule.pattern, 'i').test(rel)) {
        violations.push({
          ruleId: 'BLOCKED_FILE',
          target: rel,
          detail: `[${rule.id}] ${rule.reason}`,
        });
      }
    }
  }
  return { passed: violations.length === 0, violations };
}

/**
 * Checks TypeScript source for bypass directives (inside comments) and skipped/focused tests (in code).
 */
export function scanTsForBypass(file: string, content: string): GuardViolation[] {
  const violations: GuardViolation[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNo = i + 1;
    let codePart = '';
    let commentPart = '';

    let pos = 0;
    while (pos < line.length) {
      if (inBlockComment) {
        const end = line.indexOf('*/', pos);
        if (end === -1) {
          commentPart += line.slice(pos);
          break;
        }
        commentPart += line.slice(pos, end + 2);
        pos = end + 2;
        inBlockComment = false;
        continue;
      }

      const ch = line[pos];
      const next = line[pos + 1];
      if (ch === '/' && next === '/') {
        commentPart += line.slice(pos);
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        commentPart += '/*';
        pos += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        // Skip string literal to avoid false positives on test fixtures
        pos += 1;
        while (pos < line.length && line[pos] !== ch) {
          if (line[pos] === '\\') pos += 2;
          else pos += 1;
        }
        pos += 1;
        codePart += ' ';
        continue;
      }
      codePart += ch;
      pos += 1;
    }

    if (BYPASS_COMMENT_REGEX.test(commentPart)) {
      violations.push({
        ruleId: 'BYPASS_DIRECTIVE',
        target: `${file}:${lineNo}`,
        detail: '검증 무력화 지시어(@ts-ignore/@ts-expect-error/@ts-nocheck/biome-ignore)는 금지됩니다.',
      });
    }
    if (SKIP_OR_ONLY_REGEX.test(codePart)) {
      violations.push({
        ruleId: 'SKIPPED_TEST',
        target: `${file}:${lineNo}`,
        detail: '테스트 스킵(.skip/.todo) 또는 단독 실행(.only)은 금지됩니다.',
      });
    }
  }

  return violations;
}

export function countLines(content: string): number {
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.length === 0) return 0;
  const trimmed = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  return trimmed.length === 0 ? 0 : trimmed.split('\n').length;
}

export async function runPreCommitGuard(repoRoot: string): Promise<GuardResult> {
  const config = await loadHooksConfig(repoRoot);
  const rawStaged = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  const stagedFiles = rawStaged.split('\0').filter((s) => s.length > 0).map(normalizePath);

  const violations: GuardViolation[] = [...checkFilePaths(stagedFiles, config).violations];

  for (const rel of stagedFiles) {
    if (rel === 'AGENTS.md') {
      const content = await fs.readFile(path.join(repoRoot, rel), 'utf8');
      const lines = countLines(content);
      if (lines > MAX_AGENTS_MD_LINES) {
        violations.push({
          ruleId: 'AGENTS_MD_TOO_LONG',
          target: 'AGENTS.md',
          detail: `AGENTS.md는 ${MAX_AGENTS_MD_LINES}줄 이내여야 합니다 (현재 ${lines}줄).`,
        });
      }
    }
    if (rel.endsWith('.ts') && (rel.startsWith('src/') || rel.startsWith('guardrails/'))) {
      const content = await fs.readFile(path.join(repoRoot, rel), 'utf8');
      violations.push(...scanTsForBypass(rel, content));
    }
  }

  return { passed: violations.length === 0, violations };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const repoRoot = process.cwd();

  if (args[0] === '--check-cmd') {
    const config = await loadHooksConfig(repoRoot);
    const res = checkCommand(args.slice(1).join(' '), config);
    if (!res.passed) {
      for (const v of res.violations) console.error(`[COMMIT-GUARD] ${v.ruleId} (${v.target}): ${v.detail}`);
      process.exitCode = 1;
    }
    return;
  }

  if (args[0] === '--pre-commit') {
    const res = await runPreCommitGuard(repoRoot);
    if (!res.passed) {
      for (const v of res.violations) console.error(`[COMMIT-GUARD] ${v.ruleId} (${v.target}): ${v.detail}`);
      process.exitCode = 1;
      return;
    }
    console.log('[COMMIT-GUARD] PASS: 커밋 보안·규칙 검사를 통과했습니다.');
    return;
  }

  console.error('[COMMIT-GUARD] 사용법: --pre-commit | --check-cmd "<command>"');
  process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err: unknown) => {
    console.error('[COMMIT-GUARD] ERROR:', err);
    process.exitCode = 1;
  });
}
