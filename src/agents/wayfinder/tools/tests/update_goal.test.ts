import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeUpdateGoal } from '../update_goal.js';
import { codeOf, goal, GOAL_ID, step, withStorage } from './test_helpers.js';

describe('update_goal', () => {
  it('완료하면 다음 태스크를, 모두 끝나면 allDone을 알려 준다', () =>
    withStorage(async (storage) => {
      const steps = [step(1), step(2, { group: 'finish', waitsFor: [1] })].map((s) => ({
        ...s,
        done: false,
      }));
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      const first = await executeUpdateGoal({ goalId: GOAL_ID, completeStepId: 1 }, storage);
      assert.ok(first.status === 'saved');
      assert.deepEqual([first.nextSteps.map((s) => s.id), first.allDone], [[2], false]);
      const last = await executeUpdateGoal({ goalId: GOAL_ID, completeStepId: 2 }, storage);
      assert.ok(last.status === 'saved');
      assert.equal(last.allDone, true);
      assert.equal((await storage.getGoal(GOAL_ID)).status, 'active');
    }));

  it('없는 목표를 거절한다', () =>
    withStorage(async (storage) => {
      assert.equal(
        codeOf(await executeUpdateGoal({ goalId: GOAL_ID, addLater: 'x' }, storage)),
        'NOT_FOUND',
      );
    }));
});
