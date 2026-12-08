import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeUpdateDirection } from '../update_direction.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/update_direction', () => {
  it('updates selectedTopics, rationale, and explicit confirmation flag', () => {
    const ctx = createMemoryStateBag();
    const draft = executeUpdateDirection(
      {
        areasOfInterest: ['에이전트 평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: false,
      },
      ctx,
    );
    assert.equal(draft.status, 'updated');
    assert.equal(draft.direction.confirmed, false);

    const confirmed = executeUpdateDirection({ confirmed: true }, ctx);
    assert.equal(confirmed.direction.confirmed, true);
    assert.deepEqual(confirmed.direction.selectedTopics, ['에이전트 평가']);
  });
});
