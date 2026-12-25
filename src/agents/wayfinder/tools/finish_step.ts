import { z } from 'zod';
import { finishInputSchema } from '../domain/notes.js';
import { finishStep, nextSteps, withoutMinutes } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  stepId: z.number().int(),
  summary: z.array(z.string()).describe('무엇이 정해졌거나 만들어졌는지 1~3줄'),
  where: z
    .string()
    .optional()
    .describe(
      '이 앱 밖에 있는 결과물의 파일 이름이나 링크. save_step_file로 저장한 것은 적지 않음',
    ),
  handOff: z.string().optional().describe('다음 태스크가 알아야 할 것'),
});

export function executeFinishStep(input: unknown, storage = defaultStorage(), now = new Date()) {
  return respond(async () => {
    const parsed = finishInputSchema.parse(input);
    const before = await storage.getGoal(parsed.goalId);
    const files = await storage.listStepFiles(before.id);
    const file = files.includes(parsed.stepId) ? `steps/${parsed.stepId}.md` : undefined;
    const goal = finishStep(before, parsed, file, now);
    const { warning } = await storage.saveGoal(goal);
    return {
      status: 'saved' as const,
      nextSteps: nextSteps(goal).map(withoutMinutes),
      allDone: goal.steps.every((s) => s.done),
      warning,
    };
  });
}

export const finishStepTool: Tool = {
  name: 'finish_step',
  description:
    '태스크를 결과와 함께 끝냅니다. 결과를 보여 주고 사용자가 맞다고 한 뒤에만 부릅니다. 끝난 태스크에 다시 부르면 결과만 바뀌므로 남길 칸을 모두 보냅니다.',
  parameters,
  execute: (input) => executeFinishStep(input),
};
