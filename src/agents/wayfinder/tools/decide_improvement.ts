import { z } from 'zod';
import { decisionInputSchema, findPending, settleProposal } from '../domain/improvements.js';
import { localDate, NoteError } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  proposalId: z.string(),
  decision: z.string().describe('approved | rejected 중 하나. 사용자가 분명히 답했을 때만'),
});

export function executeDecideImprovement(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = decisionInputSchema.parse(input);
    const current = await storage.readImprovements();
    const { target } = findPending(current, parsed.proposalId);
    if ((await storage.readAboutMeRequest())?.proposalId === parsed.proposalId) {
      throw new NoteError('REQUEST_EXISTS', '화면의 확인 버튼을 기다리고 있습니다.');
    }
    if (target === 'about-me' && parsed.decision === 'approved') {
      throw new NoteError(
        'ABOUT_ME_NOT_SAVED',
        'request_about_me로 확인을 받으면 승인으로 기록됩니다.',
      );
    }
    const { log, proposal } = settleProposal(current, parsed, localDate(new Date()));
    await storage.saveImprovements(log);
    return { status: 'saved' as const, target, change: proposal.change };
  });
}

export const decideImprovementTool: Tool = {
  name: 'decide_improvement',
  description:
    '개선 제안에 대한 사용자의 답을 기록합니다. about-me 제안을 승인하면 이 도구 대신 request_about_me를 씁니다.',
  parameters,
  execute: (input) => executeDecideImprovement(input),
};
