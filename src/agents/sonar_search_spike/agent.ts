import { GOOGLE_SEARCH, LlmAgent } from '@google/adk';
import { extractGroundingSources, type ExtractedGrounding } from '../../utils/grounding.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

export const TS3_GROUNDING_STATE_KEY = 'ts3_grounding_records';

/**
 * TS-3 Technical Spike용 Google Search Grounding 검증 에이전트.
 * 목적:
 * 1. GOOGLE_SEARCH 내장 도구 동작 및 groundingMetadata 구조 확인
 * 2. afterModelCallback에서 실제 출처(URL/제목)를 세션 상태에 누적 추적 가능한지 확인 (S3)
 * 3. 검색 실패/근거 부족 시 출처를 조작하지 않고 미확인으로 보고하는지 확인 (B4, EC-004)
 */
export const rootAgent = new LlmAgent({
  name: 'sonar_search_spike',
  model: MODEL,
  description: 'TS-3 Google Search grounding and source traceability spike agent.',
  tools: [GOOGLE_SEARCH],
  instruction: [
    '당신은 Nautilus / Sonar의 TS-3 Google Search Grounding 검증용 에이전트입니다.',
    '규칙:',
    '- 외부 사실이나 최신 기술 개념에 답할 때는 Google Search 도구를 사용하세요.',
    '- 검색 쿼리에는 사용자의 민감한 개인정보를 넣지 말고 중립적인 개념·주제 키워드만 사용하세요.',
    '- 검색 결과가 없거나 신뢰할 근거가 부족하면 절대 출처나 URL을 지어내지 말고, 확인되지 않았음(미확인)을 명확히 밝히세요.',
    '- 한국어로 간결하게 답변하세요.',
  ].join('\n'),
  afterModelCallback: ({ context, response }) => {
    const extracted = extractGroundingSources(response.groundingMetadata);
    const prev = context.state.get<ExtractedGrounding[]>(TS3_GROUNDING_STATE_KEY) ?? [];
    context.state.set(TS3_GROUNDING_STATE_KEY, [...prev, extracted]);
    return undefined;
  },
});
