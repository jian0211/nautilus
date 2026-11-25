import { InMemoryRunner, LlmAgent, SequentialAgent, type Event } from '@google/adk';
import { rootAgent as sonarStateSpikeAgent } from '../agents/sonar_state_spike/agent.js';
import {
  createInitialSonarState,
  SONAR_STATE_KEY,
  transitionSonarPhase,
  upsertExplorationMapItem,
  type SonarSessionState,
} from './ts4_state_machine.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

function extractAssistantTexts(events: Event[]): Array<{ author: string; text: string }> {
  return events
    .filter((e) => e.author !== 'user')
    .map((e) => ({
      author: e.author ?? 'unknown',
      text: (e.content?.parts ?? [])
        .map((p) => p.text)
        .filter((t): t is string => Boolean(t))
        .join('')
        .trim(),
    }))
    .filter((item) => item.text.length > 0);
}

async function runTurn(
  runner: InMemoryRunner,
  appName: string,
  userId: string,
  sessionId: string,
  text: string,
) {
  const events: Event[] = [];
  for await (const event of runner.runAsync({
    userId,
    sessionId,
    newMessage: { role: 'user', parts: [{ text }] },
  })) {
    if (event.errorCode || event.errorMessage) {
      throw new Error(`ADK Error ${event.errorCode}: ${event.errorMessage}`);
    }
    events.push(event);
  }
  const session = await runner.sessionService.getSession({ appName, userId, sessionId });
  return {
    replies: extractAssistantTexts(events),
    toolCalls: events
      .flatMap((e) => e.content?.parts ?? [])
      .filter((p) => p.functionCall)
      .map((p) => ({ name: p.functionCall?.name, args: p.functionCall?.args })),
    state: session?.state[SONAR_STATE_KEY] as SonarSessionState | undefined,
  };
}

function runDeterministicGuardChecks() {
  console.log('=== [TS-4 Experiment D] 결정론적 상태 머신 가드 단위 검증 (S1, S2) ===');
  const s0 = createInitialSonarState();

  const illegalSkip = transitionSonarPhase(s0, 'card_ready');
  const stepExplore = transitionSonarPhase(s0, 'exploration');
  const withConcept1 = upsertExplorationMapItem(stepExplore.state, {
    concept: '에이전트 평가',
    knowledgeLevel: 'unknown_before',
    practiceExperience: 'none',
    evidenceType: 'user_statement',
  });
  const withConceptUpdated = upsertExplorationMapItem(withConcept1, {
    concept: '에이전트 평가',
    knowledgeLevel: 'vague',
    evidenceType: 'user_confirmed',
  });
  const stepSelect = transitionSonarPhase(withConceptUpdated, 'direction_selection');
  const illegalUnconfirmedCard = transitionSonarPhase(stepSelect.state, 'card_ready');
  const stepReenter = transitionSonarPhase(stepSelect.state, 'exploration', 'User wants more exploration');
  const stepAbort = transitionSonarPhase(stepReenter.state, 'aborted', 'User stopped');
  const illegalPostAbort = transitionSonarPhase(stepAbort.state, 'card_ready');

  const preservedItem = withConceptUpdated.explorationMap[0];
  const hasScoreKey = JSON.stringify(withConceptUpdated).includes('score');

  const checks = {
    rejectsSkipToCard: !illegalSkip.ok,
    preservesBeforeAfterKnowledge:
      preservedItem.beforeKnowledgeLevel === 'unknown_before' &&
      preservedItem.afterKnowledgeLevel === 'vague',
    rejectsUnconfirmedCard: !illegalUnconfirmedCard.ok,
    allowsReentryToExploration:
      stepReenter.ok && stepReenter.state.phase === 'exploration',
    allowsAbortWithoutSelection:
      stepAbort.ok &&
      stepAbort.state.phase === 'aborted' &&
      !stepAbort.state.direction.confirmed,
    blocksCardAfterAbort: !illegalPostAbort.ok,
    noQuantitativeScoreFields: !hasScoreKey,
  };

  console.log('Guard checks:', JSON.stringify(checks, null, 2));
  const allPassed = Object.values(checks).every(Boolean);
  if (!allPassed) {
    throw new Error('Deterministic guard checks failed!');
  }
}

