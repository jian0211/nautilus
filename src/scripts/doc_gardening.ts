import { execFileSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countDocumentLines } from './check_cheats.js';
import { loadHooksConfig, normalizeRepoPath } from './hooks_config.js';
import { validateSafeOutPath } from './proof_of_work.js';

export const RULES_TOKEN_BUDGET = 20_000 as const;
export const RULES_WARN_RATIO = 0.7 as const;
export const AGENTS_MD_WARN_LINES = 85 as const;
export const STALE_SPEC_WARN_DAYS = 14 as const;

const EXTERNAL_SCHEME_REGEX = /^(?:https?:|mailto:|file:|conversation:|tel:|data:)/i;
const SHELL_FENCE_LANGS = new Set(['', 'bash', 'sh', 'shell', 'zsh', 'console']);

export type GardenSeverity = 'error' | 'warning';

export interface GardenFinding {
  severity: GardenSeverity;
  ruleId:
    | 'BROKEN_LOCAL_LINK'
    | 'ARCHIVE_BACKREF'
    | 'UNINDEXED_DOC'
    | 'SYMLINK_ESCAPE'
    | 'MISSING_NPM_SCRIPT'
    | 'MISSING_PROTECTED_PATH'
    | 'RULES_BUDGET_HIGH'
    | 'AGENTS_MD_NEAR_LIMIT'
    | 'STALE_UNAPPROVED_SPEC';
  file: string;
  line?: number;
  detail: string;
}

export interface DocGardeningReport {
  passed: boolean;
  checkedDocs: number;
  checkedLinks: number;
  checkedScripts: number;
  rulesEstimatedTokens: number;
  rulesBudgetRatio: number;
  agentsMdLines: number;
  errorCount: number;
  warningCount: number;
  findings: GardenFinding[];
  markdown: string;
}

export interface DocGardenCliOptions {
  strict: boolean;
  json: boolean;
  outPath?: string;
}

export interface DocGardenRunResult {
  ok: boolean;
  exitCode: number;
  report?: DocGardeningReport;
  writtenPath?: string;
  error?: string;
}

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function resolveWithExistingAncestor(targetPath: string): string {
  const absolute = path.resolve(targetPath);
  const missingSegments: string[] = [];
  let current = absolute;

  while (true) {
    try {
      const st = fsSync.lstatSync(current);
      if (st.isSymbolicLink()) {
        // Resolve symlink target (even if dangling!) so outside escape is detected accurately
        const linkTarget = fsSync.readlinkSync(current);
        const resolvedTarget = path.resolve(path.dirname(current), linkTarget);
        const targetCanonical = resolveWithExistingAncestor(resolvedTarget);
        return missingSegments.length > 0
          ? path.join(targetCanonical, ...missingSegments)
          : targetCanonical;
      }
      const realAncestor = resolveCanonicalPath(current);
      return missingSegments.length > 0
        ? path.join(realAncestor, ...missingSegments)
        : realAncestor;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return missingSegments.length > 0 ? path.join(current, ...missingSegments) : current;
      }
      missingSegments.unshift(path.basename(current));
      current = parent;
    }
  }
}

function isInsideDir(candidateAbs: string, rootAbs: string): boolean {
  const rel = path.relative(rootAbs, candidateAbs);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function stripInlineCodeSpans(line: string): string {
  return line.replace(/`+[^`]*`+/g, '');
}

export interface ExtractedLink {
  target: string;
  line: number;
}

export function extractLocalMarkdownLinks(content: string): ExtractedLink[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const links: ExtractedLink[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (activeFenceChar === null) {
      const openMatch = line.match(/^\s{0,3}(`{3,})[^`]*$/) ?? line.match(/^\s{0,3}(~{3,})/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0] as '`' | '~';
        activeFenceLen = openMatch[1].length;
        continue;
      }

      const withoutInline = stripInlineCodeSpans(line);
      // Match markdown links [label](target) while skipping images ![alt](...) if desired? Images are also local files, checking them is valid too!
      const linkRegex = /\[[^\]]*\]\(([^)]+)\)/g;
      for (const match of withoutInline.matchAll(linkRegex)) {
        const rawTarget = (match[1] ?? '').trim();
        if (!rawTarget) continue;
        // Strip optional title after whitespace: (path "title")
        const targetToken = rawTarget.split(/\s+/)[0]?.replace(/^<|>$/g, '') ?? '';
        if (!targetToken) continue;
        if (targetToken.startsWith('#')) continue;
        if (EXTERNAL_SCHEME_REGEX.test(targetToken)) continue;
        if (rawTarget.startsWith('<') && rawTarget.endsWith('>') && !targetToken.includes('/')) {
          continue;
        }
        if (targetToken.includes('<') || targetToken.includes('>')) continue;

        links.push({ target: targetToken, line: idx + 1 });
      }
    } else {
      const closeRegex = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }

  return links;
}

