import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { once } from 'node:events';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { goal, GOAL_ID } from '../../tools/tests/test_helpers.js';
import { createRoutes } from '../routes.js';
import { type Talk, withConversation } from './test_helpers.js';

const TOKEN = 'a'.repeat(64);
type Reply = { status: number; headers: http.IncomingHttpHeaders; text: string };
type Send = (
  method: string,
  url: string,
  body?: unknown,
  headers?: Record<string, string>,
) => Promise<Reply>;

function withServer(run: (send: Send, talk: Talk, port: number) => Promise<void>): Promise<void> {
  return withConversation(async (talk) => {
    const server = http.createServer((req, res) => routes(req, res));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const config = { ...talk.config, port };
    const routes = createRoutes({ config, conversation: talk.conversation, token: TOKEN });
    const send: Send = async (method, url, body, headers = {}) => {
      const defaults =
        method === 'POST'
          ? {
              origin: `http://127.0.0.1:${port}`,
              'content-type': 'application/json',
              'x-wayfinder-token': TOKEN,
            }
          : {};
      const req = http.request({
        host: '127.0.0.1',
        port,
        method,
        path: url,
        headers: { ...defaults, ...headers },
      });
      req.end(
        body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      );
      const [res] = (await once(req, 'response')) as [http.IncomingMessage];
      const chunks: Buffer[] = [];
      for await (const chunk of res) chunks.push(chunk);
      return {
        status: res.statusCode ?? 0,
        headers: res.headers,
        text: Buffer.concat(chunks).toString(),
      };
    };
    try {
      await run(send, talk, port);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
}

describe('웹 서버', () => {
  it('토큰은 첫 화면에만 넣고, 모든 응답에 보호 머리말을 둔다', () =>
    withServer(async (send) => {
      const page = await send('GET', '/');
      assert.ok(page.text.includes(TOKEN));
      for (const url of ['/app.js', '/message_format.js', '/style.css', '/api/state', '/none']) {
        const reply = await send('GET', url);
        assert.ok(!reply.text.includes(TOKEN), url);
        assert.match(
          String(reply.headers['content-security-policy']),
          /frame-ancestors 'none'/,
          url,
        );
        assert.equal(reply.headers['cache-control'], 'no-store', url);
      }
    }));

  it('다른 주소, 다른 사이트, 오래된 화면에서 온 요청을 막는다', () =>
    withServer(async (send, { conversation }, port) => {
      const body = { message: '안녕' };
      const denied: Array<[Record<string, string>, number, string]> = [
        [{ host: 'evil.example' }, 403, 'BAD_HOST'],
        [{ origin: 'https://evil.example' }, 403, 'BAD_ORIGIN'],
        [{ origin: `http://localhost:${port}` }, 403, 'BAD_ORIGIN'],
        [{ 'content-type': 'text/plain' }, 415, 'BAD_TYPE'],
        [{ 'x-wayfinder-token': 'b'.repeat(64) }, 403, 'STALE_PAGE'],
        [{ 'x-wayfinder-token': '' }, 403, 'STALE_PAGE'],
      ];
      for (const [headers, status, code] of denied) {
        const reply = await send('POST', '/api/chat', body, headers);
        assert.deepEqual([reply.status, JSON.parse(reply.text).code], [status, code]);
      }
      assert.equal(
        (await send('GET', '/api/state', undefined, { host: 'evil.example' })).status,
        403,
      );
      assert.equal((await conversation.state()).lastTurn, undefined);
    }));

  it('localhost로 열면 한 주소로 모은다', () =>
    withServer(async (send, _, port) => {
      const reply = await send('GET', '/', undefined, { host: `localhost:${port}` });
      assert.deepEqual([reply.status, reply.headers.location], [302, `http://127.0.0.1:${port}/`]);
    }));

  it('답을 흘려보내고, 화면이 떠나도 답을 되찾을 수 있다', () =>
    withServer(async (send, { conversation }, port) => {
      const reply = await send('POST', '/api/chat', { message: '안녕' });
      const events = reply.text
        .trim()
        .split('\n\n')
        .map((l) => JSON.parse(l.slice(6)));
      assert.equal(events[0].type, 'turn');
      assert.equal(events.at(-1).type, 'done');

      const headers = {
        origin: `http://127.0.0.1:${port}`,
        'content-type': 'application/json',
        'x-wayfinder-token': TOKEN,
      };
      const req = http.request({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/api/chat',
        headers,
      });
      req.on('error', () => undefined);
      req.end(JSON.stringify({ message: '느리게 300' }));
      await once(req, 'response');
      req.destroy();
      assert.equal((await send('POST', '/api/chat', { message: '또' })).status, 409);
      while ((await conversation.state()).busy) await new Promise((r) => setTimeout(r, 20));
      const { lastTurn } = JSON.parse((await send('GET', '/api/state')).text);
      assert.deepEqual([lastTurn.status, lastTurn.text], ['done', '늦었지만 답이에요.']);
    }));

  it('잘못된 입력을 거절한다', () =>
    withServer(async (send) => {
      for (const body of [{ message: '  ' }, { message: 'x'.repeat(10_001) }, {}, '{']) {
        assert.equal((await send('POST', '/api/chat', body)).status, 400);
      }
      assert.equal((await send('POST', '/api/chat', { message: 'x'.repeat(70_000) })).status, 413);
      assert.equal(
        (await send('POST', '/api/approval', { id: 'x', action: 'delete' })).status,
        400,
      );
      assert.equal((await send('POST', '/api/approval', { id: 'x', action: 'save' })).status, 404);
      assert.equal((await send('PUT', '/')).status, 405);
    }));

  it('기록은 읽기용 파일만 보여 준다', () =>
    withServer(async (send, { storage }) => {
      await storage.saveGoal(goal());
      const { files } = JSON.parse((await send('GET', '/api/voyages')).text);
      assert.deepEqual(files, [{ path: `goals/${GOAL_ID}/goal.md`, title: goal().title }]);
      const read = (p: string) => send('GET', `/api/voyages/file?path=${encodeURIComponent(p)}`);
      assert.match(JSON.parse((await read(files[0].path)).text).markdown, /옷장/);
      for (const bad of ['../../../etc/passwd', '/etc/passwd', 'about_me.json', '']) {
        assert.equal((await read(bad)).status, 404, bad);
      }
    }));
});
