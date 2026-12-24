import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeCloseGoal } from '../close_goal.js';
import { executeLogClue } from '../log_clue.js';
import { executeSaveRetro } from '../save_retro.js';
import { loadSnapshot } from '../snapshot_loader.js';
import { breakFile, codeOf, goal, GOAL_ID, retro, withStorage } from './test_helpers.js';

const { schemaVersion: _, createdOn: __, ...input } = retro();
const clue = {
  topic: 'shorter-steps',
  target: 'map-my-steps',
  what: '더 짧게',
  explicitComplaint: false,
};

describe('save_retro', () => {
  it('회고를 남기며 목표를 닫고, 자격이 있는 제안의 근거를 돌려준다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      await executeLogClue(clue, storage);
      await executeLogClue(clue, storage);
      const saved = await executeSaveRetro(input, storage);
      assert.ok(saved.status === 'saved');
      assert.equal(saved.eligibleTopics[0]?.clues.length, 2);
      assert.equal((await storage.getGoal(GOAL_ID)).status, 'partial');
      assert.equal(codeOf(await executeSaveRetro(input, storage)), 'ALREADY_EXISTS');
    }));

  it('회고 없이 닫은 목표도 나중에 돌아볼 수 있다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      await executeCloseGoal({ goalId: GOAL_ID, result: 'stopped' }, storage);
      assert.equal((await executeSaveRetro(input, storage)).status, 'saved');
      assert.equal((await storage.getGoal(GOAL_ID)).status, 'partial');
    }));

  it('개선 기록이 깨져도 회고는 저장하고, 깨진 회고는 덮지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await breakFile(root, 'improvements.json');
      const saved = await executeSaveRetro(input, storage);
      assert.ok(saved.status === 'saved');
      assert.deepEqual(saved.eligibleTopics, []);
      await breakFile(root, `goals/${GOAL_ID}/retro.json`);
      assert.equal(codeOf(await executeSaveRetro(input, storage)), 'STORAGE_ERROR');
    }));

  it('목표를 닫지 못해도 회고는 저장됐다고 알리고, 다음 턴에 맞춘다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      const save = storage.saveGoal.bind(storage);
      storage.saveGoal = () => Promise.reject(new Error('쓰기 실패'));
      assert.equal((await executeSaveRetro(input, storage)).status, 'saved');
      storage.saveGoal = save;
      await loadSnapshot(storage);
      assert.equal((await storage.getGoal(GOAL_ID)).status, 'partial');
    }));
});
