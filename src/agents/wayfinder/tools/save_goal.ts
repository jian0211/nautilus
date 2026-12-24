import { z } from 'zod';
import { goalInputSchema, localDate, NoteError, saveGoalCard } from '../domain/notes.js';
import { defaultStorage, requireReadable, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string().optional().describe('이미 있는 목표의 카드를 고칠 때만. 새 목표면 생략'),
  slug: z
    .string()
    .optional()
    .describe('새 목표면 필수. 짧은 영문 소문자와 하이픈 (예: guitar-one-song)'),
  title: z.string().describe('언제까지 무엇을 이루는지 한 문장'),
  directionId: z.string().optional().describe('이어진 방향의 id'),
  card: z.object({
    why: z.string().optional().describe('이루면 나에게 달라지는 것. 모르면 생략'),
    result: z.string().describe('끝나면 남는 것'),
    doneCriteria: z.string().describe('됐다고 볼 기준'),
    notNow: z
      .array(
        z.object({ text: z.string(), suggestedByAi: z.boolean().describe('AI가 제안했으면 true') }),
      )
      .describe('이번에 안 할 것'),
    conditions: z.array(z.string()).describe('쓸 수 있는 시간 같은 조건. 없으면 빈 배열'),
    biggerGoal: z.string().optional().describe('더 큰 목표의 첫 조각일 때 그 큰 목표'),
  }),
});

export function executeSaveGoal(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = goalInputSchema.parse(input);
    const { items, issues } = await storage.readGoals();
    if (parsed.goalId) await storage.getGoal(parsed.goalId);
    else requireReadable(issues);
    if (parsed.directionId) {
      const directions = await storage.readDirections();
      if (!directions.items.some((d) => d.id === parsed.directionId)) {
        requireReadable(directions.issues);
        throw new NoteError('NOT_FOUND', `방향을 찾을 수 없습니다: ${parsed.directionId}`);
      }
    }
    const taken = new Set(await storage.listGoalIds());
    const goal = saveGoalCard(parsed, items, taken, localDate(new Date()));
    return { status: 'saved' as const, goalId: goal.id, ...(await storage.saveGoal(goal)) };
  });
}

export const saveGoalTool: Tool = {
  name: 'save_goal',
  description:
    '왜와 끝이 또렷해져 목표 카드가 완성됐을 때 저장합니다. 진행 중인 다른 목표가 있으면 거절됩니다. 고칠 때는 기록 요약의 card에서 바뀌지 않은 칸도 그대로 보내세요. 이유를 모르게 됐으면 why에 "아직 모름"이라고 적습니다.',
  parameters,
  execute: (input) => executeSaveGoal(input),
};
