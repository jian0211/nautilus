import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXTERNAL_SCHEME = /^(?:https?:|mailto:|file:|conversation:|tel:|data:)/i;

export interface DocFinding {
  severity: 'error' | 'warning';
  ruleId: 'BROKEN_LOCAL_LINK' | 'ARCHIVE_BACKREF' | 'UNINDEXED_DOC';
  file: string;
  line?: number;
  detail: string;
}

export interface DocGuardReport {
  passed: boolean;
  checkedDocs: number;
  checkedLinks: number;
  errorCount: number;
  warningCount: number;
  findings: DocFinding[];
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

async function collectMarkdown(
  dirAbs: string,
  recursive: boolean,
  excludeDirs?: ReadonlySet<string>,
): Promise<string[]> {
  if (!fsSync.existsSync(dirAbs)) return [];
  const entries = await fs.readdir(dirAbs, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      if (recursive && !excludeDirs?.has(entry.name)) {
        results.push(...(await collectMarkdown(full, true, excludeDirs)));
      }
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

export function extractLocalLinks(content: string): Array<{ line: number; target: string }> {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const results: Array<{ line: number; target: string }> = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s{0,3}(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    // Strip inline code spans so `[a](./b)` inside backticks is ignored
    const stripped = line.replace(/`[^`]*`/g, '');
    const regex = /!?\[[^\]]*\]\(([^)]+)\)/g;
    for (const match of stripped.matchAll(regex)) {
      const raw = (match[1] ?? '').trim().split(/\s+/)[0] ?? '';
      if (!raw || raw.startsWith('#') || raw.startsWith('<') || EXTERNAL_SCHEME.test(raw)) continue;
      results.push({ line: i + 1, target: raw });
    }
  }
  return results;
}

export async function runDocGuard(
  repoRoot: string,
  options: { strict?: boolean } = {},
): Promise<DocGuardReport> {
  const rootAbs = path.resolve(repoRoot);
  const findings: DocFinding[] = [];

  const activeDocs: string[] = [];
  for (const top of ['AGENTS.md', 'README.md', 'README.ko.md', 'docs/README.md']) {
    const full = path.join(rootAbs, top);
    if (fsSync.existsSync(full) && fsSync.statSync(full).isFile()) activeDocs.push(full);
  }

  activeDocs.push(
    ...(await collectMarkdown(path.join(rootAbs, 'docs', 'specs'), false)),
    ...(await collectMarkdown(path.join(rootAbs, 'docs', 'adr'), false)),
    ...(await collectMarkdown(path.join(rootAbs, 'docs', 'product'), true, new Set(['archive']))),
    ...(await collectMarkdown(path.join(rootAbs, '.agents', 'rules'), false)),
    ...(await collectMarkdown(path.join(rootAbs, '.agents', 'skills'), true)),
    ...(await collectMarkdown(path.join(rootAbs, '.github'), true)),
  );

  let checkedLinks = 0;
  let hasDocsHub = false;
  const hubLinkedRel = new Set<string>();
  const indexableDocs: string[] = [];

  for (const absDoc of activeDocs) {
    const relDoc = normalizePosix(path.relative(rootAbs, absDoc));
    if (relDoc === 'docs/README.md') {
      hasDocsHub = true;
    } else if (
      (relDoc.startsWith('docs/specs/') || relDoc.startsWith('docs/adr/')) &&
      !relDoc.endsWith('_template.md')
    ) {
      indexableDocs.push(relDoc);
    } else if (relDoc.startsWith('docs/product/')) {
      indexableDocs.push(relDoc);
    }

    const content = await fs.readFile(absDoc, 'utf8');
    for (const link of extractLocalLinks(content)) {
      checkedLinks += 1;
      const cleanPath = link.target.split('#')[0]?.split('?')[0] ?? '';
      if (!cleanPath) continue;

      const resolved = path.resolve(path.dirname(absDoc), cleanPath);
      const targetRel = normalizePosix(path.relative(rootAbs, resolved));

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
        hubLinkedRel.add(targetRel);
      }

      if (!fsSync.existsSync(resolved)) {
        findings.push({
          severity: 'error',
          ruleId: 'BROKEN_LOCAL_LINK',
          file: relDoc,
          line: link.line,
          detail: `존재하지 않는 로컬 링크 대상입니다: \`${link.target}\``,
        });
      }
    }
  }

  if (hasDocsHub) {
    for (const docRel of indexableDocs) {
      if (!hubLinkedRel.has(docRel)) {
        findings.push({
          severity: 'warning',
          ruleId: 'UNINDEXED_DOC',
          file: 'docs/README.md',
          detail: `활성 문서가 docs/README.md 인덱스에 누락되었습니다: \`${docRel}\``,
        });
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const passed = options.strict ? errorCount === 0 && warningCount === 0 : errorCount === 0;

  return { passed, checkedDocs: activeDocs.length, checkedLinks, errorCount, warningCount, findings };
}

async function main(): Promise<void> {
  const strict = process.argv.includes('--strict');
  const report = await runDocGuard(process.cwd(), { strict });
  console.log(
    `[DOC-GUARD] ${report.passed ? 'PASS' : 'FAIL'} — docs=${report.checkedDocs}, links=${report.checkedLinks}, errors=${report.errorCount}, warnings=${report.warningCount}`,
  );
  for (const f of report.findings) {
    const loc = f.line ? `${f.file}:${f.line}` : f.file;
    console.error(`  - [${f.severity}] ${f.ruleId} (${loc}): ${f.detail}`);
  }
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err: unknown) => {
    console.error('[DOC-GUARD] ERROR:', err);
    process.exitCode = 1;
  });
}
