import { z } from 'zod';
import {
  deduplicateGroundingSources,
  type ExtractedGrounding,
} from './grounding.js';
import type { GoalExplorerSessionState } from './state.js';

export const KnowledgeLevelSchema = z.enum([
  'known',
  'vague',
  'unknown_before',
  'unverified',
]);

export const PracticeExperienceSchema = z.enum([
  'experienced',
  'tried_hard',
  'none',
  'unverified',
]);

export const EvidenceTypeSchema = z.enum([
  'user_statement',
  'ai_inference',
  'user_confirmed',
  'unverified',
]);

/**
 * Exploration Report v0.2 단일 구조화 스키마 (docs/product/goal-explorer/DESIGN.md 6절, EVALUATION.md S4).
 * - 단일 데이터에서 사용자용 요약(Summary)과 8개 필수 상세 섹션을 모두 생성해 일관성을 보장한다.
 * - S2 원칙에 따라 역량 점수·종합 점수 등 정량 점수 필드를 포함하지 않는다.
 * - 대화 원문 로그는 이 스키마에 포함하지 않는다.
 */
export const ExplorationReportSchema = z.object({
  schemaVersion: z.literal('0.2'),
  reportId: z.string().min(1),
  createdAt: z.string().min(1),
  status: z.enum(['confirmed', 'draft']),
  originalWish: z.string().min(1),
  context: z.object({
    motivation: z.string().min(1),
    currentSituation: z.string().min(1),
    experience: z.string().min(1),
    constraints: z.string().min(1),
  }),
  explorationMap: z.array(
    z.object({
      concept: z.string().min(1),
      beforeKnowledgeLevel: KnowledgeLevelSchema,
      afterKnowledgeLevel: KnowledgeLevelSchema,
      practiceExperience: PracticeExperienceSchema,
      evidenceType: EvidenceTypeSchema,
      isSelfAssessed: z.boolean().default(true),
      sourceRef: z.string().optional(),
      relations: z.array(z.string()).optional(),
    }),
  ),
  discoveries: z.array(
    z.object({
      summary: z.string().min(1),
      evidenceType: EvidenceTypeSchema,
    }),
  ),
  metacognitiveChanges: z.object({
    status: z.enum(['observed', 'none', 'unverified']),
    items: z.array(
      z.object({
        topic: z.string().min(1),
        beforePerception: z.string().min(1),
        afterPerception: z.string().min(1),
        evidenceType: EvidenceTypeSchema,
      }),
    ),
  }),
  selectedDirection: z.object({
    areasOfInterest: z.array(z.string()),
    selectedTopics: z.array(z.string()).min(1),
    rationale: z.string().min(1),
    confirmed: z.boolean(),
  }),
  remainingQuestions: z.array(z.string()),
  references: z.object({
    externalSources: z.array(
      z.object({
        title: z.string().min(1),
        uri: z.string().url(),
        isRedirectUri: z.boolean(),
      }),
    ),
    userStatements: z.array(z.string()),
    judgmentBases: z.array(z.string()),
  }),
});

export type ExplorationReport = z.infer<typeof ExplorationReportSchema>;

export interface BuildReportOptions {
  reportId: string;
  createdAt?: string;
  allowDraft?: boolean;
  extraRemainingQuestions?: string[];
  userStatements?: string[];
}

/**
 * 검증된 GoalExplorerSessionState + Grounding 기록에서 단일 ExplorationReport 데이터를 생성한다.
 * - S1 가드: aborted 상태이거나 allowDraft=false 상태에서 direction.confirmed !== true이면 거부한다.
 * - S3 추적성: 외부 출처는 LLM 자유 텍스트가 아니라 groundingMetadata 추출 결과에서 직접 연결한다.
 */
