import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, type GoalExplorerSessionState } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const updateContextSchema = z.object({
  originalWish: z.string().optional().describe('사용자의 최초 소망 원문 요약'),
  motivation: z.string().optional().describe('동기'),
  currentSituation: z.string().optional().describe('현재 상황'),
  experience: z.string().optional().describe('관련 경험'),
  constraints: z.string().optional().describe('시간·환경 등 관련 제약 조건'),
});

export type UpdateContextInput = z.infer<typeof updateContextSchema>;

export function executeUpdateContext(
  input: UpdateContextInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const next: GoalExplorerSessionState = {
    ...current,
    context: {
      originalWish: input.originalWish ?? current.context.originalWish,
      motivation: input.motivation ?? current.context.motivation,
      currentSituation: input.currentSituation ?? current.context.currentSituation,
      experience: input.experience ?? current.context.experience,
      constraints: input.constraints ?? current.context.constraints,
    },
  };
  writeGoalExplorerState(toolContext, next);
  return { status: 'updated' as const, phase: next.phase, context: next.context };
}

export const updateContextTool = new FunctionTool({
  name: 'update_context',
  description:
    '사용자의 최초 소망, 동기, 현재 상황, 관련 경험, 제약 조건을 Context 상태에 저장·갱신합니다. 확인되지 않은 필드는 생략하거나 "unverified"로 유지하세요.',
  parameters: updateContextSchema,
  execute: (input, toolContext) => executeUpdateContext(input, toolContext),
});
