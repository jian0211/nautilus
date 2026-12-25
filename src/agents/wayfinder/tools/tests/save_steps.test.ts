import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeSaveSteps } from '../save_steps.js';
import { codeOf, goal, GOAL_ID, step, withStorage } from './test_helpers.js';

const input = {
  goalId: GOAL_ID,
  sharedInfo: ['주말 오전'],
  steps: [step(1), step(2, { group: 'finish', waitsFor: [1] })],
  later: ['책장'],
};

describe('save_steps', () => {
  it('태스크를 저장한다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      assert.equal((await executeSaveSteps(input, storage)).status, 'saved');
      const saved = await storage.getGoal(GOAL_ID);
      assert.deepEqual([saved.steps.length, saved.lastStepId, saved.later], [2, 2, ['책장']]);
    }));

  it('거절하면 기존 기록을 건드리지 않는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      const loop = [step(1, { group: 'next', waitsFor: [1] })];
      assert.equal(
        codeOf(await executeSaveSteps({ ...input, steps: loop }, storage)),
        'INVALID_ORDER',
      );
      const wrongGroup = [{ ...step(1), group: '먼저' }];
      assert.equal(
        codeOf(await executeSaveSteps({ ...input, steps: wrongGroup }, storage)),
        'INVALID_INPUT',
      );
      assert.deepEqual(await storage.getGoal(GOAL_ID), goal());
    }));

  it('보내지 않아 빠진 태스크를 알려 준다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      await executeSaveSteps(input, storage);
      const again = await executeSaveSteps({ ...input, steps: [step(3)] }, storage);
      assert.ok(again.status === 'saved');
      assert.deepEqual(
        again.removedSteps.map((s) => s.id),
        [1, 2],
      );
    }));

  it('초안이 있는 태스크를 말없이 빼지 않는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      await executeSaveSteps(input, storage);
      await storage.saveStepFile(GOAL_ID, 1, '# 초안');
      const without = { ...input, steps: [step(3)] };
      assert.equal(codeOf(await executeSaveSteps(without, storage)), 'STARTED_STEP_MISSING');
      const dropped = await executeSaveSteps({ ...without, dropStepIds: [1] }, storage);
      assert.equal(dropped.status, 'saved');
      assert.equal(await storage.readStepFile(GOAL_ID, 1), '# 초안\n');
    }));
});
