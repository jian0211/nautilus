import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExplorationCardFromState,
  renderExplorationCardMarkdown,
  renderExplorationCardSummary,
  saveExplorationCardMarkdown,
} from '../domain/exploration_card.js';
import {
  deduplicateGroundingSources,
  extractGroundingSources,
} from '../domain/grounding.js';
import {
  createInitialSonarState,
  removeExplorationMapItem,
  transitionSonarPhase,
  upsertExplorationMapItem,
  type SonarSessionState,
} from '../domain/state.js';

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
    const confirmedDraft: SonarSessionState = {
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

  it('card_ready -> completed 전환 후에도 추가 탐색(completed -> exploration) 재진입을 허용한다', () => {
    const s1 = transitionSonarPhase(createInitialSonarState(), 'exploration').state;
    const s2 = transitionSonarPhase(s1, 'direction_selection').state;
    const confirmed: SonarSessionState = {
      ...s2,
      direction: {
        areasOfInterest: ['평가'],
        selectedTopics: ['에이전트 평가'],
        rationale: '품질 검증',
        confirmed: true,
      },
    };
    const cardReady = transitionSonarPhase(confirmed, 'card_ready');
    assert.equal(cardReady.ok, true);

    const completed = transitionSonarPhase(cardReady.state, 'completed');
    assert.equal(completed.ok, true);
    assert.equal(completed.state.phase, 'completed');

    const reopen = transitionSonarPhase(completed.state, 'exploration', '카드 수정 후 재탐색');
    assert.equal(reopen.ok, true);
    assert.equal(reopen.state.phase, 'exploration');
    assert.equal(reopen.state.direction.confirmed, false);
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
    const s1 = upsertExplorationMapItem(createInitialSonarState(), {
      concept: '불필요한 개념',
      knowledgeLevel: 'vague',
      evidenceType: 'ai_inference',
    });
    const { state: s2, removed } = removeExplorationMapItem(s1, '불필요한 개념');
    assert.equal(removed, true);
    assert.equal(s2.explorationMap.length, 0);
  });

  it('미확인 값을 기본 상태로 유지하며 정량 점수 필드를 포함하지 않는다', () => {
    const initial = createInitialSonarState();
    assert.equal(initial.context.motivation, 'unverified');
    assert.equal(initial.context.experience, 'unverified');
    const serialized = JSON.stringify(initial).toLowerCase();
    assert.equal(serialized.includes('score'), false);
    assert.equal(serialized.includes('rating'), false);
  });

  it('처음 알았다고 진술한 개념은 beforeKnowledgeLevel과 afterKnowledgeLevel을 한 번에 분리 기록할 수 있다 (EDD 회귀)', () => {
    const s1 = upsertExplorationMapItem(createInitialSonarState(), {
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
    const s1 = upsertExplorationMapItem(createInitialSonarState(), {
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

describe('S4: Exploration Card 단일 데이터 요약+상세 일관성 및 분리 저장 검증', () => {
  function makeConfirmedState(overrides?: Partial<SonarSessionState>): SonarSessionState {
    return {
      phase: 'card_ready',
      phaseHistory: ['context_understanding', 'exploration', 'direction_selection', 'card_ready'],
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
        discoveries: [
          { summary: '평가 영역의 중요성 발견', evidenceType: 'user_confirmed' },
        ],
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

  it('단일 데이터에서 Summary와 8개 필수 섹션을 일관되게 렌더링하고 정량 점수·대화 원문을 포함하지 않는다', () => {
    const state = makeConfirmedState();
    const grounding = extractGroundingSources({
      webSearchQueries: ['Google ADK'],
      groundingChunks: [{ web: { title: 'adk.dev', uri: 'https://adk.dev/get-started/typescript/' } }],
    });
    const card = buildExplorationCardFromState(state, [grounding], {
      cardId: '2026-11-25-tc001',
      createdAt: '2026-11-25',
    });
    const summaryMd = renderExplorationCardSummary(card);
    const fullMd = renderExplorationCardMarkdown(card);

    // Summary 원문이 전체 Markdown에 그대로 포함되어야 함 (요약-상세 100% 일관성)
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
    const card = buildExplorationCardFromState(state, [], {
      cardId: '2026-11-25-unverified-label',
      createdAt: '2026-11-25',
    });
    const md = renderExplorationCardMarkdown(card);
    assert.equal(md.includes('설명 확인'), false);
    assert.ok(md.includes('| 아직 탐색 안 한 개념 | 미확인 | 미확인 | 미확인 | AI 추론 | 미확인 |'));
    assert.ok(card.remainingQuestions.some((q) => q.includes('아직 탐색 안 한 개념')));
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
    const card = buildExplorationCardFromState(state, [], {
      cardId: '2026-11-25-remaining-questions',
      createdAt: '2026-11-25',
    });
    assert.ok(card.remainingQuestions.includes('탐색 동기 미확인'));
    assert.ok(card.remainingQuestions.includes('현재 상황 미확인'));
    assert.ok(card.remainingQuestions.some((q) => q.includes('미검증 추론 개념')));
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
    const card = buildExplorationCardFromState(state, [unverifiedGrounding], {
      cardId: '2026-11-25-ec003-ec004',
      createdAt: '2026-11-25',
    });
    const md = renderExplorationCardMarkdown(card);

    assert.equal(card.metacognitiveChanges.status, 'none');
    assert.deepEqual(card.references.externalSources, []);
    assert.ok(md.includes('인식 변화 없음'));
    assert.ok(md.includes('확인된 외부 출처 없음 (미확인)'));
  });

  it('중단(EC-001) 또는 미확인 상태에서는 최종 카드 생성을 거부한다', () => {
    const abortedState = makeConfirmedState({ phase: 'aborted' });
    assert.throws(() =>
      buildExplorationCardFromState(abortedState, [], { cardId: 'should-fail-aborted' }),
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
      buildExplorationCardFromState(unconfirmedState, [], { cardId: 'should-fail-unconfirmed' }),
    );
  });

  it('대화 원문 로그와 분리된 Markdown 파일(.md)로 지정 디렉터리에 저장된다', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-s4-test-'));
    try {
      const card = buildExplorationCardFromState(makeConfirmedState(), [], {
        cardId: '2026-11-25-save-test',
        createdAt: '2026-11-25',
      });
      const { filePath, markdown, summaryMarkdown } = await saveExplorationCardMarkdown(card, tmpDir);
      assert.ok(filePath.endsWith('2026-11-25-save-test.md'));
      const savedContent = await fs.readFile(filePath, 'utf-8');
      assert.equal(savedContent, markdown);
      assert.ok(savedContent.includes(summaryMarkdown));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
