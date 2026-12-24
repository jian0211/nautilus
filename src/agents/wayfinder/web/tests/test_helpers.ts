import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { NotesStorage } from '../../tools/notes_storage.js';
import { readConfig, type WebConfig } from '../config.js';
import { Conversation, type ConversationOptions, type ScreenEvent } from '../conversation.js';

export async function withConfig(run: (config: WebConfig) => Promise<void>): Promise<void> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'wayfinder-web-'));
  try {
    await run(readConfig({ AGY_MODE: 'mock', WAYFINDER_HOME: home }));
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
}

export interface Talk {
  config: WebConfig;
  conversation: Conversation;
  storage: NotesStorage;
  say: (text: string) => Promise<ScreenEvent[]>;
  reopen: () => Promise<Conversation>;
}

/** 연습용 agy와 대화한다. 끝나면 띄운 프로세스까지 정리한다. */
export function withConversation(
  run: (talk: Talk) => Promise<void>,
  options: Partial<ConversationOptions> = {},
): Promise<void> {
  return withConfig(async (config) => {
    const open = () => new Conversation({ config, turnTimeout: 10_000, ...options });
    const talk: Talk = {
      config,
      conversation: open(),
      storage: new NotesStorage(config.notesDir),
      say: async (text) => {
        const events: ScreenEvent[] = [];
        await talk.conversation.start(text, (e) => events.push(e)).done;
        return events;
      },
      reopen: async () => {
        await talk.conversation.close();
        talk.conversation = open();
        return talk.conversation;
      },
    };
    try {
      await run(talk);
    } finally {
      await talk.conversation.close();
    }
  });
}

export const answer = (events: readonly ScreenEvent[]) =>
  events.flatMap((e) => (e.type === 'done' ? [e.text] : [])).join();
export const errorCode = (events: readonly ScreenEvent[]) =>
  events.flatMap((e) => (e.type === 'error' ? [e.error.code] : [])).join();
