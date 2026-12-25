import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeLogClue } from '../log_clue.js';
import { executeProposeImprovement } from '../propose_improvement.js';
import { executeRequestAboutMe } from '../request_about_me.js';
import { codeOf, withStorage } from './test_helpers.js';

const fact = '주말 오전에 시간이 있다';

describe('request_about_me', () => {
  it('요청 번호가 카드번호로 오인되지 않게 숫자를 쓰지 않는다', () =>
    withStorage(async (storage) => {
      await executeRequestAboutMe({ fact: '주말 오전에 시간이 있다' }, storage);
      assert.match((await storage.readAboutMeRequest())?.id ?? '', /^[a-p-]{36}$/);
    }));

  it('확인을 요청할 뿐 저장하지 않고, 요청은 하나만 둔다', () =>
    withStorage(async (storage) => {
      assert.deepEqual(await executeRequestAboutMe({ fact }, storage), { status: 'waiting' });
      assert.deepEqual((await storage.readAboutMe()).facts, []);
      assert.equal((await storage.readAboutMeRequest())?.fact, fact);
      assert.equal(codeOf(await executeRequestAboutMe({ fact }, storage)), 'REQUEST_EXISTS');
    }));

  it('다른 대상의 제안이나 없는 제안과 묶지 않는다', () =>
    withStorage(async (storage) => {
      await executeLogClue(
        { topic: 't', target: 'map-my-steps', what: 'x', explicitComplaint: true },
        storage,
      );
      await executeProposeImprovement({ topic: 't', change: 'x' }, storage);
      assert.equal(
        codeOf(await executeRequestAboutMe({ fact, proposalId: 'p-0001' }, storage)),
        'INVALID_INPUT',
      );
      assert.equal(
        codeOf(await executeRequestAboutMe({ fact, proposalId: 'p-0009' }, storage)),
        'NOT_FOUND',
      );
      assert.equal(await storage.readAboutMeRequest(), undefined);
    }));
});
