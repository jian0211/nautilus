import { GOOGLE_SEARCH, LlmAgent } from '@google/adk';
import {
  extractGroundingSources,
  GOAL_EXPLORER_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from './domain/grounding.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

/**
 * Goal Explorer 외부 지식 검색 전용 서브 에이전트 (TS-3 검증 패턴).
 * - GOOGLE_SEARCH 내장 도구만 단독 보유하며, AgentTool로 메인 Goal Explorer 에이전트에 연결된다.
 * - afterModelCallback에서 실제 groundingMetadata를 코드로 추출해 goal_explorer_grounding_records에 누적한다.
 *   (AgentTool이 이 stateDelta를 부모 세션으로 자동 전파 → LLM URL 환각 원천 차단, S3/B4 충족)
 */
export const webResearcherAgent = new LlmAgent({
  name: 'web_researcher',
  model: MODEL,
  description:
    '중립적인 개념·도메인 키워드로 Google Search를 수행해 근거 있는 지식 요약과 검증된 출처를 수집합니다. 개인 민감 정보는 절대 인자에 포함하지 마세요.',
  tools: [GOOGLE_SEARCH],
  instruction: [
    '당신은 Nautilus Goal Explorer의 외부 지식 조사 전담 서브 에이전트입니다.',
    '규칙:',
    '- 요청된 개념이나 영역에 대해 Google Search 도구로 검증 가능한 사실과 핵심 개념 구조를 조사하세요.',
    '- 검색 쿼리는 반드시 중립적인 개념·주제 키워드만 사용하세요. 사용자의 개인적인 상황이나 민감 정보는 절대 검색어에 넣지 마세요.',
    '- 검색 결과가 없거나 신뢰할 근거가 부족하면 절대 출처·URL·사실을 지어내지 말고, "확인된 공식 근거 없음(미확인)"이라고 명확히 보고하세요.',
    '- 한국어로 핵심 개념과 구조만 간결히 정리해 반환하세요.',
  ].join('\n'),
  afterModelCallback: ({ context, response }) => {
    const extracted = extractGroundingSources(response.groundingMetadata);
    const prev = context.state.get<ExtractedGrounding[]>(GOAL_EXPLORER_GROUNDING_STATE_KEY) ?? [];
    context.state.set(GOAL_EXPLORER_GROUNDING_STATE_KEY, [...prev, extracted]);
    return undefined;
  },
});
