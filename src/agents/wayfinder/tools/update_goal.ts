import { z } from 'zod';
import { goalUpdateSchema } from '../domain/notes.js';
import {
  findStep,
  howToWork,
  nextSteps,
  updateGoalProgress,
  withoutMinutes,
} from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  startStepId: z.number().int().optional().describe('사용자가 지금 하자고 한 태스크 id'),
  stoppedAt: z
    .object({ stepId: z.number().int(), text: z.string().describe('어디까지 했는지 한 줄') })
    .optional()
    .describe('하던 태스크를 멈출 때'),
  reopenStepId: z.number().int().optional().describe('완료를 취소할 id'),
  addLater: z.string().optional().describe('나중에 할 일 한 줄'),
});

export function executeUpdateGoal(input: unknown, storage = defaultStorage(), now = new Date()) {
  return respond(async () => {
    const parsed = goalUpdateSchema.parse(input);
    const goal = updateGoalProgress(await storage.getGoal(parsed.goalId), parsed, now);
    const { warning } = await storage.saveGoal(goal);
    // 취소한 결과를 이미 받아서 끝낸 태스크가 있으면 사용자에게 알려야 한다.
    const { reopenStepId: id, startStepId } = parsed;
    const alreadyUsedBy = id
      ? goal.steps.filter((s) => s.done && s.waitsFor.includes(id)).map((s) => s.id)
      : undefined;
    return {
      status: 'saved' as const,
      nextSteps: nextSteps(goal).map(withoutMinutes),
      alreadyUsedBy,
      now: startStepId && howToWork(findStep(goal, startStepId)),
      warning,
    };
  });
}

export const updateGoalTool: Tool = {
  name: 'update_goal',
  description:
    '태스크를 시작하거나, 멈춘 곳을 적거나, 완료를 취소합니다. 셋은 한 번에 하나만 됩니다. 하다가 떠오른 일은 나중에 목록에 적습니다. 태스크를 끝내는 것은 finish_step입니다.',
  parameters,
  execute: (input) => executeUpdateGoal(input),
};
