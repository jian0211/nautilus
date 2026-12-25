import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { WebConfig } from '../web/config.js';
import { Conversation, type ScreenEvent } from '../web/conversation.js';
import { NotesStorage } from '../tools/notes_storage.js';

export interface TurnRecord {
  user: string;
  reply: string;
  tools: Array<{ name: string; args: Record<string, unknown> }>;
  /** 첫 진행 표시까지, 답이 끝날 때까지 걸린 시간 */
  firstMs: number;
  ms: number;
}
export interface SessionRecord {
  turns: TurnRecord[];
}

export interface SessionOptions {
  config: WebConfig;
  /** 정해 둔 말, 또는 지금까지의 대화를 보고 다음 말을 정하는 함수. undefined면 끝낸다. */
  turns: readonly string[] | ((record: SessionRecord) => Promise<string | undefined>);
  seed?: (storage: NotesStorage) => Promise<unknown>;
  /** 이 말부터는 앞 대화를 모르는 새 대화로 한다. */
  startsFresh?: (user: string) => boolean;
}

/** 임시 폴더에서 실제 화면과 같은 길로 대화한다. inspect가 끝나면 폴더를 지운다. */
export async function runSession<T>(
  { config: base, turns, seed, startsFresh }: SessionOptions,
  inspect: (storage: NotesStorage, record: SessionRecord) => Promise<T>,
): Promise<T> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'wayfinder-eval-'));
  const config = { ...base, home, notesDir: path.join(home, 'voyages') };
  const storage = new NotesStorage(config.notesDir);
  await fs.mkdir(config.notesDir);
  let tools: TurnRecord['tools'] = [];
  const conversation = new Conversation({
    config,
    onTool: (name, args) => tools.push({ name, args }),
  });
  try {
    await seed?.(storage);
    const record: SessionRecord = { turns: [] };
    const next = Array.isArray(turns)
      ? async () => turns[record.turns.length]
      : (turns as Exclude<typeof turns, readonly string[]>);
    for (let user = await next(record); user !== undefined; user = await next(record)) {
      if (record.turns.length > 0 && startsFresh?.(user)) await conversation.restart(true);
      tools = [];
      const started = Date.now();
      let firstMs = 0;
      const events: ScreenEvent[] = [];
      await conversation.start(user, (event) => {
        firstMs ||= Date.now() - started || 1;
        events.push(event);
      }).done;
      const failed = events.find((e) => e.type === 'error');
      if (failed)
        throw new Error(`${failed.error.code}: ${failed.error.detail ?? failed.error.message}`);
      const reply = events.flatMap((e) => (e.type === 'done' ? [e.text] : [])).join('\n');
      record.turns.push({ user, reply, tools, firstMs, ms: Date.now() - started });
    }
    return await inspect(storage, record);
  } finally {
    await conversation.close();
    await fs.rm(home, { recursive: true, force: true });
  }
}

/** 모든 상황에서 지켜야 하는 것. 어긴 것만 돌려준다. */
export function checkSkills(
  record: SessionRecord,
  expected: readonly string[],
  optional: readonly string[] = [],
): string[] {
  const loaded = record.turns
    .flatMap((t) => t.tools)
    .filter((t) => t.name === 'load_skill')
    .map((t) => String(t.args.name));
  const unique = [...new Set(loaded)];
  const problems: string[] = [];
  if (unique.length !== loaded.length) {
    problems.push(`스킬을 다시 읽었습니다: ${loaded.join(', ')}`);
  }
  if (
    expected.some((s) => !unique.includes(s)) ||
    unique.some((s) => !expected.includes(s) && !optional.includes(s))
  ) {
    problems.push(
      `읽은 스킬: ${unique.join(', ') || '없음'} / 기대: ${expected.join(', ') || '없음'}`,
    );
  }
  return problems;
}
