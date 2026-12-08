import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeUpsertExplorationConcept } from '../upsert_exploration_concept.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/upsert_exploration_concept', () => {
  it('adds a concept and preserves beforeKnowledgeLevel on subsequent updates', () => {
    const ctx = createMemoryStateBag();
    const first = executeUpsertExplorationConcept(
      {
        concept: '에이전트 평가',
        knowledgeLevel: 'unknown_before',
        practiceExperience: 'none',
        evidenceType: 'user_statement',
      },
      ctx,
    );
    assert.equal(first.status, 'upserted');
    assert.equal(first.mapSize, 1);

    const second = executeUpsertExplorationConcept(
      {
        concept: '에이전트 평가',
        knowledgeLevel: 'vague',
        evidenceType: 'user_confirmed',
      },
      ctx,
    );
    assert.equal(second.mapSize, 1);
    assert.equal(second.item?.beforeKnowledgeLevel, 'unknown_before');
    assert.equal(second.item?.afterKnowledgeLevel, 'vague');
  });
});