export interface ExtractedNpmScript {
  scriptName: string;
  line: number;
}

export function extractNpmRunScripts(content: string): ExtractedNpmScript[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const results: ExtractedNpmScript[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;
  let activeFenceIsShell = false;

  const scanSegment = (segment: string, lineNumber: number): void => {
    const regex =
      /\bnpm\s+run\s+(?:(?:--silent|-s|--if-present)\s+)*([a-zA-Z0-9][a-zA-Z0-9:_-]*|<[^>]+>)/g;
    for (const match of segment.matchAll(regex)) {
      const name = (match[1] ?? '').trim();
      if (!name || name.startsWith('<') || name.endsWith('>')) continue;
      results.push({ scriptName: name, line: lineNumber });
    }
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (activeFenceChar === null) {
      const openMatch =
        line.match(/^\s{0,3}(`{3,})([^`]*)$/) ?? line.match(/^\s{0,3}(~{3,})(.*)$/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0] as '`' | '~';
        activeFenceLen = openMatch[1].length;
        const lang = (openMatch[2] ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
        activeFenceIsShell = SHELL_FENCE_LANGS.has(lang);
        continue;
      }

      // Outside fences: inspect inline code spans `...`
      for (const inlineMatch of line.matchAll(/`([^`]+)`/g)) {
        scanSegment(inlineMatch[1] ?? '', idx + 1);
      }
    } else {
      const closeRegex = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        activeFenceChar = null;
        activeFenceLen = 0;
        activeFenceIsShell = false;
        continue;
      }
      if (activeFenceIsShell) {
        // Ignore pure shell comments
        if (!line.trim().startsWith('#')) {
          scanSegment(line, idx + 1);
        }
      }
    }
  }

  return results;
}

async function collectMarkdownFilesInDir(
  rootReal: string,
  dirAbs: string,
  recursive: boolean,
  findings: GardenFinding[],
  excludeDirNames?: ReadonlySet<string>,
): Promise<string[]> {
  const results: string[] = [];
  let dirStat: fsSync.Stats;
  try {
    dirStat = fsSync.lstatSync(dirAbs);
  } catch {
    return results;
  }

  if (dirStat.isSymbolicLink()) {
    const rel = normalizeRepoPath(path.relative(rootReal, dirAbs));
    findings.push({
      severity: 'error',
      ruleId: 'SYMLINK_ESCAPE',
      file: rel,
      detail: `스캔 대상 디렉터리가 심볼릭 링크입니다: ${rel}`,
    });
    return results;
  }

  if (!dirStat.isDirectory()) return results;

  const entries = await fs.readdir(dirAbs, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dirAbs, entry.name);
    const rel = normalizeRepoPath(path.relative(rootReal, full));
    if (entry.isSymbolicLink()) {
      const resolved = resolveWithExistingAncestor(full);
      if (!isInsideDir(resolved, rootReal) || entry.name.endsWith('.md')) {
        findings.push({
          severity: 'error',
          ruleId: 'SYMLINK_ESCAPE',
          file: rel,
          detail: `문서 스캔 영역에 심볼릭 링크가 감지되었습니다: ${rel}`,
        });
      }
      continue;
    }

    if (entry.isDirectory()) {
      if (recursive && !excludeDirNames?.has(entry.name)) {
        const nested = await collectMarkdownFilesInDir(
          rootReal,
          full,
          true,
          findings,
          excludeDirNames,
        );
        results.push(...nested);
      }
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }

  return results;
}

function getFileLastCommitUnixSec(cwd: string, relPath: string): number | null {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%ct', '--', relPath], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!out) return null;
    const sec = Number.parseInt(out, 10);
    return Number.isFinite(sec) ? sec : null;
  } catch {
    return null;
  }
}

function extractFirstSpecStatus(content: string): string | null {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (const line of lines) {
    if (activeFenceChar === null) {
      const openMatch = line.match(/^\s{0,3}(`{3,})[^`]*$/) ?? line.match(/^\s{0,3}(~{3,})/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0] as '`' | '~';
        activeFenceLen = openMatch[1].length;
        continue;
      }
      const match = line.match(/^-\s+\*\*상태\*\*:\s+`([^`]+)`/);
      if (match?.[1]) return match[1];
    } else {
      const closeRegex = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }
  return null;
}

function renderDocGardenMarkdown(report: Omit<DocGardeningReport, 'markdown'>): string {
  const lines: string[] = [
    '## 주간 문서 정원사 & 규칙 가지치기 리포트 (`doc:garden`)',
    '',
    `- **상태**: ${report.passed ? 'PASS' : 'FAIL'} (errors: ${report.errorCount}, warnings: ${report.warningCount})`,
    `- **점검 범위**: 활성 문서 ${report.checkedDocs}개, 로컬 링크 ${report.checkedLinks}건, 실행 가이드 npm 스크립트 ${report.checkedScripts}건`,
    `- **규칙 예산**: \`${report.rulesEstimatedTokens} / ${RULES_TOKEN_BUDGET}\` 추정 토큰 (${Math.round(
      report.rulesBudgetRatio * 100,
    )}%) · \`AGENTS.md\`: ${report.agentsMdLines}/100줄`,
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('- 발견된 문서 불일치·링크 깨짐·규칙 가지치기 경고가 없습니다.');
  } else {
    lines.push('| Severity | Rule | File | Detail |');
    lines.push('|---|---|---|---|');
    for (const f of report.findings) {
      const fileLoc = f.line ? `${f.file}:${f.line}` : f.file;
      lines.push(
        `| \`${f.severity}\` | \`${f.ruleId}\` | \`${fileLoc}\` | ${f.detail.replace(/\|/g, '\\|')} |`,
      );
    }
  }

  return lines.join('\n');
}

