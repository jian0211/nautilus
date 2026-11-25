import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialSonarState,
  transitionSonarPhase,
  upsertExplorationMapItem,
} from '../spikes/ts4_state_machine.js';
import {
  deduplicateGroundingSources,
  extractGroundingSources,
} from '../utils/grounding.js';

describe('S1: 워크플로 및 상태 전환 검증', () => {
  it('허용되지 않은 단계 건너뛰기(context_understanding -> card_ready)를 차단한다', () => {
    const initial = createInitialSonarState();
    const res = transitionSonarPhase(initial, 'card_ready');
    assert.equal(res.ok, false);
    assert.equal(res.state.phase, 'context_understanding');
  });

  it('사용자 명시적 선택 확인(confirmed=true) 전에는 card_ready 전환을 차단한다', () => {
    const s1 = transitionSonarPhase(createInitialSonarState(), 'exploration').state;
    const s2 = transitionSonarPhase(s1, 'direction_selection').state;
    const res = transitionSonarPhase(s2, 'card_ready');
    assert.equal(res.ok, false);
    assert.equal(res.state.phase, 'direction_selection');
  });

  it('Direction Selection -> Exploration 재진입(EC-002) 시 confirmed 플래그를 해제하고 허용한다', () => {
    const s1 = transitionSonarPhase(createInitialSonarState(), 'exploration').state;
    const s2 = transitionSonarPhase(s1, 'direction_selection').state;
    const confirmedDraft = {
      ...s2,
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: true,
      },
    };
    const reentered = transitionSonarPhase(confirmedDraft, 'exploration', '추가 탐색 요청');
    assert.equal(reentered.ok, true);
    assert.equal(reentered.state.phase, 'exploration');
    assert.equal(reentered.state.direction.confirmed, false);
  });

  it('사용자 중단(EC-001) 시 강제 선택 없이 aborted로 종료하고 이후 카드 생성을 차단한다', () => {
    const s1 = transitionSonarPhase(createInitialSonarState(), 'exploration').state;
    const aborted = transitionSonarPhase(s1, 'aborted', '사용자 중단 요청');
    assert.equal(aborted.ok, true);
    assert.equal(aborted.state.phase, 'aborted');
    assert.equal(aborted.state.direction.confirmed, false);

    const afterAbort = transitionSonarPhase(aborted.state, 'card_ready');
    assert.equal(afterAbort.ok, false);
  });
});

describe('S2: 4가지 상태 관리 및 탐색 전후 보존 검증', () => {
  it('이미 기록된 개념을 수정할 때 beforeKnowledgeLevel을 덮어쓰지 않고 보존한다', () => {
    const s0 = createInitialSonarState();
    const s1 = upsertExplorationMapItem(s0, {
      concept: '에이전트 평가',
      knowledgeLevel: 'unknown_before',
      practiceExperience: 'none',
      evidenceType: 'user_statement',
    });
    const s2 = upsertExplorationMapItem(s1, {
      concept: '에이전트 평가',
      knowledgeLevel: 'vague',
      evidenceType: 'user_confirmed',
    });

    assert.equal(s2.explorationMap.length, 1);
    assert.equal(s2.explorationMap[0].beforeKnowledgeLevel, 'unknown_before');
    assert.equal(s2.explorationMap[0].afterKnowledgeLevel, 'vague');
    assert.equal(s2.explorationMap[0].practiceExperience, 'none');
    assert.equal(s2.explorationMap[0].evidenceType, 'user_confirmed');
  });

  it('미확인 값을 기본 상태로 유지하며 정량 점수 필드를 포함하지 않는다', () => {
    const initial = createInitialSonarState();
    assert.equal(initial.context.motivation, 'unverified');
    assert.equal(initial.context.experience, 'unverified');
    const serialized = JSON.stringify(initial).toLowerCase();
    assert.equal(serialized.includes('score'), false);
    assert.equal(serialized.includes('rating'), false);
  });
});

describe('S3: 외부 지식 출처 추출 및 EC-004 무조작 검증', () => {
  it('groundingMetadata가 없거나 비어 있으면 URL을 조작하지 않고 unverified를 반환한다 (EC-004)', () => {
    const empty = extractGroundingSources(undefined);
    assert.equal(empty.hasGrounding, false);
    assert.equal(empty.status, 'unverified');
    assert.deepEqual(empty.sources, []);
  });

  it('실제 groundingChunks에서 출처를 추출하고 중복 URI를 제거하되 원형 URI를 보존한다', () => {
    const redirectUri =
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/TEST_TOKEN_123';
    const extracted = extractGroundingSources({
      webSearchQueries: ['Google ADK TypeScript'],
      groundingChunks: [
        { web: { title: 'adk.dev', uri: redirectUri } },
        { web: { title: 'adk.dev', uri: redirectUri } },
        { web: { title: 'github.com', uri: 'https://github.com/google/adk-js' } },
      ],
      groundingSupports: [
        { segment: { text: 'ADK supports TypeScript.' }, groundingChunkIndices: [0, 2] },
      ],
    });

    assert.equal(extracted.hasGrounding, true);
    assert.equal(extracted.status, 'grounded');
    assert.equal(extracted.sources.length, 3);
    assert.equal(extracted.sources[0].isRedirectUri, true);

    const unique = deduplicateGroundingSources([extracted]);
    assert.equal(unique.length, 2);
    assert.equal(unique[0].uri, redirectUri);
  });
});
