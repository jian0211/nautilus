import type { AboutMeAction, AboutMeRequest } from '../domain/improvements.js';
import { settleProposal } from '../domain/improvements.js';
import { localDate, NoteError } from '../domain/notes.js';
import type { AboutMeResult } from '../domain/voyage_snapshot.js';
import type { NotesStorage } from './notes_storage.js';

const OUTCOMES = { save: 'saved', decline: 'declined', edit: 'editing' } as const;

/** 고른 동작을 먼저 적는다. 여기서 멈춰도 다음에 같은 동작으로 끝난다. */
export async function chooseAboutMe(
  storage: NotesStorage,
  id: string,
  action: AboutMeAction,
): Promise<void> {
  const request = await storage.readAboutMeRequest();
  if (!request || request.id !== id) {
    throw new NoteError('NOT_FOUND', '확인할 내용이 이미 처리됐습니다.');
  }
  if (request.chosen && request.chosen !== action) {
    throw new NoteError('ALREADY_DECIDED', '이미 고른 동작을 처리하고 있습니다.');
  }
  await storage.saveAboutMeRequest({ ...request, chosen: action });
}

/** 고른 동작을 끝까지 한다. 어느 단계 뒤에 멈춰도 다시 부르면 결과가 같다. */
export async function finishAboutMe(
  storage: NotesStorage,
  record: (result: AboutMeResult) => Promise<void>,
): Promise<void> {
  const request = await storage.readAboutMeRequest();
  if (!request?.chosen) return;
  if (request.chosen === 'save') await saveFact(storage, request.fact);
  if (request.chosen !== 'edit') await settle(storage, request);
  await record({ fact: request.fact, outcome: OUTCOMES[request.chosen] });
  await storage.deleteAboutMeRequest();
}

async function saveFact(storage: NotesStorage, fact: string): Promise<void> {
  const aboutMe = await storage.readAboutMe();
  if (aboutMe.facts.some((f) => f.text === fact)) return;
  const added = { text: fact, approvedOn: localDate(new Date()) };
  await storage.saveAboutMe({ ...aboutMe, facts: [...aboutMe.facts, added] });
}

async function settle(storage: NotesStorage, request: AboutMeRequest): Promise<void> {
  const { proposalId } = request;
  if (!proposalId) return;
  const log = await storage.readImprovements();
  if (log.proposals.find((p) => p.id === proposalId)?.decision !== 'pending') return;
  const decision = request.chosen === 'save' ? 'approved' : 'rejected';
  const settled = settleProposal(log, { proposalId, decision }, localDate(new Date()));
  await storage.saveImprovements(settled.log);
}
