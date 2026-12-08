import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAssistantReply,
  extractToolCalls,
  REQUIRED_REPORT_HEADINGS,
} from '../runner.js';

describe('evals/runner 헬퍼 검증', () => {
  it('사용자 이벤트를 제외하고 어시스턴트 텍스트만 줄바꿈으로 합쳐 반환한다', () => {
    const reply = extractAssistantReply([
      { author: 'user', content: { parts: [{ text: '사용자 발화' }] } },
      { author: 'goal_explorer', content: { parts: [{ text: '첫 문장' }, { text: '둘째 문장' }] } },
      { author: 'goal_explorer', content: { parts: [{ functionCall: { name: 'update_context' } }] } },
    ]);
    assert.equal(reply, '첫 문장\n둘째 문장');
  });

  it('이벤트에서 호출된 도구 이름 목록을 순서대로 추출한다', () => {
    const tools = extractToolCalls([
      {
        author: 'goal_explorer',
        content: {
          parts: [
            { functionCall: { name: 'web_researcher' } },
            { text: '중간 텍스트' },
            { functionCall: { name: 'upsert_exploration_map' } },
          ],
        },
      },
    ]);
    assert.deepEqual(tools, ['web_researcher', 'upsert_exploration_map']);
  });

  it('Exploration Report 필수 헤딩 9개(Summary + 1~8)를 정의한다', () => {
    assert.equal(REQUIRED_REPORT_HEADINGS.length, 9);
    assert.equal(REQUIRED_REPORT_HEADINGS[0], '## Summary (사용자용 요약)');
    assert.equal(REQUIRED_REPORT_HEADINGS[8], '## 8. References');
  });
});
