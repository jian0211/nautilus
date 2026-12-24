import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeDecideImprovement } from '../decide_improvement.js';
import { executeLogClue } from '../log_clue.js';
import { executeProposeImprovement } from '../propose_improvement.js';
import { executeRequestAboutMe } from '../request_about_me.js';
import { codeOf, withStorage } from './test_helpers.js';

describe('decide_improvement', () => {
  for (const [target, code] of [
    ['map-my-steps', undefined],
    ['about-me', 'ABOUT_ME_NOT_SAVED'],
  ] as const) {
    it(`${target} 제안의 승인을 다룬다`, () =>
      withStorage(async (storage) => {
        await executeLogClue({ topic: 't', target, what: 'x', explicitComplaint: true }, storage);
        await executeProposeImprovement({ topic: 't', change: '바꾸기' }, storage);
        const approve = { proposalId: 'p-0001', decision: 'approved' };
        assert.equal(codeOf(await executeDecideImprovement(approve, storage)), code);
        const decision = (await storage.readImprovements()).proposals[0]?.decision;
        assert.equal(decision, code ? 'pending' : 'approved');
        if (code) {
          const reject = { proposalId: 'p-0001', decision: 'rejected' };
          assert.equal((await executeDecideImprovement(reject, storage)).status, 'saved');
        }
      }));
  }

  it('화면의 확인을 기다리는 제안은 말로 결정하지 않는다', () =>
    withStorage(async (storage) => {
      await executeLogClue(
        { topic: 't', target: 'about-me', what: 'x', explicitComplaint: true },
        storage,
      );
      await executeProposeImprovement({ topic: 't', change: '바꾸기' }, storage);
      await executeRequestAboutMe({ fact: '주말 오전', proposalId: 'p-0001' }, storage);
      const reject = { proposalId: 'p-0001', decision: 'rejected' };
      assert.equal(codeOf(await executeDecideImprovement(reject, storage)), 'REQUEST_EXISTS');
    }));
});
