import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeFinishStep } from '../finish_step.js';
import { codeOf, goal, GOAL_ID, saved, withStorage } from './test_helpers.js';

const steps = [saved(1), saved(2, { group: 'finish', waitsFor: [1] })];
const input = { goalId: GOAL_ID, stepId: 1, summary: ['상자 하나'] };

describe('finish_step', () => {
  it('결과와 결과물의 위치를 남기고 다음 태스크를 알려 준다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      await storage.saveStepFile(GOAL_ID, 1, '# 나눔 글');
      const first = await executeFinishStep(input, storage);
      assert.ok(first.status === 'saved');
      assert.deepEqual([first.nextSteps.map((s) => s.id), first.allDone], [[2], false]);
      const { result } = (await storage.getGoal(GOAL_ID)).steps[0] ?? {};
      assert.deepEqual([result?.summary, result?.file], [['상자 하나'], 'steps/1.md']);
      const last = await executeFinishStep({ ...input, stepId: 2 }, storage);
      assert.ok(last.status === 'saved');
      assert.equal(last.allDone, true);
      assert.equal((await storage.getGoal(GOAL_ID)).status, 'active');
    }));

  it('결과가 없거나 길면 끝내지 않는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      for (const summary of [[], [' '], ['1', '2', '3', '4'], ['가'.repeat(301)]]) {
        assert.equal(
          codeOf(await executeFinishStep({ ...input, summary }, storage)),
          'INVALID_INPUT',
        );
      }
      assert.equal(codeOf(await executeFinishStep({ ...input, stepId: 9 }, storage)), 'NOT_FOUND');
      assert.equal((await storage.getGoal(GOAL_ID)).steps[0]?.done, false);
    }));
});
