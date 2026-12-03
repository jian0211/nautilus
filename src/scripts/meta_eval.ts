import { execFileSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES_TOKEN_BUDGET, extractNpmRunScripts } from './doc_gardening.js';
import { validateSafeOutPath } from './proof_of_work.js';

export const META_REVERT_LOOKBACK_COMMITS = 30 as const;
export const MAX_ALLOWED_REVERT_RATE = 0.2 as const;
export const MIN_SKILL_DESCRIPTION_CHARS = 20 as const;
export const MIN_SKILL_BODY_BYTES = 100 as const;
export const MIN_TRIGGER_SCORE = 3 as const;

const SKILL_NAME_PATTERN = /^[a-z0-9-]+$/;
const REVERT_SUBJECT_REGEX = /^Revert\s+"/i;
const KOREAN_STOPWORDS = new Set([
  '절차',
  '수행한다',
  '수행',
  '진행',
  '한다',
  '하기',
  '확인',
  '작성',
  '관리',
  '실행',
  '시스템',
  '개발',
  '단계',
  '포함',
  '통해',
  '기준',
  '위해',
  '관련',
  '대한',
  '에서',
  '으로',
  '까지',
]);
const KOREAN_PARTICLE_SUFFIX_REGEX =
  /(?:에서는|으로는|에서도|으로도|에서|으로|까지|부터|처럼|보다|하고|이나|이며|은|는|이|가|을|를|의|에|로|와|과|도|만)$/;

export interface ParsedSkillFrontmatter {
  dirName: string;
  skillName: string;
  description: string;
  body: string;
  tokens: Set<string>;
}

export interface SkillAuditItem {
  dirName: string;
  skillName: string | null;
  descriptionLength: number;
  passed: boolean;
  issues: string[];
}

export interface TriggerRegressionCase {
  id: string;
  prompt: string;
  expectedSkill: string | null;
}

export interface TriggerRegressionResult {
  caseId: string;
  prompt: string;
  expectedSkill: string | null;
  matchedSkill: string | null;
  score: number;
  passed: boolean;
}

export interface MetaEvalReport {
  passed: boolean;
  skills: SkillAuditItem[];
  triggerRegressions: TriggerRegressionResult[];
  revertMetrics: {
    checkedRef: string;
    totalCommits: number;
    revertCommits: number;
    revertRate: number;
    maxAllowedRevertRate: number;
  };
  specHealth: {
    totalSpecs: number;
    approvedSpecs: number;
    rulesTokenUsageRatio: number;
  };
  markdown: string;
}

export interface MetaEvalCliOptions {
  json: boolean;
  outPath?: string;
}

export interface MetaEvalRunResult {
  ok: boolean;
  exitCode: number;
  report?: MetaEvalReport;
  writtenPath?: string;
  error?: string;
}

