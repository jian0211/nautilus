import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeReadGoal } from '../read_goal.js';
import { codeOf, goal, GOAL_ID, retro, withStorage } from './test_helpers.js';

describe('read_goal', () => {
  it('목표와 회고를 함께 읽는다', () =>
    withStorage(async (storage) => {
      assert.equal(codeOf(await executeReadGoal({ goalId: GOAL_ID }, storage)), 'NOT_FOUND');
      await storage.saveGoal(goal());
      await storage.saveRetro(retro(), '옷장');
      const read = await executeReadGoal({ goalId: GOAL_ID }, storage);
      assert.ok(read.status === 'ok');
      assert.deepEqual([read.goal.id, read.retro?.result], [GOAL_ID, 'partial']);
    }));

  it('목표 폴더 밖의 경로를 받지 않는다', () =>
    withStorage(async (storage) => {
      assert.equal(codeOf(await executeReadGoal({ goalId: '../../x' }, storage)), 'INVALID_INPUT');
    }));
});
