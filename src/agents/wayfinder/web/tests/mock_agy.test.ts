import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answer, withConversation } from './test_helpers.js';

describe('연습용 agy', () => {
  it('모르는 말은 되돌려 주고, API 키를 받지 않는다', () => {
    const before = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'secret';
    return withConversation(async ({ say }) => {
      assert.match(answer(await say('/model')), /받은 말: \/model/);
      assert.equal(answer(await say('환경')), '없음');
    }).finally(() => {
      if (before === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = before;
    });
  });
});
