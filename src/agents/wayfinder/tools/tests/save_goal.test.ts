import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeCloseGoal } from '../close_goal.js';
import { executeSaveGoal } from '../save_goal.js';
import { breakFile, codeOf, goal, GOAL_ID, withStorage } from './test_helpers.js';

const input = { slug: 'learn-chords', title: '기타 코드 네 개 익히기', card: goal().card };

describe('save_goal', () => {
  it('진행 중인 목표가 있으면 저장하지 않고, 닫으면 저장한다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      const rejected = await executeSaveGoal(input, storage);
      assert.equal(codeOf(rejected), 'ACTIVE_GOAL_EXISTS');
      assert.equal('goalId' in rejected && rejected.goalId, GOAL_ID);
      assert.equal((await storage.listGoalIds()).length, 1);
      await executeCloseGoal({ goalId: GOAL_ID, result: 'stopped' }, storage);
      assert.equal((await executeSaveGoal(input, storage)).status, 'saved');
    }));

  it('읽지 못한 목표가 있으면 새 목표를 저장하지 않지만, 있는 목표는 고친다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await breakFile(root, 'goals/2027-01-01-broken/goal.json');
      assert.equal(codeOf(await executeSaveGoal(input, storage)), 'STORAGE_ERROR');
      const edit = { goalId: GOAL_ID, title: '새 제목', card: goal().card };
      assert.equal((await executeSaveGoal(edit, storage)).status, 'saved');
      assert.equal((await storage.getGoal(GOAL_ID)).title, '새 제목');
    }));

  it('없는 방향과 잘못된 입력을 거절한다', () =>
    withStorage(async (storage) => {
      assert.equal(
        codeOf(await executeSaveGoal({ ...input, directionId: '0001-none' }, storage)),
        'NOT_FOUND',
      );
      assert.equal(
        codeOf(await executeSaveGoal({ ...input, slug: '../x' }, storage)),
        'INVALID_INPUT',
      );
      assert.equal(
        codeOf(await executeSaveGoal({ ...input, title: '  ' }, storage)),
        'INVALID_INPUT',
      );
    }));
});
