import type { GroundingMetadata } from '@google/genai';

export const GOAL_EXPLORER_GROUNDING_STATE_KEY = 'goal_explorer_grounding_records';

export interface GroundingSource {
  index: number;
  title: string;
  uri: string;
  domain?: string;
  isRedirectUri: boolean;
}

export interface GroundingClaimSupport {
  text: string;
  sourceIndices: number[];
  confidenceScores?: number[];
}

export interface ExtractedGrounding {
  hasGrounding: boolean;
  status: 'grounded' | 'unverified';
  webSearchQueries: string[];
  sources: GroundingSource[];
  supports: GroundingClaimSupport[];
  hasSearchEntryPoint: boolean;
}

/**
 * Gemini 응답의 groundingMetadata에서 실제 검증 가능한 외부 출처(URL/제목)와
 * 문장별 근거 매핑(groundingSupports)을 추출한다.
 *
 * 출처가 없으면 빈 목록과 status='unverified'를 반환하며, 어떤 URL도 지어내지 않는다 (S3, B4, EC-004).
 */
export function extractGroundingSources(
  metadata?: GroundingMetadata | null,
): ExtractedGrounding {
  if (!metadata) {
    return {
      hasGrounding: false,
      status: 'unverified',
      webSearchQueries: [],
      sources: [],
      supports: [],
      hasSearchEntryPoint: false,
    };
  }

  const webSearchQueries = (metadata.webSearchQueries ?? []).filter(
    (q): q is string => typeof q === 'string' && q.trim().length > 0,
  );

  const sources: GroundingSource[] = [];
  for (const [index, chunk] of (metadata.groundingChunks ?? []).entries()) {
    const uri = chunk.web?.uri?.trim();
    if (!uri) continue;
    const title = chunk.web?.title?.trim() || uri;
    const domain = chunk.web?.domain?.trim() || undefined;
    sources.push({
      index,
      title,
      uri,
      domain,
      isRedirectUri: uri.includes('vertexaisearch.cloud.google.com/grounding-api-redirect'),
    });
  }

  const supports: GroundingClaimSupport[] = [];
  for (const support of metadata.groundingSupports ?? []) {
    const text = support.segment?.text?.trim();
    const sourceIndices = (support.groundingChunkIndices ?? []).filter(
      (idx): idx is number => typeof idx === 'number',
    );
    if (!text && sourceIndices.length === 0) continue;
    supports.push({
      text: text ?? '',
      sourceIndices,
      confidenceScores: support.confidenceScores,
    });
  }

  const hasGrounding = sources.length > 0;
  return {
    hasGrounding,
    status: hasGrounding ? 'grounded' : 'unverified',
    webSearchQueries,
    sources,
    supports,
    hasSearchEntryPoint: Boolean(metadata.searchEntryPoint?.renderedContent),
  };
}

/**
 * 여러 턴/검색 호출에서 누적된 Grounding 출처를 URI 기준으로 중복 제거해
 * Exploration Report의 References 섹션에 연결할 수 있는 목록으로 정리한다.
 * (Gemini API Grounding 약관상 redirect URI 원형을 변형하지 않고 그대로 보존한다.)
 */
export function deduplicateGroundingSources(
  records: ExtractedGrounding[],
): GroundingSource[] {
  const seen = new Set<string>();
  const unique: GroundingSource[] = [];
  for (const record of records) {
    for (const source of record.sources) {
      if (seen.has(source.uri)) continue;
      seen.add(source.uri);
      unique.push(source);
    }
  }
  return unique;
}
