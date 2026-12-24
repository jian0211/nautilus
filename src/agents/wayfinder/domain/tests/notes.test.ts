import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goal, GOAL_ID, hasCode, retro } from '../../tools/tests/test_helpers.js';
import {
  closeGoal,
  createRetro,
  goalUpdateSchema,
  localDate,
  retroInputSchema,
  saveGoalCard,
  slugSchema,
} from '../notes.js';

const input = { slug: 'learn-chords', title: '기타 코드 네 개 익히기', card: goal().card };

describe('목표 저장 규칙', () => {
  it('진행 중인 목표가 있으면 새 목표를 거절하고 어느 목표인지 알려 준다', () => {
    assert.throws(
      () => saveGoalCard(input, [goal()], new Set(), '2027-01-05'),
      (err: unknown) =>
        hasCode('ACTIVE_GOAL_EXISTS')(err) &&
        (err as { details: Record<string, string> }).details.goalId === GOAL_ID,
    );
  });

  it('진행 중인 목표의 카드는 태스크를 지키며 고친다', () => {
    const current = goal({ later: ['책장'], lastStepId: 3 });
    const { slug: _, ...edit } = input;
    const saved = saveGoalCard({ ...edit, goalId: GOAL_ID }, [current], new Set(), '2027-01-05');
    assert.equal(saved.id, GOAL_ID);
    assert.equal(saved.title, input.title);
    assert.deepEqual(saved.later, ['책장']);
    assert.equal(saved.lastStepId, 3);
  });

  it('카드를 고칠 때 말하지 않은 왜와 큰 목표를 지우지 않는다', () => {
    const { why: _, ...card } = goal().card;
    const current = goal({ card: { ...goal().card, biggerGoal: '가벼운 집' } });
    const saved = saveGoalCard(
      { goalId: GOAL_ID, title: 'x', card },
      [current],
      new Set(),
      '2027-01-05',
    );
    assert.deepEqual([saved.card.why, saved.card.biggerGoal], [goal().card.why, '가벼운 집']);
  });

  it('닫힌 목표가 있으면 새 목표를 시작할 수 있지만, 닫힌 목표는 고칠 수 없다', () => {
    const closed = goal({ status: 'stopped' });
    assert.equal(saveGoalCard(input, [closed], new Set(), '2027-01-05').status, 'active');
    assert.throws(
      () => saveGoalCard({ ...input, goalId: GOAL_ID }, [closed], new Set(), '2027-01-05'),
      hasCode('NOT_ACTIVE'),
    );
  });

  it('같은 날 같은 slug면 덮어쓰지 않고 번호를 붙인다', () => {
    const taken = new Set(['2027-01-05-learn-chords', '2027-01-05-learn-chords-2']);
    assert.equal(saveGoalCard(input, [], taken, '2027-01-05').id, '2027-01-05-learn-chords-3');
  });

  it('새 목표에 slug가 없으면 거절한다', () => {
    const { slug: _, ...rest } = input;
    assert.throws(() => saveGoalCard(rest, [], new Set(), '2027-01-05'), hasCode('INVALID_INPUT'));
  });

  it('닫은 시각은 처음 닫은 때로 남는다', () => {
    const closed = closeGoal(goal(), 'stopped', new Date('2027-01-10T00:00:00Z'));
    const again = closeGoal(closed, 'partial', new Date('2027-01-20T00:00:00Z'));
    assert.equal(again.status, 'partial');
    assert.equal(again.closedAt, '2027-01-10T00:00:00.000Z');
  });
});

describe('입력 검사', () => {
  it('날짜는 사용자가 있는 곳을 기준으로 한다', () => {
    assert.equal(localDate(new Date(2027, 0, 5, 0, 30)), '2027-01-05');
  });

  it('경로로 쓸 수 없는 slug를 거절한다', () => {
    for (const bad of ['../x', 'A', 'a--b', '한글', '']) {
      assert.equal(slugSchema.safeParse(bad).success, false, bad);
    }
  });

  it('바꿀 것이 없거나 앞뒤가 안 맞는 수정은 거절한다', () => {
    assert.equal(goalUpdateSchema.safeParse({ goalId: GOAL_ID }).success, false);
    const both = { goalId: GOAL_ID, completeStepId: 1, reopenStepId: 1 };
    assert.equal(goalUpdateSchema.safeParse(both).success, false);
  });

  it('회고의 인용은 3개까지다', () => {
    const { schemaVersion: _, createdOn: __, ...content } = retro();
    assert.equal(
      retroInputSchema.safeParse({ ...content, quotes: ['1', '2', '3', '4'] }).success,
      false,
    );
    assert.equal(createRetro(content, '2027-01-17').createdOn, '2027-01-17');
  });
});