export const SKILL_TRIGGER_CASES: readonly TriggerRegressionCase[] = [
  {
    id: 'TR-01',
    prompt: '신규 모듈 LLD 상세설계와 MADR ADR 작성하고 레드팀 선감사 진행하자',
    expectedSkill: 'design-gate',
  },
  {
    id: 'TR-02',
    prompt: '요건 모호성과 Non-Goals를 /grill-me로 잠그고 Gate 1 승인 요청해줘',
    expectedSkill: 'design-gate',
  },
  {
    id: 'TR-03',
    prompt: 'Approved LLD를 작은 태스크 수직 슬라이스로 분해하고 Task Lint랑 --dry-run 확인해줘',
    expectedSkill: 'task-manager',
  },
  {
    id: 'TR-04',
    prompt: 'GitHub 이슈와 Projects v2 칸반 보드에 태스크 멱등 등록하자',
    expectedSkill: 'task-manager',
  },
  {
    id: 'TR-05',
    prompt: 'Git Worktree 격리 브랜치 생성하고 TDD 구현 뒤 proof:run 실행 증명 붙여줘',
    expectedSkill: 'isolated-build',
  },
  {
    id: 'TR-06',
    prompt: 'Showboat 스타일 실행 증명 만들고 Closes #번호 PR 머지 후 Worktree 정리해줘',
    expectedSkill: 'isolated-build',
  },
  {
    id: 'TR-07',
    prompt: 'CodeRabbit OSS랑 Paid Gemini 교차 PR 리뷰 돌리고 Blind Review 질문 3개 확인하자',
    expectedSkill: 'pr-review-gate',
  },
  {
    id: 'TR-08',
    prompt: 'PR 리뷰 3라운드 수렴 캡, 동일 에러 반복 중단, Tier 1 Shadow 서킷 브레이커 점검해줘',
    expectedSkill: 'pr-review-gate',
  },
  {
    id: 'TR-09',
    prompt: '세션 종료 /learn 회고 환류랑 주간 doc-gardening 규칙 가지치기 돌려줘',
    expectedSkill: 'learn-feedback',
  },
  {
    id: 'TR-10',
    prompt: '1분 이해 카드 learn:card랑 주간 30분 퀴즈 learn:quiz, 메타 평가 meta:eval 실행하자',
    expectedSkill: 'learn-feedback',
  },
  {
    id: 'TR-11-NEG',
    prompt: '오늘 점심 메뉴로 김치찌개랑 돈까스 중에 뭐가 좋을까?',
    expectedSkill: null,
  },
  {
    id: 'TR-12-NEG',
    prompt: '내일 서울 날씨 예보랑 미세먼지 농도 알려줘',
    expectedSkill: null,
  },
  {
    id: 'TR-13-NEG',
    prompt: '파이썬 리스트 정렬 시간복잡도가 얼마인지 간단히 설명해줘',
    expectedSkill: null,
  },
] as const;

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function stripYamlQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseSkillFrontmatter(
  content: string,
): { ok: true; name: string; description: string; body: string } | { ok: false; error: string } {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { ok: false, error: 'YAML frontmatter 시작 구분자(---)가 파일 최상단에 없습니다.' };
  }

  const endIdx = normalized.indexOf('\n---', 4);
  if (endIdx < 0) {
    return { ok: false, error: 'YAML frontmatter 종료 구분자(---)를 찾을 수 없습니다.' };
  }

  const fmBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 4).replace(/^\n+/, '');
  const lines = fmBlock.split('\n');
  const fields = new Map<string, string>();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) {
      i += 1;
      continue;
    }

    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      i += 1;
      continue;
    }

    const key = match[1];
    const rest = (match[2] ?? '').trim();

    if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-') {
      const multilineParts: string[] = [];
      i += 1;
      while (i < lines.length && (/^\s+/.test(lines[i]) || lines[i].trim() === '')) {
        multilineParts.push(lines[i].trim());
        i += 1;
      }
      fields.set(
        key,
        multilineParts
          .filter((part) => part.length > 0)
          .join(rest.startsWith('|') ? '\n' : ' ')
          .trim(),
      );
      continue;
    }

    fields.set(key, stripYamlQuotes(rest));
    i += 1;
  }

  const name = fields.get('name')?.trim() ?? '';
  const description = fields.get('description')?.trim() ?? '';

  if (!name) {
    return { ok: false, error: 'frontmatter에 name 필드가 비어 있습니다.' };
  }
  if (!description) {
    return { ok: false, error: 'frontmatter에 description 필드가 비어 있습니다.' };
  }

  return { ok: true, name, description, body };
}

export function tokenizeForTrigger(text: string): Set<string> {
  const lowered = text.toLowerCase();
  const rawTokens = lowered.match(/[\p{L}\p{N}_:/-]{2,}/gu) ?? [];
  const tokens = new Set<string>();

  const addNormalized = (raw: string): void => {
    const trimmed = raw.replace(/^[-:/_]+|[-:/_]+$/g, '');
    if (trimmed.length < 2) return;
    if (!KOREAN_STOPWORDS.has(trimmed)) {
      tokens.add(trimmed);
    }
    const strippedParticle = trimmed.replace(KOREAN_PARTICLE_SUFFIX_REGEX, '');
    if (strippedParticle.length >= 2 && !KOREAN_STOPWORDS.has(strippedParticle)) {
      tokens.add(strippedParticle);
    }
  };

  for (const tok of rawTokens) {
    addNormalized(tok);
    if (/[-/:]/.test(tok)) {
      for (const sub of tok.split(/[-/:]+/)) {
        addNormalized(sub);
      }
    }
  }

  return tokens;
}

