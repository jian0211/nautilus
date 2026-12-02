import { z } from 'zod';
import { TEST_FILE_PATTERN } from './check_cheats.js';
import {
  type CompiledHooksConfig,
  isProtectedConfigPath,
  matchBlockedFile,
  normalizeRepoPath,
} from './hooks_config.js';

export const MAX_REVIEW_ROUNDS = 3 as const;
export const SAME_ERROR_REPEAT_LIMIT = 2 as const;
export const TIER1_MAX_CHANGED_LINES = 150 as const;
export const MAX_REVIEW_STATE_BYTES = 16_384 as const;
export const PR_REVIEW_GATE_MARKER = '<!-- nautilus-pr-review-gate -->';

const REVIEW_STATE_MARKER_REGEX = /<!--\s*review-state:([\s\S]*?)-->/g;
const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/;
const SECURITY_PATH_REGEX = /(?:auth|secret|token|security|credential|\.env)/i;
const REVERT_SUBJECT_REGEX = /^Revert\s+"/i;

export type RiskTier = 'tier-1' | 'tier-2' | 'tier-3';
export type AutoMergeMode = 'shadow' | 'disabled';
export type LoopStatus =
  | 'CONTINUE'
  | 'HALT_MAX_ROUNDS'
  | 'HALT_REPEATED_ERROR'
  | 'HALT_CORRUPT_STATE';
export type CircuitState = 'CLOSED' | 'OPEN';

export interface PrChangedFile {
  path: string;
  oldPath?: string;
  status: string;
  additions: number;
  deletions: number;
  isBinary?: boolean;
}

export interface ReviewRoundRecord {
  round: number;
  commitSha: string;
  errorFingerprints: string[];
}

export interface ReviewStateMarker {
  version: 1;
  rounds: ReviewRoundRecord[];
}

export interface CircuitEvaluation {
  state: CircuitState;
  checkedRef: string;
  triggerCommit?: { sha: string; subject: string };
  invalidResetSha?: string;
}

export interface LoopEvaluation {
  currentRound: number;
  maxRounds: 3;
  status: LoopStatus;
  repeatedFingerprints: string[];
  isSameCommitRerun: boolean;
}

export interface PolicyEvaluation {
  tier: RiskTier;
  tierReasons: string[];
  requiresGate2HumanReview: boolean;
  autoMergeMode: AutoMergeMode;
  autoMergeEligible: boolean;
  loop: LoopEvaluation;
  circuit: CircuitEvaluation;
}

export interface GeminiReviewFinding {
  severity: 'blocker' | 'warning' | 'nit';
  file: string;
  issue: string;
  suggestion: string;
  errorFingerprint?: string;
}

export interface GeminiReviewResult {
  summary: string;
  blindReviewQuestions: string[];
  findings: GeminiReviewFinding[];
  errorFingerprints: string[];
}

export interface GeminiReviewer {
  review(input: {
    tier: RiskTier;
    changedFiles: PrChangedFile[];
    redactedDiff: string;
    diffTruncated: boolean;
    previousFingerprints: string[];
    isIncrementalDiff: boolean;
  }): Promise<GeminiReviewResult>;
}

export interface PrCommentRecord {
  id: number;
  authorLogin: string;
  body: string;
}

export interface PrCommentClient {
  getTrustedBotLogins(): string[];
  listPrComments(repo: string, prNumber: number): PrCommentRecord[];
  createPrComment(repo: string, prNumber: number, body: string): number;
  updatePrComment(repo: string, commentId: number, body: string): void;
}

export type DecodeReviewStateResult =
  | { ok: true; state: ReviewStateMarker }
  | { ok: false; corrupt: true; reason: string };

export type TrustedGateCommentResult =
  | { found: false }
  | { found: true; commentId: number; decoded: DecodeReviewStateResult };

export interface PreLlmLoopState extends LoopEvaluation {
  priorRounds: ReviewRoundRecord[];
  shouldRunLlm: boolean;
  corruptReason?: string;
}

const ReviewRoundRecordSchema = z.object({
  round: z.number().int().min(1),
  commitSha: z.string().min(1).max(64),
  errorFingerprints: z.array(z.string().min(1).max(200)).max(100),
});

