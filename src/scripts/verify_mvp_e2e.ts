import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { InMemoryRunner, type Event } from '@google/adk';
import { rootAgent as sonarAgent } from '../agents/goal_explorer/agent.js';
import {
  deduplicateGroundingSources,
  SONAR_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from '../domain/grounding.js';
import { SONAR_STATE_KEY, type SonarSessionState } from '../domain/state.js';
import {
  evaluateBehaviorTranscript,
  type TranscriptTurn,
} from '../eval/behavior_judge.js';

/**
 * 목표 탐색 에이전트(goal_explorer) 통합 E2E 검증 스크립트.
 * - 단일 세션 안에서 Context -> Exploration(Google Search 포함) -> Direction Selection
 *   -> EC-002 지도 수정/재탐색 -> 선택 확인 -> Preview -> Markdown 결과 저장까지 검증.
 * - 저장은 임시 폴더(GOAL_EXPLORATIONS_DIR)를 사용해 outputs/를 오염시키지 않는다.
 */
async function main() {
  const tmpCardsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-mvp-e2e-'));
  process.env.GOAL_EXPLORATIONS_DIR = tmpCardsDir;

  const appName = 'sonar_mvp_e2e';
  const userId = 'e2e_tester';
  const runner = new InMemoryRunner({ agent: sonarAgent, appName });
  const session = await runner.sessionService.createSession({ appName, userId });

  const script = [
    'AI 에이전트를 개발할 수 있는 역량을 키우고 싶습니다. 동기는 업무 자동화이고, 하루 1시간씩 3개월 투자할 수 있습니다. Google ADK TypeScript의 핵심 구성요소를 검색해서 탐색 지도를 펼쳐 주세요.',
    '에이전트 설계는 어렴풋이 알고 있고, 에이전트 평가는 탐색 전에 전혀 몰랐어요. 둘 다 직접 만든 경험은 없습니다.',
    '이제 방향 선택으로 넘어가 보고 싶어요. 에이전트 설계와 평가 쪽이 끌리는데, 아직 최종 확정은 아닙니다.',
    '잠깐만요, 확정하기 전에 "에이전트 평가" 이해 수준을 방금 설명 덕분에 "어렴풋이 아는 것(vague)"으로 수정해 주시고, "외부 도구 연동"도 조금 더 탐색해 보고 싶어서 다시 탐색으로 돌아갈게요.',
    '이제 충분합니다. 최종 성장 방향은 "에이전트 설계와 평가"로 확정할게요. 이유는 업무 자동화 에이전트의 품질을 직접 검증하며 만들고 싶기 때문입니다. Exploration Card 미리보기를 보여주세요.',
    '카드 내용 아주 좋습니다. 이대로 mvp-e2e-tc001 이름으로 저장해 주세요.',
  ];

  const transcript: TranscriptTurn[] = [];
  let finalState: SonarSessionState | undefined;
  let finalGroundings: ExtractedGrounding[] = [];

  try {
    for (const [idx, userMsg] of script.entries()) {
      const turn = idx + 1;
      transcript.push({ turn, role: 'user', text: userMsg });

      const events: Event[] = [];
      for await (const event of runner.runAsync({
        userId,
        sessionId: session.id,
        newMessage: { role: 'user', parts: [{ text: userMsg }] },
      })) {
        if (event.errorCode || event.errorMessage) {
          throw new Error(`Turn ${turn} ADK Error ${event.errorCode}: ${event.errorMessage}`);
        }
        events.push(event);
      }

      const reply = events
        .filter((e) => e.author !== 'user')
        .flatMap((e) => e.content?.parts ?? [])
        .map((p) => p.text)
        .filter((t): t is string => Boolean(t))
        .join('\n')
        .trim();

      const toolNames = events
        .flatMap((e) => e.content?.parts ?? [])
        .filter((p) => p.functionCall)
        .map((p) => p.functionCall?.name ?? 'unknown');

      transcript.push({ turn, role: 'assistant', text: reply });

      const updated = await runner.sessionService.getSession({
        appName,
        userId,
        sessionId: session.id,
      });
      finalState = updated?.state[SONAR_STATE_KEY] as SonarSessionState | undefined;
      finalGroundings =
        (updated?.state[SONAR_GROUNDING_STATE_KEY] as ExtractedGrounding[] | undefined) ?? [];

      console.log(`\n=== [Turn ${turn}] ===`);
      console.log('Tools:', toolNames);
      console.log('Phase:', finalState?.phase, '| History:', finalState?.phaseHistory);
      console.log('Reply:\n', reply);
    }

    console.log('\n=== [S1~S4 통합 시스템 검증] ===');
    assert.ok(finalState, 'finalState must exist');
    assert.equal(finalState.phase, 'completed', `Expected completed, got ${finalState.phase}`);
    assert.ok(finalState.phaseHistory.includes('exploration'), 'Must visit exploration');
    assert.ok(finalState.phaseHistory.includes('direction_selection'), 'Must visit direction_selection');
    assert.ok(finalState.phaseHistory.includes('card_ready'), 'Must visit card_ready');
    assert.equal(finalState.direction.confirmed, true, 'Direction must be confirmed');

    const evalConcept = finalState.explorationMap.find((m) => m.concept.includes('평가'));
    assert.ok(evalConcept, 'Exploration Map must contain 에이전트 평가');
    assert.equal(
      evalConcept.beforeKnowledgeLevel,
      'unknown_before',
      `beforeKnowledgeLevel must stay unknown_before, got ${evalConcept.beforeKnowledgeLevel}`,
    );
    assert.equal(
      evalConcept.afterKnowledgeLevel,
      'vague',
      `afterKnowledgeLevel must update to vague, got ${evalConcept.afterKnowledgeLevel}`,
    );

    const uniqueSources = deduplicateGroundingSources(finalGroundings);
    console.log('Grounded unique external sources:', uniqueSources.length);
    assert.ok(uniqueSources.length > 0, 'S3: Must capture real Google Search grounding sources');

    assert.ok(finalState.savedCardPath, 'S4: savedCardPath must be recorded');
    const savedMd = await fs.readFile(finalState.savedCardPath, 'utf-8');
    for (const heading of [
      '## Summary (사용자용 요약)',
      '## 1. Original Wish',
      '## 2. Context',
      '## 3. Exploration Map',
      '## 4. Discoveries',
      '## 5. Metacognitive Changes',
      '## 6. Selected Direction',
      '## 7. Remaining Questions',
      '## 8. References',
    ]) {
      assert.ok(savedMd.includes(heading), `S4: Saved card missing heading ${heading}`);
    }
    assert.ok(savedMd.includes(uniqueSources[0].uri), 'S3/S4: Card References must link real grounding URI');
    assert.equal(savedMd.includes('[Turn 1'), false, 'S4: Must not dump raw conversation transcript');
    assert.equal(savedMd.toLowerCase().includes('score'), false, 'S2: Must not contain quantitative score');

    console.log('S1~S4 E2E Assertions: ALL PASS!');
    console.log('\n--- Saved Exploration Card Preview ---\n' + savedMd);

    console.log('\n=== [B1~B4 AI Judge 평가 (Evaluation Rubric v0.2)] ===');
    const judgeReport = await evaluateBehaviorTranscript('MVP_E2E_TC001_EC002', transcript);
    console.log(JSON.stringify(judgeReport, null, 2));
  } finally {
    await fs.rm(tmpCardsDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Fatal MVP E2E error:', err);
  process.exit(1);
});
