import { timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import * as path from 'node:path';
import { z } from 'zod';
import { aboutMeActionSchema } from '../domain/improvements.js';
import { NoteError } from '../domain/notes.js';
import { NotesStorage } from '../tools/notes_storage.js';
import type { WebConfig } from './config.js';
import { type Conversation, ConversationError, type ScreenEvent } from './conversation.js';

const TOKEN_PLACEHOLDER = '__WAYFINDER_TOKEN__';
const BODY_LIMIT = 64 * 1024;
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/message_format.js': ['message_format.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const chatSchema = z.object({ message: z.string().trim().min(1).max(10_000) });
const restartSchema = z.object({ fresh: z.boolean() });
const approvalSchema = z.object({ id: z.string().min(1), action: aboutMeActionSchema });

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface RouteOptions {
  config: Pick<WebConfig, 'port' | 'publicDir' | 'notesDir'>;
  conversation: Conversation;
  /** 시작할 때마다 새로 만드는 값. index.html로만 화면에 전한다. */
  token: string;
  agyVersion?: { name: string; verified: boolean };
}

export function createRoutes(options: RouteOptions): RequestListener {
  const { config, conversation, token, agyVersion } = options;
  const storage = new NotesStorage(config.notesDir);
  const origin = `http://127.0.0.1:${config.port}`;

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', origin);
    const { host } = req.headers;
    if (host === `localhost:${config.port}` && req.method === 'GET' && url.pathname === '/') {
      // 주소가 다르면 화면에 저장한 대화도 달라진다. 한 주소로 모은다.
      res.writeHead(302, { ...HEADERS, Location: `${origin}/` }).end();
      return;
    }
    // 다른 사이트가 이름을 바꿔 이 서버를 가리키게 하는 공격을 막는다.
    if (host !== `127.0.0.1:${config.port}`)
      throw new HttpError(403, 'BAD_HOST', '허용하지 않는 주소입니다.');
    if (req.method === 'GET') return get(url, res);
    if (req.method === 'POST') {
      checkSender(req);
      return post(url.pathname, await readBody(req), res);
    }
    throw new HttpError(405, 'BAD_METHOD', '허용하지 않는 방식입니다.');
  }

  async function get(url: URL, res: ServerResponse): Promise<void> {
    const file = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : undefined;
    if (file) {
      const content = await fs.readFile(path.join(config.publicDir, file[0]), 'utf-8');
      res.writeHead(200, { ...HEADERS, 'Content-Type': `${file[1]}; charset=utf-8` });
      res.end(url.pathname === '/' ? content.replace(TOKEN_PLACEHOLDER, token) : content);
      return;
    }
    if (url.pathname === '/api/state') {
      return json(res, 200, { ...(await conversation.state()), agyVersion });
    }
    if (url.pathname === '/api/voyages') {
      const paths = await storage.listMarkdown();
      const files = await Promise.all(
        paths.map(async (file) => {
          const [first = ''] = (await storage.readMarkdown(file)).split('\n');
          return { path: file, title: first.replace(/^# /, '') };
        }),
      );
      return json(res, 200, { files });
    }
    if (url.pathname === '/api/voyages/file') {
      const markdown = await storage.readMarkdown(url.searchParams.get('path') ?? '');
      return json(res, 200, { markdown });
    }
    throw new HttpError(404, 'NOT_FOUND', '없는 주소입니다.');
  }

  function checkSender(req: IncomingMessage): void {
    if (req.headers.origin !== origin) {
      throw new HttpError(403, 'BAD_ORIGIN', '이 화면에서 보낸 요청이 아닙니다.');
    }
    if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
      throw new HttpError(415, 'BAD_TYPE', 'JSON만 받습니다.');
    }
    const given = Buffer.from(String(req.headers['x-wayfinder-token'] ?? ''));
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new HttpError(403, 'STALE_PAGE', '서버가 다시 시작됐어요. 새로고침해 주세요.');
    }
  }

  async function post(pathname: string, body: unknown, res: ServerResponse): Promise<void> {
    if (pathname === '/api/chat') return chat(chatSchema.parse(body).message, res);
    if (pathname === '/api/restart') {
      await conversation.restart(restartSchema.parse(body).fresh);
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/approval') {
      const { id, action } = approvalSchema.parse(body);
      await conversation.approve(id, action);
      return json(res, 200, { ok: true });
    }
    throw new HttpError(404, 'NOT_FOUND', '없는 주소입니다.');
  }

  async function chat(message: string, res: ServerResponse): Promise<void> {
    const write = (event: ScreenEvent | { type: 'turn'; turnId: string }) => {
      if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const early: ScreenEvent[] = [];
    let ready = false;
    const { turnId, done } = conversation.start(message, (event) =>
      ready ? write(event) : early.push(event),
    );
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8' });
    write({ type: 'turn', turnId });
    ready = true;
    for (const event of early) write(event);
    await done;
    res.end();
  }

  return (req, res) => {
    route(req, res).catch((err: unknown) => {
      if (res.headersSent) return res.end();
      const { status, code, message } = toHttpError(err);
      json(res, status, { code, message });
    });
  };
}

function toHttpError(err: unknown): { status: number; code: string; message: string } {
  if (err instanceof HttpError) return err;
  if (err instanceof ConversationError) {
    const message = err.code === 'BUSY' ? '아직 답하고 있어요.' : '먼저 다시 시작해 주세요.';
    return { status: 409, code: err.code, message };
  }
  if (err instanceof z.ZodError)
    return { status: 400, code: 'INVALID_INPUT', message: '입력을 확인해 주세요.' };
  if (err instanceof NoteError) {
    return { status: err.code === 'NOT_FOUND' ? 404 : 409, code: err.code, message: err.message };
  }
  // 개인 기록이나 로컬 경로가 섞일 수 있어 원문은 내보내지 않는다.
  return { status: 500, code: 'INTERNAL', message: '처리하지 못했어요.' };
}

function json(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT) throw new HttpError(413, 'TOO_LARGE', '너무 길어요.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  } catch {
    throw new HttpError(400, 'INVALID_INPUT', '입력을 확인해 주세요.');
  }
}
