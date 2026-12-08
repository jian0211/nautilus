import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeRemoveExplorationConcept } from '../remove_exploration_concept.js';
import { executeUpsertExplorationConcept } from '../upsert_exploration_concept.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/remove_exploration_concept', () => {
  it('removes an existing concept and reports not_found for unknown concepts', () => {
    const ctx = createMemoryStateBag();
    executeUpsertExplorationConcept(
      { concept: 'RAG', knowledgeLevel: 'vague', evidenceType: 'user_statement' },
      ctx,
    );

    const removed = executeRemoveExplorationConcept({ concept: 'rag' }, ctx);
    assert.equal(removed.status, 'removed');
    assert.equal(removed.mapSize, 0);

    const missing = executeRemoveExplorationConcept({ concept: '존재하지 않음' }, ctx);
    assert.equal(missing.status, 'not_found');
  });
});