const ReviewStateMarkerSchema = z.object({
  version: z.literal(1),
  rounds: z.array(ReviewRoundRecordSchema).max(20),
});

export const DEFAULT_BLIND_REVIEW_QUESTIONS: readonly [string, string, string] = [
  '이 변경이 기존 동작이나 경계 조건(빈 입력, 오류 경로, 동시성 등)에 예기치 않은 부작용을 일으킬 가능성은 무엇인가요?',
  '변경된 핵심 경로의 실패·차단(Fail-Closed) 처리와 회귀 테스트가 실제 실패 시나리오를 충분히 검증하고 있나요?',
  '머지 후 예상치 못한 결함이 발견되었을 때 안전하게 롤백하거나 비활성화할 수 있는 복구 경로가 명확한가요?',
] as const;

function isDocOrSkillPath(normalizedPath: string): boolean {
  return (
    normalizedPath.startsWith('docs/') ||
    normalizedPath === 'README.md' ||
    normalizedPath === 'AGENTS.md' ||
    normalizedPath.startsWith('.agents/skills/')
  );
}

function isTier1WhitelistedFile(file: PrChangedFile): boolean {
  if (file.isBinary) {
    return false;
  }
  const normalizedPath = normalizeRepoPath(file.path);
  const normalizedOld = file.oldPath ? normalizeRepoPath(file.oldPath) : undefined;
  const statusUpper = file.status.toUpperCase();

  if (isDocOrSkillPath(normalizedPath)) {
    return normalizedOld === undefined || isDocOrSkillPath(normalizedOld);
  }

  if (
    (statusUpper === 'A' || statusUpper === 'M') &&
    normalizedOld === undefined &&
    TEST_FILE_PATTERN.test(normalizedPath)
  ) {
    return true;
  }

  return false;
}

export function classifyPrRiskTier(
  changedFiles: PrChangedFile[],
  hooksConfig: CompiledHooksConfig,
): { tier: RiskTier; reasons: string[] } {
  const tier3Reasons: string[] = [];

  for (const file of changedFiles) {
    const pathsToCheck = [normalizeRepoPath(file.path)];
    if (file.oldPath) {
      pathsToCheck.push(normalizeRepoPath(file.oldPath));
    }

    for (const p of pathsToCheck) {
      const pLower = p.toLowerCase();
      if (isProtectedConfigPath(hooksConfig, p)) {
        tier3Reasons.push(`보호 설정 경로 변경: \`${p}\``);
      } else if (pLower.startsWith('.github/')) {
        tier3Reasons.push(`GitHub 워크플로/설정 경로 변경: \`${p}\``);
      } else if (pLower.startsWith('.agents/rules/')) {
        tier3Reasons.push(`전역 규칙 경로 변경: \`${p}\``);
      } else {
        const blocked = matchBlockedFile(hooksConfig, p);
        if (blocked) {
          tier3Reasons.push(`민감 파일 차단 규칙(${blocked.id}) 매치: \`${p}\``);
        } else if (SECURITY_PATH_REGEX.test(p)) {
          tier3Reasons.push(`보안 민감 키워드 경로 변경: \`${p}\``);
        }
      }
    }
  }

  if (tier3Reasons.length > 0) {
    return {
      tier: 'tier-3',
      reasons: Array.from(new Set(tier3Reasons)),
    };
  }

  if (changedFiles.length === 0) {
    return {
      tier: 'tier-2',
      reasons: ['변경 파일 목록이 비어 있어 안전을 위해 Tier 2(Fail-Closed)로 분류했습니다.'],
    };
  }

  const tier2Reasons: string[] = [];
  let totalChangedLines = 0;

  for (const file of changedFiles) {
    totalChangedLines += file.additions + file.deletions;
    const normalizedPath = normalizeRepoPath(file.path);
    const normalizedOld = file.oldPath ? normalizeRepoPath(file.oldPath) : undefined;
    const statusUpper = file.status.toUpperCase();

    if (file.isBinary) {
      tier2Reasons.push(`바이너리 파일 변경 포함: \`${normalizedPath}\``);
      continue;
    }

    if (statusUpper.startsWith('D') && TEST_FILE_PATTERN.test(normalizedPath)) {
      tier2Reasons.push(`테스트 파일 삭제 감지: \`${normalizedPath}\``);
      continue;
    }

    if (
      statusUpper.startsWith('R') &&
      normalizedOld &&
      TEST_FILE_PATTERN.test(normalizedOld) &&
      !TEST_FILE_PATTERN.test(normalizedPath)
    ) {
      tier2Reasons.push(
        `테스트 파일이 테스트 디렉터리 밖으로 이동됨: \`${normalizedOld}\` -> \`${normalizedPath}\``,
      );
      continue;
    }

    if (!isTier1WhitelistedFile(file)) {
      tier2Reasons.push(`Tier 1 화이트리스트 외 변경: \`${normalizedPath}\` (${file.status})`);
    }
  }

  if (totalChangedLines > TIER1_MAX_CHANGED_LINES) {
    tier2Reasons.push(
      `총 변경 라인 수(${totalChangedLines}줄)가 Tier 1 상한(${TIER1_MAX_CHANGED_LINES}줄)을 초과했습니다.`,
    );
  }

  if (tier2Reasons.length > 0) {
    return {
      tier: 'tier-2',
      reasons: Array.from(new Set(tier2Reasons)),
    };
  }

  return {
    tier: 'tier-1',
    reasons: [
      `화이트리스트 문서·스킬 또는 신규/수정 테스트 파일만 포함(${totalChangedLines}줄 <= ${TIER1_MAX_CHANGED_LINES}줄).`,
    ],
  };
}

