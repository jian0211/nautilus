import { z } from 'zod';
import { goalIdSchema } from '../domain/notes.js';
import { withoutMinutes } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
});

export function executeReadGoal(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const { goalId } = z.object({ goalId: goalIdSchema }).parse(input);
    const goal = await storage.getGoal(goalId);
    return {
      status: 'ok' as const,
      goal: { ...goal, steps: goal.steps.map(withoutMinutes) },
      retro: await storage.readRetro(goalId),
    };
  });
}

export const readGoalTool: Tool = {
  name: 'read_goal',
  description: '기록 요약에 없는 자세한 내용이 필요할 때 목표 하나를 읽습니다.',
  parameters,
  execute: (input) => executeReadGoal(input),
};
