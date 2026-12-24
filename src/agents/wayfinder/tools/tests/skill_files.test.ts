import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { checkSkills, readSkill } from '../skill_files.js';
import { withStorage } from './test_helpers.js';

const SOURCE = path.resolve('src/agents/wayfinder/skills');

describe('skill_files', () => {
  it('머리말을 뺀 본문을 준다', async () => {
    assert.match(await readSkill(SOURCE, 'sharpen-my-goal'), /^# 목표를 또렷하게 만들기/);
    await checkSkills(SOURCE);
  });

  it('하나라도 없거나, 비었거나, 이름이 다르면 거절한다', () =>
    withStorage(async (_, root) => {
      await fs.cp(SOURCE, root, { recursive: true });
      const file = path.join(root, 'map-my-steps', 'SKILL.md');
      for (const bad of [
        '내용만',
        '---\nname: map-my-steps\n---\n \n',
        '---\nname: other\n---\n본문',
      ]) {
        await fs.writeFile(file, bad);
        await assert.rejects(checkSkills(root), /map-my-steps/);
      }
      await fs.unlink(file);
      await assert.rejects(checkSkills(root));
    }));
});
