import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, upsertExplorationMapItem } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const upsertExplorationConceptSchema = z.object({
  concept: z.string().describe('탐색 개념 이름'),
  knowledgeLevel: z
    .enum(['known', 'vague', 'unknown_before', 'unverified'])
    .describe(
      '현재 확인된 지식 수준 (known=아는 것, vague=어렴풋이 아는 것, unknown_before=탐색 전 몰랐던 것, unverified=미확인). 사용자 반응 전에는 반드시 unverified 사용',
    ),
  beforeKnowledgeLevel: z
    .enum(['known', 'vague', 'unknown_before', 'unverified'])
    .optional()
    .describe(
      '탐색 이전의 최초 지식 수준을 명시할 때 사용 (예: "처음 알았다"면 unknown_before, 설명 후 현재 수준은 knowledgeLevel="vague" 또는 "unknown_before")',
    ),
  practiceExperience: z
    .enum(['experienced', 'tried_hard', 'none', 'unverified'])
    .optional()
    .describe(
      '실천 경험 (experienced=경험 있음, tried_hard=시도했으나 어려움, none=경험 없음, unverified=미확인). 사용자 진술 전에는 반드시 unverified',
    ),
  evidenceType: z
    .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
    .describe('판단 근거 유형 (사용자 확인 전 신규 제안 개념은 unverified)'),
  isSelfAssessed: z
    .boolean()
    .optional()
    .describe('사용자 자기평가 기반이면 true, 자신의 말로 설명 확인을 거쳤으면 false'),
  sourceRef: z.string().optional().describe('관련 외부 출처 도메인/제목 참조 (URL 지어내기 금지)'),
  relations: z.array(z.string()).optional().describe('연관 개념 목록'),
});

export type UpsertExplorationConceptInput = z.infer<typeof upsertExplorationConceptSchema>;

export function executeUpsertExplorationConcept(
  input: UpsertExplorationConceptInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const next = upsertExplorationMapItem(current, input);
  writeGoalExplorerState(toolContext, next);
  return {
    status: 'upserted' as const,
    mapSize: next.explorationMap.length,
    item: next.explorationMap.find(
      (m) => m.concept.toLowerCase() === input.concept.trim().toLowerCase(),
    ),
  };
}

export const upsertExplorationConceptTool = new FunctionTool({
  name: 'upsert_exploration_concept',
  description:
    'Exploration Map에 개념의 지식 수준(탐색 전후 자동 보존), 실천 경험, 근거 유형, 자기평가 여부를 추가·수정합니다. 사용자 확인 전 새로 제안하는 개념은 반드시 knowledgeLevel="unverified", practiceExperience="unverified", evidenceType="unverified"로 등록하세요. 사용자가 "처음 알았다"고 한 개념은 beforeKnowledgeLevel="unknown_before"로 지정하고 대화 설명만으로 known으로 과대 분류하지 마세요.',
  parameters: upsertExplorationConceptSchema,
  execute: (input, toolContext) => executeUpsertExplorationConcept(input, toolContext),
});
