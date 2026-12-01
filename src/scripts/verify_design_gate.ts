import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES_MAX_BYTES = 24576;
export const RULES_MAX_TOTAL_TOKENS = 20000;
export const RULES_FILENAME_PATTERN = /^[a-z0-9_]+\.md$/;
export const SPEC_FILENAME_PATTERN = /^\d{2}-[a-z0-9-]+\.md$/;
export const ADR_FILENAME_PATTERN = /^\d{4}-[a-z0-9-]+\.md$/;

export const LLD_REQUIRED_HEADINGS = [
  '파일 경로 및 역할',
  '입출력 스키마',
  '예외 · 실패',
  '검증 방법',
] as const;

export const ADR_REQUIRED_HEADINGS = [
  'Context and Problem Statement',
  'Decision Drivers',
  'Considered Options',
  'Decision Outcome',
  'Consequences',
] as const;

const REAL_LLD_STATUSES = new Set(['Draft', 'Audited', 'Approved']);
const REAL_ADR_SIMPLE_STATUSES = new Set(['proposed', 'accepted', 'rejected', 'deprecated']);
const REAL_ADR_SUPERSEDED_PATTERN = /^superseded by ADR-\d{4}$/;

export const REQUIRED_CORE_FILES = [
  'docs/specs/_template.md',
  'docs/adr/_template.md',
  '.agents/skills/design-gate/SKILL.md',
  '.agents/agents/red-team-auditor.md',
  '.agents/rules/design_gate_rules.md',
] as const;

export interface VerifyDesignGateOptions {
  strictApproved?: boolean;
}

export interface SpecStatusSummary {
  template: number;
  draft: number;
  audited: number;
  approved: number;
  invalid: number;
}

export interface VerificationResult {
  passed: boolean;
  errors: string[];
  checkedFiles: {
    specs: number;
    adrs: number;
    rules: number;
  };
  specStatuses: SpecStatusSummary;
  estimatedRuleTokens: number;
}

interface MarkdownSection {
  heading: string;
  bodyLines: string[];
}

interface ParsedMarkdown {
  outsideLines: string[];
  level2Sections: MarkdownSection[];
}

function parseMarkdownOutsideFences(content: string): ParsedMarkdown {
  const lines = content.split(/\r?\n/);
  const outsideLines: string[] = [];
  const level2Sections: MarkdownSection[] = [];

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;
  let currentSection: MarkdownSection | null = null;

  for (const line of lines) {
    if (activeFenceChar === null) {
      const openMatch =
        line.match(/^\s{0,3}(`{3,})[^`]*$/) ?? line.match(/^\s{0,3}(~{3,})/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0] as '`' | '~';
        activeFenceLen = openMatch[1].length;
        if (currentSection) {
          currentSection.bodyLines.push(line);
        }
        continue;
      }

      outsideLines.push(line);

      const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        if (level === 2) {
          currentSection = { heading: headingMatch[2], bodyLines: [] };
          level2Sections.push(currentSection);
          continue;
        }
        if (level === 1) {
          currentSection = null;
          continue;
        }
      }

      if (currentSection) {
        currentSection.bodyLines.push(line);
      }
    } else {
      if (currentSection) {
        currentSection.bodyLines.push(line);
      }
      const closeRegex = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }

  return { outsideLines, level2Sections };
}

function hasMeaningfulSectionBody(bodyLines: string[]): boolean {
  const withoutComments = bodyLines.join('\n').replace(/<!--[\s\S]*?-->/g, '');
  for (const rawLine of withoutComments.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    if (/^(?:`{3,}[^`]*$|~{3,})/.test(trimmed)) continue;
    if (/^#{1,6}\s+/.test(trimmed)) continue;
    return true;
  }
  return false;
}

function extractHeaderMatches(outsideLines: string[], pattern: RegExp): string[] {
  const matches: string[] = [];
  for (const line of outsideLines) {
    const m = line.match(pattern);
    if (m?.[1] !== undefined) {
      matches.push(m[1]);
    }
  }
  return matches;
}

function hasValidSkillFrontmatter(content: string): boolean {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return false;
  const frontmatter = match[1];
  return /^\s*name\s*:\s*\S+/m.test(frontmatter) && /^\s*description\s*:\s*\S+/m.test(frontmatter);
}

