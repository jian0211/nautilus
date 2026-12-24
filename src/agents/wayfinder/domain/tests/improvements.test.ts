import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hasCode } from '../../tools/tests/test_helpers.js';
import {
  addClue,
  addProposal,
  EMPTY_LOG,
  eligibleTopics,
  type ImprovementLog,
  knownTopics,
  pendingProposal,
  settleProposal,
} from '../improvements.js';

const today = '2027-01-05';
const clue = (log: ImprovementLog, explicitComplaint = false, topic = 'shorter-steps') =>
  addClue(
    log,
    { topic, target: 'map-my-steps', what: '더 짧게 나눠 달라고 했다', explicitComplaint },
    today,
  ).log;
const two = () => clue(clue(EMPTY_LOG));
const propose = (log: ImprovementLog) =>
  addProposal(log, { topic: 'shorter-steps', change: '15분 이하로 나누기' }, today);
const settle = (log: ImprovementLog, decision: 'approved' | 'rejected') =>
  settleProposal(log, { proposalId: pendingProposal(log)?.id ?? '', decision }, today).log;

describe('개선 제안 자격', () => {
  it('두 번 되풀이되거나 직접 불편하다고 했을 때만 자격이 있다', () => {
    assert.deepEqual(eligibleTopics(clue(EMPTY_LOG)), []);
    assert.equal(eligibleTopics(two()).length, 1);
    assert.equal(eligibleTopics(clue(EMPTY_LOG, true)).length, 1);
    assert.throws(() => propose(clue(EMPTY_LOG)), hasCode('NOT_ELIGIBLE'));
  });

  it('근거는 실제 단서에서 가져온다', () => {
    const { proposal, evidence } = propose(two());
    assert.deepEqual(proposal.evidenceClueIds, ['c-0001', 'c-0002']);
    assert.equal(evidence[0]?.what, '더 짧게 나눠 달라고 했다');
    assert.equal(proposal.target, 'map-my-steps');
  });

  it('답을 기다리는 동안에는 새 제안을 하지 않는다', () => {
    const { log } = propose(clue(clue(two(), false, 'other'), false, 'other'));
    assert.deepEqual(eligibleTopics(log), []);
    assert.throws(
      () => addProposal(log, { topic: 'other', change: 'x' }, today),
      hasCode('PENDING_EXISTS'),
    );
  });

  it('승인이든 거절이든, 결정한 뒤에 새로 쌓인 단서만 센다', () => {
    for (const decision of ['approved', 'rejected'] as const) {
      const decided = settle(propose(two()).log, decision);
      assert.deepEqual(eligibleTopics(decided), []);
      assert.deepEqual(eligibleTopics(clue(decided)), []);
      assert.equal(eligibleTopics(clue(clue(decided))).length, 1);
      assert.equal(eligibleTopics(clue(decided, true)).length, 1);
    }
  });

  it('제안과 거절 사이에 쌓인 단서로 곧바로 다시 제안하지 않는다', () => {
    const waiting = clue(clue(propose(two()).log));
    assert.deepEqual(eligibleTopics(settle(waiting, 'rejected')), []);
  });

  it('같은 이름을 다른 대상에 쓰지 못하고, 한 번 결정한 제안은 바꾸지 못한다', () => {
    const other = {
      topic: 'shorter-steps',
      target: 'instruction' as const,
      what: 'x',
      explicitComplaint: false,
    };
    assert.throws(() => addClue(two(), other, today), hasCode('INVALID_INPUT'));
    const { log, proposal } = propose(two());
    const decided = settle(log, 'approved');
    const again = { proposalId: proposal.id, decision: 'rejected' as const };
    assert.throws(() => settleProposal(decided, again, today), hasCode('ALREADY_DECIDED'));
    assert.throws(
      () => settleProposal(log, { ...again, proposalId: 'p-0009' }, today),
      hasCode('NOT_FOUND'),
    );
    assert.deepEqual(knownTopics(two()), [{ topic: 'shorter-steps', target: 'map-my-steps' }]);
  });
});
