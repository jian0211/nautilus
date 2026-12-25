import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { direction, goal, retro, saved } from '../../tools/tests/test_helpers.js';
import { renderDirection, renderGoal, renderRetro } from '../notes_renderer.js';

describe('읽기용 Markdown', () => {
  it('목표를 제목 목록과 자세한 설명으로 나눠 보여 준다', () => {
    const md = renderGoal(
      goal({
        steps: [
          saved(1, { done: true }),
          saved(2, { group: 'finish', waitsFor: [1], minutes: 30 }),
        ],
        later: ['책장'],
      }),
    );
    assert.match(md, /- \[x\] 1\. 옷장 1번 칸 비우기\n/);
    assert.match(md, /\*\*마무리\*\*\n- \[ \] 2\. .*\(1번 다음\)/);
    assert.match(md, /책장 정리 \(제안\)/);
    assert.match(md, /## 나중에\n- 책장/);
    assert.doesNotMatch(md, /undefined|그다음|\d+분/);
  });

  it('태스크의 앞, 중간, 끝을 있는 것만 보여 준다', () => {
    const at = (h: number, m: number) => new Date(2027, 0, 9, h, m).toISOString();
    const md = renderGoal(
      goal({
        steps: [
          saved(1, {
            done: true,
            startedAt: at(10, 5),
            finishedAt: at(11, 0),
            result: {
              summary: ['상자 하나', '셔츠 두 벌'],
              handOff: '셔츠 정하기',
              file: 'steps/1.md',
            },
          }),
          saved(2, { startedAt: at(12, 0), stoppedAt: '서랍까지' }),
          saved(3, {
            owner: 'ai',
            group: 'next',
            waitsFor: [1],
            makes: '나눔 글 1개',
            checkFor: '주소가 없는지',
          }),
          saved(4, { done: true }),
        ],
      }),
    );
    assert.match(md, /\*\*1번 · 나 · 끝남\*\*/);
    assert.match(md, /- 시작: 1월 9일 10:05\n- 끝: 1월 9일 11:00\n- 결과: 상자 하나 \/ 셔츠 두 벌/);
    assert.match(md, /- 결과물: steps\/1\.md\n- 다음에 넘길 것: 셔츠 정하기/);
    assert.match(md, /2번 · 나 · 하는 중[\s\S]*- 멈춘 곳: 서랍까지/);
    assert.match(md, /3번 · AI · 시작 전[\s\S]*- 받을 것: 1번의 결과\n- 만들 것: 나눔 글 1개/);
    assert.match(md, /4번 · 나 · 끝남[\s\S]*- 결과: 결과 기록 없음/);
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
