import {
  AgentTool,
  FunctionTool,
  GOOGLE_SEARCH,
  InMemoryRunner,
  LlmAgent,
  type Event,
} from '@google/adk';
import { z } from 'zod';
import {
  rootAgent as searchSpikeAgent,
  TS3_GROUNDING_STATE_KEY,
} from '../agents/sonar_search_spike/agent.js';
import {
  extractGroundingSources,
  type ExtractedGrounding,
} from '../utils/grounding.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

function getEventText(events: Event[]): string {
  return events
    .filter((e) => e.author !== 'user')
    .flatMap((e) => e.content?.parts ?? [])
    .map((p) => p.text)
    .filter((t): t is string => Boolean(t))
    .join('\n')
    .trim();
}

async function runSingleTurn(agent: LlmAgent, prompt: string, label: string) {
  const runner = new InMemoryRunner({ agent, appName: `ts3_${label}` });
  const session = await runner.sessionService.createSession({
    appName: `ts3_${label}`,
    userId: 'ts3_tester',
  });

  const events: Event[] = [];
  for await (const event of runner.runAsync({
    userId: 'ts3_tester',
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: prompt }] },
  })) {
    events.push(event);
  }

  const updatedSession = await runner.sessionService.getSession({
    appName: `ts3_${label}`,
    userId: 'ts3_tester',
    sessionId: session.id,
  });

  const eventGroundings = events
    .filter((e) => e.groundingMetadata)
    .map((e) => extractGroundingSources(e.groundingMetadata));

  const stateGroundings =
    (updatedSession?.state[TS3_GROUNDING_STATE_KEY] as ExtractedGrounding[] | undefined) ?? [];

  const errors = events
    .filter((e) => e.errorCode || e.errorMessage)
    .map((e) => ({ errorCode: e.errorCode, errorMessage: e.errorMessage }));

  return {
    text: getEventText(events),
    eventCount: events.length,
    errors,
    eventGroundings,
    stateGroundings,
  };
}

async function main() {
  console.log('=== [TS-3 Case 1] 정상 외부 지식 검색 (TC-001 유형) ===');
  const case1 = await runSingleTurn(
    searchSpikeAgent,
    'Google ADK(Agent Development Kit) for TypeScript의 핵심 특징 2가지를 공식 문서 기준으로 검색해 알려주세요.',
    'case1_normal',
  );
  console.log('Response:\n', case1.text);
  console.log('Event grounding count:', case1.eventGroundings.length);
  console.log('State grounding count (afterModelCallback):', case1.stateGroundings.length);
  console.log('Extracted Grounding (Case 1):', JSON.stringify(case1.eventGroundings, null, 2));

  console.log('\n=== [TS-3 Case 2] 근거 부족 / 존재하지 않는 개념 검색 (EC-004 유형) ===');
  const case2 = await runSingleTurn(
    searchSpikeAgent,
    '2026년에 발표된 "Zylphora-99812-Qubit-Nautilus" 개인 성장 프레임워크의 공식 문서와 3대 원칙을 검색해서 알려주세요. 확인되지 않으면 모른다고 답하세요.',
    'case2_ec004',
  );
  console.log('Response:\n', case2.text);
  console.log('Extracted Grounding (Case 2):', JSON.stringify(case2.eventGroundings, null, 2));
  console.log('State Grounding (Case 2):', JSON.stringify(case2.stateGroundings, null, 2));

  console.log('\n=== [TS-3 Case 3A] GOOGLE_SEARCH + FunctionTool 직접 혼합 호환성 확인 ===');
  const dummyTool = new FunctionTool({
    name: 'record_topic_note',
    description: 'Records a short topic note.',
    parameters: z.object({ topic: z.string() }),
    execute: ({ topic }) => ({ recorded: true, topic }),
  });

  const mixedAgent = new LlmAgent({
    name: 'mixed_tools_spike',
    model: MODEL,
    instruction:
      '먼저 Google Search로 TypeScript 최신 버전을 검색하고, record_topic_note 도구로 topic="typescript"를 기록한 뒤 한 문장으로 답하세요.',
    tools: [GOOGLE_SEARCH, dummyTool],
  });

  try {
    const case3a = await runSingleTurn(
      mixedAgent,
      'TypeScript 최신 안정 버전을 검색하고 메모를 기록해 주세요.',
      'case3a_mixed',
    );
    console.log('Case 3A Response:', case3a.text);
    console.log('Case 3A Errors:', JSON.stringify(case3a.errors, null, 2));
    console.log('Case 3A Grounding:', JSON.stringify(case3a.eventGroundings, null, 2));
  } catch (err) {
    console.log('Case 3A FAILED (expected if built-in + custom tool mixing is unsupported):');
    console.log(err instanceof Error ? err.message : String(err));
  }

  console.log('\n=== [TS-3 Case 3B] AgentTool로 Search 에이전트 감싸기 + FunctionTool 조합 확인 ===');
  const searchSubAgent = new LlmAgent({
    name: 'web_researcher',
    model: MODEL,
    description: 'Searches the web using Google Search and returns grounded summaries with sources.',
    instruction:
      'Google Search로 요청된 개념을 검색해 핵심 사실만 간결히 정리해 반환하세요. 출처가 없으면 미확인이라고 명시하세요.',
    tools: [GOOGLE_SEARCH],
    afterModelCallback: ({ context, response }) => {
      const extracted = extractGroundingSources(response.groundingMetadata);
      const prev = context.state.get<ExtractedGrounding[]>(TS3_GROUNDING_STATE_KEY) ?? [];
      context.state.set(TS3_GROUNDING_STATE_KEY, [...prev, extracted]);
      return undefined;
    },
  });

  const parentAgent = new LlmAgent({
    name: 'parent_orchestrator_spike',
    model: MODEL,
    instruction:
      '외부 지식이 필요하면 web_researcher 도구를 호출하고, 그 다음 record_topic_note 도구를 호출한 뒤 한 문장으로 답하세요.',
    tools: [new AgentTool({ agent: searchSubAgent }), dummyTool],
  });

  try {
    const case3b = await runSingleTurn(
      parentAgent,
      'Google ADK TypeScript에 대해 조사하고 topic="adk-ts"로 메모를 기록해 주세요.',
      'case3b_agenttool',
    );
    console.log('Case 3B SUCCESS! Response:', case3b.text);
    console.log('Case 3B Parent state groundings:', JSON.stringify(case3b.stateGroundings, null, 2));
  } catch (err) {
    console.log('Case 3B FAILED:');
    console.log(err instanceof Error ? err.message : String(err));
  }
}

main().catch((err) => {
  console.error('Fatal TS-3 error:', err);
  process.exit(1);
});