function isValidRealAdrStatus(status: string): boolean {
  return REAL_ADR_SIMPLE_STATUSES.has(status) || REAL_ADR_SUPERSEDED_PATTERN.test(status);
}

async function readStrictRegularFiles(
  dirPath: string,
  relDir: string,
  errors: string[],
): Promise<string[] | null> {
  let stat: fsSync.Stats;
  try {
    stat = await fs.lstat(dirPath);
  } catch {
    errors.push(`[MISSING_DIR] ${relDir} 디렉터리가 존재하지 않습니다.`);
    return null;
  }

  if (stat.isSymbolicLink()) {
    errors.push(`[SYMLINK] ${relDir} 디렉터리는 심볼릭 링크일 수 없습니다.`);
    return null;
  }
  if (!stat.isDirectory()) {
    errors.push(`[NOT_DIR] ${relDir} 경로는 디렉터리여야 합니다.`);
    return null;
  }

  let entries: fsSync.Dirent[];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err: unknown) {
    errors.push(`[READ_ERROR] ${relDir} 디렉터리를 읽을 수 없습니다: ${String(err)}`);
    return null;
  }

  const fileNames: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const entryRelPath = `${relDir}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      errors.push(`[SYMLINK] ${entryRelPath}: 심볼릭 링크는 허용되지 않습니다.`);
      continue;
    }
    if (entry.isDirectory()) {
      errors.push(`[UNEXPECTED_DIR] ${entryRelPath}: 하위 디렉터리는 허용되지 않습니다.`);
      continue;
    }
    if (!entry.isFile()) {
      errors.push(`[UNEXPECTED_ENTRY] ${entryRelPath}: 일반 파일만 허용됩니다.`);
      continue;
    }
    fileNames.push(entry.name);
  }

  return fileNames;
}

export async function verifyDesignGate(
  rootDir: string,
  options: VerifyDesignGateOptions = {},
): Promise<VerificationResult> {
  const errors: string[] = [];
  let specsCount = 0;
  let adrsCount = 0;
  let rulesCount = 0;
  let estimatedRuleTokens = 0;
  const specStatuses: SpecStatusSummary = {
    template: 0,
    draft: 0,
    audited: 0,
    approved: 0,
    invalid: 0,
  };

  // 1. Core files existence, regular-file, non-empty, and frontmatter check (Fail-Closed)
  for (const relPath of REQUIRED_CORE_FILES) {
    const absPath = path.join(rootDir, relPath);
    try {
      const stat = await fs.lstat(absPath);
      if (stat.isSymbolicLink()) {
        errors.push(`[SYMLINK] 필수 파일이 심볼릭 링크입니다: ${relPath}`);
        continue;
      }
      if (!stat.isFile()) {
        errors.push(`[INVALID_CORE] 필수 경로가 일반 파일이 아닙니다: ${relPath}`);
        continue;
      }
      const content = await fs.readFile(absPath, 'utf8');
      if (content.trim().length === 0) {
        errors.push(`[EMPTY_CORE] 필수 파일이 비어 있습니다: ${relPath}`);
        continue;
      }
      if (relPath.endsWith('/SKILL.md') && !hasValidSkillFrontmatter(content)) {
        errors.push(`[SKILL_FRONTMATTER] ${relPath}: 유효한 YAML frontmatter(name, description)가 누락되었습니다.`);
      }
    } catch {
      errors.push(`[MISSING] 필수 파일이 존재하지 않습니다: ${relPath}`);
    }
  }

  // 2. Verify docs/specs/*
  const specsDir = path.join(rootDir, 'docs/specs');
  const specFiles = await readStrictRegularFiles(specsDir, 'docs/specs', errors);
  if (specFiles !== null) {
    specsCount = specFiles.length;
    for (const fileName of specFiles) {
      const relPath = `docs/specs/${fileName}`;
      const isTemplate = fileName === '_template.md';
      if (!isTemplate && !SPEC_FILENAME_PATTERN.test(fileName)) {
        specStatuses.invalid += 1;
        errors.push(`[SPEC_NAME] ${relPath}: 파일명은 _template.md 또는 NN-kebab-case.md 형식이어야 합니다.`);
        continue;
      }

      let content: string;
      try {
        content = await fs.readFile(path.join(specsDir, fileName), 'utf8');
      } catch (err: unknown) {
        errors.push(`[READ_ERROR] ${relPath}: 파일을 읽을 수 없습니다: ${String(err)}`);
        continue;
      }

      const parsed = parseMarkdownOutsideFences(content);
      const statuses = extractHeaderMatches(parsed.outsideLines, /^-\s+\*\*상태\*\*:\s+`([^`]+)`/);

      if (statuses.length === 0) {
        specStatuses.invalid += 1;
        errors.push(`[SPEC_STATUS] ${relPath}: 상태 헤더가 누락되었습니다.`);
      } else if (statuses.length > 1) {
        specStatuses.invalid += 1;
        errors.push(`[SPEC_STATUS] ${relPath}: 상태 헤더가 중복 선언되었습니다 (${statuses.length}회).`);
      } else {
        const status = statuses[0];
        if (isTemplate) {
          if (status !== 'Template') {
            specStatuses.invalid += 1;
            errors.push(`[SPEC_STATUS] ${relPath}: 템플릿 상태 헤더는 \`Template\`이어야 합니다 (현재: ${status}).`);
          } else {
            specStatuses.template += 1;
          }
        } else if (!REAL_LLD_STATUSES.has(status)) {
          specStatuses.invalid += 1;
          errors.push(
            `[SPEC_STATUS] ${relPath}: 상태 헤더는 Draft | Audited | Approved 중 하나여야 합니다 (현재: ${status}).`,
          );
        } else {
          if (status === 'Draft') specStatuses.draft += 1;
          if (status === 'Audited') specStatuses.audited += 1;
          if (status === 'Approved') specStatuses.approved += 1;

          if (options.strictApproved && status !== 'Approved') {
            errors.push(
              `[SPEC_NOT_APPROVED] ${relPath}: --strict-approved 모드에서는 Approved 상태만 허용됩니다 (현재: ${status}).`,
            );
          }
        }
      }

      for (const keyword of LLD_REQUIRED_HEADINGS) {
        const matchedSection = parsed.level2Sections.find((section) =>
          section.heading.includes(keyword),
        );
        if (!matchedSection) {
          errors.push(`[SPEC_SECTION] ${relPath}: 코드블록 외부 ## 필수 섹션 누락 — "${keyword}"`);
        } else if (!hasMeaningfulSectionBody(matchedSection.bodyLines)) {
          errors.push(`[SPEC_EMPTY_SECTION] ${relPath}: 필수 섹션 본문이 비어 있습니다 — "${keyword}"`);
        }
      }
    }
  }

  // 3. Verify docs/adr/*
  const adrDir = path.join(rootDir, 'docs/adr');
  const adrFiles = await readStrictRegularFiles(adrDir, 'docs/adr', errors);
  if (adrFiles !== null) {
    adrsCount = adrFiles.length;
    for (const fileName of adrFiles) {
      const relPath = `docs/adr/${fileName}`;
      const isTemplate = fileName === '_template.md';
      if (!isTemplate && !ADR_FILENAME_PATTERN.test(fileName)) {
        errors.push(`[ADR_NAME] ${relPath}: 파일명은 _template.md 또는 NNNN-kebab-case.md 형식이어야 합니다.`);
        continue;
      }

      let content: string;
      try {
        content = await fs.readFile(path.join(adrDir, fileName), 'utf8');
      } catch (err: unknown) {
        errors.push(`[READ_ERROR] ${relPath}: 파일을 읽을 수 없습니다: ${String(err)}`);
        continue;
      }

      const parsed = parseMarkdownOutsideFences(content);
      const statuses = extractHeaderMatches(parsed.outsideLines, /^-\s+\*\*Status\*\*:\s+`([^`]+)`/);
      const dates = extractHeaderMatches(parsed.outsideLines, /^-\s+\*\*Date\*\*:\s+`([^`]+)`/);
      const deciders = extractHeaderMatches(parsed.outsideLines, /^-\s+\*\*Deciders\*\*:\s+`([^`]+)`/);

      if (statuses.length !== 1) {
        errors.push(
          `[ADR_STATUS] ${relPath}: Status 헤더는 정확히 1회 선언되어야 합니다 (현재: ${statuses.length}회).`,
        );
      } else {
        const status = statuses[0];
        if (isTemplate) {
          if (status !== 'Template') {
            errors.push(`[ADR_STATUS] ${relPath}: 템플릿 Status 헤더는 \`Template\`이어야 합니다 (현재: ${status}).`);
          }
        } else if (!isValidRealAdrStatus(status)) {
          errors.push(
            `[ADR_STATUS] ${relPath}: 허용되지 않는 ADR Status입니다 (현재: ${status}).`,
          );
        }
      }

      if (dates.length !== 1) {
        errors.push(`[ADR_META] ${relPath}: Date 헤더가 정확히 1회 선언되어야 합니다.`);
      }
      if (deciders.length !== 1) {
        errors.push(`[ADR_META] ${relPath}: Deciders 헤더가 정확히 1회 선언되어야 합니다.`);
      }

      for (const keyword of ADR_REQUIRED_HEADINGS) {
        const matchedSection = parsed.level2Sections.find((section) =>
          section.heading.includes(keyword),
        );
        if (!matchedSection) {
          errors.push(`[ADR_SECTION] ${relPath}: 코드블록 외부 ## MADR 4.0 필수 섹션 누락 — "${keyword}"`);
        } else if (!hasMeaningfulSectionBody(matchedSection.bodyLines)) {
          errors.push(`[ADR_EMPTY_SECTION] ${relPath}: MADR 4.0 필수 섹션 본문이 비어 있습니다 — "${keyword}"`);
        }
      }
    }
  }

  // 4. Verify .agents/rules/*
  const rulesDir = path.join(rootDir, '.agents/rules');
  const ruleFiles = await readStrictRegularFiles(rulesDir, '.agents/rules', errors);
  if (ruleFiles !== null) {
    rulesCount = ruleFiles.length;
    for (const fileName of ruleFiles) {
      const relPath = `.agents/rules/${fileName}`;
      if (!RULES_FILENAME_PATTERN.test(fileName)) {
        errors.push(`[RULE_NAME] ${relPath}: snake_case.md 네이밍 규약을 위반했습니다.`);
      }

      let buf: Buffer;
      try {
        buf = await fs.readFile(path.join(rulesDir, fileName));
      } catch (err: unknown) {
        errors.push(`[READ_ERROR] ${relPath}: 파일을 읽을 수 없습니다: ${String(err)}`);
        continue;
      }

      if (buf.byteLength === 0) {
        errors.push(`[RULE_EMPTY] ${relPath}: 규칙 파일이 비어 있습니다.`);
      }
      if (buf.byteLength >= RULES_MAX_BYTES) {
        errors.push(
          `[RULE_SIZE] ${relPath}: 파일 크기(${buf.byteLength} bytes)가 상한(${RULES_MAX_BYTES} bytes) 이상입니다.`,
        );
      }
      estimatedRuleTokens += Math.ceil(buf.byteLength / 2);
    }

    if (estimatedRuleTokens > RULES_MAX_TOTAL_TOKENS) {
      errors.push(
        `[RULE_BUDGET] .agents/rules 전체 추정 토큰(${estimatedRuleTokens})이 예산(${RULES_MAX_TOTAL_TOKENS})을 초과했습니다.`,
      );
    }
  }

  return {
    passed: errors.length === 0,
    errors,
    checkedFiles: {
      specs: specsCount,
      adrs: adrsCount,
      rules: rulesCount,
    },
    specStatuses,
    estimatedRuleTokens,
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
  const strictApproved = process.argv.includes('--strict-approved');
  const rootDir = process.cwd();
  const result = await verifyDesignGate(rootDir, { strictApproved });

  console.log('=== Stage 01 Design Gate Verification ===');
  console.log(
    `Checked: specs=${result.checkedFiles.specs} (template=${result.specStatuses.template}, draft=${result.specStatuses.draft}, audited=${result.specStatuses.audited}, approved=${result.specStatuses.approved}), adrs=${result.checkedFiles.adrs}, rules=${result.checkedFiles.rules}`,
  );
  console.log(
    `Rules estimated token budget: ${result.estimatedRuleTokens} / ${RULES_MAX_TOTAL_TOKENS} (mode=${strictApproved ? 'strict-approved' : 'standard'})`,
  );

  if (!result.passed) {
    console.error(`\nFAIL (${result.errors.length}건):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('\nPASS: 모든 Stage 01 Design Gate 정적 검증 항목을 통과했습니다.');
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] verify_design_gate 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
