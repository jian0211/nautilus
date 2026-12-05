import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import type { SonarSessionState } from './state.js';
import {
  deduplicateGroundingSources,
  type ExtractedGrounding,
} from './grounding.js';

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
 * Exploration Card v0.2 단일 구조화 스키마 (docs/product/goal-explorer/DESIGN.md 6절, EVALUATION.md S4).
 * - 단일 데이터에서 사용자용 요약(Summary)과 8개 필수 상세 섹션을 모두 생성해 일관성을 보장한다.
 * - S2 원칙에 따라 역량 점수·종합 점수 등 정량 점수 필드를 포함하지 않는다.
 * - 대화 원문 로그는 이 스키마에 포함하지 않는다.
 */
export const ExplorationCardSchema = z.object({
  schemaVersion: z.literal('0.2'),
  cardId: z.string().min(1),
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

export type ExplorationCard = z.infer<typeof ExplorationCardSchema>;

const KNOWLEDGE_LABEL: Record<z.infer<typeof KnowledgeLevelSchema>, string> = {
  known: '아는 것',
  vague: '어렴풋이 아는 것',
  unknown_before: '탐색 전 몰랐던 것',
  unverified: '미확인',
};

const PRACTICE_LABEL: Record<z.infer<typeof PracticeExperienceSchema>, string> = {
  experienced: '경험 있음',
  tried_hard: '시도했으나 어려움',
  none: '경험 없음',
  unverified: '미확인',
};

const EVIDENCE_LABEL: Record<z.infer<typeof EvidenceTypeSchema>, string> = {
  user_statement: '사용자 진술',
  ai_inference: 'AI 추론',
  user_confirmed: '사용자 확인',
  unverified: '미확인',
};

function displayField(value: string): string {
  return value === 'unverified' || value.trim() === '' ? '미확인' : value.trim();
}

export interface BuildCardOptions {
  cardId: string;
  createdAt?: string;
  allowDraft?: boolean;
  extraRemainingQuestions?: string[];
  userStatements?: string[];
}

/**
 * 검증된 SonarSessionState + Grounding 기록에서 단일 ExplorationCard 데이터를 생성한다.
 * - S1 가드: aborted 상태이거나 allowDraft=false 상태에서 direction.confirmed !== true이면 거부한다.
 * - S3 추적성: 외부 출처는 LLM 자유 텍스트가 아니라 groundingMetadata 추출 결과에서 직접 연결한다.
 */
export function buildExplorationCardFromState(
  state: SonarSessionState,
  groundingRecords: ExtractedGrounding[],
  options: BuildCardOptions,
): ExplorationCard {
  if (state.phase === 'aborted') {
    throw new Error('Cannot generate Exploration Card for an aborted session (S1 / EC-001).');
  }
  if (!options.allowDraft && !state.direction.confirmed) {
    throw new Error(
      'Cannot generate final Exploration Card without explicit user confirmation (direction.confirmed=true).',
    );
  }
  if (state.direction.selectedTopics.length === 0) {
    throw new Error('At least one selected topic is required to generate an Exploration Card.');
  }
  if (!state.context.originalWish.trim()) {
    throw new Error('originalWish must be recorded in Context before generating an Exploration Card.');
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

  const cardCandidate: ExplorationCard = {
    schemaVersion: '0.2',
    cardId: options.cardId,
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

  return ExplorationCardSchema.parse(cardCandidate);
}

/**
 * 단일 ExplorationCard에서 사용자용 요약(Summary) 블록만 렌더링한다.
 * (TS-6 교훈 반영: 채팅 출력과 저장 파일의 100% 일관성을 위해 도구 반환값에 원문 포함)
 */
export function renderExplorationCardSummary(cardInput: ExplorationCard): string {
  const card = ExplorationCardSchema.parse(cardInput);

  const summaryDiscoveries =
    card.discoveries.length > 0
      ? card.discoveries.map((d) => d.summary).join(' / ')
      : card.metacognitiveChanges.status === 'none'
        ? '새로운 발견 없음 (정상 결과)'
        : '없음 (또는 미확인)';

  const summaryMetacognition =
    card.metacognitiveChanges.status === 'observed'
      ? card.metacognitiveChanges.items
          .map((m) => `${m.topic}: ${m.beforePerception} → ${m.afterPerception}`)
          .join(' / ')
      : card.metacognitiveChanges.status === 'none'
        ? '인식 변화 없음 (정상 결과)'
        : '미확인';

  return [
    '## Summary (사용자용 요약)',
    '',
    `- **최초 소망**: ${card.originalWish}`,
    `- **핵심 발견**: ${summaryDiscoveries}`,
    `- **자기 인식 변화**: ${summaryMetacognition}`,
    `- **선택 방향**: ${card.selectedDirection.selectedTopics.join(', ')}`,
    `- **선택 이유**: ${card.selectedDirection.rationale}`,
  ].join('\n');
}

/**
 * 단일 ExplorationCard 구조화 데이터를 사용자용 요약(Summary) + 8개 필수 상세 섹션 Markdown으로 렌더링한다.
 */
export function renderExplorationCardMarkdown(cardInput: ExplorationCard): string {
  const card = ExplorationCardSchema.parse(cardInput);

  const lines: string[] = [
    `# Exploration Card — ${card.cardId}`,
    '',
    `- 스키마 버전: v${card.schemaVersion}`,
    `- 생성일: ${card.createdAt}`,
    `- 상태: ${card.status === 'confirmed' ? '사용자 선택 확인 완료' : '초안 (수정 가능)'}`,
    '',
    renderExplorationCardSummary(card),
    '',
    '---',
    '',
    '## 1. Original Wish',
    '',
    card.originalWish,
    '',
    '## 2. Context',
    '',
    `- **동기**: ${displayField(card.context.motivation)}`,
    `- **현재 상황**: ${displayField(card.context.currentSituation)}`,
    `- **관련 경험**: ${displayField(card.context.experience)}`,
    `- **제약 조건**: ${displayField(card.context.constraints)}`,
    '',
    '## 3. Exploration Map',
    '',
  ];

  if (card.explorationMap.length === 0) {
    lines.push('- 기록된 탐색 개념 없음 (미확인)');
  } else {
    lines.push(
      '| 개념 | 탐색 전 지식 수준 | 탐색 후 인식 수준 | 실천 경험 | 근거 유형 | 구분 | 연관 개념 |',
    );
    lines.push('|---|---|---|---|---|---|---|');
    for (const item of card.explorationMap) {
      const relations = item.relations?.length ? item.relations.join(', ') : '-';
      const isUserAssessed =
        item.afterKnowledgeLevel !== 'unverified' &&
        (item.evidenceType === 'user_statement' || item.evidenceType === 'user_confirmed');
      const assessmentLabel = !isUserAssessed
        ? '미확인'
        : item.isSelfAssessed
          ? '자기평가'
          : '설명 확인';
      lines.push(
        `| ${item.concept} | ${KNOWLEDGE_LABEL[item.beforeKnowledgeLevel]} | ${KNOWLEDGE_LABEL[item.afterKnowledgeLevel]} | ${PRACTICE_LABEL[item.practiceExperience]} | ${EVIDENCE_LABEL[item.evidenceType]} | ${assessmentLabel} | ${relations} |`,
      );
    }
  }

  lines.push('', '## 4. Discoveries', '');
  if (card.discoveries.length === 0) {
    lines.push(
      card.metacognitiveChanges.status === 'none'
        ? '- 새롭게 발견한 내용 없음 (정상 결과로 기록)'
        : '- 새롭게 발견한 내용 없음 (또는 미확인)',
    );
  } else {
    for (const discovery of card.discoveries) {
      lines.push(`- ${discovery.summary} *(근거: ${EVIDENCE_LABEL[discovery.evidenceType]})*`);
    }
  }

  lines.push('', '## 5. Metacognitive Changes', '');
  if (card.metacognitiveChanges.status === 'observed' && card.metacognitiveChanges.items.length > 0) {
    for (const change of card.metacognitiveChanges.items) {
      lines.push(
        `- **${change.topic}**: ${change.beforePerception} → ${change.afterPerception} *(근거: ${EVIDENCE_LABEL[change.evidenceType]})*`,
      );
    }
  } else if (card.metacognitiveChanges.status === 'none') {
    lines.push('- 탐색 전후 뚜렷한 자기 인식 변화 없음 (정상 결과로 기록)');
  } else {
    lines.push('- 미확인');
  }

  lines.push(
    '',
    '## 6. Selected Direction',
    '',
    `- **관심 영역**: ${card.selectedDirection.areasOfInterest.length > 0 ? card.selectedDirection.areasOfInterest.join(', ') : '미확인'}`,
    `- **선택 주제**: ${card.selectedDirection.selectedTopics.join(', ')}`,
    `- **선택 이유**: ${card.selectedDirection.rationale}`,
    `- **사용자 확인 여부**: ${card.selectedDirection.confirmed ? '확인됨' : '미확인 (초안)'}`,
    '',
    '## 7. Remaining Questions',
    '',
  );

  if (card.remainingQuestions.length === 0) {
    lines.push('- 추가 미확인 사항 없음');
  } else {
    for (const q of card.remainingQuestions) {
      lines.push(`- ${q}`);
    }
  }

  lines.push('', '## 8. References', '', '### 외부 출처 (Google Search Grounding)', '');
  if (card.references.externalSources.length === 0) {
    lines.push('- 확인된 외부 출처 없음 (미확인)');
  } else {
    for (const [idx, src] of card.references.externalSources.entries()) {
      lines.push(`${idx + 1}. [${src.title}](${src.uri})`);
    }
  }

  lines.push('', '### 사용자 진술', '');
  if (card.references.userStatements.length === 0) {
    lines.push('- 기록 없음');
  } else {
    for (const stmt of card.references.userStatements) {
      lines.push(`- ${stmt}`);
    }
  }

  lines.push('', '### 판단 근거', '');
  for (const basis of card.references.judgmentBases) {
    lines.push(`- ${basis}`);
  }

  lines.push('');
  return lines.join('\n');
}

export function sanitizeCardSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'exploration-card';
}

/**
 * Exploration Card Markdown을 대화 원문 로그와 분리된 지정 폴더(기본 outputs/goal-explorations/)에 저장한다.
 */
export async function saveExplorationCardMarkdown(
  card: ExplorationCard,
  outputDir = process.env.GOAL_EXPLORATIONS_DIR
    ? path.resolve(process.env.GOAL_EXPLORATIONS_DIR)
    : path.resolve(process.cwd(), 'outputs', 'goal-explorations'),
): Promise<{ filePath: string; markdown: string; summaryMarkdown: string }> {
  const markdown = renderExplorationCardMarkdown(card);
  const summaryMarkdown = renderExplorationCardSummary(card);
  await fs.mkdir(outputDir, { recursive: true });
  const fileName = `${sanitizeCardSlug(card.cardId)}.md`;
  const filePath = path.resolve(outputDir, fileName);

  const relative = path.relative(outputDir, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid output path outside goal-explorations directory: ${filePath}`);
  }

  await fs.writeFile(filePath, markdown, 'utf-8');
  return { filePath, markdown, summaryMarkdown };
}
