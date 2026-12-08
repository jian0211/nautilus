import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createInitialGoalExplorerState, readGoalExplorerState } from '../../domain/state.js';
import { defaultReportId, writeGoalExplorerState } from '../state_io.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/state_io', () => {
  it('writeGoalExplorerState writes state into context and throws when context is missing', () => {
    const ctx = createMemoryStateBag();
    const state = {
      ...createInitialGoalExplorerState(),
      context: { ...createInitialGoalExplorerState().context, originalWish: '테스트 소망' },
    };
    writeGoalExplorerState(ctx, state);
    assert.equal(readGoalExplorerState(ctx).context.originalWish, '테스트 소망');

    assert.throws(() => writeGoalExplorerState(undefined, state), /ToolContext is required/);
  });

  it('defaultReportId builds a dated ascii slug or falls back to goal-exploration', () => {
    assert.match(defaultReportId('AI Agent Eval!'), /^\d{4}-\d{2}-\d{2}-ai-agent-eval$/);
    assert.match(defaultReportId('한글만 있는 소망'), /^\d{4}-\d{2}-\d{2}-goal-exploration$/);
  });
});