export function evaluateCircuitBreaker(
  commits: Array<{ sha: string; subject: string }>,
  checkedRef: string,
  options: { invalidResetSha?: string; fetchFailed?: boolean } = {},
): CircuitEvaluation {
  if (options.fetchFailed) {
    return {
      state: 'OPEN',
      checkedRef,
    };
  }

  if (options.invalidResetSha) {
    return {
      state: 'OPEN',
      checkedRef,
      invalidResetSha: options.invalidResetSha,
    };
  }

  for (const commit of commits) {
    if (REVERT_SUBJECT_REGEX.test(commit.subject.trim())) {
      return {
        state: 'OPEN',
        checkedRef,
        triggerCommit: {
          sha: commit.sha,
          subject: commit.subject.trim(),
        },
      };
    }
  }

  return {
    state: 'CLOSED',
    checkedRef,
  };
}

export function normalizeFingerprints(rawFingerprints: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of rawFingerprints) {
    const cleaned = raw.trim().toLowerCase().slice(0, 200);
    if (cleaned.length === 0 || seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);
    normalized.push(cleaned);
  }

  return normalized;
}

export function findRepeatedFingerprints(rounds: ReviewRoundRecord[]): string[] {
  const counts = new Map<string, number>();

  for (const round of rounds) {
    const uniqueInRound = normalizeFingerprints(round.errorFingerprints);
    for (const fp of uniqueInRound) {
      counts.set(fp, (counts.get(fp) ?? 0) + 1);
    }
  }

  const repeated: string[] = [];
  for (const [fp, count] of counts.entries()) {
    if (count >= SAME_ERROR_REPEAT_LIMIT) {
      repeated.push(fp);
    }
  }

  return repeated;
}

export function encodeReviewState(state: ReviewStateMarker): string {
  const encoded = Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
  return `<!-- review-state: ${encoded} -->`;
}

