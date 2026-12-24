import { z } from 'zod';
import { respond } from './notes_storage.js';
import { readSkill, SKILL_NAMES, skillsDirFromEnv } from './skill_files.js';
import type { Tool } from './tool.js';

const parameters = z.object({ name: z.enum(SKILL_NAMES).describe('읽을 단계') });

export function executeLoadSkill(input: unknown, dir = skillsDirFromEnv()) {
  return respond(async () => {
    const { name } = parameters.parse(input);
    return { status: 'ok' as const, instructions: await readSkill(dir, name) };
  });
}

export const loadSkillTool: Tool = {
  name: 'load_skill',
  description:
    '한 단계의 진행 방법을 읽습니다. 그 단계의 답을 하기 전에 반드시 부르고, 같은 대화에서는 다시 부르지 않습니다.',
  parameters,
  execute: (input) => executeLoadSkill(input),
};
