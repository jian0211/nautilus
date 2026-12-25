import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeSuggestThree } from '../suggest_three.js';
import { codeOf } from './test_helpers.js';

const suggestions = [
  { place: 'way', action: '한 칸씩 비우기', because: '왜냐하면 다 꺼내면 지친다고 하셨으니까요.' },
  {
    place: 'people',
    action: '가족 옷부터 나누기',
    because: '혹시 내 옷만의 일이 아닐 수 있어서요.',
  },
  {
    place: 'standard',
    action: '남길 기준 하나 정하기',
    because: '버리려니 아깝다고 하셨으니까요.',
  },
];
const input = {
  vague: '"정리"가 어디까지인지 아직 흐릿해요.',
  suggestions,
  closest: 3,
  closestWhy: '멈춘 순간이 모두 버릴지 고를 때였거든요.',
};

describe('suggest_three', () => {
  it('결론, 이유, 추천, 질문을 정해진 모양으로 만든다', async () => {
    const result = await executeSuggestThree(input);
    assert.ok(result.status === 'ok');
    const parts = result.show.split('\n\n');
    assert.equal(parts.length, 6);
    assert.equal(
      parts[1],
      '**1. 한 칸씩 비우기를 제안드려요.** 왜냐하면 다 꺼내면 지친다고 하셨으니까요.',
    );
    assert.match(parts[4] ?? '', /^저는 \*\*3번\*\*이 .*고를 때였거든요\.$/);
    assert.equal(result.show.match(/\?/g)?.length, 1);
  });

  it('한 자리에 몰리거나, 셋이 아니거나, 추천이 없으면 거절한다', async () => {
    const same = suggestions.map((s) => ({ ...s, place: 'way' }));
    const { closest: _, ...unpicked } = input;
    for (const bad of [
      { ...input, suggestions: same },
      { ...input, suggestions: suggestions.slice(1) },
      { ...input, closest: 4 },
      { ...input, suggestions: suggestions.map((s) => ({ ...s, action: '비우는 쪽' })) },
      unpicked,
    ]) {
      assert.equal(codeOf(await executeSuggestThree(bad)), 'INVALID_INPUT');
    }
  });
});
