import { z } from 'zod';
import { addClue, clueInputSchema } from '../domain/improvements.js';
import { localDate } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  topic: z
    .string()
    .describe(
      '짧은 영문 소문자와 하이픈. 같은 일이면 기록 요약의 knownTopics에 있는 이름을 그대로',
    ),
  target: z
    .string()
    .describe(
      'about-me | instruction | find-what-i-want | sharpen-my-goal | map-my-steps | learn-from-my-goal | new-skill 중 하나',
    ),
  what: z.string().describe('무슨 일이 있었는지 한 줄. 민감한 내용은 빼고'),
  explicitComplaint: z.boolean().describe('사용자가 불편하다고 직접 말했으면 true'),
});

export function executeLogClue(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = clueInputSchema.parse(input);
    const { log, clue } = addClue(await storage.readImprovements(), parsed, localDate(new Date()));
    await storage.saveImprovements(log);
    return { status: 'saved' as const, id: clue.id };
  });
}

export const logClueTool: Tool = {
  name: 'log_clue',
  description:
    '사용자가 방식을 고쳐 달라고 했거나, 같은 배경을 또 설명했거나, 맞는 도움을 못 줬을 때 단서를 남깁니다. 사용자에게 알리지 않아도 됩니다.',
  parameters,
  execute: (input) => executeLogClue(input),
};
