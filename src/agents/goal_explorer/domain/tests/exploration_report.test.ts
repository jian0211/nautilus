import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExplorationReportFromState,
  renderExplorationReportMarkdown,
  renderExplorationReportSummary,
} from '../exploration_report.js';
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

describe('S4: Exploration Report 단일 데이터 요약+상세 일관성 검증', () => {
  it('단일 데이터에서 Summary와 8개 필수 섹션을 일관되게 렌더링하고 정량 점수·대화 원문을 포함하지 않는다', () => {
    const state = makeConfirmedState();
    const grounding = extractGroundingSources({
      webSearchQueries: ['Google ADK'],
      groundingChunks: [
        { web: { title: 'adk.dev', uri: 'https://adk.dev/get-started/typescript/' } },
      ],
    });
    const report = buildExplorationReportFromState(state, [grounding], {
      reportId: '2026-11-25-tc001',
      createdAt: '2026-11-25',
    });
    const summaryMd = renderExplorationReportSummary(report);
    const fullMd = renderExplorationReportMarkdown(report);

    assert.ok(fullMd.includes(summaryMd));

    const requiredHeadings = [
      '## Summary (사용자용 요약)',
      '## 1. Original Wish',
      '## 2. Context',
      '## 3. Exploration Map',
      '## 4. Discoveries',
      '## 5. Metacognitive Changes',
      '## 6. Selected Direction',
      '## 7. Remaining Questions',
      '## 8. References',
    ];
    for (const heading of requiredHeadings) {
      assert.ok(fullMd.includes(heading), `Missing heading: ${heading}`);
    }

    assert.ok(fullMd.includes('자기평가'));
    assert.ok(fullMd.includes('실제 평가셋 작성 시 최소 사례 개수 확인'));
    assert.ok(fullMd.includes('https://adk.dev/get-started/typescript/'));
    assert.equal(fullMd.toLowerCase().includes('score'), false);
    assert.equal(fullMd.includes('[Turn 1'), false);
  });

  it('미확인/AI 추론 항목은 구분 열에 설명 확인이 아닌 미확인으로 표기된다 (B4/S2)', () => {
    const state = makeConfirmedState({
      explorationMap: [
        {
          concept: '아직 탐색 안 한 개념',
          beforeKnowledgeLevel: 'unverified',
          afterKnowledgeLevel: 'unverified',
          practiceExperience: 'unverified',
          evidenceType: 'ai_inference',
          isSelfAssessed: false,
        },
      ],
    });
    const report = buildExplorationReportFromState(state, [], {
      reportId: '2026-11-25-unverified-label',
      createdAt: '2026-11-25',
    });
    const md = renderExplorationReportMarkdown(report);
    assert.equal(md.includes('설명 확인'), false);
    assert.ok(md.includes('| 아직 탐색 안 한 개념 | 미확인 | 미확인 | 미확인 | AI 추론 | 미확인 |'));
    assert.ok(report.remainingQuestions.some((q) => q.includes('아직 탐색 안 한 개념')));
  });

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

  it('EC-003(인식 변화 없음) 및 EC-004(외부 출처 없음)를 오류 없이 정상 기록한다', () => {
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
    const md = renderExplorationReportMarkdown(report);

    assert.equal(report.metacognitiveChanges.status, 'none');
    assert.deepEqual(report.references.externalSources, []);
    assert.ok(md.includes('인식 변화 없음'));
    assert.ok(md.includes('확인된 외부 출처 없음 (미확인)'));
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
