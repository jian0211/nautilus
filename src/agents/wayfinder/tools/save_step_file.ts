import { z } from 'zod';
import { requireActiveGoal, stepFileInputSchema } from '../domain/notes.js';
import { markStarted, requireOpen } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  goalId: z.string(),
  stepId: z.number().int(),
  markdown: z.string().describe('결과물 전체. 첫 줄은 "# 제목". 10,000자까지'),
});

export function executeSaveStepFile(input: unknown, storage = defaultStorage(), now = new Date()) {
  return respond(async () => {
    const { goalId, stepId, markdown } = stepFileInputSchema.parse(input);
    const goal = await storage.getGoal(goalId);
    requireActiveGoal(goal);
    const step = requireOpen(goal, stepId);
    const file = await storage.saveStepFile(goalId, stepId, markdown);
    const started = markStarted(goal, stepId, now);
    const byGuide = step.owner === 'ai' && step.runsIn === 'here';
    const next = byGuide
      ? `본문을 대화에 다시 쓰지 마세요. 아래 "결과물 보기"에서 읽어 봐 달라고 하고, 확인할 것을 말하세요: ${step.checkFor ?? step.doneWhen}. 사용자가 읽고 괜찮다고 하기 전에는 끝내지 않습니다.`
      : '저장했습니다. 바뀐 점을 짧게 말하고 아래 "결과물 보기"에서 볼 수 있다고 알려 주세요.';
    if (started === goal) return { status: 'saved' as const, file, next };
    // 글은 이미 저장했다. 시작 시각을 못 적었다고 저장하지 않은 것처럼 답하지 않는다.
    const warning = await storage.saveGoal(started).then(
      (saved) => saved.warning,
      () => '글은 저장했지만 시작 시각은 적지 못했습니다.',
    );
    return { status: 'saved' as const, file, next, warning };
  });
}

export const saveStepFileTool: Tool = {
  name: 'save_step_file',
  description:
    '태스크를 하며 만든 글을 파일로 저장합니다. 이미 있으면 덮어쓰므로 전체를 보냅니다. 다른 곳에 있는 문서는 저장하지 말고 finish_step의 where에 위치만 적습니다.',
  parameters,
  execute: (input) => executeSaveStepFile(input),
};
