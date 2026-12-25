import { z } from 'zod';
import { stepsInputSchema } from '../domain/notes.js';
import { listSteps } from '../domain/notes_renderer.js';
import { replaceSteps } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  sharedInfo: z
    .array(z.string())
    .describe('여러 태스크가 함께 쓰는 정보, 아직 모르는 것, 가정한 것'),
  steps: z.array(
    z.object({
      id: z
        .number()
        .int()
        .describe('1부터. 다시 나눌 때 새 태스크는 지금까지 쓴 가장 큰 번호보다 크게'),
      title: z.string().describe('무엇을 가지고 + 어떻게 해서 + 무엇이 남는지'),
      owner: z.string().describe('me(사용자) | ai(길잡이나 다른 AI 도구) 중 하나'),
      group: z.string().describe('first(먼저) | next(그다음) | finish(마무리) 중 하나'),
      waitsFor: z
        .array(z.number().int())
        .describe('먼저 끝나야 할 태스크 id. first는 항상 빈 배열'),
      doneWhen: z.string().describe('완료 목표. 예, 아니요로 답할 수 있게'),
      why: z.string().optional().describe('없으면 목표의 무엇이 안 되는지'),
      aiFirst: z.string().optional().describe('me일 때만. 대화하며 AI가 거들 일과 분량'),
      myPart: z.string().optional().describe('me일 때만. 사용자가 할 일'),
      makes: z.string().optional().describe('ai면 필수. 무엇을 얼마나 만드는지'),
      checkFor: z.string().optional().describe('ai면 필수. 결과를 사용자가 볼 때 살필 한두 가지'),
      runsIn: z
        .string()
        .optional()
        .describe(
          'ai면 필수. here(검색과 글쓰기로 여기서 끝남) | elsewhere(코드나 파일 작업이라 다른 도구에서)',
        ),
    }),
  ),
  later: z.array(z.string()).describe('없어도 목표가 이뤄지는 일. 있던 목록에 더해집니다'),
  dropStepIds: z
    .array(z.number().int())
    .optional()
    .describe('이미 시작했거나 결과가 있는데, 사용자가 빼기로 한 태스크 id'),
});

export function executeSaveSteps(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = stepsInputSchema.parse(input);
    const before = await storage.getGoal(parsed.goalId);
    const drafts = new Set(await storage.listStepFiles(before.id));
    const goal = replaceSteps(before, parsed, drafts);
    const kept = new Set(goal.steps.map((s) => s.id));
    const removedSteps = before.steps
      .filter((s) => !kept.has(s.id))
      .map(({ id, title }) => ({ id, title }));
    const { warning } = await storage.saveGoal(goal);
    return { status: 'saved' as const, removedSteps, show: listSteps(goal.steps), warning };
  });
}

export const saveStepsTool: Tool = {
  name: 'save_steps',
  description:
    '목표를 태스크로 다 나눴을 때 저장합니다. 끝난 태스크는 보내지 않아도 남지만, 보내지 않은 미완료 태스크와 sharedInfo는 빠집니다. 남길 것은 모두 다시 보내세요. 빠진 태스크는 removedSteps로 알려 줍니다. 저장한 뒤에는 show의 목록을 글자 그대로 답에 넣습니다. 목록을 따로 쓰지 않습니다.',
  parameters,
  execute: (input) => executeSaveSteps(input),
};
