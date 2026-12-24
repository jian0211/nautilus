import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { direction, goal, retro, step } from '../../tools/tests/test_helpers.js';
import { renderDirection, renderGoal, renderRetro } from '../notes_renderer.js';

describe('읽기용 Markdown', () => {
  it('목표를 제목 목록과 자세한 설명으로 나눠 보여 준다', () => {
    const md = renderGoal(
      goal({
        steps: [
          { ...step(1), done: true },
          { ...step(2, { group: 'finish', waitsFor: [1] }), done: false },
        ],
        later: ['책장'],
      }),
    );
    assert.match(md, /- \[x\] 1\. 옷장 1번 칸 비우기 \(30분\)/);
    assert.match(md, /\*\*마무리\*\*\n- \[ \] 2\. .*\(30분, 1번 다음\)/);
    assert.match(md, /책장 정리 \(제안\)/);
    assert.match(md, /## 나중에\n- 책장/);
    assert.doesNotMatch(md, /undefined|그다음/);
  });

  it('모르는 왜는 모른다고 적고, 다른 빈 칸은 뺀다', () => {
    const { why: _, ...card } = goal().card;
    assert.match(renderGoal(goal({ card })), /- 왜: 아직 모름/);
    const md = renderDirection(direction());
    assert.match(md, /- 처음 한 말: "집이 답답해"/);
    assert.doesNotMatch(md, /undefined|막힌 것|살펴본/);
  });

  it('회고에 짐작과 제안을 표시하고 여러 줄을 한 줄로 만든다', () => {
    const md = renderRetro(
      retro({ stoppedBy: { text: '기준이\n없었다', guess: true } }),
      '옷장 줄이기',
    );
    assert.match(md, /- 멈추게 한 것: 기준이 없었다 \(짐작\)/);
    assert.match(md, /- 다음에 바꿀 하나: 남길 기준부터 정하기 \(제안\)/);
    assert.match(md, /- "버리려니 아까웠어"/);
  });
});
