import { execFileSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isProtectedConfigPath,
  loadHooksConfig,
  normalizeRepoPath,
} from './hooks_config.js';

export const AGENTS_MD_MAX_LINES = 100;
export const TEST_FILE_PATTERN = /^src\/tests\/[^/]+\.test\.ts$/;
const ZERO_SHA = '0000000000000000000000000000000000000000';

export interface CheatViolation {
  ruleId:
    | 'AS_ANY'
    | 'EXPLICIT_ANY'
    | 'TS_DIRECTIVE_IGNORE'
    | 'BIOME_IGNORE'
    | 'SKIPPED_OR_ONLY_TEST'
    | 'TEST_FILE_DELETED'
    | 'PROTECTED_CONFIG_MODIFIED'
    | 'AGENTS_MD_TOO_LONG'
    | 'HOOKS_CONFIG_INVALID'
    | 'DIFF_BASE_INVALID';
  file: string;
  line?: number;
  detail: string;
}

export interface CheatCheckOptions {
  baseRef?: string;
  requireDiff?: boolean;
  allowProtectedConfigChange?: boolean;
  allowTestDeletion?: boolean;
}

export interface CheatCheckResult {
  passed: boolean;
  violations: CheatViolation[];
  checkedFiles: number;
  agentsMdLines: number;
}

interface CommentSegment {
  text: string;
  startLine: number;
}

interface LexedSource {
  codeOnly: string;
  comments: CommentSegment[];
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'typeof',
  'void',
  'delete',
  'in',
  'of',
  'await',
  'yield',
  'else',
  'do',
]);

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '=',
  '!',
  '?',
  '&',
  '|',
  '^',
  '~',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
]);

function canStartRegex(lastToken: string): boolean {
  if (lastToken === '') return true;
  if (REGEX_PRECEDING_PUNCT.has(lastToken)) return true;
  return REGEX_PRECEDING_KEYWORDS.has(lastToken);
}

function replaceWithSpacesPreservingNewlines(text: string): string {
  return text.replace(/[^\n]/g, ' ');
}

