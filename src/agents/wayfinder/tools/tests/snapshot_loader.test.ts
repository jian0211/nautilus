import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadSnapshot } from '../snapshot_loader.js';
import { breakFile, direction, goal, GOAL_ID, retro, withStorage } from './test_helpers.js';

const now = new Date('2027-01-20T03:00:00Z');

describe('snapshot_loader', () => {
  it('회고만 쓰고 멈췄으면 목표를 회고에 맞추고 닫은 시각을 채운다', () =>
    withStorage(async (storage) => {
      await storage.saveGoal(goal());
      await storage.saveRetro(retro(), '옷장');
      assert.equal((await loadSnapshot(storage, now)).activeGoal, undefined);
      const fixed = await storage.getGoal(GOAL_ID);
      assert.deepEqual([fixed.status, fixed.closedAt], ['partial', now.toISOString()]);
    }));

  it('이미 닫힌 목표도 회고에 맞추되 닫은 시각은 지킨다', () =>
    withStorage(async (storage) => {
      const closedAt = '2027-01-10T00:00:00.000Z';
      await storage.saveGoal(goal({ status: 'stopped', closedAt }));
      await storage.saveRetro(retro(), '옷장');
      await loadSnapshot(storage, now);
      const fixed = await storage.getGoal(GOAL_ID);
      assert.deepEqual([fixed.status, fixed.closedAt], ['partial', closedAt]);
    }));

  it('새 방향만 쓰고 멈췄으면 옛 방향을 마저 바꾼다', () =>
    withStorage(async (storage) => {
      await storage.saveDirection(direction());
      await storage.saveDirection(direction({ id: '0002-new', replaces: '0001-light-home' }));
      assert.equal((await loadSnapshot(storage, now)).activeDirection?.id, '0002-new');
      const old = (await storage.readDirections()).items[0];
      assert.deepEqual([old?.status, old?.replacedBy], ['replaced', '0002-new']);
    }));

  it('깨진 기록이 있어도 나머지로 시작하고 상대 경로를 알린다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      const broken = [
        'directions/0001-x.json',
        'goals/2027-01-01-x/goal.json',
        'improvements.json',
        'about_me.json',
      ];
      for (const file of broken) await breakFile(root, file);
      const snapshot = await loadSnapshot(storage, now);
      assert.equal(snapshot.activeGoal?.goalId, GOAL_ID);
      assert.deepEqual([...snapshot.readErrors].sort(), [...broken].sort());
      assert.equal(await fs.readFile(path.join(root, 'about_me.json'), 'utf-8'), '{ 깨진 기록');
    }));
});
