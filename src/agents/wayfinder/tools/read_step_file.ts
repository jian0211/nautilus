import { z } from 'zod';
import { NoteError, stepRefSchema } from '../domain/notes.js';
import { findStep } from '../domain/steps.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({ goalId: z.string(), stepId: z.number().int() });

export function executeReadStepFile(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const { goalId, stepId } = stepRefSchema.parse(input);
    findStep(await storage.getGoal(goalId), stepId);
    const files = await storage.listStepFiles(goalId);
    if (!files.includes(stepId)) {
      throw new NoteError('NO_FILE', `저장한 결과물이 없습니다: ${stepId}번`);
    }
    return { status: 'ok' as const, markdown: await storage.readStepFile(goalId, stepId) };
  });
}

export const readStepFileTool: Tool = {
  name: 'read_step_file',
  description:
    '저장해 둔 결과물의 본문을 읽습니다. 기록 요약에서 result.file이 있거나 hasDraft가 true인 태스크만 있습니다.',
  parameters,
  execute: (input) => executeReadStepFile(input),
};