export function lexTypeScriptForCheats(content: string): LexedSource {
  const normalized = content.replace(/\r\n/g, '\n');
  const len = normalized.length;
  const codeChars: string[] = [];
  const comments: CommentSegment[] = [];

  // Tracks nested `${ ... }` interpolation brace depths inside template literals.
  const templateBraceDepthStack: number[] = [];
  let inTemplateText = false;
  let line = 1;
  let lastToken = '';
  let i = 0;

  while (i < len) {
    const ch = normalized[i];
    const next = i + 1 < len ? normalized[i + 1] : '';

    if (inTemplateText) {
      if (ch === '\\' && i + 1 < len) {
        codeChars.push(' ');
        if (next === '\n') {
          codeChars.push('\n');
          line += 1;
        } else {
          codeChars.push(' ');
        }
        i += 2;
        continue;
      }
      if (ch === '`') {
        codeChars.push(' ');
        inTemplateText = false;
        lastToken = 'literal';
        i += 1;
        continue;
      }
      if (ch === '$' && next === '{') {
        codeChars.push(' ', ' ');
        templateBraceDepthStack.push(0);
        inTemplateText = false;
        lastToken = '{';
        i += 2;
        continue;
      }
      if (ch === '\n') {
        codeChars.push('\n');
        line += 1;
      } else {
        codeChars.push(' ');
      }
      i += 1;
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < len && normalized[i] !== '\n') {
        i += 1;
      }
      const commentText = normalized.slice(start, i);
      comments.push({ text: commentText, startLine });
      codeChars.push(replaceWithSpacesPreservingNewlines(commentText));
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < len && !(normalized[i] === '*' && normalized[i + 1] === '/')) {
        if (normalized[i] === '\n') line += 1;
        i += 1;
      }
      if (i < len) {
        i += 2;
      }
      const commentText = normalized.slice(start, i);
      comments.push({ text: commentText, startLine });
      codeChars.push(replaceWithSpacesPreservingNewlines(commentText));
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      codeChars.push(' ');
      i += 1;
      while (i < len) {
        const c = normalized[i];
        if (c === '\\' && i + 1 < len) {
          codeChars.push(' ');
          if (normalized[i + 1] === '\n') {
            codeChars.push('\n');
            line += 1;
          } else {
            codeChars.push(' ');
          }
          i += 2;
          continue;
        }
        if (c === quote) {
          codeChars.push(' ');
          i += 1;
          break;
        }
        if (c === '\n') {
          codeChars.push('\n');
          line += 1;
        } else {
          codeChars.push(' ');
        }
        i += 1;
      }
      lastToken = 'literal';
      continue;
    }

    // Template literal start
    if (ch === '`') {
      codeChars.push(' ');
      inTemplateText = true;
      i += 1;
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex(lastToken)) {
      codeChars.push(' ');
      i += 1;
      let inCharClass = false;
      while (i < len) {
        const c = normalized[i];
        if (c === '\\' && i + 1 < len) {
          codeChars.push(' ');
          if (normalized[i + 1] === '\n') {
            codeChars.push('\n');
            line += 1;
          } else {
            codeChars.push(' ');
          }
          i += 2;
          continue;
        }
        if (c === '[') {
          inCharClass = true;
        } else if (c === ']') {
          inCharClass = false;
        } else if (c === '/' && !inCharClass) {
          codeChars.push(' ');
          i += 1;
          while (i < len && /[a-z]/i.test(normalized[i])) {
            codeChars.push(' ');
            i += 1;
          }
          break;
        }
        if (c === '\n') {
          codeChars.push('\n');
          line += 1;
          i += 1;
          break;
        }
        codeChars.push(' ');
        i += 1;
      }
      lastToken = 'literal';
      continue;
    }

    // Track braces when inside a template interpolation
    if (templateBraceDepthStack.length > 0) {
      if (ch === '{') {
        templateBraceDepthStack[templateBraceDepthStack.length - 1] += 1;
      } else if (ch === '}') {
        const top = templateBraceDepthStack[templateBraceDepthStack.length - 1];
        if (top === 0) {
          templateBraceDepthStack.pop();
          inTemplateText = true;
          codeChars.push(' ');
          i += 1;
          continue;
        }
        templateBraceDepthStack[templateBraceDepthStack.length - 1] -= 1;
      }
    }

    // Identifiers / keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_$]/.test(normalized[i])) {
        codeChars.push(normalized[i]);
        i += 1;
      }
      lastToken = normalized.slice(start, i);
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      while (i < len && /[0-9a-fA-FxXoObB_.]/.test(normalized[i])) {
        codeChars.push(normalized[i]);
        i += 1;
      }
      lastToken = 'number';
      continue;
    }

    codeChars.push(ch);
    if (ch === '\n') {
      line += 1;
    } else if (!/\s/.test(ch)) {
      lastToken = ch;
    }
    i += 1;
  }

  return {
    codeOnly: codeChars.join(''),
    comments,
  };
}

function lineNumberAtIndex(text: string, index: number): number {
  let lineNum = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === '\n') lineNum += 1;
  }
  return lineNum;
}

export function scanTypeScriptCheats(relPath: string, content: string): CheatViolation[] {
  const violations: CheatViolation[] = [];
  const { codeOnly, comments } = lexTypeScriptForCheats(content);

  // 1. Comment-only directive checks
  for (const segment of comments) {
    const commentLines = segment.text.split('\n');
    for (let offset = 0; offset < commentLines.length; offset += 1) {
      const lineText = commentLines[offset];
      const lineNum = segment.startLine + offset;

      const tsDirective = lineText.match(/@ts-(?:ignore|expect-error|nocheck)\b/);
      if (tsDirective) {
        violations.push({
          ruleId: 'TS_DIRECTIVE_IGNORE',
          file: relPath,
          line: lineNum,
          detail: `TypeScript 검사 무력화 주석(${tsDirective[0]}) 사용이 금지됩니다.`,
        });
      }

      const biomeDirective = lineText.match(/\bbiome-ignore(?:-(?:all|start|end))?\b/);
      if (biomeDirective) {
        violations.push({
          ruleId: 'BIOME_IGNORE',
          file: relPath,
          line: lineNum,
          detail: `Biome 린트 무력화 주석(${biomeDirective[0]}) 사용이 금지됩니다.`,
        });
      }
    }
  }

  // 2. Code-only cheat checks
  const codeRules: Array<{ ruleId: CheatViolation['ruleId']; regex: RegExp; label: string }> = [
    {
      ruleId: 'AS_ANY',
      regex: /\bas\s+any\b/g,
      label: '`as any` 타입 우회 사용이 금지됩니다.',
    },
    {
      ruleId: 'EXPLICIT_ANY',
      regex: /(?::\s*any\b|<any>)/g,
      label: '명시적 `any` 타입(`: any` / `<any>`) 사용이 금지됩니다.',
    },
    {
      ruleId: 'SKIPPED_OR_ONLY_TEST',
      regex: /\b(?:it|test|describe|suite)\.(?:skip|only|todo)\b|\{\s*(?:skip|only|todo)\s*:|\bt\.skip\s*\(/g,
      label: '테스트 건너뛰기/단독 실행(skip/only/todo)은 금지됩니다.',
    },
  ];

  for (const rule of codeRules) {
    for (const match of codeOnly.matchAll(rule.regex)) {
      const idx = match.index ?? 0;
      violations.push({
        ruleId: rule.ruleId,
        file: relPath,
        line: lineNumberAtIndex(codeOnly, idx),
        detail: `${rule.label} (매치: ${match[0].replace(/\s+/g, ' ')})`,
      });
    }
  }

  return violations;
}

export function countDocumentLines(content: string): number {
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.length === 0) return 0;
  const withoutSingleTrailingNewline = normalized.endsWith('\n')
    ? normalized.slice(0, -1)
    : normalized;
  if (withoutSingleTrailingNewline.length === 0) return 0;
  return withoutSingleTrailingNewline.split('\n').length;
}

async function listTsFilesRecursively(dirPath: string, rootDir: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const absPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const nested = await listTsFilesRecursively(absPath, rootDir);
      results.push(...nested);
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      results.push(normalizeRepoPath(path.relative(rootDir, absPath)));
    }
  }
  return results;
}

