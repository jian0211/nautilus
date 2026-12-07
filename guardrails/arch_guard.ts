import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ArchViolation {
  ruleId: 'DOMAIN_IMPURE_IMPORT' | 'INSTRUCTION_TOOLS_IMPORT' | 'CROSS_AGENT_IMPORT';
  file: string;
  specifier: string;
  detail: string;
}

export interface ArchGuardReport {
  passed: boolean;
  checkedFiles: number;
  violations: ArchViolation[];
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

async function collectTsFiles(dirAbs: string): Promise<string[]> {
  if (!fsSync.existsSync(dirAbs)) return [];
  const entries = await fs.readdir(dirAbs, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectTsFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

export function extractImportSpecifiers(content: string): string[] {
  const specifiers: string[] = [];
  const regex = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of content.matchAll(regex)) {
    if (match[1]) specifiers.push(match[1]);
  }
  return specifiers;
}

const FORBIDDEN_DOMAIN_PACKAGES = new Set(['@google/adk', 'node:fs', 'node:fs/promises', 'fs', 'fs/promises']);

export async function runArchGuard(repoRoot: string): Promise<ArchGuardReport> {
  const rootAbs = path.resolve(repoRoot);
  const agentsDir = path.join(rootAbs, 'src', 'agents');
  const files = await collectTsFiles(agentsDir);
  const violations: ArchViolation[] = [];

  for (const absFile of files) {
    const rel = normalizePosix(path.relative(rootAbs, absFile));
    const matchAgent = rel.match(/^src\/agents\/([^/]+)\/(.+)$/);
    if (!matchAgent) continue;

    const agentName = matchAgent[1];
    const innerPath = matchAgent[2];
    const isTest = innerPath.endsWith('.test.ts');
    const content = await fs.readFile(absFile, 'utf8');
    const specifiers = extractImportSpecifiers(content);

    for (const spec of specifiers) {
      // 1. Cross-agent isolation: src/agents/<A> must never import src/agents/<B>
      if (spec.startsWith('.')) {
        const resolvedRel = normalizePosix(
          path.relative(rootAbs, path.resolve(path.dirname(absFile), spec)),
        );
        const targetAgent = resolvedRel.match(/^src\/agents\/([^/]+)(?:\/|$)/)?.[1];
        if (targetAgent && targetAgent !== agentName) {
          violations.push({
            ruleId: 'CROSS_AGENT_IMPORT',
            file: rel,
            specifier: spec,
            detail: `에이전트 '${agentName}'가 다른 에이전트 '${targetAgent}' 내부를 직접 참조할 수 없습니다.`,
          });
        }
      }

      // 2. domain/ purity (excluding test files): no ADK, no FS, no tools/evals/agent/instruction
      if (!isTest && innerPath.startsWith('domain/')) {
        if (FORBIDDEN_DOMAIN_PACKAGES.has(spec)) {
          violations.push({
            ruleId: 'DOMAIN_IMPURE_IMPORT',
            file: rel,
            specifier: spec,
            detail: `순수 domain/ 모듈은 외부 런타임·파일 I/O(${spec})에 의존할 수 없습니다.`,
          });
        } else if (spec.startsWith('.')) {
          const resolvedRel = normalizePosix(
            path.relative(rootAbs, path.resolve(path.dirname(absFile), spec)),
          );
          if (!resolvedRel.startsWith(`src/agents/${agentName}/domain/`)) {
            violations.push({
              ruleId: 'DOMAIN_IMPURE_IMPORT',
              file: rel,
              specifier: spec,
              detail: `순수 domain/ 모듈은 같은 에이전트의 domain/ 바깥(${resolvedRel})을 참조할 수 없습니다.`,
            });
          }
        }
      }

      // 3. instruction.ts must not depend on tools/
      if (innerPath === 'instruction.ts' && spec.startsWith('.')) {
        const resolvedRel = normalizePosix(
          path.relative(rootAbs, path.resolve(path.dirname(absFile), spec)),
        );
        if (resolvedRel.startsWith(`src/agents/${agentName}/tools/`)) {
          violations.push({
            ruleId: 'INSTRUCTION_TOOLS_IMPORT',
            file: rel,
            specifier: spec,
            detail: `instruction.ts는 tools/에 역의존할 수 없습니다 (domain/만 참조하세요).`,
          });
        }
      }
    }
  }

  return { passed: violations.length === 0, checkedFiles: files.length, violations };
}

async function main(): Promise<void> {
  const report = await runArchGuard(process.cwd());
  console.log(
    `[ARCH-GUARD] ${report.passed ? 'PASS' : 'FAIL'} — checkedFiles=${report.checkedFiles}, violations=${report.violations.length}`,
  );
  for (const v of report.violations) {
    console.error(`  - [error] ${v.ruleId} (${v.file} -> ${v.specifier}): ${v.detail}`);
  }
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((err: unknown) => {
    console.error('[ARCH-GUARD] ERROR:', err);
    process.exitCode = 1;
  });
}
