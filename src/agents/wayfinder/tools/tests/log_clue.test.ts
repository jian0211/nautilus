import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { executeLogClue } from '../log_clue.js';
import { breakFile, codeOf, withStorage } from './test_helpers.js';

const clue = {
  topic: 'shorter-steps',
  target: 'map-my-steps',
  what: '더 짧게',
  explicitComplaint: false,
};

describe('log_clue', () => {
  it('단서를 쌓고, 모르는 대상을 거절한다', () =>
    withStorage(async (storage) => {
      await executeLogClue(clue, storage);
      const second = await executeLogClue(clue, storage);
      assert.ok(second.status === 'saved');
      assert.equal(second.id, 'c-0002');
      assert.equal(
        codeOf(await executeLogClue({ ...clue, target: 'other' }, storage)),
        'INVALID_INPUT',
      );
    }));

  it('깨진 기록을 새 기록으로 덮지 않는다', () =>
    withStorage(async (storage, root) => {
      await breakFile(root, 'improvements.json');
      assert.equal(codeOf(await executeLogClue(clue, storage)), 'STORAGE_ERROR');
      assert.equal(await fs.readFile(path.join(root, 'improvements.json'), 'utf-8'), '{ 깨진 기록');
    }));
});