export function decodeReviewState(body: string): DecodeReviewStateResult {
  const matches = Array.from(body.matchAll(REVIEW_STATE_MARKER_REGEX));
  if (matches.length === 0) {
    return {
      ok: false,
      corrupt: true,
      reason: '신뢰 게이트 코멘트에서 review-state 상태 마커를 찾을 수 없습니다.',
    };
  }

  if (matches.length > 1) {
    return {
      ok: false,
      corrupt: true,
      reason: `review-state 상태 마커가 ${matches.length}개 중복 존재합니다.`,
    };
  }

  const payload = (matches[0][1] ?? '').trim();
  if (payload.length === 0) {
    return {
      ok: false,
      corrupt: true,
      reason: 'review-state 상태 마커 페이로드가 비어 있습니다.',
    };
  }

  if (Buffer.byteLength(payload, 'utf8') > MAX_REVIEW_STATE_BYTES) {
    return {
      ok: false,
      corrupt: true,
      reason: `review-state 페이로드가 최대 크기(${MAX_REVIEW_STATE_BYTES} bytes)를 초과했습니다.`,
    };
  }

  if (!BASE64URL_REGEX.test(payload)) {
    return {
      ok: false,
      corrupt: true,
      reason: 'review-state 페이로드가 유효한 Base64URL 형식이 아닙니다.',
    };
  }

  let decodedJsonText: string;
  try {
    decodedJsonText = Buffer.from(payload, 'base64url').toString('utf8');
  } catch {
    return {
      ok: false,
      corrupt: true,
      reason: 'review-state Base64URL 디코딩에 실패했습니다.',
    };
  }

  if (Buffer.byteLength(decodedJsonText, 'utf8') > MAX_REVIEW_STATE_BYTES) {
    return {
      ok: false,
      corrupt: true,
      reason: `디코딩된 review-state JSON이 최대 크기(${MAX_REVIEW_STATE_BYTES} bytes)를 초과했습니다.`,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decodedJsonText);
  } catch {
    return {
      ok: false,
      corrupt: true,
      reason: 'review-state JSON 파싱에 실패했습니다.',
    };
  }

  const zodResult = ReviewStateMarkerSchema.safeParse(parsedJson);
  if (!zodResult.success) {
    return {
      ok: false,
      corrupt: true,
      reason: `review-state 스키마 검증 실패: ${zodResult.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')}`,
    };
  }

  const sanitizedRounds: ReviewRoundRecord[] = zodResult.data.rounds.map((r) => ({
    round: r.round,
    commitSha: r.commitSha,
    errorFingerprints: normalizeFingerprints(r.errorFingerprints),
  }));

  return {
    ok: true,
    state: {
      version: 1,
      rounds: sanitizedRounds,
    },
  };
}

export function parseTrustedGateComment(
  comments: PrCommentRecord[],
  trustedLogins: string[],
): TrustedGateCommentResult {
  const trustedSet = new Set(
    trustedLogins.map((login) => login.trim().toLowerCase()).filter((login) => login.length > 0),
  );

  let matchedComment: PrCommentRecord | undefined;
  for (const comment of comments) {
    const authorLower = comment.authorLogin.trim().toLowerCase();
    if (!trustedSet.has(authorLower)) {
      continue;
    }
    if (comment.body.includes(PR_REVIEW_GATE_MARKER)) {
      matchedComment = comment;
    }
  }

  if (!matchedComment) {
    return { found: false };
  }

  return {
    found: true,
    commentId: matchedComment.id,
    decoded: decodeReviewState(matchedComment.body),
  };
}

export function evaluatePreLlmLoop(
  trustedComment: TrustedGateCommentResult,
  headSha: string,
): PreLlmLoopState {
  if (trustedComment.found && !trustedComment.decoded.ok) {
    return {
      currentRound: 0,
      maxRounds: MAX_REVIEW_ROUNDS,
      status: 'HALT_CORRUPT_STATE',
      repeatedFingerprints: [],
      isSameCommitRerun: false,
      priorRounds: [],
      shouldRunLlm: false,
      corruptReason: trustedComment.decoded.reason,
    };
  }

  const priorRounds =
    trustedComment.found && trustedComment.decoded.ok ? trustedComment.decoded.state.rounds : [];
  const latestRound = priorRounds.length > 0 ? priorRounds[priorRounds.length - 1] : undefined;
  const isSameCommitRerun = latestRound !== undefined && latestRound.commitSha === headSha;
  const currentRound = isSameCommitRerun ? latestRound.round : priorRounds.length + 1;
  const existingRepeated = findRepeatedFingerprints(priorRounds);

  if (currentRound > MAX_REVIEW_ROUNDS) {
    return {
      currentRound,
      maxRounds: MAX_REVIEW_ROUNDS,
      status: 'HALT_MAX_ROUNDS',
      repeatedFingerprints: existingRepeated,
      isSameCommitRerun,
      priorRounds,
      shouldRunLlm: false,
    };
  }

  if (existingRepeated.length > 0) {
    return {
      currentRound,
      maxRounds: MAX_REVIEW_ROUNDS,
      status: 'HALT_REPEATED_ERROR',
      repeatedFingerprints: existingRepeated,
      isSameCommitRerun,
      priorRounds,
      shouldRunLlm: false,
    };
  }

  return {
    currentRound,
    maxRounds: MAX_REVIEW_ROUNDS,
    status: 'CONTINUE',
    repeatedFingerprints: [],
    isSameCommitRerun,
    priorRounds,
    shouldRunLlm: true,
  };
}