async function runSequentialAgentExperiment() {
  console.log('\n=== [TS-4 Experiment A] SequentialAgent 2단계 실험 (ROADMAP 필수 검증) ===');
  const stage1 = new LlmAgent({
    name: 'seq_context_stage',
    model: MODEL,
    instruction: '사용자의 소망을 한 문장으로 요약하고 맥락 질문 1개만 하세요.',
  });
  const stage2 = new LlmAgent({
    name: 'seq_explore_stage',
    model: MODEL,
    instruction: '이전 에이전트 출력을 보고 핵심 학습 개념 2가지를 한 문장으로 제시하세요.',
  });
  const seqAgent = new SequentialAgent({
    name: 'sonar_sequential_spike',
    description: '2-stage SequentialAgent test',
    subAgents: [stage1, stage2],
  });

  const appName = 'ts4_seq';
  const runner = new InMemoryRunner({ agent: seqAgent, appName });
  const session = await runner.sessionService.createSession({ appName, userId: 'u_seq' });

  const turn1 = await runTurn(
    runner,
    appName,
    'u_seq',
    session.id,
    'AI 에이전트를 개발할 역량을 키우고 싶습니다.',
  );
  console.log(
    'SequentialAgent Turn 1 authors:',
    turn1.replies.map((r) => r.author),
  );

  const turn2 = await runTurn(
    runner,
    appName,
    'u_seq',
    session.id,
    '하루 1시간 투자 가능하고, 평가 개념을 더 탐색하고 싶어요.',
  );
  console.log(
    'SequentialAgent Turn 2 authors:',
    turn2.replies.map((r) => r.author),
  );
  console.log(
    'Observation: Both Turn 1 and Turn 2 executed stage1 -> stage2 unconditionally without pausing for user input or looping.',
  );
}

async function runStatefulMultiTurnExperiment() {
  console.log(
    '\n=== [TS-4 Experiment B] Stateful LlmAgent 다중 턴 + 탐색 반복 + EC-002 지도 수정/선택 번복 재진입 ===',
  );
  const appName = 'ts4_stateful';
  const runner = new InMemoryRunner({ agent: sonarStateSpikeAgent, appName });
  const session = await runner.sessionService.createSession({ appName, userId: 'u_state' });

  const script = [
    'AI 에이전트를 개발할 수 있는 역량을 키우고 싶습니다. 동기는 업무 자동화이고, 하루 1시간씩 3개월 투자할 수 있습니다. 바로 탐색을 시작해 주세요.',
    '에이전트 설계는 어렴풋이 알고 있고, 에이전트 평가는 탐색 전에 전혀 몰랐어요. 둘 다 직접 만든 경험은 없습니다.',
    '이제 방향을 선택해 볼게요. 에이전트 설계와 평가 쪽이 관심이 가는데, 아직 최종 확정은 아니에요.',
    '잠깐만요, 확정하기 전에 "에이전트 평가" 개념의 이해 수준을 방금 설명 덕분에 "어렴풋이 아는 것(vague)"으로 수정해 주세요. 그리고 "도구 연동" 영역도 더 탐색하고 싶어서 다시 탐색 단계로 돌아갈게요.',
    '이제 충분히 탐색했어요. 최종 방향을 "에이전트 설계와 평가"로 확정할게요. 이유는 자동화 품질을 직접 검증하며 만들고 싶기 때문입니다. 카드를 만들 준비로 넘어가 주세요.',
  ];

  let finalState: SonarSessionState | undefined;
  for (const [idx, userMsg] of script.entries()) {
    const res = await runTurn(runner, appName, 'u_state', session.id, userMsg);
    finalState = res.state;
    console.log(`\n[Turn ${idx + 1}] User: ${userMsg}`);
    console.log(
      `[Turn ${idx + 1}] Tools:`,
      res.toolCalls.map((t) => t.name),
    );
    console.log(`[Turn ${idx + 1}] Phase:`, res.state?.phase, 'History:', res.state?.phaseHistory);
    console.log(`[Turn ${idx + 1}] Reply:`, res.replies.map((r) => r.text).join('\n'));
  }

  console.log('\n[Experiment B Final State]:', JSON.stringify(finalState, null, 2));
}

async function runAbortExperiment() {
  console.log('\n=== [TS-4 Experiment C] EC-001 사용자 중단 (강제 선택 없는 안전 종료) ===');
  const appName = 'ts4_abort';
  const runner = new InMemoryRunner({ agent: sonarStateSpikeAgent, appName });
  const session = await runner.sessionService.createSession({ appName, userId: 'u_abort' });

  const t1 = await runTurn(
    runner,
    appName,
    'u_abort',
    session.id,
    '건강한 소비 습관을 형성하고 돈을 관리하고 싶습니다.',
  );
  console.log('[Abort Turn 1] Phase:', t1.state?.phase, 'Reply:', t1.replies.map((r) => r.text).join(''));

  const t2 = await runTurn(
    runner,
    appName,
    'u_abort',
    session.id,
    '오늘은 시간이 없어서 여기까지만 하고 중단할게요. 방향 선택은 하지 않겠습니다.',
  );
  console.log(
    '[Abort Turn 2] Tools:',
    t2.toolCalls.map((t) => t.name),
  );
  console.log('[Abort Turn 2] Phase:', t2.state?.phase, 'Confirmed:', t2.state?.direction.confirmed);
  console.log('[Abort Turn 2] Reply:', t2.replies.map((r) => r.text).join(''));
  console.log('[Experiment C Final State]:', JSON.stringify(t2.state, null, 2));
}

async function main() {
  runDeterministicGuardChecks();
  await runSequentialAgentExperiment();
  await runStatefulMultiTurnExperiment();
  await runAbortExperiment();
}

main().catch((err) => {
  console.error('Fatal TS-4 error:', err);
  process.exit(1);
});
