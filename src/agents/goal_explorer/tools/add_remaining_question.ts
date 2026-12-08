import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, type GoalExplorerSessionState } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const addRemainingQuestionSchema = z.object({
  question: z.string().min(1).describe('미확인 항목 또는 후속 탐색 질문'),
});

export type AddRemainingQuestionInput = z.infer<typeof addRemainingQuestionSchema>;

export function executeAddRemainingQuestion(
  input: AddRemainingQuestionInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const trimmed = input.question.trim();
  const nextQuestions = Array.from(new Set([...current.remainingQuestions, trimmed]));
  const next: GoalExplorerSessionState = { ...current, remainingQuestions: nextQuestions };
  writeGoalExplorerState(toolContext, next);
  return { status: 'added' as const, remainingQuestions: nextQuestions };
}

export const addRemainingQuestionTool = new FunctionTool({
  name: 'add_remaining_question',
  description: '아직 확인되지 않았거나 추후 후속 탐색이 필요한 질문을 Remaining Questions에 추가합니다.',
  parameters: addRemainingQuestionSchema,
  execute: (input, toolContext) => executeAddRemainingQuestion(input, toolContext),
});
