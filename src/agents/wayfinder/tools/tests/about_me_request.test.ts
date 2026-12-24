import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AboutMeAction } from '../../domain/improvements.js';
import type { AboutMeResult } from '../../domain/voyage_snapshot.js';
import { chooseAboutMe, finishAboutMe } from '../about_me_request.js';
import { executeLogClue } from '../log_clue.js';
import type { NotesStorage } from '../notes_storage.js';
import { executeProposeImprovement } from '../propose_improvement.js';
import { executeRequestAboutMe } from '../request_about_me.js';
import { hasCode, withStorage } from './test_helpers.js';

const fact = '주말 오전에 시간이 있다';
async function ask(storage: NotesStorage): Promise<string> {
  await executeLogClue(
    { topic: 't', target: 'about-me', what: 'x', explicitComplaint: true },
    storage,
  );
  await executeProposeImprovement({ topic: 't', change: '적어 두기' }, storage);
  await executeRequestAboutMe({ fact, proposalId: 'p-0001' }, storage);
  return (await storage.readAboutMeRequest())?.id ?? '';
}
const EXPECTED: Array<[AboutMeAction, AboutMeResult['outcome'], number, string]> = [
  ['save', 'saved', 1, 'approved'],
  ['decline', 'declined', 0, 'rejected'],
  ['edit', 'editing', 0, 'pending'],
];

describe('about_me 확인', () => {
  for (const [action, outcome, facts, decision] of EXPECTED) {
    it(`${action}: 어느 단계 뒤에 멈춰도 이어서 같은 결과로 끝난다`, async () => {
      for (const failing of [
        'none',
        'saveAboutMe',
        'saveImprovements',
        'record',
        'deleteAboutMeRequest',
      ] as const) {
        await withStorage(async (storage) => {
          const id = await ask(storage);
          const results: AboutMeResult[] = [];
          const record = async (r: AboutMeResult) => {
            results.push(r);
            if (failing === 'record' && results.length === 1) throw new Error('멈춤');
          };
          await chooseAboutMe(storage, id, action);
          if (failing !== 'none' && failing !== 'record') {
            const original = storage[failing];
            // 쓰기는 됐지만 그 직후에 멈춘 상황
            Object.assign(storage, {
              [failing]: async (value: never) => {
                Object.assign(storage, { [failing]: original });
                if (failing !== 'deleteAboutMeRequest') await original.call(storage, value);
                throw new Error('멈춤');
              },
            });
          }
          await finishAboutMe(storage, record).catch(() => undefined);
          await finishAboutMe(storage, record);
          assert.equal((await storage.readAboutMe()).facts.length, facts, failing);
          assert.equal(
            (await storage.readImprovements()).proposals[0]?.decision,
            decision,
            failing,
          );
          assert.equal(await storage.readAboutMeRequest(), undefined, failing);
          assert.deepEqual(results.at(-1), { fact, outcome }, failing);
        });
      }
    });
  }

  it('고른 뒤에는 다른 동작으로 바꾸지 않고, 지난 요청의 버튼은 받지 않는다', () =>
    withStorage(async (storage) => {
      const id = await ask(storage);
      await assert.rejects(chooseAboutMe(storage, 'old', 'save'), hasCode('NOT_FOUND'));
      await chooseAboutMe(storage, id, 'save');
      await assert.rejects(chooseAboutMe(storage, id, 'decline'), hasCode('ALREADY_DECIDED'));
      await chooseAboutMe(storage, id, 'save');
    }));

  it('아무것도 고르지 않았으면 그대로 둔다', () =>
    withStorage(async (storage) => {
      await ask(storage);
      await finishAboutMe(storage, () => assert.fail());
      assert.ok(await storage.readAboutMeRequest());
    }));
});
