import { z } from 'zod';
import { addProposal, proposalInputSchema } from '../domain/improvements.js';
import { localDate } from '../domain/notes.js';
import { defaultStorage, respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const parameters = z.object({
  topic: z.string().describe('save_retro가 돌려준 eligibleTopics의 topic'),
  change: z.string().describe('무엇을 어떻게 바꿀지'),
});

export function executeProposeImprovement(input: unknown, storage = defaultStorage()) {
  return respond(async () => {
    const parsed = proposalInputSchema.parse(input);
    const current = await storage.readImprovements();
    const { log, proposal, evidence } = addProposal(current, parsed, localDate(new Date()));
    await storage.saveImprovements(log);
    return { status: 'saved' as const, proposalId: proposal.id, target: proposal.target, evidence };
  });
}

export const proposeImprovementTool: Tool = {
  name: 'propose_improvement',
  description:
    '회고를 저장한 바로 뒤, eligibleTopics에 있는 것 중 하나만 제안으로 기록합니다. 돌려받은 evidence로 근거를 말하세요.',
  parameters,
  execute: (input) => executeProposeImprovement(input),
};