export function finalizePostLlmLoop(
  preLoop: PreLlmLoopState,
  headSha: string,
  newFingerprints: string[],
): { loop: LoopEvaluation; nextState?: ReviewStateMarker } {
  if (preLoop.status === 'HALT_CORRUPT_STATE') {
    return {
      loop: {
        currentRound: preLoop.currentRound,
        maxRounds: MAX_REVIEW_ROUNDS,
        status: 'HALT_CORRUPT_STATE',
        repeatedFingerprints: [],
        isSameCommitRerun: false,
      },
      nextState: undefined,
    };
  }

  if (preLoop.status !== 'CONTINUE') {
    return {
      loop: {
        currentRound: preLoop.currentRound,
        maxRounds: MAX_REVIEW_ROUNDS,
        status: preLoop.status,
        repeatedFingerprints: preLoop.repeatedFingerprints,
        isSameCommitRerun: preLoop.isSameCommitRerun,
      },
      nextState: {
        version: 1,
        rounds: preLoop.priorRounds,
      },
    };
  }

  const normalizedNew = normalizeFingerprints(newFingerprints);
  const currentRecord: ReviewRoundRecord = {
    round: preLoop.currentRound,
    commitSha: headSha,
    errorFingerprints: normalizedNew,
  };

  const updatedRounds =
    preLoop.isSameCommitRerun && preLoop.priorRounds.length > 0
      ? [...preLoop.priorRounds.slice(0, -1), currentRecord]
      : [...preLoop.priorRounds, currentRecord];

  const repeated = findRepeatedFingerprints(updatedRounds);
  const status: LoopStatus = repeated.length > 0 ? 'HALT_REPEATED_ERROR' : 'CONTINUE';

  return {
    loop: {
      currentRound: preLoop.currentRound,
      maxRounds: MAX_REVIEW_ROUNDS,
      status,
      repeatedFingerprints: repeated,
      isSameCommitRerun: preLoop.isSameCommitRerun,
    },
    nextState: {
      version: 1,
      rounds: updatedRounds,
    },
  };
}

export function normalizeBlindReviewQuestions(
  tier: RiskTier,
  rawQuestions: string[] = [],
): string[] {
  if (tier === 'tier-1') {
    return [];
  }

  const result: string[] = [];
  const seen = new Set<string>();

  for (const question of rawQuestions) {
    const cleaned = question.replace(/\s+/g, ' ').trim();
    if (cleaned.length === 0 || seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length === 3) {
      return result;
    }
  }

  for (const fallback of DEFAULT_BLIND_REVIEW_QUESTIONS) {
    if (result.length === 3) {
      break;
    }
    if (!seen.has(fallback)) {
      seen.add(fallback);
      result.push(fallback);
    }
  }

  return result;
}

