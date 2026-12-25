import assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const inline = z.array(
  z.object({ type: z.string(), text: z.string(), href: z.string().optional() }),
);
const blocks = z.array(
  z.object({
    type: z.string(),
    content: inline.optional(),
    items: z.array(inline).optional(),
    numbers: z.array(z.number()).optional(),
  }),
);
// 화면 파일은 빌드에 들어가지 않아 저장소의 원본을 직접 불러온다.
const source = path.resolve('src/agents/wayfinder/web/public/message_format.js');
const { parseMessage } = await import(pathToFileURL(source).href);
const parse = (text: string) => blocks.parse(parseMessage(text));
const links = (text: string) =>
  parse(text)
    .flatMap((b) => b.content ?? [])
    .filter((p) => p.type === 'link');

describe('답 모양', () => {
  it('제목, 문단, 목록, 인용을 나눈다', () => {
    const types = parse(
      '## 전체 그림\n첫 줄\n둘째 줄\n\n- 하나\n- 둘\n\n> 인용\n\n---\n3. 셋째\n4. 넷째',
    );
    assert.deepEqual(
      types.map((b) => b.type),
      ['heading', 'paragraph', 'list', 'quote', 'list'],
    );
    assert.equal(types[2]?.items?.length, 2);
    assert.deepEqual(types[4]?.numbers, [3, 4]);
    assert.equal(parse('**목표:** 옷장')[0]?.content?.[0]?.type, 'strong');
    assert.match(parse('- [x] 1. 끝난 일')[0]?.items?.[0]?.[0]?.text ?? '', /^☑/);
  });

  it('건너뛰거나 거꾸로 된 태스크 번호를 적힌 대로 지킨다', () => {
    const numbers = (text: string) => parse(text).flatMap((b) => b.numbers ?? []);
    assert.deepEqual(numbers('1. 가\n4. 나\n   - 확인할 것\n5. 다\n3. 라'), [1, 4, 5, 3]);
    assert.deepEqual(numbers('1. 가\n1. 나\n1. 다'), [1, 2, 3]);
  });

  it('HTML을 해석하지 않고 글자로 남긴다', () => {
    const text = '<img src=x onerror=alert(1)><script>x</script>';
    assert.deepEqual(parse(text)[0]?.content, [{ type: 'text', text }]);
  });

  it('https만 링크로 만든다', () => {
    assert.deepEqual(links('[a](javascript:alert(1)) [b](http://x.com) [c](data:text/html,x)'), []);
    assert.deepEqual(
      links('[자료](https://example.com/a)').map((l) => l.href),
      ['https://example.com/a'],
    );
  });

  it('문장에 붙은 주소에서 조사와 부호를 뗀다', () => {
    const hrefs = links('https://example.com/a에서 봤고 https://example.com/b. 끝').map(
      (l) => l.href,
    );
    assert.deepEqual(hrefs, ['https://example.com/a', 'https://example.com/b']);
  });

  it('빗금으로 끝나는 주소에 붙은 조사도 뗀다', () => {
    const hrefs = links('https://example.com/에서 보고 https://example.com/guide/를 봤다').map(
      (l) => l.href,
    );
    assert.deepEqual(hrefs, ['https://example.com/', 'https://example.com/guide/']);
  });

  it('주소의 일부인 한글은 자르지 않는다', () => {
    const url = 'https://ko.wikipedia.org/wiki/기타';
    assert.deepEqual(
      links(`${url} 참고`).map((l) => l.href),
      [url],
    );
  });
});
