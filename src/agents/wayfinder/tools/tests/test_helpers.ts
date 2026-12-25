import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  type Direction,
  type Goal,
  NoteError,
  type Retro,
  type Step,
  type StepInput,
} from '../../domain/notes.js';
import { NotesStorage } from '../notes_storage.js';

export const GOAL_ID = '2027-01-04-empty-closet';

export function step(id: number, extra: Partial<StepInput> = {}): StepInput {
  return {
    id,
    owner: 'me',
    title: `옷장 ${id}번 칸 비우기`,
    group: 'first',
    waitsFor: [],
    doneWhen: '칸이 비어 있다',
    ...extra,
  };
}

/** 저장된 태스크 */
export const saved = (id: number, extra: Partial<Step> = {}): Step => ({
  ...step(id),
  done: false,
  ...extra,
});

export function goal(extra: Partial<Goal> = {}): Goal {
  return {
    schemaVersion: 2,
    id: GOAL_ID,
    title: '1월 17일까지 옷장을 반으로 줄인다',
    status: 'active',
    createdOn: '2027-01-04',
    card: {
      why: '아침마다 옷을 못 찾아서',
      result: '반만 찬 옷장',
      doneCriteria: '옷걸이가 20개 이하다',
      notNow: [{ text: '책장 정리', suggestedByAi: true }],
      conditions: ['주말 오전'],
    },
    sharedInfo: [],
    steps: [],
    lastStepId: 0,
    later: [],
    ...extra,
  };
}

export function direction(extra: Partial<Direction> = {}): Direction {
  return {
    schemaVersion: 1,
    id: '0001-light-home',
    title: '가벼운 집에서 살기',
    status: 'active',
    createdOn: '2027-01-02',
    firstWords: '집이 답답해',
    otherPaths: [],
    later: [],
    ...extra,
  };
}

export function retro(extra: Partial<Retro> = {}): Retro {
  return {
    schemaVersion: 1,
    goalId: GOAL_ID,
    createdOn: '2027-01-17',
    result: 'partial',
    remained: '나눔 상자 하나',
    changeNext: { text: '남길 기준부터 정하기', suggestedByAi: true },
    quotes: ['버리려니 아까웠어'],
    ...extra,
  };
}

export async function withStorage(
  run: (storage: NotesStorage, root: string) => Promise<void>,
): Promise<void> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wayfinder-'));
  try {
    await run(new NotesStorage(root), root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

export async function breakFile(root: string, relative: string): Promise<void> {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '{ 깨진 기록');
}

/** 거절된 결과의 코드. 저장됐으면 undefined. */
export function codeOf(result: object): unknown {
  return 'code' in result ? result.code : undefined;
}

export const hasCode = (code: string) => (err: unknown) =>
  err instanceof NoteError && err.code === code;