export function evaluatePrReviewPolicy(params: {
  changedFiles: PrChangedFile[];
  hooksConfig: CompiledHooksConfig;
  loop: LoopEvaluation;
  circuit: CircuitEvaluation;
  autoMergeMode?: AutoMergeMode;
  geminiRequested: boolean;
  geminiSucceeded: boolean;
  blockerCount: number;
}): PolicyEvaluation {
  const { tier, reasons } = classifyPrRiskTier(params.changedFiles, params.hooksConfig);
  const requiresGate2HumanReview = tier === 'tier-2' || tier === 'tier-3';
  const autoMergeMode: AutoMergeMode = params.autoMergeMode ?? 'shadow';

  const autoMergeEligible =
    tier === 'tier-1' &&
    params.circuit.state === 'CLOSED' &&
    params.loop.status === 'CONTINUE' &&
    params.blockerCount === 0 &&
    (!params.geminiRequested || params.geminiSucceeded);

  return {
    tier,
    tierReasons: reasons,
    requiresGate2HumanReview,
    autoMergeMode,
    autoMergeEligible,
    loop: params.loop,
    circuit: params.circuit,
  };
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export interface RenderPrReviewCommentInput {
  evaluation: PolicyEvaluation;
  changedFiles: PrChangedFile[];
  headSha: string;
  baseRef: string;
  blindReviewQuestions: string[];
  geminiRequested: boolean;
  geminiSucceeded: boolean;
  geminiResult?: GeminiReviewResult;
  geminiError?: string;
  corruptReason?: string;
  isIncrementalDiff: boolean;
  diffTruncated: boolean;
  nextState?: ReviewStateMarker;
}

export function renderPrReviewComment(input: RenderPrReviewCommentInput): string {
  const { evaluation } = input;
  const lines: string[] = [PR_REVIEW_GATE_MARKER, '## Nautilus Cross-AI PR Review Gate', ''];

  // 1. Escalation & Circuit Breaker Banners
  if (evaluation.loop.status !== 'CONTINUE') {
    lines.push('> **[HUMAN ESCALATION REQUIRED]** AI 리뷰-수정 자동 루프가 중단되었습니다.');
    if (evaluation.loop.status === 'HALT_MAX_ROUNDS') {
      lines.push(
        `> - 사유: 최대 리뷰 라운드 상한(${evaluation.loop.maxRounds}라운드)을 초과했습니다 (현재 시도: ${evaluation.loop.currentRound}라운드). 인간이 직접 판단·수정해 주세요.`,
      );
    } else if (evaluation.loop.status === 'HALT_REPEATED_ERROR') {
      lines.push(
        `> - 사유: 동일 에러 지문이 ${SAME_ERROR_REPEAT_LIMIT}회 이상 반복되었습니다: ${evaluation.loop.repeatedFingerprints
          .map((fp) => `\`${fp}\``)
          .join(', ')}`,
      );
    } else if (evaluation.loop.status === 'HALT_CORRUPT_STATE') {
      lines.push(
        `> - 사유: PR 리뷰 상태 마커가 손상되었거나 위변조되었습니다(Fail-Closed). ${input.corruptReason ?? ''}`,
      );
      lines.push(
        '> - 조치: 자동 리셋을 방지하기 위해 새 상태 마커를 기록하지 않았습니다. 인간 검토 후 이 코멘트를 삭제하고 재실행하세요.',
      );
    }
    lines.push('');
  }

  if (evaluation.circuit.state === 'OPEN') {
    lines.push('> **[CIRCUIT BREAKER OPEN]** 자동 머지 자격이 즉시 정지되었습니다.');
    if (evaluation.circuit.triggerCommit) {
      lines.push(
        `> - 감지된 Revert 커밋 (\`${evaluation.circuit.checkedRef}\`): \`${evaluation.circuit.triggerCommit.sha}\` — ${evaluation.circuit.triggerCommit.subject}`,
      );
    } else if (evaluation.circuit.invalidResetSha) {
      lines.push(
        `> - 잘못된 \`CIRCUIT_RESET_SHA\` 값(\`${evaluation.circuit.invalidResetSha}\`)이 감지되어 Fail-Closed 차단되었습니다.`,
      );
    } else {
      lines.push(
        `> - \`${evaluation.circuit.checkedRef}\` 브랜치 이력 조회 실패로 Fail-Closed 차단되었습니다.`,
      );
    }
    lines.push(
      '> - 복구: 결함 해결 및 인간 승인 후 복구 커밋 SHA를 Repository Variable `CIRCUIT_RESET_SHA`에 등록하세요.',
    );
    lines.push('');
  }

  // 2. Gate 2 Blind Review Questions at the VERY TOP for Tier 2 / Tier 3
  if (evaluation.requiresGate2HumanReview) {
    const questions = normalizeBlindReviewQuestions(evaluation.tier, input.blindReviewQuestions);
    lines.push('### Gate 2: Blind Review 질문 (AI 요약을 읽기 전 먼저 답해 보세요)');
    lines.push(
      '*(Tier 2 / Tier 3 PR은 인간이 핵심 리스크를 스스로 점검한 뒤 머지하는 것이 원칙입니다.)*',
    );
    lines.push('');
    questions.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q}`);
    });
    lines.push('');
  }

  // 3. Policy Summary Table
  const totalAdd = input.changedFiles.reduce((acc, f) => acc + f.additions, 0);
  const totalDel = input.changedFiles.reduce((acc, f) => acc + f.deletions, 0);
  const roundLabel =
    evaluation.loop.status === 'HALT_CORRUPT_STATE'
      ? `HALT_CORRUPT_STATE`
      : `${evaluation.loop.currentRound}/${evaluation.loop.maxRounds} (${evaluation.loop.status}${
          evaluation.loop.isSameCommitRerun ? ', same-commit rerun' : ''
        })`;

  lines.push('### Policy Gate 요약');
  lines.push('| 항목 | 값 |');
  lines.push('|---|---|');
  lines.push(`| **Risk Tier** | \`${evaluation.tier}\` |`);
  lines.push(
    `| **Gate 2 Human Review** | ${evaluation.requiresGate2HumanReview ? 'Required (인간 승인 필수)' : 'Optional (Tier 1)'} |`,
  );
  lines.push(
    `| **Auto-Merge Mode** | \`${evaluation.autoMergeMode}\` (Shadow 관찰 전용 — eligible: \`${evaluation.autoMergeEligible}\`) |`,
  );
  lines.push(`| **Review Loop** | \`${roundLabel}\` |`);
  lines.push(
    `| **Circuit Breaker** | \`${evaluation.circuit.state}\` (ref: \`${evaluation.circuit.checkedRef}\`) |`,
  );
  lines.push(
    `| **Diff Scope** | \`${input.baseRef}...${input.headSha}\` (${input.changedFiles.length} files, +${totalAdd}/-${totalDel}, ${
      input.isIncrementalDiff ? 'incremental' : 'full PR'
    }${input.diffTruncated ? ', truncated@40KB' : ''}) |`,
  );
  lines.push('');

  lines.push('**티어 분류 근거**:');
  for (const reason of evaluation.tierReasons) {
    lines.push(`- ${reason}`);
  }
  lines.push('');

  // 4. Paid Gemini Domain Review Section
  lines.push('### Paid Gemini 도메인 리뷰');
  if (evaluation.loop.status !== 'CONTINUE' && !input.geminiResult) {
    lines.push('- 루프 중단 상태이므로 추가 LLM 호출을 건너뛰었습니다 (비용 0원).');
  } else if (!input.geminiRequested) {
    lines.push(
      '- **무료 정책 모드**: `GEMINI_API_KEY`가 미설정이거나 `--with-gemini`가 비활성 상태입니다. (정책 판정·3라운드 캡·서킷 브레이커·기본 Blind Review 질문은 무료로 정상 동작합니다.)',
    );
  } else if (!input.geminiSucceeded || !input.geminiResult) {
    lines.push(
      `> **[GEMINI REVIEW UNAVAILABLE]** Paid Gemini 리뷰 호출에 실패해 무료 정책 모드 + 기본 Blind Review 질문으로 폴백했습니다.`,
    );
    if (input.geminiError) {
      lines.push(`> - 원인: \`${input.geminiError}\``);
    }
  } else {
    lines.push(`**요약**: ${input.geminiResult.summary}`);
    lines.push('');
    if (input.geminiResult.findings.length === 0) {
      lines.push('- 발견된 주요 결함(blocker/warning/nit)이 없습니다.');
    } else {
      lines.push('| Severity | File | Issue | Suggestion | Fingerprint |');
      lines.push('|---|---|---|---|---|');
      for (const f of input.geminiResult.findings) {
        lines.push(
          `| \`${escapeTableCell(f.severity)}\` | \`${escapeTableCell(f.file)}\` | ${escapeTableCell(
            f.issue,
          )} | ${escapeTableCell(f.suggestion)} | ${
            f.errorFingerprint ? `\`${escapeTableCell(f.errorFingerprint)}\`` : '-'
          } |`,
        );
      }
    }
  }
  lines.push('');

  // 5. State Marker (OMITTED on HALT_CORRUPT_STATE to enforce Fail-Closed)
  if (evaluation.loop.status !== 'HALT_CORRUPT_STATE' && input.nextState) {
    lines.push(encodeReviewState(input.nextState));
  }

  return lines.join('\n');
}