interface GitDiffEntry {
  status: string;
  oldPath: string;
  newPath?: string;
}

export function parseGitNameStatusZ(output: string): GitDiffEntry[] {
  const tokens = output.split('\0');
  const entries: GitDiffEntry[] = [];
  let i = 0;
  while (i < tokens.length) {
    const status = tokens[i];
    if (!status) {
      i += 1;
      continue;
    }
    if (status.startsWith('R') || status.startsWith('C')) {
      const oldPath = tokens[i + 1];
      const newPath = tokens[i + 2];
      if (oldPath && newPath) {
        entries.push({
          status,
          oldPath: normalizeRepoPath(oldPath),
          newPath: normalizeRepoPath(newPath),
        });
      }
      i += 3;
    } else {
      const filePath = tokens[i + 1];
      if (filePath) {
        entries.push({
          status,
          oldPath: normalizeRepoPath(filePath),
        });
      }
      i += 2;
    }
  }
  return entries;
}

export async function checkCheats(
  rootDir: string,
  options: CheatCheckOptions = {},
): Promise<CheatCheckResult> {
  const violations: CheatViolation[] = [];
  let checkedFiles = 0;
  let agentsMdLines = 0;

  // 1. Validate AGENTS.md presence and <= 100 lines
  const agentsMdPath = path.join(rootDir, 'AGENTS.md');
  try {
    const agentsContent = await fs.readFile(agentsMdPath, 'utf8');
    agentsMdLines = countDocumentLines(agentsContent);
    if (agentsMdLines === 0) {
      violations.push({
        ruleId: 'AGENTS_MD_TOO_LONG',
        file: 'AGENTS.md',
        detail: 'AGENTS.md 파일이 비어 있습니다.',
      });
    } else if (agentsMdLines > AGENTS_MD_MAX_LINES) {
      violations.push({
        ruleId: 'AGENTS_MD_TOO_LONG',
        file: 'AGENTS.md',
        detail: `AGENTS.md 줄 수(${agentsMdLines}줄)가 상한(${AGENTS_MD_MAX_LINES}줄)을 초과했습니다.`,
      });
    }
  } catch {
    violations.push({
      ruleId: 'AGENTS_MD_TOO_LONG',
      file: 'AGENTS.md',
      detail: '루트 AGENTS.md 파일이 존재하지 않습니다.',
    });
  }

  // 2. Validate .agents/hooks.json via shared Zod loader
  const loadedHooks = await loadHooksConfig(rootDir);
  if (!loadedHooks.ok) {
    violations.push({
      ruleId: 'HOOKS_CONFIG_INVALID',
      file: '.agents/hooks.json',
      detail: loadedHooks.error,
    });
  }

  // 3. Scan all src/**/*.ts files with lexical scanner
  const srcDir = path.join(rootDir, 'src');
  try {
    const tsFiles = await listTsFilesRecursively(srcDir, rootDir);
    checkedFiles = tsFiles.length;
    for (const relPath of tsFiles) {
      const content = await fs.readFile(path.join(rootDir, relPath), 'utf8');
      violations.push(...scanTypeScriptCheats(relPath, content));
    }
  } catch (err: unknown) {
    violations.push({
      ruleId: 'DIFF_BASE_INVALID',
      file: 'src',
      detail: `src 디렉터리를 스캔할 수 없습니다: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 4. Diff-based checks (when baseRef or requireDiff is enabled)
  const trimmedBaseRef = options.baseRef?.trim() ?? '';
  if (options.requireDiff || trimmedBaseRef.length > 0) {
    if (trimmedBaseRef.length === 0 || trimmedBaseRef === ZERO_SHA) {
      violations.push({
        ruleId: 'DIFF_BASE_INVALID',
        file: '<git-diff>',
        detail: `--require-diff 모드에서 유효하지 않은 CHEAT_BASE_REF(${trimmedBaseRef || '<empty>'})가 전달되었습니다.`,
      });
    } else {
      try {
        const diffOut = execFileSync(
          'git',
          ['diff', '--name-status', '-z', `${trimmedBaseRef}...HEAD`],
          { cwd: rootDir, encoding: 'utf8' },
        );
        const diffEntries = parseGitNameStatusZ(diffOut);

        for (const entry of diffEntries) {
          // Test deletion or relocation outside npm test glob (^src/tests/[^/]+\.test\.ts$)
          if (!options.allowTestDeletion) {
            if (entry.status === 'D' && TEST_FILE_PATTERN.test(entry.oldPath)) {
              violations.push({
                ruleId: 'TEST_FILE_DELETED',
                file: entry.oldPath,
                detail: '승인 라벨(allow-test-deletion) 없이 테스트 파일을 삭제할 수 없습니다.',
              });
            } else if (
              entry.status.startsWith('R') &&
              TEST_FILE_PATTERN.test(entry.oldPath) &&
              (!entry.newPath || !TEST_FILE_PATTERN.test(entry.newPath))
            ) {
              violations.push({
                ruleId: 'TEST_FILE_DELETED',
                file: entry.oldPath,
                detail: `테스트 파일이 npm test 대상 패턴 밖(${entry.newPath ?? '<none>'})으로 이동/변경되었습니다.`,
              });
            }
          }

          // Protected config modification
          if (loadedHooks.ok && !options.allowProtectedConfigChange) {
            const candidatePaths = entry.newPath
              ? [entry.oldPath, entry.newPath]
              : [entry.oldPath];
            const matchedProtected = candidatePaths.find((p) =>
              isProtectedConfigPath(loadedHooks.config, p),
            );
            if (matchedProtected) {
              violations.push({
                ruleId: 'PROTECTED_CONFIG_MODIFIED',
                file: matchedProtected,
                detail:
                  '승인 라벨(allow-config-change) 없이 보호 대상 설정/검증 파일을 변경할 수 없습니다.',
              });
            }
          }
        }
      } catch (err: unknown) {
        violations.push({
          ruleId: 'DIFF_BASE_INVALID',
          file: '<git-diff>',
          detail: `git diff(${trimmedBaseRef}...HEAD) 실행 실패: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedFiles,
    agentsMdLines,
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
  const supportedFlags = new Set(['--require-diff']);
  for (const arg of args) {
    if (!supportedFlags.has(arg)) {
      console.error(`[CHECK_CHEATS] 알 수 없는 플래그 (Fail-Closed): ${arg}`);
      process.exitCode = 1;
      return;
    }
  }

  const requireDiff = args.includes('--require-diff');
  const result = await checkCheats(process.cwd(), {
    baseRef: process.env.CHEAT_BASE_REF,
    requireDiff,
    allowProtectedConfigChange: process.env.ALLOW_PROTECTED_CONFIG_CHANGE === '1',
    allowTestDeletion: process.env.ALLOW_TEST_DELETION === '1',
  });

  console.log('=== Safety-Net Cheat & Policy Check ===');
  console.log(
    `Checked: tsFiles=${result.checkedFiles}, AGENTS.md=${result.agentsMdLines}/${AGENTS_MD_MAX_LINES} lines, requireDiff=${requireDiff}`,
  );

  if (!result.passed) {
    console.error(`\nFAIL (${result.violations.length}건):`);
    for (const v of result.violations) {
      const loc = v.line !== undefined ? `${v.file}:${v.line}` : v.file;
      console.error(`  - [${v.ruleId}] ${loc}: ${v.detail}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('\nPASS: 치트 및 보안 규약 위반이 발견되지 않았습니다.');
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] check_cheats 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
