import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeAddRemainingQuestion } from '../add_remaining_question.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/add_remaining_question', () => {
  it('adds trimmed questions and deduplicates identical entries', () => {
    const ctx = createMemoryStateBag();
    executeAddRemainingQuestion({ question: '  실제 운영 비용은?  ' }, ctx);
    const second = executeAddRemainingQuestion({ question: '실제 운영 비용은?' }, ctx);

    assert.equal(second.status, 'added');
    assert.deepEqual(second.remainingQuestions, ['실제 운영 비용은?']);
  });
});
