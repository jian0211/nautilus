import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainFailure, isMissingConversation, parseAgyLine } from '../agy_events.js';

const line = (value: object) => parseAgyLine(JSON.stringify(value));
const step = (step_update: object) => line({ event: 'step_update', step_update });

describe('agy 출력 해석', () => {
  it('시작, 글자, 도구, 결과를 알아본다', () => {
    assert.deepEqual(line({ event: 'init', conversation_id: 'c1', init: {} }), [
      { type: 'init', conversationId: 'c1' },
    ]);
    assert.deepEqual(step({ step_type: 'agent_response', text_delta: '안' }), [
      { type: 'delta', text: '안' },
    ]);
    const parameters = { name: 'map-my-steps' };
    assert.deepEqual(
      step({
        step_type: 'tool',
        state: 'DONE',
        tool_name: 'mcp_wayfinder_load_skill',
        tool_info: { parameters },
      }),
      [
        { type: 'status', text: '어떻게 도울지 정하고 있어요' },
        { type: 'tool', name: 'load_skill', args: parameters },
      ],
    );
    assert.deepEqual(line({ event: 'result', result: { status: 'SUCCESS', response: '답\n' } }), [
      { type: 'result', ok: true, text: '답', error: '' },
    ]);
  });

  it('빈 답과 성공이 아닌 상태는 실패로 본다', () => {
    for (const result of [
      { status: 'SUCCESS', response: '' },
      { status: 'WAITING', response: '답' },
      { status: 'ERROR' },
    ]) {
      const [event] = line({ event: 'result', result });
      assert.ok(event?.type === 'result' && !event.ok, result.status);
    }
  });

  it('단서 기록은 알리지 않고, 저장은 알리고, 모르는 도구는 이름을 드러내지 않는다', () => {
    const status = (tool_name: string) => step({ step_type: 'tool', state: 'ACTIVE', tool_name });
    assert.deepEqual(status('mcp_wayfinder_log_clue'), []);
    assert.deepEqual(status('mcp_wayfinder_save_goal'), [
      { type: 'status', text: '기록하고 있어요' },
    ]);
    assert.deepEqual(status('something_new'), [{ type: 'status', text: '생각하고 있어요' }]);
  });

  it('모르는 이벤트는 건너뛰고, 읽을 수 없는 줄은 오류로 알린다', () => {
    assert.deepEqual(line({ event: 'future', data: 1 }), []);
    assert.deepEqual(step({ step_type: 'checkpoint', state: 'DONE' }), []);
    assert.throws(() => parseAgyLine('JSON이 아님'));
    assert.throws(() => parseAgyLine('{"event":"result","result":{}}'));
  });

  it('실패의 원인에 맞는 할 일을 알려 준다', () => {
    const cases = {
      PERMISSION_MISSING: 'a tool required the "mcp" permission ... so it was auto-denied',
      LOGIN_REQUIRED: 'authentication required',
      MODEL_UNKNOWN: 'invalid model selection (--model "x")',
      USAGE_LIMIT: 'RESOURCE_EXHAUSTED: quota',
      AGY_ERROR: '알 수 없는 문제',
    };
    for (const [code, output] of Object.entries(cases))
      assert.equal(explainFailure(output).code, code);
    assert.match(explainFailure(cases.PERMISSION_MISSING).message, /mcp\(wayfinder\/\*\)/);
    assert.equal(isMissingConversation('conversation "abc" not found'), true);
    assert.equal(isMissingConversation(cases.LOGIN_REQUIRED), false);
  });
});
