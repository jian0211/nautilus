import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { aboutMeInputSchema, findPending } from '../domain/improvements.js';
import { localDate, NoteError } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  fact: z.string().describe('여러 목표에서 되풀이해 쓰일 사실 한 줄. 300자 이하'),
  proposalId: z.string().optional().describe('about-me 제안을 승인받아 저장할 때 그 제안의 id'),
});

/** 숫자가 이어지면 저장할 때 카드번호로 오인될 수 있어 글자로 바꾼다. */
const requestId = () => randomUUID().replace(/\d/g, (digit) => 'ghijklmnop'.charAt(Number(digit)));

export function executeRequestAboutMe(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = aboutMeInputSchema.parse(input);
    if (await storage.readAboutMeRequest()) {
      throw new NoteError('REQUEST_EXISTS', '이미 확인을 기다리는 사실이 있습니다.');
    }
    if (parsed.proposalId) {
      const { target } = findPending(await storage.readImprovements(), parsed.proposalId);
      if (target !== 'about-me') {
        throw new NoteError('INVALID_INPUT', '나에 대한 사실을 적는 제안이 아닙니다.');
      }
    }
    await storage.saveAboutMeRequest({
      schemaVersion: 1,
      id: requestId(),
      requestedOn: localDate(new Date()),
      ...parsed,
    });
    return { status: 'waiting' as const };
  });
}

export const requestAboutMeTool: Tool = {
  name: 'request_about_me',
  description:
    '나에 대한 사실을 저장해도 되는지 화면으로 묻습니다. 사용자가 버튼을 눌러야 저장되므로, 부른 뒤에는 저장했다고 말하지 말고 화면에서 확인해 달라고 하세요.',
  parameters,
  execute: (input) => executeRequestAboutMe(input),
};
