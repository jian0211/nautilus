import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goal, GOAL_ID, hasCode, saved, step } from '../../tools/tests/test_helpers.js';
import type { Goal, GoalUpdate, StepInput } from '../notes.js';
import { finishStep, nextSteps, replaceSteps, updateGoalProgress } from '../steps.js';

const split = (steps: StepInput[], base = goal(), later: string[] = []) =>
  replaceSteps(base, { goalId: GOAL_ID, sharedInfo: [], steps, later });
const T1 = new Date('2027-01-09T01:00:00.000Z');
const T2 = new Date('2027-01-10T01:00:00.000Z');
const update = (g: Goal, change: Omit<GoalUpdate, 'goalId'>, now = T1) =>
  updateGoalProgress(g, { goalId: GOAL_ID, ...change }, now);
const finish = (g: Goal, stepId: number, now = T1, summary = ['비웠다'], file?: string) =>
  finishStep(g, { goalId: GOAL_ID, stepId, summary }, file, now);
const three = () => split([step(1), step(2), step(3, { group: 'finish', waitsFor: [1, 2] })]);

describe('태스크 나누기', () => {
  it('기다릴 것이 끝난 태스크만 다음 할 일로 보여 준다', () => {
    let g = three();
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [1, 2],
    );
    g = finish(g, 1);
    g = finish(g, 2);
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [3],
    );
    g = update(g, { reopenStepId: 2 });
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [2],
    );
  });

  it('다시 나눠도 끝난 태스크는 남고, 보내지 않은 미완료 태스크는 빠진다', () => {
    const g = finish(three(), 1);
    const again = split([step(4)], g);
    assert.deepEqual(
      again.steps.map((s) => [s.id, s.done]),
      [
        [1, true],
        [4, false],
      ],
    );
  });

  it('끝난 태스크의 내용을 바꾸면 거절하고, 그대로 보내면 완료를 지킨다', () => {
    const g = finish(three(), 1);
    assert.throws(() => split([step(1, { title: '다른 일' })], g), hasCode('DONE_STEP_CHANGED'));
    assert.equal(split([step(1)], g).steps[0]?.done, true);
  });

  it('가장 큰 번호의 태스크를 뺀 뒤에도 그 번호를 다시 쓰지 않는다', () => {
    const smaller = split([step(1)], three());
    assert.equal(smaller.lastStepId, 3);
    assert.throws(
      () => split([step(1), step(3)], smaller),
      (err: unknown) => hasCode('INVALID_INPUT')(err) && /4부터/.test(String(err)),
    );
    assert.throws(() => split([step(1), step(1)]), hasCode('INVALID_INPUT'));
  });

  it('시작할 수 없는 순서를 거절한다', () => {
    const bad: StepInput[][] = [
      [step(1, { group: 'next', waitsFor: [9] })],
      [step(1), step(2, { waitsFor: [1] })],
      [step(1, { group: 'next', waitsFor: [2] }), step(2, { group: 'finish' })],
      [step(1, { group: 'next', waitsFor: [2] }), step(2, { group: 'next', waitsFor: [1] })],
      [step(1, { group: 'next', waitsFor: [1] })],
    ];
    for (const steps of bad) assert.throws(() => split(steps), hasCode('INVALID_ORDER'));
  });

  it('같은 묶음 안에서도 순환이 아니면 이어질 수 있다', () => {
    const g = split([
      step(1),
      step(2, { group: 'next', waitsFor: [1] }),
      step(3, { group: 'next', waitsFor: [2] }),
    ]);
    assert.equal(g.steps.length, 3);
  });

  it('순서를 건너뛰어 끝낸 태스크가 재분할을 막지 않는다', () => {
    const g = finish(three(), 3);
    assert.deepEqual(
      split([step(4)], g).steps.map((s) => s.id),
      [3, 4],
    );
  });

  it('나중에 할 일은 덮어쓰지 않고 더한다', () => {
    const g = split([step(1)], goal({ later: ['책장'] }), ['책장', '주방']);
    assert.deepEqual(g.later, ['책장', '주방']);
    const more = update(g, { addLater: '현관' });
    assert.deepEqual(more.later, ['책장', '주방', '현관']);
  });

  it('없는 태스크와 닫힌 목표는 거절한다', () => {
    assert.throws(() => finish(three(), 9), hasCode('NOT_FOUND'));
    const closed = goal({ status: 'done' });
    assert.throws(() => update(closed, { addLater: 'x' }), hasCode('NOT_ACTIVE'));
    assert.throws(() => split([step(1)], closed), hasCode('NOT_ACTIVE'));
  });

  it('없어진 태스크를 기다리던 태스크도 취소하면 다시 할 수 있다', () => {
    let g = finish(three(), 3);
    g = split([step(4)], g);
    g = finish(g, 4);
    g = update(g, { reopenStepId: 3 });
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [3],
    );
  });
});

