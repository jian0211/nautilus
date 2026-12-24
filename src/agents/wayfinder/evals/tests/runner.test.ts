import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import { goal } from '../../tools/tests/test_helpers.js';
import { withConfig } from '../../web/tests/test_helpers.js';
import { checkSkills, runSession, type SessionRecord } from '../runner.js';

describe('평가 실행기', () => {
  it('임시 폴더에서 대화하고, 부른 도구를 적고, 폴더를 지운다', () =>
    withConfig(async (config) => {
      let root = '';
      const reply = await runSession(
        { config, turns: ['저장', '안녕'], seed: (s) => s.saveGoal(goal({ status: 'stopped' })) },
        async (storage, record) => {
          root = storage.root;
          assert.notEqual(storage.root, config.notesDir);
          assert.equal((await storage.readGoals()).items.length, 2);
          assert.deepEqual(
            record.turns.map((t) => t.tools.map((c) => c.name)),
            [['save_goal'], []],
          );
          return record.turns[1]?.reply;
        },
      );
      assert.match(reply ?? '', /안녕/);
      await assert.rejects(fs.access(root));
    }));

  it('답을 받지 못하면 원인을 알린다', () =>
    withConfig(async (config) => {
      await assert.rejects(
        runSession({ config, turns: ['한도'] }, async () => undefined),
        /USAGE_LIMIT/,
      );
    }));

  it('다시 읽은 스킬과 기대와 다른 스킬을 찾아낸다', () => {
    const load = { name: 'load_skill', args: { name: 'map-my-steps' } };
    const record = (count: number): SessionRecord => ({
      turns: [{ user: '', reply: '', tools: Array(count).fill(load), firstMs: 1, ms: 1 }],
    });
    assert.deepEqual(checkSkills(record(1), ['map-my-steps']), []);
    assert.deepEqual(checkSkills(record(1), [], ['map-my-steps']), []);
    assert.equal(checkSkills(record(2), ['map-my-steps']).length, 1);
    assert.equal(checkSkills(record(1), []).length, 1);
    assert.equal(checkSkills(record(0), ['map-my-steps']).length, 1);
  });
});
