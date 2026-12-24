import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeCloseGoal } from '../close_goal.js';
import { codeOf, goal, GOAL_ID, withStorage } from './test_helpers.js';

describe('close_goal', () => {
  it('회고 없이 닫고, 두 번 닫거나 진행 중으로 되돌리지는 못한다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      assert.equal(
        codeOf(await executeCloseGoal({ goalId: GOAL_ID, result: 'active' }, storage)),
        'INVALID_INPUT',
      );
      assert.equal(
        (await executeCloseGoal({ goalId: GOAL_ID, result: 'done' }, storage)).status,
        'saved',
      );
      const closed = await storage.getGoal(GOAL_ID);
      assert.equal(closed.status, 'done');
      assert.ok(closed.closedAt);
      assert.equal(await storage.readRetro(GOAL_ID), undefined);
      assert.equal(
        codeOf(await executeCloseGoal({ goalId: GOAL_ID, result: 'done' }, storage)),
        'NOT_ACTIVE',
      );
    }));
});
