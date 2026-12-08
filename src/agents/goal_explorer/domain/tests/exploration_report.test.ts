import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildExplorationReportFromState } from '../exploration_report.js';
import { extractGroundingSources } from '../grounding.js';
import type { GoalExplorerSessionState } from '../state.js';

function makeConfirmedState(overrides?: Partial<GoalExplorerSessionState>): GoalExplorerSessionState {
  return {
    phase: 'report_ready',
    phaseHistory: ['context_understanding', 'exploration', 'direction_selection', 'report_ready'],
    context: {
      originalWish: 'AI 에이전트를 개발할 역량을 키우고 싶다',
      motivation: '업무 자동화',
      currentSituation: '기초 개념 탐색 중',
      experience: 'unverified',
      constraints: '하루 1시간, 3개월',
    },
    explorationMap: [
      {
        concept: '에이전트 평가',
        beforeKnowledgeLevel: 'unknown_before',
        afterKnowledgeLevel: 'vague',
        practiceExperience: 'none',
        evidenceType: 'user_confirmed',
        isSelfAssessed: true,
        relations: ['에이전트 설계'],
      },
    ],
    insights: {
      discoveries: [{ summary: '평가 영역의 중요성 발견', evidenceType: 'user_confirmed' }],
      metacognitiveChanges: [
        {
          topic: '평가 개념 인식',
          beforePerception: '몰랐음',
          afterPerception: '어렴풋이 이해함',
          evidenceType: 'user_confirmed',
        },
      ],
    },
    direction: {
      areasOfInterest: ['에이전트 설계', '에이전트 평가'],
      selectedTopics: ['에이전트 평가'],
      rationale: '품질을 직접 검증하고 싶어서',
      confirmed: true,
    },
    remainingQuestions: ['실제 평가셋 작성 시 최소 사례 개수 확인'],
    ...overrides,
  };
}

describe('domain/exploration_report', () => {
  it('AI 추론 항목과 미확인 Context(동기·현재 상황)가 모두 Remaining Questions에 수집된다 (EDD 회귀)', () => {
    const state = makeConfirmedState({
      context: {
        originalWish: '테스트 소망',
        motivation: 'unverified',
        currentSituation: 'unverified',
        experience: 'unverified',
        constraints: 'unverified',
      },
      explorationMap: [
        {
          concept: '미검증 추론 개념',
          beforeKnowledgeLevel: 'vague',
          afterKnowledgeLevel: 'vague',
          practiceExperience: 'none',
          evidenceType: 'ai_inference',
          isSelfAssessed: true,
        },
      ],
    });
    const report = buildExplorationReportFromState(state, [], {
      reportId: '2026-11-25-remaining-questions',
      createdAt: '2026-11-25',
    });
    assert.ok(report.remainingQuestions.includes('탐색 동기 미확인'));
    assert.ok(report.remainingQuestions.includes('현재 상황 미확인'));
    assert.ok(report.remainingQuestions.some((q) => q.includes('미검증 추론 개념')));
  });

  it('EC-003(인식 변화 없음) 및 EC-004(외부 출처 없음)를 구조화 리포트에 정상 기록한다', () => {
    const state = makeConfirmedState({
      insights: {
        discoveries: [],
        metacognitiveChanges: [],
        noChangeObserved: true,
      },
    });
    const unverifiedGrounding = extractGroundingSources(undefined);
    const report = buildExplorationReportFromState(state, [unverifiedGrounding], {
      reportId: '2026-11-25-ec003-ec004',
      createdAt: '2026-11-25',
    });

    assert.equal(report.metacognitiveChanges.status, 'none');
    assert.deepEqual(report.references.externalSources, []);
    assert.ok(
      report.remainingQuestions.includes('외부 출처가 확인되지 않은 항목에 대한 추가 근거 조사 필요'),
    );
  });

  it('중단(EC-001) 또는 미확인 상태에서는 최종 리포트 생성을 거부한다', () => {
    const abortedState = makeConfirmedState({ phase: 'aborted' });
    assert.throws(() =>
      buildExplorationReportFromState(abortedState, [], { reportId: 'should-fail-aborted' }),
    );

    const unconfirmedState = makeConfirmedState({
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '초안',
        confirmed: false,
      },
    });
    assert.throws(() =>
      buildExplorationReportFromState(unconfirmedState, [], { reportId: 'should-fail-unconfirmed' }),
    );
  });
});