export function buildExplorationReportFromState(
  state: GoalExplorerSessionState,
  groundingRecords: ExtractedGrounding[],
  options: BuildReportOptions,
): ExplorationReport {
  if (state.phase === 'aborted') {
    throw new Error('Cannot generate Exploration Report for an aborted session (S1 / EC-001).');
  }
  if (!options.allowDraft && !state.direction.confirmed) {
    throw new Error(
      'Cannot generate final Exploration Report without explicit user confirmation (direction.confirmed=true).',
    );
  }
  if (state.direction.selectedTopics.length === 0) {
    throw new Error('At least one selected topic is required to generate an Exploration Report.');
  }
  if (!state.context.originalWish.trim()) {
    throw new Error('originalWish must be recorded in Context before generating an Exploration Report.');
  }

  const externalSources = deduplicateGroundingSources(groundingRecords).map((src) => ({
    title: src.title,
    uri: src.uri,
    isRedirectUri: src.isRedirectUri,
  }));

  const remainingQuestions: string[] = [
    ...state.remainingQuestions,
    ...(options.extraRemainingQuestions ?? []),
  ];
  if (state.context.motivation === 'unverified') {
    remainingQuestions.push('탐색 동기 미확인');
  }
  if (state.context.currentSituation === 'unverified') {
    remainingQuestions.push('현재 상황 미확인');
  }
  if (state.context.experience === 'unverified') {
    remainingQuestions.push('관련 선행 경험 수준 미확인');
  }
  if (state.context.constraints === 'unverified') {
    remainingQuestions.push('시간·환경 제약 조건 미확인');
  }
  for (const item of state.explorationMap) {
    if (
      item.afterKnowledgeLevel === 'unverified' ||
      item.practiceExperience === 'unverified' ||
      item.evidenceType === 'ai_inference' ||
      item.evidenceType === 'unverified'
    ) {
      remainingQuestions.push(`'${item.concept}' 영역의 이해 수준 또는 실천 경험 추가 확인 필요`);
    }
  }
  const hasUnverifiedGrounding = groundingRecords.some((g) => g.status === 'unverified');
  if (hasUnverifiedGrounding && externalSources.length === 0) {
    remainingQuestions.push('외부 출처가 확인되지 않은 항목에 대한 추가 근거 조사 필요');
  }

  const metacognitiveStatus: 'observed' | 'none' | 'unverified' =
    state.insights.metacognitiveChanges.length > 0
      ? 'observed'
      : state.insights.noChangeObserved
        ? 'none'
        : 'unverified';

  const assessedItems = state.explorationMap.filter(
    (m) =>
      m.afterKnowledgeLevel !== 'unverified' &&
      (m.evidenceType === 'user_statement' || m.evidenceType === 'user_confirmed'),
  );
  const hasExplanationCheck = assessedItems.some((m) => !m.isSelfAssessed);

  const judgmentBases: string[] = [
    hasExplanationCheck
      ? '지식 수준 분류는 사용자의 자기평가 및 설명 확인에 기반하며 객관적 숙련도 측정치가 아님.'
      : '지식 수준 분류는 사용자의 자기평가·대화 확인만 사용했으며 객관적 숙련도 측정치가 아님.',
  ];
  if (externalSources.length > 0) {
    judgmentBases.push(
      `외부 지식 출처 ${externalSources.length}건은 Google Search Grounding 메타데이터에서 코드로 자동 추출됨.`,
    );
  } else {
    judgmentBases.push('이번 세션에서 검증된 외부 검색 출처는 없음 (미확인/내부 대화 기반).');
  }

  const reportCandidate: ExplorationReport = {
    schemaVersion: '0.2',
    reportId: options.reportId,
    createdAt: options.createdAt ?? new Date().toISOString().slice(0, 10),
    status: state.direction.confirmed ? 'confirmed' : 'draft',
    originalWish: state.context.originalWish.trim(),
    context: {
      motivation: state.context.motivation,
      currentSituation: state.context.currentSituation,
      experience: state.context.experience,
      constraints: state.context.constraints,
    },
    explorationMap: state.explorationMap,
    discoveries: state.insights.discoveries,
    metacognitiveChanges: {
      status: metacognitiveStatus,
      items: state.insights.metacognitiveChanges,
    },
    selectedDirection: {
      areasOfInterest: state.direction.areasOfInterest,
      selectedTopics: state.direction.selectedTopics,
      rationale: state.direction.rationale.trim() || '미확인',
      confirmed: state.direction.confirmed,
    },
    remainingQuestions: Array.from(new Set(remainingQuestions)),
    references: {
      externalSources,
      userStatements: options.userStatements ?? [
        `최초 소망: "${state.context.originalWish.trim()}"`,
        `선택 방향 이유: "${state.direction.rationale.trim() || '미확인'}"`,
      ],
      judgmentBases,
    },
  };

  return ExplorationReportSchema.parse(reportCandidate);
}
