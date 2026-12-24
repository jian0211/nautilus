import { z } from 'zod';
import { saveDirectionNote } from '../domain/directions.js';
import { directionInputSchema, localDate } from '../domain/notes.js';
import { defaultStorage, requireReadable, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  directionId: z.string().optional().describe('이미 있는 방향을 고칠 때만. 새 방향이면 생략'),
  slug: z
    .string()
    .optional()
    .describe('새 방향이면 필수. 짧은 영문 소문자와 하이픈 (예: play-guitar)'),
  title: z.string().optional().describe('고른 방향 한 문장. 새 방향이면 필수'),
  firstWords: z.string().optional().describe('사용자가 처음 한 말 그대로. 새 방향이면 필수'),
  reason: z.string().optional().describe('고른 이유, 사용자의 말'),
  wantedState: z.string().optional().describe('바라는 모습'),
  blocker: z.string().optional().describe('지금 가장 크게 막힌 것'),
  triedFeeling: z.string().optional().describe('작게 해 본 느낌'),
  expectation: z.string().optional().describe('기대하는 것'),
  otherPaths: z.array(z.string()).optional().describe('살펴본 다른 길과 고르지 않은 이유'),
  later: z.array(z.string()).optional().describe('나중에 볼 것'),
  replacesActive: z
    .boolean()
    .optional()
    .describe('사용자가 지금 방향을 이 방향으로 바꾸겠다고 했을 때만 true'),
  drop: z.boolean().optional().describe('사용자가 directionId의 방향을 접겠다고 했을 때만 true'),
});

export function executeSaveDirection(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = directionInputSchema.parse(input);
    const { items, issues } = await storage.readDirections();
    if (!items.some((d) => d.id === parsed.directionId)) requireReadable(issues);
    const { direction, replaced } = saveDirectionNote(parsed, items, localDate(new Date()));
    const saved = await storage.saveDirection(direction);
    // 새 방향은 이미 저장됐다. 실패로 알리면 다시 저장해 둘이 된다. 옛 방향은 다음 턴에 맞춰진다.
    if (replaced) await storage.saveDirection(replaced).catch(() => undefined);
    return { status: 'saved' as const, id: direction.id, ...saved };
  });
}

export const saveDirectionTool: Tool = {
  name: 'save_direction',
  description:
    '사용자가 방향을 고른 다음에만 저장합니다. 있는 방향에 느낌을 더하거나 접을 때도 씁니다. 말하지 않은 칸은 지어내지 말고 생략하세요.',
  parameters,
  execute: (input) => executeSaveDirection(input),
};
