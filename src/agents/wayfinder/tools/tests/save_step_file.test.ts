import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeSaveStepFile } from '../save_step_file.js';
import { codeOf, goal, GOAL_ID, saved, withStorage } from './test_helpers.js';

const input = { goalId: GOAL_ID, stepId: 1, markdown: '# 나눔 글\n옷 가져가세요' };

describe('save_step_file', () => {
  it('저장하고, 다시 저장하면 덮어쓴다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps: [saved(1)], lastStepId: 1 }));
      const result = await executeSaveStepFile(input, storage);
      assert.ok(result.status === 'saved');
      assert.equal(result.file, 'steps/1.md');
      assert.doesNotMatch(result.next, /끝내지 않습니다/);
      const ai = saved(1, { owner: 'ai', runsIn: 'here', makes: '글', checkFor: '말투' });
      await storage.saveGoal(goal({ steps: [ai], lastStepId: 1 }));
      const byGuide = await executeSaveStepFile(input, storage);
      assert.ok(byGuide.status === 'saved');
      assert.match(byGuide.next, /말투.*끝내지 않습니다/);
      const { startedAt } = (await storage.getGoal(GOAL_ID)).steps[0] ?? {};
      assert.ok(startedAt);
      await executeSaveStepFile({ ...input, markdown: '# 고친 글' }, storage, new Date(0));
      assert.equal((await storage.getGoal(GOAL_ID)).steps[0]?.startedAt, startedAt);
      assert.equal(await storage.readStepFile(GOAL_ID, 1), '# 고친 글\n');
    }));

  it('끝난 태스크, 닫힌 목표, 긴 글, 카드번호를 거절한다', () =>
    withStorage(async (storage) => {
      const steps = [saved(1), saved(2, { done: true })];
      await storage.saveGoal(goal({ steps, lastStepId: 2 }));
      const code = async (change: object) =>
        codeOf(await executeSaveStepFile({ ...input, ...change }, storage));
      assert.equal(await code({ stepId: 2 }), 'STEP_DONE');
      assert.equal(await code({ stepId: 9 }), 'NOT_FOUND');
      assert.equal(await code({ markdown: '가'.repeat(10_001) }), 'INVALID_INPUT');
      assert.equal(await code({ markdown: '4242 4242 4242 4242' }), 'INVALID_INPUT');
      await storage.saveGoal(goal({ steps, lastStepId: 2, status: 'done' }));
      assert.equal(await code({}), 'NOT_ACTIVE');
      assert.deepEqual(await storage.listStepFiles(GOAL_ID), []);
    }));
});
