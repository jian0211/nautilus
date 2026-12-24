import { z } from 'zod';
import { NoteError, slugSchema } from './notes.js';

export const TARGETS = [
  'about-me',
  'instruction',
  'find-what-i-want',
  'sharpen-my-goal',
  'map-my-steps',
  'learn-from-my-goal',
  'new-skill',
] as const;

const text = z.string().trim().min(1).max(2000);
const clueId = z.string().regex(/^c-\d{4,}$/);
const proposalId = z.string().regex(/^p-\d{4,}$/);
const target = z.enum(TARGETS);

export const clueInputSchema = z.object({
  topic: slugSchema,
  target,
  what: text,
  explicitComplaint: z.boolean(),
});
export type ClueInput = z.infer<typeof clueInputSchema>;
export const proposalInputSchema = z.object({ topic: slugSchema, change: text });
export type ProposalInput = z.infer<typeof proposalInputSchema>;
export const decisionInputSchema = z.object({
  proposalId,
  decision: z.enum(['approved', 'rejected']),
});
export type DecisionInput = z.infer<typeof decisionInputSchema>;
export const aboutMeInputSchema = z.object({
  fact: z.string().trim().min(1).max(300),
  proposalId: proposalId.optional(),
});

const clueSchema = clueInputSchema.extend({ id: clueId, date: z.string() });
export type Clue = z.infer<typeof clueSchema>;
const proposalSchema = proposalInputSchema.extend({
  id: proposalId,
  date: z.string(),
  target,
  evidenceClueIds: z.array(clueId),
  decision: z.enum(['pending', 'approved', 'rejected']),
  decidedOn: z.string().optional(),
  decidedAtClueId: clueId.optional(),
});
export type Proposal = z.infer<typeof proposalSchema>;

export const improvementLogSchema = z.object({
  schemaVersion: z.literal(1),
  clues: z.array(clueSchema),
  proposals: z.array(proposalSchema),
});
export type ImprovementLog = z.infer<typeof improvementLogSchema>;
export const EMPTY_LOG: ImprovementLog = { schemaVersion: 1, clues: [], proposals: [] };

export const aboutMeSchema = z.object({
  schemaVersion: z.literal(1),
  facts: z.array(z.object({ text: z.string(), approvedOn: z.string() })),
});
export type AboutMe = z.infer<typeof aboutMeSchema>;

export const aboutMeActionSchema = z.enum(['save', 'decline', 'edit']);
export type AboutMeAction = z.infer<typeof aboutMeActionSchema>;
export const aboutMeRequestSchema = aboutMeInputSchema.extend({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  requestedOn: z.string(),
  /** 고른 동작. 중간에 멈추면 이 동작을 마저 끝낸다. */
  chosen: aboutMeActionSchema.optional(),
});
export type AboutMeRequest = z.infer<typeof aboutMeRequestSchema>;

export interface EligibleTopic {
  topic: string;
  target: Clue['target'];
  clues: Array<Pick<Clue, 'id' | 'date' | 'what'>>;
}

const numberOf = (id: string | undefined) => Number(id?.slice(2) ?? 0);
const nextId = (prefix: 'c' | 'p', items: ReadonlyArray<{ id: string }>) =>
  `${prefix}-${String(Math.max(0, ...items.map((i) => numberOf(i.id))) + 1).padStart(4, '0')}`;

export function pendingProposal(log: ImprovementLog): Proposal | undefined {
  return log.proposals.find((p) => p.decision === 'pending');
}

export function knownTopics(log: ImprovementLog): Array<Pick<Clue, 'topic' | 'target'>> {
  return [
    ...new Map(log.clues.map((c) => [c.topic, { topic: c.topic, target: c.target }])).values(),
  ];
}

export function addClue(log: ImprovementLog, input: ClueInput, today: string) {
  const known = knownTopics(log).find((t) => t.topic === input.topic);
  if (known && known.target !== input.target) {
    throw new NoteError(
      'INVALID_INPUT',
      `'${input.topic}'은 이미 '${known.target}'에 대한 단서로 쓰고 있습니다.`,
    );
  }
  const clue: Clue = { id: nextId('c', log.clues), date: today, ...input };
  return { log: { ...log, clues: [...log.clues, clue] }, clue };
}

/** 마지막 결정 뒤에 쌓인 단서만 센다. 결정할 때 이미 있던 단서는 본 것으로 친다. */
export function eligibleTopics(log: ImprovementLog): EligibleTopic[] {
  if (pendingProposal(log)) return [];
  return knownTopics(log).flatMap(({ topic, target }) => {
    const seenUntil = Math.max(
      0,
      ...log.proposals.filter((p) => p.topic === topic).map((p) => numberOf(p.decidedAtClueId)),
    );
    const fresh = log.clues.filter((c) => c.topic === topic && numberOf(c.id) > seenUntil);
    if (fresh.length < 2 && !fresh.some((c) => c.explicitComplaint)) return [];
    return [{ topic, target, clues: fresh.map(({ id, date, what }) => ({ id, date, what })) }];
  });
}

export function addProposal(log: ImprovementLog, input: ProposalInput, today: string) {
  const pending = pendingProposal(log);
  if (pending) {
    throw new NoteError('PENDING_EXISTS', '아직 답을 듣지 못한 제안이 있습니다.', {
      proposalId: pending.id,
    });
  }
  const topic = eligibleTopics(log).find((t) => t.topic === input.topic);
  if (!topic) throw new NoteError('NOT_ELIGIBLE', `제안할 근거가 부족합니다: ${input.topic}`);
  const proposal: Proposal = {
    id: nextId('p', log.proposals),
    date: today,
    ...input,
    target: topic.target,
    evidenceClueIds: topic.clues.map((c) => c.id),
    decision: 'pending',
  };
  return {
    log: { ...log, proposals: [...log.proposals, proposal] },
    proposal,
    evidence: topic.clues,
  };
}

export function findPending(log: ImprovementLog, id: string): Proposal {
  const proposal = log.proposals.find((p) => p.id === id);
  if (!proposal) throw new NoteError('NOT_FOUND', `제안을 찾을 수 없습니다: ${id}`);
  if (proposal.decision !== 'pending') {
    throw new NoteError('ALREADY_DECIDED', `이미 결정한 제안입니다: ${id}`);
  }
  return proposal;
}

export function settleProposal(log: ImprovementLog, input: DecisionInput, today: string) {
  const current = findPending(log, input.proposalId);
  const proposal: Proposal = {
    ...current,
    decision: input.decision,
    decidedOn: today,
    decidedAtClueId: log.clues.at(-1)?.id,
  };
  return {
    log: { ...log, proposals: log.proposals.map((p) => (p.id === current.id ? proposal : p)) },
    proposal,
  };
}
