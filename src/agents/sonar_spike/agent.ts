import { LlmAgent } from '@google/adk';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

/**
 * TS-2 Technical Spike용 최소 단일 Gemini 에이전트.
 * 목적: ADK TypeScript + Gemini API 인증 + ADK CLI/Web 실행 동작 검증.
 * (Google Search Grounding은 TS-3, 다중 턴 상태/워크플로는 TS-4에서 검증)
 */
export const rootAgent = new LlmAgent({
  name: 'sonar_spike',
  model: MODEL,
  description: 'TS-2 minimal smoke-test agent for Nautilus / Sonar.',
  instruction: [
    '당신은 개인 성장 탐색 에이전트 Nautilus / Sonar의 TS-2 기술 검증용 최소 에이전트입니다.',
    '규칙:',
    '- 한국어로 간결하고 명확하게 응답하세요.',
    '- 한 턴에 사용자 반응 대상은 하나로 유지하세요.',
    '- 확인되지 않은 사실이나 출처를 지어내지 말고, 모르면 미확인이라고 밝히세요.',
    '- 사용자의 성격이나 의지를 단정하지 마세요.',
  ].join('\n'),
});
