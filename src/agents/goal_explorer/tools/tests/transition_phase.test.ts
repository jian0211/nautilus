import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeTransitionPhase } from '../transition_phase.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/transition_phase', () => {
  it('transitions valid phases and rejects disallowed jumps', () => {
    const ctx = createMemoryStateBag();
    const rejected = executeTransitionPhase({ targetPhase: 'report_ready' }, ctx);
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.currentPhase, 'context_understanding');

    const ok = executeTransitionPhase({ targetPhase: 'exploration' }, ctx);
    assert.equal(ok.status, 'transitioned');
    assert.equal(ok.phase, 'exploration');
  });
});
