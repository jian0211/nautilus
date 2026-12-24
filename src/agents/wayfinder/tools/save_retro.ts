import { z } from 'zod';
import { type EligibleTopic, eligibleTopics } from '../domain/improvements.js';
import { closeGoal, createRetro, localDate, NoteError, retroInputSchema } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  result: z.string().describe('done(기준을 채움) | partial(일부만) | stopped(멈춤) 중 하나'),
  remained: z.string().describe('실제로 생긴 결과물이나 달라진 점'),
  movedBy: z
    .object({ text: z.string(), guess: z.boolean().describe('AI의 짐작이면 true') })
    .optional()
    .describe('움직이게 한 것. 드러나지 않으면 생략'),
  stoppedBy: z
    .object({ text: z.string(), guess: z.boolean().describe('AI의 짐작이면 true') })
    .optional()
    .describe('멈추게 한 것. 드러나지 않으면 생략'),
  changeNext: z
    .object({ text: z.string(), suggestedByAi: z.boolean().describe('AI가 제안했으면 true') })
    .describe('다음에 바꿀 하나'),
  quotes: z.array(z.string()).describe('단서가 되는 사용자의 말 그대로, 0~3개. 하나에 300자 이하'),
});

export function executeSaveRetro(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = retroInputSchema.parse(input);
    const goal = await storage.getGoal(parsed.goalId);
    if (await storage.readRetro(goal.id)) {
      throw new NoteError('ALREADY_EXISTS', '이 목표의 회고가 이미 있습니다.');
    }
    const now = new Date();
    const saved = await storage.saveRetro(createRetro(parsed, localDate(now)), goal.title);
    // 회고는 이미 저장됐다. 목표를 닫지 못해도 다음 턴에 회고에 맞춰 닫힌다.
    await storage.saveGoal(closeGoal(goal, parsed.result, now)).catch(() => undefined);
    // 회고는 이미 저장됐다. 개선 기록을 못 읽는다고 실패로 알리면 다시 저장하려다 막힌다.
    const topics = await storage.readImprovements().then(eligibleTopics, (): EligibleTopic[] => []);
    return { status: 'saved' as const, eligibleTopics: topics, ...saved };
  });
}

export const saveRetroTool: Tool = {
  name: 'save_retro',
  description:
    '회고 카드가 완성됐을 때 저장하고 목표를 닫습니다. eligibleTopics가 있으면 그 근거로 개선 제안을 하나 할 수 있습니다.',
  parameters,
  execute: (input) => executeSaveRetro(input),
};
