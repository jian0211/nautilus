import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as path from 'node:path';
import { executeLoadSkill } from '../load_skill.js';
import { codeOf } from './test_helpers.js';

const SOURCE = path.resolve('src/agents/wayfinder/skills');

describe('load_skill', () => {
  it('네 단계만 읽는다', async () => {
    const read = await executeLoadSkill({ name: 'map-my-steps' }, SOURCE);
    assert.ok(read.status === 'ok');
    assert.match(read.instructions, /걸음/);
    assert.equal(codeOf(await executeLoadSkill({ name: '../../x' }, SOURCE)), 'INVALID_INPUT');
  });
});
