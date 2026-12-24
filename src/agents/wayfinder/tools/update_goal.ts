import { z } from 'zod';
import { goalUpdateSchema } from '../domain/notes.js';
import { nextSteps, updateGoalProgress } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  completeStepId: z
    .number()
    .int()
    .optional()
    .describe('사용자의 말이 태스크의 끝을 채울 때 완료할 id'),
  reopenStepId: z.number().int().optional().describe('완료를 취소할 id'),
  addLater: z.string().optional().describe('나중에 할 일 한 줄'),
});

export function executeUpdateGoal(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = goalUpdateSchema.parse(input);
    const goal = updateGoalProgress(await storage.getGoal(parsed.goalId), parsed);
    const { warning } = await storage.saveGoal(goal);
    return {
      status: 'saved' as const,
      nextSteps: nextSteps(goal),
      allDone: goal.steps.length > 0 && goal.steps.every((s) => s.done),
      warning,
    };
  });
}

export const updateGoalTool: Tool = {
  name: 'update_goal',
  description: '태스크를 완료하거나 취소하고, 하다가 떠오른 일을 나중에 목록에 적습니다.',
  parameters,
  execute: (input) => executeUpdateGoal(input),
};
