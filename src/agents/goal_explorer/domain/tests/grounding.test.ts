import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deduplicateGroundingSources, extractGroundingSources } from '../grounding.js';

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
