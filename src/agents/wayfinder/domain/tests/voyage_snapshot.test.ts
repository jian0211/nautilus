import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { direction, goal, GOAL_ID, retro, saved } from '../../tools/tests/test_helpers.js';
import { EMPTY_LOG } from '../improvements.js';
import type { Goal } from '../notes.js';
import { buildSnapshot, type VoyageNotes } from '../voyage_snapshot.js';

const snap = (notes: Partial<VoyageNotes>) =>
  buildSnapshot(
    {
      directions: [],
      goals: [],
      retros: [],
      improvements: EMPTY_LOG,
      aboutMe: { schemaVersion: 1, facts: [] },
      ...notes,
    },
    [],
    '2027-01-20',
  );
const withSteps = (...done: boolean[]): Goal =>
  goal({
    steps: done.map((d, i) => saved(i + 1, { done: d, minutes: 30 })),
    lastStepId: done.length,
  });

describe('기록 요약', () => {
  it('지금 단계를 순서대로 짐작한다', () => {
    const linked = goal({ status: 'done', directionId: '0001-light-home' });
    const directions = [direction()];
    assert.equal(snap({}).stageHint, 'find');
    assert.equal(snap({ directions }).stageHint, 'sharpen');
    assert.equal(snap({ directions, goals: [linked] }).stageHint, 'find');
    assert.equal(snap({ directions, goals: [goal()] }).stageHint, 'map');
    assert.equal(snap({ goals: [withSteps(true, false)] }).stageHint, 'work');
    assert.equal(snap({ goals: [withSteps(true, true)] }).stageHint, 'learn');
  });

  it('진행 상황과 다음 태스크를 담는다', () => {
    const { activeGoal } = snap({ goals: [withSteps(true, false)] });
    assert.deepEqual([activeGoal?.doneCount, activeGoal?.totalCount], [1, 2]);
    assert.deepEqual(
      activeGoal?.nextSteps.map((s) => s.id),
      [2],
    );
  });

  it('끝난 태스크의 결과와 만들던 초안이 있는지 알리고, 옛 예상 시간은 뺀다', () => {
    const [one, two] = withSteps(true, false).steps;
    assert.ok(one && two);
    const result = { summary: ['상자 하나'], file: 'steps/1.md' };
    const { activeGoal } = snap({
      goals: [goal({ steps: [{ ...one, result }, two], lastStepId: 2 })],
      drafts: [1, 2],
    });
    assert.deepEqual(activeGoal?.doneSteps, [{ id: 1, title: one.title, owner: 'me', result }]);
    assert.equal(activeGoal?.nextSteps[0]?.hasDraft, true);
    assert.doesNotMatch(JSON.stringify(activeGoal), /minutes/);
  });

  it('가장 최근에 닫은 목표에 회고가 없을 때만 알린다', () => {
    const older = goal({
      id: '2027-01-01-older',
      status: 'stopped',
      closedAt: '2027-01-03T00:00:00.000Z',
    });
    const latest = goal({ status: 'done', closedAt: '2027-01-17T00:00:00.000Z' });
    assert.equal(snap({ goals: [older, latest] }).endedWithoutRetro?.goalId, GOAL_ID);
    assert.equal(snap({ goals: [older, latest], retros: [retro()] }).endedWithoutRetro, undefined);
  });

  it('최근 회고 3개와 답을 기다리는 제안의 근거를 담는다', () => {
    const retros = [1, 2, 3, 4].map((n) =>
      retro({ goalId: `2027-01-0${n}-g`, createdOn: `2027-01-1${n}` }),
    );
    const clueItem = {
      id: 'c-0001',
      date: '2027-01-05',
      topic: 't',
      target: 'instruction' as const,
      what: '말이 길다',
      explicitComplaint: true,
    };
    const improvements = {
      schemaVersion: 1 as const,
      clues: [clueItem],
      proposals: [
        {
          id: 'p-0001',
          date: '2027-01-06',
          topic: 't',
          target: 'instruction' as const,
          change: '짧게',
          evidenceClueIds: ['c-0001'],
          decision: 'pending' as const,
        },
      ],
    };
    const s = snap({ retros, improvements });
    assert.deepEqual(
      s.recentRetros.map((r) => r.createdOn),
      ['2027-01-14', '2027-01-13', '2027-01-12'],
    );
    assert.deepEqual(s.pendingProposal?.evidence, [{ date: '2027-01-05', what: '말이 길다' }]);
    assert.deepEqual(s.knownTopics, [{ topic: 't', target: 'instruction' }]);
  });

  it('다시 나눌 때 빠뜨리지 않게 기다리는 태스크와 공통 정보도 담는다', () => {
    const steps = [saved(1), saved(2, { group: 'finish', waitsFor: [1] })];
    const { activeGoal } = snap({
      goals: [goal({ steps, lastStepId: 5, sharedInfo: ['주말 오전'] })],
    });
    assert.deepEqual(
      activeGoal?.waitingSteps.map((s) => s.id),
      [2],
    );
    assert.deepEqual([activeGoal?.lastStepId, activeGoal?.sharedInfo], [5, ['주말 오전']]);
  });

  it('다시 연 목표를 끝난 목표로 알리지 않는다', () => {
    const reopened = goal({ closedAt: '2027-01-17T00:00:00.000Z' });
    assert.equal(snap({ goals: [reopened] }).endedWithoutRetro, undefined);
  });

  it('지난번에 멈춘 이유를 함께 담는다', () => {
    const stopped = retro({ stoppedBy: { text: '기준이 없었다', guess: false } });
    assert.equal(snap({ retros: [stopped] }).recentRetros[0]?.stoppedBy, '기준이 없었다');
  });
});
