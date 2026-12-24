import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeSaveDirection } from '../save_direction.js';
import { loadSnapshot } from '../snapshot_loader.js';
import { breakFile, codeOf, direction, withStorage } from './test_helpers.js';

const input = { slug: 'play-guitar', title: '좋아하는 곡 연주하기', firstWords: '기타 치고 싶어' };

describe('save_direction', () => {
  it('저장하고, 바꾸면 옛 방향도 함께 고친다', () =>
    withStorage(async (storage) => {
      await storage.saveDirection(direction());
      assert.equal(codeOf(await executeSaveDirection(input, storage)), 'ACTIVE_DIRECTION_EXISTS');
      const saved = await executeSaveDirection({ ...input, replacesActive: true }, storage);
      assert.equal(saved.status, 'saved');
      const statuses = (await storage.readDirections()).items.map((d) => d.status);
      assert.deepEqual(statuses, ['replaced', 'active']);
    }));

  it('읽지 못한 방향이 있으면 새로 저장하지 않지만, 읽히는 방향은 고칠 수 있다', () =>
    withStorage(async (storage, root) => {
      await storage.saveDirection(direction());
      await breakFile(root, 'directions/0002-broken.json');
      assert.equal(
        codeOf(await executeSaveDirection({ ...input, replacesActive: true }, storage)),
        'STORAGE_ERROR',
      );
      const edit = { directionId: '0001-light-home', triedFeeling: '후련했다' };
      assert.equal((await executeSaveDirection(edit, storage)).status, 'saved');
    }));

  it('옛 방향을 고치지 못해도 새 방향은 저장됐다고 알리고, 다음 턴에 맞춘다', () =>
    withStorage(async (storage) => {
      await storage.saveDirection(direction());
      const save = storage.saveDirection.bind(storage);
      storage.saveDirection = async (d) => {
        if (d.status === 'replaced') throw new Error('쓰기 실패');
        return save(d);
      };
      const saved = await executeSaveDirection({ ...input, replacesActive: true }, storage);
      assert.equal(saved.status, 'saved');
      storage.saveDirection = save;
      await loadSnapshot(storage);
      const statuses = (await storage.readDirections()).items.map((d) => d.status);
      assert.deepEqual(statuses, ['replaced', 'active']);
    }));
});
