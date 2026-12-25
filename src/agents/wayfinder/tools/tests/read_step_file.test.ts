import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeReadStepFile } from '../read_step_file.js';
import { codeOf, goal, GOAL_ID, saved, withStorage } from './test_helpers.js';

describe('read_step_file', () => {
  it('끝난 태스크와 만들던 태스크의 본문을 읽는다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps: [saved(1, { done: true }), saved(2)], lastStepId: 2 }));
      for (const stepId of [1, 2]) {
        await storage.saveStepFile(GOAL_ID, stepId, `# ${stepId}번 글`);
        assert.deepEqual(await executeReadStepFile({ goalId: GOAL_ID, stepId }, storage), {
          status: 'ok',
          markdown: `# ${stepId}번 글\n`,
        });
      }
    }));

  it('결과물이 없는 것과 태스크가 없는 것을 구분한다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal({ steps: [saved(1)], lastStepId: 1 }));
      const code = async (input: object) => codeOf(await executeReadStepFile(input, storage));
      assert.equal(await code({ goalId: GOAL_ID, stepId: 1 }), 'NO_FILE');
      assert.equal(await code({ goalId: GOAL_ID, stepId: 9 }), 'NOT_FOUND');
      assert.equal(await code({ goalId: '../x', stepId: 1 }), 'INVALID_INPUT');
    }));
});