export async function runDocGardening(
  cwd: string,
  options: DocGardenCliOptions = { strict: false, json: false },
  deps: { nowMs?: number } = {},
): Promise<DocGardenRunResult> {
  let safeOutPath: string | undefined;
  if (options.outPath !== undefined) {
    const outCheck = validateSafeOutPath(cwd, options.outPath);
    if (!outCheck.ok) {
      return { ok: false, exitCode: 1, error: outCheck.error };
    }
    safeOutPath = outCheck.resolvedPath;
  }

  const rootReal = resolveCanonicalPath(cwd);
  const findings: GardenFinding[] = [];

  // 1. Load package.json scripts
  let pkgScripts: Record<string, unknown> = {};
  try {
    const pkgText = await fs.readFile(path.join(rootReal, 'package.json'), 'utf8');
    const pkgJson = JSON.parse(pkgText) as { scripts?: unknown };
    if (pkgJson && typeof pkgJson === 'object' && pkgJson.scripts && typeof pkgJson.scripts === 'object') {
      pkgScripts = pkgJson.scripts as Record<string, unknown>;
    }
  } catch (err: unknown) {
    return {
      ok: false,
      exitCode: 1,
      error: `package.json 읽기 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // 2. Load hooks.json and verify protectedConfigPaths exist
  const hooksLoaded = await loadHooksConfig(rootReal);
  if (!hooksLoaded.ok) {
    return {
      ok: false,
      exitCode: 1,
      error: `hooks.json 로드 실패 (Fail-Closed): ${hooksLoaded.error}`,
    };
  }

  for (const protectedEntry of hooksLoaded.config.protectedConfigPaths) {
    const cleanRel = protectedEntry.replace(/\/+$/, '');
    const targetAbs = path.join(rootReal, cleanRel);
    try {
      const st = fsSync.lstatSync(targetAbs);
      if (protectedEntry.endsWith('/') && !st.isDirectory()) {
        findings.push({
          severity: 'error',
          ruleId: 'MISSING_PROTECTED_PATH',
          file: '.agents/hooks.json',
          detail: `보호 디렉터리 경로가 디렉터리가 아닙니다: \`${protectedEntry}\``,
        });
      }
    } catch {
      findings.push({
        severity: 'error',
        ruleId: 'MISSING_PROTECTED_PATH',
        file: '.agents/hooks.json',
        detail: `보호 경로가 저장소에 존재하지 않습니다: \`${protectedEntry}\``,
      });
    }
  }

  // 3. Collect active docs (excluding archive/ & .gitignore paths)
  const activeDocsAbs: string[] = [];
  const topLevelDocs = ['AGENTS.md', 'README.md', 'README.ko.md', 'docs/README.md'];
  for (const rel of topLevelDocs) {
    const full = path.join(rootReal, rel);
    try {
      const st = fsSync.lstatSync(full);
      if (st.isSymbolicLink()) {
        findings.push({
          severity: 'error',
          ruleId: 'SYMLINK_ESCAPE',
          file: rel,
          detail: `활성 문서가 심볼릭 링크입니다: ${rel}`,
        });
      } else if (st.isFile()) {
        activeDocsAbs.push(full);
      }
    } catch {
      // optional if missing in temp test repo
    }
  }

  const dirsToScan: Array<{
    dir: string;
    recursive: boolean;
    excludeDirNames?: ReadonlySet<string>;
  }> = [
    { dir: path.join(rootReal, 'docs', 'specs'), recursive: false },
    { dir: path.join(rootReal, 'docs', 'adr'), recursive: false },
    {
      dir: path.join(rootReal, 'docs', 'product'),
      recursive: true,
      excludeDirNames: new Set(['archive']),
    },
    { dir: path.join(rootReal, '.agents', 'rules'), recursive: false },
    { dir: path.join(rootReal, '.github'), recursive: true },
  ];

  for (const item of dirsToScan) {
    const files = await collectMarkdownFilesInDir(
      rootReal,
      item.dir,
      item.recursive,
      findings,
      item.excludeDirNames,
    );
    activeDocsAbs.push(...files);
  }

  // Collect .agents/skills/*/SKILL.md cleanly
  const skillsRoot = path.join(rootReal, '.agents', 'skills');
  try {
    const skillsStat = fsSync.lstatSync(skillsRoot);
    if (skillsStat.isSymbolicLink()) {
      findings.push({
        severity: 'error',
        ruleId: 'SYMLINK_ESCAPE',
        file: '.agents/skills',
        detail: '.agents/skills 디렉터리가 심볼릭 링크입니다.',
      });
    } else if (skillsStat.isDirectory()) {
      const skillDirs = await fs.readdir(skillsRoot, { withFileTypes: true });
      for (const sd of skillDirs.sort((a, b) => a.name.localeCompare(b.name))) {
        const sdPath = path.join(skillsRoot, sd.name);
        if (sd.isSymbolicLink()) {
          findings.push({
            severity: 'error',
            ruleId: 'SYMLINK_ESCAPE',
            file: `.agents/skills/${sd.name}`,
            detail: `스킬 디렉터리가 심볼릭 링크입니다: .agents/skills/${sd.name}`,
          });
          continue;
        }
        if (sd.isDirectory()) {
          const skillMd = path.join(sdPath, 'SKILL.md');
          try {
            const smStat = fsSync.lstatSync(skillMd);
            if (smStat.isSymbolicLink()) {
              findings.push({
                severity: 'error',
                ruleId: 'SYMLINK_ESCAPE',
                file: `.agents/skills/${sd.name}/SKILL.md`,
                detail: `SKILL.md가 심볼릭 링크입니다: .agents/skills/${sd.name}/SKILL.md`,
              });
            } else if (smStat.isFile()) {
              activeDocsAbs.push(skillMd);
            }
          } catch {
            // missing SKILL.md is audited by meta:eval
          }
        }
      }
    }
  } catch {
    // skills root optional in minimal temp repo
  }

  // 4. Inspect each active doc
  let checkedLinks = 0;
  let checkedScripts = 0;
  let rulesEstimatedTokens = 0;
  let agentsMdLines = 0;
  let hasDocsReadme = false;
  const docsReadmeLinkedRel = new Set<string>();
  const indexableDocsRel: string[] = [];
  const nowMs = deps.nowMs ?? Date.now();

  for (const absDoc of activeDocsAbs) {
    const relDoc = normalizeRepoPath(path.relative(rootReal, absDoc));
    const docReal = resolveCanonicalPath(absDoc);
    if (!isInsideDir(docReal, rootReal)) {
      findings.push({
        severity: 'error',
        ruleId: 'SYMLINK_ESCAPE',
        file: relDoc,
        detail: `문서 경로가 저장소 외부를 가리킵니다: ${relDoc}`,
      });
      continue;
    }

    if (relDoc === 'docs/README.md') {
      hasDocsReadme = true;
    } else if (
      (relDoc.startsWith('docs/specs/') || relDoc.startsWith('docs/adr/')) &&
      !relDoc.endsWith('_template.md')
    ) {
      indexableDocsRel.push(relDoc);
    } else if (relDoc.startsWith('docs/product/')) {
      indexableDocsRel.push(relDoc);
    }

    const content = await fs.readFile(absDoc, 'utf8');

    // AGENTS.md line count warning
    if (relDoc === 'AGENTS.md') {
      agentsMdLines = countDocumentLines(content);
      if (agentsMdLines >= AGENTS_MD_WARN_LINES) {
        findings.push({
          severity: 'warning',
          ruleId: 'AGENTS_MD_NEAR_LIMIT',
          file: 'AGENTS.md',
          detail: `AGENTS.md가 ${agentsMdLines}/100줄에 도달했습니다(경고 기준 >= ${AGENTS_MD_WARN_LINES}줄). 가지치기를 검토하세요.`,
        });
      }
    }

    // Rules token budget accumulation
    if (relDoc.startsWith('.agents/rules/')) {
      rulesEstimatedTokens += Math.ceil(Buffer.byteLength(content, 'utf8') / 2);
    }

    // Stale unapproved spec check (docs/specs/*.md except _template.md)
    if (relDoc.startsWith('docs/specs/') && !relDoc.endsWith('_template.md')) {
      const status = extractFirstSpecStatus(content);
      if (status === 'Draft' || status === 'Audited') {
        const lastSec = getFileLastCommitUnixSec(rootReal, relDoc);
        if (lastSec !== null) {
          const ageDays = (nowMs - lastSec * 1000) / 86_400_000;
          if (ageDays >= STALE_SPEC_WARN_DAYS) {
            findings.push({
              severity: 'warning',
              ruleId: 'STALE_UNAPPROVED_SPEC',
              file: relDoc,
              detail: `${status} 상태 설계서가 ${Math.floor(
                ageDays,
              )}일째 방치되었습니다(기준 >= ${STALE_SPEC_WARN_DAYS}일). 승인 완료 또는 폐기를 검토하세요.`,
            });
          }
        }
      }
    }

    // Check local markdown links
    const links = extractLocalMarkdownLinks(content);
    for (const link of links) {
      checkedLinks += 1;
      const cleanPath = link.target.split('#')[0]?.split('?')[0] ?? '';
      if (!cleanPath) continue;

      const resolvedTarget = path.resolve(path.dirname(absDoc), cleanPath);
      const canonicalTarget = resolveWithExistingAncestor(resolvedTarget);

      if (!isInsideDir(canonicalTarget, rootReal)) {
        findings.push({
          severity: 'error',
          ruleId: 'SYMLINK_ESCAPE',
          file: relDoc,
          line: link.line,
          detail: `로컬 링크가 저장소 외부를 가리킵니다: \`${link.target}\``,
        });
        continue;
      }

      const targetRel = normalizeRepoPath(path.relative(rootReal, canonicalTarget));
      if (/(?:^|\/)archive(?:\/|$)/.test(targetRel)) {
        findings.push({
          severity: 'error',
          ruleId: 'ARCHIVE_BACKREF',
          file: relDoc,
          line: link.line,
          detail: `활성 문서에서 archive/ 경로를 역참조할 수 없습니다: \`${link.target}\``,
        });
      }

      if (relDoc === 'docs/README.md') {
        docsReadmeLinkedRel.add(targetRel);
      }

      // Check dangling symlink or missing file/dir
      try {
        const st = fsSync.lstatSync(resolvedTarget);
        if (st.isSymbolicLink()) {
          // Verify symlink target exists and stays inside repo
          const linkCanon = resolveWithExistingAncestor(resolvedTarget);
          if (!isInsideDir(linkCanon, rootReal)) {
            findings.push({
              severity: 'error',
              ruleId: 'SYMLINK_ESCAPE',
              file: relDoc,
              line: link.line,
              detail: `링크 대상 심볼릭 링크가 저장소 외부를 가리킵니다: \`${link.target}\``,
            });
          } else if (!fsSync.existsSync(resolvedTarget)) {
            findings.push({
              severity: 'error',
              ruleId: 'BROKEN_LOCAL_LINK',
              file: relDoc,
              line: link.line,
              detail: `깨진 심볼릭 링크 대상입니다: \`${link.target}\``,
            });
          }
        }
      } catch {
        findings.push({
          severity: 'error',
          ruleId: 'BROKEN_LOCAL_LINK',
          file: relDoc,
          line: link.line,
          detail: `존재하지 않는 로컬 링크 대상입니다: \`${link.target}\``,
        });
      }
    }

    // Check npm run script references ONLY in execution guides
    const isExecGuide =
      relDoc === 'AGENTS.md' ||
      relDoc === 'README.md' ||
      relDoc === 'README.ko.md' ||
      (relDoc.startsWith('.agents/skills/') && relDoc.endsWith('/SKILL.md'));
    if (isExecGuide) {
      const refs = extractNpmRunScripts(content);
      for (const ref of refs) {
        checkedScripts += 1;
        if (!Object.hasOwn(pkgScripts, ref.scriptName)) {
          findings.push({
            severity: 'error',
            ruleId: 'MISSING_NPM_SCRIPT',
            file: relDoc,
            line: ref.line,
            detail: `package.json에 존재하지 않는 npm 스크립트를 참조합니다: \`npm run ${ref.scriptName}\``,
          });
        }
      }
    }
  }

  // Warn if any active docs/specs, docs/adr, or docs/product file is missing from docs/README.md
  if (hasDocsReadme) {
    for (const docRel of indexableDocsRel) {
      if (!docsReadmeLinkedRel.has(docRel)) {
        findings.push({
          severity: 'warning',
          ruleId: 'UNINDEXED_DOC',
          file: 'docs/README.md',
          detail: `활성 문서가 docs/README.md 인덱스에 누락되었습니다: \`${docRel}\``,
        });
      }
    }
  }

  const rulesBudgetRatio = rulesEstimatedTokens / RULES_TOKEN_BUDGET;
  if (rulesBudgetRatio >= RULES_WARN_RATIO) {
    findings.push({
      severity: 'warning',
      ruleId: 'RULES_BUDGET_HIGH',
      file: '.agents/rules/',
      detail: `전역 규칙 추정 토큰(${rulesEstimatedTokens}/${RULES_TOKEN_BUDGET}, ${Math.round(
        rulesBudgetRatio * 100,
      )}%)이 경고 기준(>= 70%)에 도달했습니다. 규칙 가지치기를 수행하세요.`,
    });
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const passed = options.strict ? errorCount === 0 && warningCount === 0 : errorCount === 0;

  const baseReport = {
    passed,
    checkedDocs: activeDocsAbs.length,
    checkedLinks,
    checkedScripts,
    rulesEstimatedTokens,
    rulesBudgetRatio,
    agentsMdLines,
    errorCount,
    warningCount,
    findings,
  };
  const report: DocGardeningReport = {
    ...baseReport,
    markdown: renderDocGardenMarkdown(baseReport),
  };

  // Pre-exit report write guarantee even on diagnostic failure!
  if (safeOutPath) {
    await fs.mkdir(path.dirname(safeOutPath), { recursive: true });
    await fs.writeFile(
      safeOutPath,
      options.json ? `${JSON.stringify(report, null, 2)}\n` : `${report.markdown}\n`,
      'utf8',
    );
  }

  return {
    ok: passed,
    exitCode: passed ? 0 : 1,
    report,
    writtenPath: safeOutPath,
  };
}

