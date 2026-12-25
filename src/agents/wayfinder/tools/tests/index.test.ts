import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import { z } from 'zod';
import { wayfinderTools } from '../index.js';

const PROMPTS = 'src/agents/wayfinder';
const RETURNED = [
  ...['nextSteps', 'waitingSteps', 'doneSteps', 'hasDraft', 'startedAt', 'stageHint'],
  ...['removedSteps', 'alreadyUsedBy', 'allDone', 'eligibleTopics', 'recentRetros'],
  ...['knownTopics', 'pendingProposal', 'aboutMeResult', 'readErrors'],
];

describe('도구 목록', () => {
  it('모든 입력 모양이 object이다', () => {
    assert.equal(wayfinderTools.length, 15);
    for (const { name, parameters } of wayfinderTools) {
      const schema = z.toJSONSchema(parameters, { io: 'input' });
      assert.equal(schema.type, 'object', name);
      assert.doesNotMatch(JSON.stringify(schema), /"(\$ref|anyOf|oneOf)"/, name);
    }
  });

  it('지침과 스킬이 부르는 도구가 모두 실제로 있고, 옛 도구가 남아 있지 않다', async () => {
    const known = new Set([...wayfinderTools.map((t) => t.name), 'search_web']);
    const tags = new Set(['user_message', 'voyage_notes']);
    // 도구의 입력 칸과, 도구나 기록 요약이 돌려주는 칸
    const inputs = wayfinderTools.map((t) => JSON.stringify(z.toJSONSchema(t.parameters)));
    const names = [...inputs.join().matchAll(/"([a-zA-Z]+)":\{/g)].map(([, name = '']) => name);
    const fields = new Set([...names, ...RETURNED]);
    const skills = await fs.readdir(`${PROMPTS}/skills`);
    const files = ['instruction.md', ...skills.map((s) => `skills/${s}/SKILL.md`)];
    for (const file of files) {
      const text = await fs.readFile(`${PROMPTS}/${file}`, 'utf-8');
      assert.doesNotMatch(
        text,
        /~\/|\.claude|goal-notes|verified_sources|web_researcher|save_about_me/,
        file,
      );
      for (const [, word = ''] of text.matchAll(/`<?([a-z]+(?:_[a-z]+)+)>?`/g)) {
        assert.ok(known.has(word) || tags.has(word), `${file}: ${word}`);
      }
      for (const [, word = ''] of text.matchAll(/`([a-z]+[A-Z][A-Za-z]*)`/g)) {
        assert.ok(fields.has(word), `${file}: ${word}`);
      }
    }
  });
});
