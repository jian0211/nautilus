import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialGoalExplorerState,
  removeExplorationMapItem,
  transitionGoalExplorerPhase,
  upsertExplorationMapItem,
  type GoalExplorerSessionState,
} from '../state.js';

describe('S1: 워크플로 및 상태 전환 검증', () => {
  it('허용되지 않은 단계 건너뛰기(context_understanding -> report_ready)를 차단한다', () => {
    const initial = createInitialGoalExplorerState();
    const res = transitionGoalExplorerPhase(initial, 'report_ready');
    assert.equal(res.ok, false);
    assert.equal(res.state.phase, 'context_understanding');
  });

  it('사용자 명시적 선택 확인(confirmed=true) 전에는 report_ready 전환을 차단한다', () => {
    const s1 = transitionGoalExplorerPhase(createInitialGoalExplorerState(), 'exploration').state;
    const s2 = transitionGoalExplorerPhase(s1, 'direction_selection').state;
    const res = transitionGoalExplorerPhase(s2, 'report_ready');
    assert.equal(res.ok, false);
    assert.equal(res.state.phase, 'direction_selection');
  });

  it('Direction Selection -> Exploration 재진입(EC-002) 시 confirmed 플래그를 해제하고 허용한다', () => {
    const s1 = transitionGoalExplorerPhase(createInitialGoalExplorerState(), 'exploration').state;
    const s2 = transitionGoalExplorerPhase(s1, 'direction_selection').state;
    const confirmedDraft: GoalExplorerSessionState = {
      ...s2,
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: true,
      },
    };
    const reentered = transitionGoalExplorerPhase(confirmedDraft, 'exploration', '추가 탐색 요청');
    assert.equal(reentered.ok, true);
    assert.equal(reentered.state.phase, 'exploration');
    assert.equal(reentered.state.direction.confirmed, false);
  });

  it('report_ready -> completed 전환 후에도 추가 탐색(completed -> exploration) 재진입을 허용한다', () => {
    const s1 = transitionGoalExplorerPhase(createInitialGoalExplorerState(), 'exploration').state;
    const s2 = transitionGoalExplorerPhase(s1, 'direction_selection').state;
    const confirmed: GoalExplorerSessionState = {
      ...s2,
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: true,
      },
    };
    const reportReady = transitionGoalExplorerPhase(confirmed, 'report_ready');
    assert.equal(reportReady.ok, true);

    const completed = transitionGoalExplorerPhase(reportReady.state, 'completed');
    assert.equal(completed.ok, true);
    assert.equal(completed.state.phase, 'completed');

    const reopen = transitionGoalExplorerPhase(completed.state, 'exploration', '리포트 수정 후 재탐색');
    assert.equal(reopen.ok, true);
    assert.equal(reopen.state.phase, 'exploration');
    assert.equal(reopen.state.direction.confirmed, false);
  });

  it('사용자 중단(EC-001) 시 강제 선택 없이 aborted로 종료하고 이후 리포트 생성을 차단한다', () => {
    const s1 = transitionGoalExplorerPhase(createInitialGoalExplorerState(), 'exploration').state;
    const aborted = transitionGoalExplorerPhase(s1, 'aborted', '사용자 중단 요청');
    assert.equal(aborted.ok, true);
    assert.equal(aborted.state.phase, 'aborted');
    assert.equal(aborted.state.direction.confirmed, false);

    const afterAbort = transitionGoalExplorerPhase(aborted.state, 'report_ready');
    assert.equal(afterAbort.ok, false);
  });
});

describe('S2: 4가지 상태 관리 및 탐색 전후 보존 검증', () => {
  it('이미 기록된 개념을 수정할 때 beforeKnowledgeLevel을 덮어쓰지 않고 보존한다', () => {
    const s0 = createInitialGoalExplorerState();
    const s1 = upsertExplorationMapItem(s0, {
      concept: '에이전트 평가',
      knowledgeLevel: 'unknown_before',
      practiceExperience: 'none',
      evidenceType: 'user_statement',
      isSelfAssessed: true,
    });
    const s2 = upsertExplorationMapItem(s1, {
      concept: '에이전트 평가',
      knowledgeLevel: 'vague',
      evidenceType: 'user_confirmed',
      isSelfAssessed: false,
    });

    assert.equal(s2.explorationMap.length, 1);
    assert.equal(s2.explorationMap[0].beforeKnowledgeLevel, 'unknown_before');
    assert.equal(s2.explorationMap[0].afterKnowledgeLevel, 'vague');
    assert.equal(s2.explorationMap[0].practiceExperience, 'none');
    assert.equal(s2.explorationMap[0].evidenceType, 'user_confirmed');
    assert.equal(s2.explorationMap[0].isSelfAssessed, false);
  });

  it('사용자의 지도 수정 요청(EC-002)으로 특정 개념을 제거할 수 있다', () => {
    const s1 = upsertExplorationMapItem(createInitialGoalExplorerState(), {
      concept: '불필요한 개념',
      knowledgeLevel: 'vague',
      evidenceType: 'ai_inference',
    });
    const { state: s2, removed } = removeExplorationMapItem(s1, '불필요한 개념');
    assert.equal(removed, true);
    assert.equal(s2.explorationMap.length, 0);
  });

  it('미확인 값을 기본 상태로 유지하며 정량 점수 필드를 포함하지 않는다', () => {
    const initial = createInitialGoalExplorerState();
    assert.equal(initial.context.motivation, 'unverified');
    assert.equal(initial.context.experience, 'unverified');
    const serialized = JSON.stringify(initial).toLowerCase();
    assert.equal(serialized.includes('score'), false);
    assert.equal(serialized.includes('rating'), false);
  });

  it('처음 알았다고 진술한 개념은 beforeKnowledgeLevel과 afterKnowledgeLevel을 한 번에 분리 기록할 수 있다 (EDD 회귀)', () => {
    const s1 = upsertExplorationMapItem(createInitialGoalExplorerState(), {
      concept: 'Diátaxis 프레임워크',
      beforeKnowledgeLevel: 'unknown_before',
      knowledgeLevel: 'vague',
      practiceExperience: 'none',
      evidenceType: 'user_statement',
      isSelfAssessed: true,
    });
    assert.equal(s1.explorationMap[0].beforeKnowledgeLevel, 'unknown_before');
    assert.equal(s1.explorationMap[0].afterKnowledgeLevel, 'vague');
  });

  it('AI 추론으로 먼저 올라간 개념은 사용자 최초 진술 시 beforeKnowledgeLevel을 사용자 기준으로 정정한다 (EDD 회귀)', () => {
    const s1 = upsertExplorationMapItem(createInitialGoalExplorerState(), {
      concept: 'Planning',
      knowledgeLevel: 'unknown_before',
      practiceExperience: 'unverified',
      evidenceType: 'ai_inference',
    });
    const s2 = upsertExplorationMapItem(s1, {
      concept: 'Planning',
      knowledgeLevel: 'vague',
      practiceExperience: 'tried_hard',
      evidenceType: 'user_statement',
    });
    assert.equal(s2.explorationMap[0].beforeKnowledgeLevel, 'vague');
    assert.equal(s2.explorationMap[0].afterKnowledgeLevel, 'vague');
    assert.equal(s2.explorationMap[0].evidenceType, 'user_statement');
  });
});