export function parseDocGardenCliArgs(
  argv: string[],
): { ok: true; options: DocGardenCliOptions } | { ok: false; error: string } {
  let strict = false;
  let json = false;
  let outPath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strict') {
      strict = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--out') {
      const val = argv[i + 1];
      if (!val || val.trim().length === 0 || val.startsWith('-')) {
        return { ok: false, error: '--out 경로가 비어 있거나 유효하지 않습니다.' };
      }
      outPath = val;
      i += 1;
    } else {
      return { ok: false, error: `알 수 없는 플래그 (Fail-Closed): ${arg}` };
    }
  }

  return { ok: true, options: { strict, json, outPath } };
}

async function main(): Promise<void> {
  const parsed = parseDocGardenCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[DOC-GARDEN] CLI 오류: ${parsed.error}`);
    process.exitCode = 1;
    return;
  }

  const res = await runDocGardening(process.cwd(), parsed.options);
  if (res.report) {
    console.log(parsed.options.json ? JSON.stringify(res.report, null, 2) : res.report.markdown);
  }
  if (res.writtenPath) {
    console.error(`\n[DOC-GARDEN] 리포트를 저장했습니다: ${res.writtenPath}`);
  }
  if (res.error) {
    console.error(`\n[DOC-GARDEN] ERROR: ${res.error}`);
  }
  process.exitCode = res.exitCode;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] doc_gardening 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
