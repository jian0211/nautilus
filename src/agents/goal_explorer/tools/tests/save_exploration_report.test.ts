import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  createInitialGoalExplorerState,
  readGoalExplorerState,
  type GoalExplorerSessionState,
} from '../../domain/state.js';
import { executeSaveExplorationReport } from '../save_exploration_report.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/save_exploration_report', () => {
  it('rejects saving outside report_ready phase', async () => {
    const ctx = createMemoryStateBag(createInitialGoalExplorerState());
    const res = await executeSaveExplorationReport({}, ctx);
    assert.equal(res.status, 'rejected');
    assert.match(res.error ?? '', /report_ready/);
  });

  it('saves report to disk and transitions session state to completed', async () => {
    const base = createInitialGoalExplorerState();
    const readyState: GoalExplorerSessionState = {
      ...base,
      phase: 'report_ready',
      phaseHistory: ['context_understanding', 'exploration', 'direction_selection', 'report_ready'],
      context: { ...base.context, originalWish: 'AI 에이전트 개발' },
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: true,
      },
    };
    const ctx = createMemoryStateBag(readyState);
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-save-tool-'));
    try {
      const res = await executeSaveExplorationReport(
        { reportId: '2026-12-07-save-tool' },
        ctx,
        tmpDir,
      );
      assert.equal(res.status, 'saved');
      assert.ok(res.filePath?.endsWith('2026-12-07-save-tool.md'));
      const onDisk = await fs.readFile(res.filePath ?? '', 'utf-8');
      assert.ok(onDisk.includes('## 1. Original Wish'));
      const savedState = readGoalExplorerState(ctx);
      assert.equal(savedState.phase, 'completed');
      assert.equal(savedState.savedReportPath, res.filePath);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects saving when phase is report_ready but direction.confirmed is false', async () => {
    const base = createInitialGoalExplorerState();
    const unconfirmedReady: GoalExplorerSessionState = {
      ...base,
      phase: 'report_ready',
      context: { ...base.context, originalWish: 'AI 에이전트 개발' },
      direction: { ...base.direction, selectedTopics: ['평가'], rationale: '검증', confirmed: false },
    };
    const res = await executeSaveExplorationReport({}, createMemoryStateBag(unconfirmedReady));
    assert.equal(res.status, 'rejected');
  });
});
