import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeLogClue } from '../log_clue.js';
import { executeProposeImprovement } from '../propose_improvement.js';
import { codeOf, withStorage } from './test_helpers.js';

const clue = {
  topic: 'shorter-steps',
  target: 'map-my-steps',
  what: '더 짧게',
  explicitComplaint: false,
};
const input = { topic: 'shorter-steps', change: '15분 이하로 나누기' };

describe('propose_improvement', () => {
  it('근거가 쌓였을 때 하나만 제안한다', () =>
    withStorage(async (storage) => {
      await executeLogClue(clue, storage);
      assert.equal(codeOf(await executeProposeImprovement(input, storage)), 'NOT_ELIGIBLE');
      await executeLogClue(clue, storage);
      const proposed = await executeProposeImprovement(input, storage);
      assert.ok(proposed.status === 'saved');
      assert.equal(proposed.evidence.length, 2);
      assert.equal(codeOf(await executeProposeImprovement(input, storage)), 'PENDING_EXISTS');
    }));
});
