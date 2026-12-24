import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goal, GOAL_ID, hasCode, step } from '../../tools/tests/test_helpers.js';
import type { StepInput } from '../notes.js';
import { nextSteps, replaceSteps, updateGoalProgress } from '../steps.js';

const split = (steps: StepInput[], base = goal(), later: string[] = []) =>
  replaceSteps(base, { goalId: GOAL_ID, sharedInfo: [], steps, later });
const three = () => split([step(1), step(2), step(3, { group: 'finish', waitsFor: [1, 2] })]);

describe('태스크 나누기', () => {
  it('기다릴 것이 끝난 태스크만 다음 할 일로 보여 준다', () => {
    let g = three();
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [1, 2],
    );
    g = updateGoalProgress(g, { goalId: GOAL_ID, completeStepId: 1 });
    g = updateGoalProgress(g, { goalId: GOAL_ID, completeStepId: 2 });
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [3],
    );
    g = updateGoalProgress(g, { goalId: GOAL_ID, reopenStepId: 2 });
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [2],
    );
  });

  it('다시 나눠도 끝난 태스크는 남고, 보내지 않은 미완료 태스크는 빠진다', () => {
    const g = updateGoalProgress(three(), { goalId: GOAL_ID, completeStepId: 1 });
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
    const g = updateGoalProgress(three(), { goalId: GOAL_ID, completeStepId: 1 });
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
    const g = updateGoalProgress(three(), { goalId: GOAL_ID, completeStepId: 3 });
    assert.deepEqual(
      split([step(4)], g).steps.map((s) => s.id),
      [3, 4],
    );
  });

  it('나중에 할 일은 덮어쓰지 않고 더한다', () => {
    const g = split([step(1)], goal({ later: ['책장'] }), ['책장', '주방']);
    assert.deepEqual(g.later, ['책장', '주방']);
    const more = updateGoalProgress(g, { goalId: GOAL_ID, addLater: '현관' });
    assert.deepEqual(more.later, ['책장', '주방', '현관']);
  });

  it('없는 태스크와 닫힌 목표는 거절한다', () => {
    assert.throws(
      () => updateGoalProgress(three(), { goalId: GOAL_ID, completeStepId: 9 }),
      hasCode('NOT_FOUND'),
    );
    const closed = goal({ status: 'done' });
    assert.throws(
      () => updateGoalProgress(closed, { goalId: GOAL_ID, addLater: 'x' }),
      hasCode('NOT_ACTIVE'),
    );
    assert.throws(() => split([step(1)], closed), hasCode('NOT_ACTIVE'));
  });

  it('없어진 태스크를 기다리던 태스크도 취소하면 다시 할 수 있다', () => {
    let g = updateGoalProgress(three(), { goalId: GOAL_ID, completeStepId: 3 });
    g = split([step(4)], g);
    g = updateGoalProgress(g, { goalId: GOAL_ID, completeStepId: 4 });
    g = updateGoalProgress(g, { goalId: GOAL_ID, reopenStepId: 3 });
    assert.deepEqual(
      nextSteps(g).map((s) => s.id),
      [3],
    );
  });
});
