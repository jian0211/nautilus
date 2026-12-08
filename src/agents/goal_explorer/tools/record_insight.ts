import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, type GoalExplorerSessionState } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const recordInsightSchema = z.object({
  discoverySummary: z.string().optional().describe('새롭게 발견한 지식이나 관점 (발견이 없으면 생략)'),
  metacognitiveTopic: z.string().optional().describe('자기 인식 변화 주제'),
  beforePerception: z.string().optional().describe('탐색 이전 인식'),
  afterPerception: z.string().optional().describe('탐색 이후 인식'),
  evidenceType: z
    .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
    .describe('근거 유형'),
  noChangeObserved: z
    .boolean()
    .optional()
    .describe('사용자가 새로운 발견이나 인식 변화가 없다고 밝힌 경우 true'),
});

export type RecordInsightInput = z.infer<typeof recordInsightSchema>;

export function executeRecordInsight(
  input: RecordInsightInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const discoveries = input.discoverySummary
    ? [
        ...current.insights.discoveries,
        { summary: input.discoverySummary.trim(), evidenceType: input.evidenceType },
      ]
    : current.insights.discoveries;

  const metacognitiveChanges =
    input.metacognitiveTopic && input.beforePerception && input.afterPerception
      ? [
          ...current.insights.metacognitiveChanges,
          {
            topic: input.metacognitiveTopic.trim(),
            beforePerception: input.beforePerception.trim(),
            afterPerception: input.afterPerception.trim(),
            evidenceType: input.evidenceType,
          },
        ]
      : current.insights.metacognitiveChanges;

  const next: GoalExplorerSessionState = {
    ...current,
    insights: {
      discoveries,
      metacognitiveChanges,
      noChangeObserved: input.noChangeObserved ?? current.insights.noChangeObserved,
    },
  };
  writeGoalExplorerState(toolContext, next);
  return { status: 'recorded' as const, insights: next.insights };
}

export const recordInsightTool = new FunctionTool({
  name: 'record_insight',
  description:
    '새롭게 발견한 지식/관점이나 탐색 전후 자기 인식 변화를 Insights 상태에 기록합니다. 새로운 발견이나 인식 변화가 없는 경우(EC-003)에는 discoverySummary를 빈 문구로 채우지 말고 생략한 채 noChangeObserved=true만 기록하세요.',
  parameters: recordInsightSchema,
  execute: (input, toolContext) => executeRecordInsight(input, toolContext),
});
