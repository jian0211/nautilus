import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeUpdateGoal } from '../update_goal.js';
import { codeOf, goal, GOAL_ID, saved, withStorage } from './test_helpers.js';

const steps = [saved(1), saved(2, { group: 'finish', waitsFor: [1], minutes: 30 })];

describe('update_goal', () => {
  it('시작과 멈춘 곳을 적는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      const now = new Date('2027-01-09T01:00:00.000Z');
      await executeUpdateGoal({ goalId: GOAL_ID, startStepId: 1 }, storage, now);
      const stoppedAt = { stepId: 1, text: '서랍까지' };
      await executeUpdateGoal({ goalId: GOAL_ID, stoppedAt, addLater: '책장' }, storage);
      const after = await storage.getGoal(GOAL_ID);
      assert.deepEqual(
        [after.steps[0]?.startedAt, after.steps[0]?.stoppedAt, after.later],
        [now.toISOString(), '서랍까지', ['책장']],
      );
    }));

  it('시작할 때 누가 어디서 하는지에 맞는 안내를 준다', () =>
    withStorage(async (storage) => {
      const ai = { owner: 'ai', makes: '글', checkFor: '말투' } as const;
      const kinds = [
        saved(1),
        saved(2, { ...ai, runsIn: 'here' }),
        saved(3, { ...ai, runsIn: 'elsewhere' }),
      ];
      await storage.saveGoal(goal({ steps: kinds, lastStepId: 3 }));
      const now = async (startStepId: number) => {
        const result = await executeUpdateGoal({ goalId: GOAL_ID, startStepId }, storage);
        return result.status === 'saved' ? String(result.now) : '';
      };
      assert.match(await now(1), /사용자가 하는/);
      assert.match(await now(2), /save_step_file/);
      assert.match(await now(3), /지시문만/);
    }));

  it('취소한 결과를 이미 쓴 태스크를 알리고, 옛 예상 시간은 돌려주지 않는다', () =>
    withStorage(async (storage) => {
      const done = steps.map((s) => ({ ...s, done: true }));
      await storage.saveGoal(goal({ steps: done, lastStepId: 2 }));
      const result = await executeUpdateGoal({ goalId: GOAL_ID, reopenStepId: 1 }, storage);
      assert.ok(result.status === 'saved');
      assert.deepEqual(result.alreadyUsedBy, [2]);
      assert.doesNotMatch(JSON.stringify(result), /minutes/);
    }));

  it('옛 방식의 완료나 모르는 칸이 섞이면 아무것도 저장하지 않는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      const old = await executeUpdateGoal(
        { goalId: GOAL_ID, completeStepId: 1, addLater: '책장' },
        storage,
      );
      assert.ok(old.status === 'rejected');
      assert.match(old.error, /finish_step/);
      for (const extra of [{ stepDone: 1 }, { startStepId: 1, reopenStepId: 1 }]) {
        const result = await executeUpdateGoal(
          { goalId: GOAL_ID, addLater: '책장', ...extra },
          storage,
        );
        assert.equal(codeOf(result), 'INVALID_INPUT');
      }
      assert.deepEqual((await storage.getGoal(GOAL_ID)).later, []);
    }));

  it('없는 목표를 거절한다', () =>
    withStorage(async (storage) => {
      assert.equal(
        codeOf(await executeUpdateGoal({ goalId: GOAL_ID, addLater: 'x' }, storage)),
        'NOT_FOUND',
      );
    }));
});
