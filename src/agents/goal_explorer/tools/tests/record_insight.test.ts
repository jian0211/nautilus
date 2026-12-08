import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { executeRecordInsight } from '../record_insight.js';
import { createMemoryStateBag } from './test_helpers.js';

describe('tools/record_insight', () => {
  it('records discoveries, metacognitive changes, and noChangeObserved flag', () => {
    const ctx = createMemoryStateBag();
    const res = executeRecordInsight(
      {
        discoverySummary: '평가가 핵심이다',
        metacognitiveTopic: '에이전트 개발',
        beforePerception: '프롬프트만 짜면 된다',
        afterPerception: '평가와 가드레일이 핵심이다',
        evidenceType: 'user_confirmed',
      },
      ctx,
    );
    assert.equal(res.status, 'recorded');
    assert.equal(res.insights.discoveries.length, 1);
    assert.equal(res.insights.metacognitiveChanges.length, 1);

    const noChange = executeRecordInsight(
      {
        metacognitiveTopic: '부분 입력만 있음',
        evidenceType: 'user_statement',
        noChangeObserved: true,
      },
      ctx,
    );
    assert.equal(noChange.insights.noChangeObserved, true);
    assert.equal(noChange.insights.metacognitiveChanges.length, 1);
  });
});
