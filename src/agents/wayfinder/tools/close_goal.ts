import { z } from 'zod';
import { closeGoal, goalIdSchema, requireActiveGoal, resultSchema } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const closeInputSchema = z.object({ goalId: goalIdSchema, result: resultSchema });

const parameters = z.object({
  goalId: z.string(),
  result: z.string().describe('done(기준을 채움) | partial(일부만) | stopped(멈춤) 중 하나'),
});

export function executeCloseGoal(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const { goalId, result } = closeInputSchema.parse(input);
    const goal = await storage.getGoal(goalId);
    requireActiveGoal(goal);
    const { warning } = await storage.saveGoal(closeGoal(goal, result, new Date()));
    return { status: 'saved' as const, result, warning };
  });
}

export const closeGoalTool: Tool = {
  name: 'close_goal',
  description:
    '사용자가 회고 없이 목표를 마치겠다고 할 때만 씁니다. done은 사용자가 됐다고 볼 기준을 채웠다고 확인했을 때만 씁니다.',
  parameters,
  execute: (input) => executeCloseGoal(input),
};
