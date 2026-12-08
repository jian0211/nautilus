import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readGoalExplorerState } from '../../domain/state.js';
import { executeUpdateContext } from '../update_context.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/update_context', () => {
  it('merges provided context fields while preserving unverified defaults', () => {
    const ctx = createMemoryStateBag();
    const res = executeUpdateContext(
      { originalWish: 'AI 에이전트 개발', motivation: '업무 자동화' },
      ctx,
    );

    assert.equal(res.status, 'updated');
    assert.equal(res.context.originalWish, 'AI 에이전트 개발');
    assert.equal(res.context.motivation, '업무 자동화');
    assert.equal(res.context.constraints, 'unverified');
    assert.equal(readGoalExplorerState(ctx).context.motivation, '업무 자동화');
  });
});