describe('태스크 진행', () => {
  it('처음 시작한 시각을 지키고, 순서가 안 된 태스크는 시작하지 않는다', () => {
    const g = update(three(), { startStepId: 1 });
    assert.equal(update(g, { startStepId: 1 }, T2).steps[0]?.startedAt, T1.toISOString());
    assert.throws(() => update(g, { startStepId: 3 }), hasCode('STEP_WAITING'));
    assert.throws(() => update(finish(g, 1), { startStepId: 1 }), hasCode('STEP_DONE'));
    // 시작한 뒤 앞 태스크를 취소해도 계속할 수 있다.
    let last = update(finish(finish(three(), 1), 2), { startStepId: 3 });
    last = update(last, { reopenStepId: 1 });
    assert.equal(update(last, { startStepId: 3 }).steps[2]?.startedAt, T1.toISOString());
  });

  it('멈춘 곳은 시작한 태스크에만 적고, 끝나면 지운다', () => {
    const stop = { stoppedAt: { stepId: 1, text: '서랍까지' } };
    assert.throws(() => update(three(), stop), hasCode('INVALID_INPUT'));
    const g = update(update(three(), { startStepId: 1 }), stop);
    assert.equal(g.steps[0]?.stoppedAt, '서랍까지');
    assert.equal(finish(g, 1).steps[0]?.stoppedAt, undefined);
    assert.throws(() => update(finish(g, 1), stop), hasCode('STEP_DONE'));
  });

  it('끝난 태스크의 결과를 고쳐도 끝난 시각은 그대로다', () => {
    const g = finish(finish(three(), 1), 1, T2, ['다시 비웠다'], 'steps/1.md');
    const [first] = g.steps;
    assert.deepEqual(
      [first?.finishedAt, first?.result?.summary, first?.result?.file, first?.startedAt],
      [T1.toISOString(), ['다시 비웠다'], 'steps/1.md', undefined],
    );
  });

  it('완료를 취소하면 시작 시각과 결과가 남고, 다시 끝내면 끝난 시각만 바뀐다', () => {
    let g = finish(update(three(), { startStepId: 1 }), 1);
    g = update(g, { reopenStepId: 1 }, T2);
    const [open] = g.steps;
    assert.deepEqual(
      [open?.done, open?.finishedAt, open?.startedAt, open?.result?.summary],
      [false, undefined, T1.toISOString(), ['비웠다']],
    );
    const again = finish(g, 1, T2).steps[0];
    assert.deepEqual([again?.startedAt, again?.finishedAt], [T1.toISOString(), T2.toISOString()]);
    // 밖에서 끝내 시작 시각이 없었으면 취소한 때부터 한 것으로 본다.
    const outside = update(finish(three(), 1), { reopenStepId: 1 }, T2);
    assert.equal(outside.steps[0]?.startedAt, T2.toISOString());
  });

  it('AI가 만들기로 한 태스크는 결과물이나 위치가 있어야 끝난다', () => {
    const g = goal({ steps: [saved(1, { owner: 'ai', runsIn: 'here' })], lastStepId: 1 });
    assert.throws(() => finish(g, 1), hasCode('NO_FILE'));
    assert.equal(finish(g, 1, T1, ['글'], 'steps/1.md').steps[0]?.done, true);
    const input = { goalId: GOAL_ID, stepId: 1, summary: ['글'], where: '메모 앱' };
    assert.equal(finishStep(g, input, undefined, T1).steps[0]?.done, true);
  });

  it('저장한 파일의 위치를 다른 곳의 위치로 또 적지 않는다', () => {
    const input = { goalId: GOAL_ID, stepId: 1, summary: ['글'], where: 'steps/1.md' };
    const { result } = finishStep(three(), input, 'steps/1.md', T1).steps[0] ?? {};
    assert.deepEqual([result?.where, result?.file], [undefined, 'steps/1.md']);
    const ai = goal({ steps: [saved(1, { owner: 'ai', runsIn: 'here' })], lastStepId: 1 });
    assert.throws(() => finishStep(ai, input, undefined, T1), hasCode('NO_FILE'));
    const link = 'https://example.com/steps/1.md';
    const outside = finishStep(ai, { ...input, where: link }, undefined, T1);
    assert.equal(outside.steps[0]?.result?.where, link);
  });

  it('손댄 태스크는 다시 나눌 때 기록을 이어받고, 말없이 바뀌거나 빠지지 않는다', () => {
    const g = update(three(), { startStepId: 1 });
    assert.equal(split([step(1, { why: '새 이유' })], g).steps[0]?.startedAt, T1.toISOString());
    assert.throws(() => split([step(1, { title: '다른 일' })], g), hasCode('STARTED_STEP_CHANGED'));
    assert.throws(() => split([step(4)], g), hasCode('STARTED_STEP_MISSING'));
    const input = { goalId: GOAL_ID, sharedInfo: [], steps: [step(4)], later: [] };
    const dropped = replaceSteps(g, { ...input, dropStepIds: [1] });
    assert.deepEqual(
      dropped.steps.map((s) => s.id),
      [4],
    );
    // 시작하지 않았어도 초안이 있으면 손댄 것이다.
    assert.throws(
      () => replaceSteps(three(), input, new Set([2])),
      hasCode('STARTED_STEP_MISSING'),
    );
  });

  it('끝난 태스크를 누가 했는지도 바꾸지 않고, 시작 전이면 바꿀 수 있다', () => {
    const ai = { owner: 'ai', makes: '글', checkFor: '말투', runsIn: 'here' } as const;
    assert.equal(split([step(1, ai)], split([step(1)])).steps[0]?.owner, 'ai');
    const done = goal({ steps: [saved(1, { ...ai, done: true })], lastStepId: 1 });
    assert.throws(() => split([step(1)], done), hasCode('DONE_STEP_CHANGED'));
    assert.throws(
      () => split([step(1, { ...ai, makes: '다른 글' })], done),
      hasCode('DONE_STEP_CHANGED'),
    );
  });

  it('1판의 예상 시간이 달라도 끝난 태스크를 지킨다', () => {
    const old = saved(1, { done: true, minutes: 40 });
    assert.deepEqual(split([step(1)], goal({ steps: [old], lastStepId: 1 })).steps, [old]);
  });
});
