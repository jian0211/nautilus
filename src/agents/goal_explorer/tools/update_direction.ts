import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, type GoalExplorerSessionState } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const updateDirectionSchema = z.object({
  areasOfInterest: z.array(z.string()).optional().describe('관심 영역 목록'),
  selectedTopics: z.array(z.string()).optional().describe('사용자가 선택한 주제 목록 (우선순위 순)'),
  rationale: z.string().optional().describe('사용자가 밝힌 선택 이유'),
  confirmed: z
    .boolean()
    .describe('사용자가 명시적으로 방향 선택을 확정했는지 여부 (미확인 시 반드시 false)'),
});

export type UpdateDirectionInput = z.infer<typeof updateDirectionSchema>;

export function executeUpdateDirection(
  input: UpdateDirectionInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const next: GoalExplorerSessionState = {
    ...current,
    direction: {
      areasOfInterest: input.areasOfInterest ?? current.direction.areasOfInterest,
      selectedTopics: input.selectedTopics ?? current.direction.selectedTopics,
      rationale: input.rationale ?? current.direction.rationale,
      confirmed: input.confirmed,
    },
  };
  writeGoalExplorerState(toolContext, next);
  return { status: 'updated' as const, direction: next.direction };
}

export const updateDirectionTool = new FunctionTool({
  name: 'update_direction',
  description:
    '사용자의 관심 영역, 선택 주제, 선택 이유, 그리고 사용자 명시적 확인 여부(confirmed)를 Direction 상태에 기록합니다. 사용자가 최종 확정 의사를 명시하기 전에는 반드시 confirmed=false로 설정하세요.',
  parameters: updateDirectionSchema,
  execute: (input, toolContext) => executeUpdateDirection(input, toolContext),
});
