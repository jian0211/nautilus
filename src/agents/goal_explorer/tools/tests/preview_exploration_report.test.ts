import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createInitialGoalExplorerState, type GoalExplorerSessionState } from '../../domain/state.js';
import { executePreviewExplorationReport } from '../preview_exploration_report.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/preview_exploration_report', () => {
  it('generates a draft preview when direction is selected and rejects aborted sessions', () => {
    const base = createInitialGoalExplorerState();
    const draftState: GoalExplorerSessionState = {
      ...base,
      phase: 'direction_selection',
      context: { ...base.context, originalWish: 'AI 에이전트 개발' },
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: false,
      },
    };
    const preview = executePreviewExplorationReport(
      { reportId: '2026-12-07-preview' },
      createMemoryStateBag(draftState),
    );
    assert.equal(preview.status, 'preview_ready');
    assert.equal(preview.reportStatus, 'draft');
    assert.ok(preview.fullMarkdown?.includes('## 1. Original Wish'));

    const aborted = executePreviewExplorationReport(
      {},
      createMemoryStateBag({ ...draftState, phase: 'aborted' }),
    );
    assert.equal(aborted.status, 'rejected');
  });
});