export function matchSkillFromFrontmatter(
  prompt: string,
  parsedSkills: ParsedSkillFrontmatter[],
): { matchedSkill: string | null; score: number } {
  const queryTokens = Array.from(tokenizeForTrigger(prompt));
  if (queryTokens.length === 0 || parsedSkills.length === 0) {
    return { matchedSkill: null, score: 0 };
  }

  const scored: Array<{ skillName: string; score: number }> = [];

  for (const skill of parsedSkills) {
    let score = 0;
    const skillTokenList = Array.from(skill.tokens);

    for (const qTok of queryTokens) {
      if (skill.tokens.has(qTok)) {
        score += 2;
      } else if (qTok.length >= 2) {
        const hasStemHit = skillTokenList.some(
          (sTok) => sTok.length >= 2 && (sTok.includes(qTok) || qTok.includes(sTok)),
        );
        if (hasStemHit) {
          score += 1;
        }
      }
    }

    scored.push({ skillName: skill.skillName, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const top1 = scored[0];
  const top2 = scored[1];

  if (!top1 || top1.score < MIN_TRIGGER_SCORE) {
    return { matchedSkill: null, score: top1?.score ?? 0 };
  }

  // Fail-Closed on tie
  if (top2 && top1.score === top2.score) {
    return { matchedSkill: null, score: top1.score };
  }

  return { matchedSkill: top1.skillName, score: top1.score };
}

function collectRevertMetrics(cwd: string): {
  ok: boolean;
  checkedRef: string;
  totalCommits: number;
  revertCommits: number;
  revertRate: number;
} {
  let targetRef: string | null = null;
  for (const candidate of [
    { verify: 'refs/remotes/origin/main^{commit}', label: 'origin/main' },
    { verify: 'refs/heads/main^{commit}', label: 'main' },
  ]) {
    try {
      execFileSync('git', ['rev-parse', '--verify', candidate.verify], {
        cwd,
        stdio: 'ignore',
      });
      targetRef = candidate.label;
      break;
    } catch {
      // try next
    }
  }

  if (!targetRef) {
    return {
      ok: false,
      checkedRef: 'origin/main',
      totalCommits: 0,
      revertCommits: 0,
      revertRate: 1,
    };
  }

  try {
    const out = execFileSync(
      'git',
      ['log', '--format=%s', '-n', String(META_REVERT_LOOKBACK_COMMITS), targetRef],
      { cwd, encoding: 'utf8' },
    );
    const subjects = out
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const totalCommits = subjects.length;
    if (totalCommits === 0) {
      return {
        ok: false,
        checkedRef: targetRef,
        totalCommits: 0,
        revertCommits: 0,
        revertRate: 1,
      };
    }
    const revertCommits = subjects.filter((s) => REVERT_SUBJECT_REGEX.test(s)).length;
    const revertRate = revertCommits / totalCommits;
    return {
      ok: revertRate <= MAX_ALLOWED_REVERT_RATE,
      checkedRef: targetRef,
      totalCommits,
      revertCommits,
      revertRate,
    };
  } catch {
    return {
      ok: false,
      checkedRef: targetRef,
      totalCommits: 0,
      revertCommits: 0,
      revertRate: 1,
    };
  }
}

async function collectSpecHealth(rootDir: string): Promise<{
  totalSpecs: number;
  approvedSpecs: number;
  rulesTokenUsageRatio: number;
}> {
  let totalSpecs = 0;
  let approvedSpecs = 0;
  try {
    const specsDir = path.join(rootDir, 'docs', 'specs');
    const entries = await fs.readdir(specsDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.md') || e.name === '_template.md') continue;
      totalSpecs += 1;
      const text = await fs.readFile(path.join(specsDir, e.name), 'utf8');
      if (/^-\s+\*\*상태\*\*:\s+`Approved`/m.test(text)) {
        approvedSpecs += 1;
      }
    }
  } catch {
    // optional
  }

  let rulesBytes = 0;
  try {
    const rulesDir = path.join(rootDir, '.agents', 'rules');
    const entries = await fs.readdir(rulesDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.md')) continue;
      const text = await fs.readFile(path.join(rulesDir, e.name), 'utf8');
      rulesBytes += Buffer.byteLength(text, 'utf8');
    }
  } catch {
    // optional
  }

  const estimatedTokens = Math.ceil(rulesBytes / 2);
  return {
    totalSpecs,
    approvedSpecs,
    rulesTokenUsageRatio: estimatedTokens / RULES_TOKEN_BUDGET,
  };
}

function renderMetaEvalMarkdown(report: Omit<MetaEvalReport, 'markdown'>): string {
  const passedSkills = report.skills.filter((s) => s.passed).length;
  const passedTriggers = report.triggerRegressions.filter((t) => t.passed).length;
  const lines: string[] = [
    '## 개발 시스템 메타 평가 리포트 (`meta:eval`)',
    '',
    `- **종합 판정**: ${report.passed ? 'PASS' : 'FAIL'}`,
    `- **스킬 정적 검사**: ${passedSkills}/${report.skills.length} PASS`,
    `- **동적 트리거 회귀**: ${passedTriggers}/${report.triggerRegressions.length} PASS`,
    `- **Revert율**: \`${report.revertMetrics.revertCommits}/${report.revertMetrics.totalCommits}\` (${Math.round(
      report.revertMetrics.revertRate * 100,
    )}%, 상한 ${Math.round(report.revertMetrics.maxAllowedRevertRate * 100)}%, ref: \`${
      report.revertMetrics.checkedRef
    }\`)`,
    `- **설계·규칙 건강도**: 승인 설계 ${report.specHealth.approvedSpecs}/${
      report.specHealth.totalSpecs
    }, 규칙 예산 ${Math.round(report.specHealth.rulesTokenUsageRatio * 100)}%`,
    '',
  ];

  const failedSkills = report.skills.filter((s) => !s.passed);
  if (failedSkills.length > 0) {
    lines.push('### 스킬 정적 검사 실패 항목');
    for (const s of failedSkills) {
      lines.push(`- \`${s.dirName}\`: ${s.issues.join('; ')}`);
    }
    lines.push('');
  }

  const failedTriggers = report.triggerRegressions.filter((t) => !t.passed);
  if (failedTriggers.length > 0) {
    lines.push('### 트리거 회귀 실패 항목');
    for (const t of failedTriggers) {
      lines.push(
        `- \`${t.caseId}\`: expected \`${t.expectedSkill ?? 'null'}\`, matched \`${
          t.matchedSkill ?? 'null'
        }\` (score=${t.score}) — "${t.prompt}"`,
      );
    }
    lines.push('');
  }

  if (failedSkills.length === 0 && failedTriggers.length === 0 && report.passed) {
    lines.push('- 모든 스킬 정적 검사, 동적 트리거 회귀(13건), Revert율 안전 기준을 통과했습니다.');
  }

  return lines.join('\n');
}

export async function runMetaEval(
  cwd: string,
  options: MetaEvalCliOptions = { json: false },
  deps: { triggerCases?: readonly TriggerRegressionCase[] } = {},
): Promise<MetaEvalRunResult> {
  let safeOutPath: string | undefined;
  if (options.outPath !== undefined) {
    const outCheck = validateSafeOutPath(cwd, options.outPath);
    if (!outCheck.ok) {
      return { ok: false, exitCode: 1, error: outCheck.error };
    }
    safeOutPath = outCheck.resolvedPath;
  }

  const rootReal = resolveCanonicalPath(cwd);

  // 1. Read package.json scripts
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

  // 2. Audit .agents/skills/ (full lstat symlink blocking)
  const skillsRoot = path.join(rootReal, '.agents', 'skills');
  const skillAudits: SkillAuditItem[] = [];
  const parsedSkills: ParsedSkillFrontmatter[] = [];

  try {
    const rootStat = fsSync.lstatSync(skillsRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      skillAudits.push({
        dirName: '.agents/skills',
        skillName: null,
        descriptionLength: 0,
        passed: false,
        issues: ['.agents/skills가 유효한 디렉터리가 아니거나 심볼릭 링크입니다.'],
      });
    } else {
      const entries = await fs.readdir(skillsRoot, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const entryPath = path.join(skillsRoot, entry.name);
        if (entry.isSymbolicLink()) {
          skillAudits.push({
            dirName: entry.name,
            skillName: null,
            descriptionLength: 0,
            passed: false,
            issues: [`스킬 엔트리가 심볼릭 링크입니다: .agents/skills/${entry.name}`],
          });
          continue;
        }
        if (!entry.isDirectory()) {
          skillAudits.push({
            dirName: entry.name,
            skillName: null,
            descriptionLength: 0,
            passed: false,
            issues: [`스킬 디렉터리가 아닌 파일이 존재합니다: ${entry.name}`],
          });
          continue;
        }

        const issues: string[] = [];
        // Check all files inside skill directory for symlinks
        const innerEntries = await fs.readdir(entryPath, { withFileTypes: true });
        for (const inner of innerEntries) {
          if (inner.isSymbolicLink()) {
            issues.push(`스킬 내부 심볼릭 링크 차단: ${entry.name}/${inner.name}`);
          }
        }

        const skillMdPath = path.join(entryPath, 'SKILL.md');
        let skillName: string | null = null;
        let descriptionLength = 0;

        try {
          const mdStat = fsSync.lstatSync(skillMdPath);
          if (mdStat.isSymbolicLink() || !mdStat.isFile()) {
            issues.push('SKILL.md가 일반 파일이 아니거나 심볼릭 링크입니다.');
          } else {
            const raw = await fs.readFile(skillMdPath, 'utf8');
            const fm = parseSkillFrontmatter(raw);
            if (!fm.ok) {
              issues.push(fm.error);
            } else {
              skillName = fm.name;
              descriptionLength = fm.description.length;
              if (!SKILL_NAME_PATTERN.test(fm.name)) {
                issues.push(`name 형식이 kebab-case 규칙에 어긋납니다: "${fm.name}"`);
              }
              if (fm.name !== entry.name) {
                issues.push(`frontmatter name("${fm.name}")과 폴더명("${entry.name}")이 불일치합니다.`);
              }
              if (fm.description.length < MIN_SKILL_DESCRIPTION_CHARS) {
                issues.push(
                  `description 길이(${fm.description.length}자)가 최소 기준(${MIN_SKILL_DESCRIPTION_CHARS}자) 미만입니다.`,
                );
              }
              if (Buffer.byteLength(fm.body, 'utf8') < MIN_SKILL_BODY_BYTES) {
                issues.push(`SKILL.md 본문이 최소 크기(${MIN_SKILL_BODY_BYTES} bytes) 미만입니다.`);
              }

              const npmRefs = extractNpmRunScripts(raw);
              for (const ref of npmRefs) {
                if (!Object.hasOwn(pkgScripts, ref.scriptName)) {
                  issues.push(
                    `존재하지 않는 npm 스크립트 참조(line ${ref.line}): npm run ${ref.scriptName}`,
                  );
                }
              }

              if (issues.length === 0) {
                parsedSkills.push({
                  dirName: entry.name,
                  skillName: fm.name,
                  description: fm.description,
                  body: fm.body,
                  tokens: tokenizeForTrigger(`${fm.name} ${fm.description}`),
                });
              }
            }
          }
        } catch {
          issues.push('SKILL.md 파일이 누락되었습니다.');
        }

        skillAudits.push({
          dirName: entry.name,
          skillName,
          descriptionLength,
          passed: issues.length === 0,
          issues,
        });
      }
    }
  } catch {
    skillAudits.push({
      dirName: '.agents/skills',
      skillName: null,
      descriptionLength: 0,
      passed: false,
      issues: ['.agents/skills 디렉터리를 찾을 수 없습니다.'],
    });
  }

  // 3. Dynamic frontmatter-only trigger regression suite
  const cases = deps.triggerCases ?? SKILL_TRIGGER_CASES;
  const triggerRegressions: TriggerRegressionResult[] = cases.map((tc) => {
    const res = matchSkillFromFrontmatter(tc.prompt, parsedSkills);
    return {
      caseId: tc.id,
      prompt: tc.prompt,
      expectedSkill: tc.expectedSkill,
      matchedSkill: res.matchedSkill,
      score: res.score,
      passed: res.matchedSkill === tc.expectedSkill,
    };
  });

  // 4. Revert metrics & spec health
  const revert = collectRevertMetrics(rootReal);
  const specHealth = await collectSpecHealth(rootReal);

  const allSkillsPassed = skillAudits.length > 0 && skillAudits.every((s) => s.passed);
  const allTriggersPassed = triggerRegressions.every((t) => t.passed);
  const passed = allSkillsPassed && allTriggersPassed && revert.ok;

  const baseReport = {
    passed,
    skills: skillAudits,
    triggerRegressions,
    revertMetrics: {
      checkedRef: revert.checkedRef,
      totalCommits: revert.totalCommits,
      revertCommits: revert.revertCommits,
      revertRate: revert.revertRate,
      maxAllowedRevertRate: MAX_ALLOWED_REVERT_RATE,
    },
    specHealth,
  };
  const report: MetaEvalReport = {
    ...baseReport,
    markdown: renderMetaEvalMarkdown(baseReport),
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

export function parseMetaEvalCliArgs(
  argv: string[],
): { ok: true; options: MetaEvalCliOptions } | { ok: false; error: string } {
  let json = false;
  let outPath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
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

  return { ok: true, options: { json, outPath } };
}

async function main(): Promise<void> {
  const parsed = parseMetaEvalCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[META-EVAL] CLI 오류: ${parsed.error}`);
    process.exitCode = 1;
    return;
  }

  const res = await runMetaEval(process.cwd(), parsed.options);
  if (res.report) {
    console.log(parsed.options.json ? JSON.stringify(res.report, null, 2) : res.report.markdown);
  }
  if (res.writtenPath) {
    console.error(`\n[META-EVAL] 리포트를 저장했습니다: ${res.writtenPath}`);
  }
  if (res.error) {
    console.error(`\n[META-EVAL] ERROR: ${res.error}`);
  }
  process.exitCode = res.exitCode;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] meta_eval 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
