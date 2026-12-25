import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { type AgyEvent, PERMISSION_HELP, THINKING, type TurnError } from '../domain/agy_events.js';
import type { AboutMeAction } from '../domain/improvements.js';
import { NoteError, stepRefSchema } from '../domain/notes.js';
import { composeMessage } from '../domain/turn_message.js';
import type { AboutMeResult, VoyageSnapshot } from '../domain/voyage_snapshot.js';
import { chooseAboutMe, finishAboutMe } from '../tools/about_me_request.js';
import { NotesStorage, stepFile } from '../tools/notes_storage.js';
import { isAlive, type ProcessRef } from '../tools/process_info.js';
import { loadSnapshot } from '../tools/snapshot_loader.js';
import { AgyProcess, type TurnResult } from './agy_process.js';
import type { WebConfig } from './config.js';
import type { Lock } from './lock.js';
import { clearReady, readReady, writeWorkspace } from './workspace.js';

const NEEDS_RESTART = new Set(['MCP_UNAVAILABLE', 'TIMEOUT', 'AGY_EXITED', 'BAD_OUTPUT']);

const sessionSchema = z.object({
  schemaVersion: z.literal(1),
  conversationId: z.string().optional(),
  notesDir: z.string(),
  lastSnapshotHash: z.string().optional(),
  aboutMeResult: z
    .object({ fact: z.string(), outcome: z.enum(['saved', 'declined', 'editing']) })
    .optional(),
});
type Session = z.infer<typeof sessionSchema>;

export type ScreenEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'notice'; text: string }
  | { type: 'done'; text: string; file?: string }
  | { type: 'approval'; id: string; fact: string }
  | { type: 'error'; error: TurnError };

const STOPPED: TurnResult = {
  ok: false,
  error: { code: 'AGY_EXITED', message: '답을 받기 전에 멈췄어요.' },
};

export interface LastTurn {
  turnId: string;
  status: 'running' | 'done' | 'failed';
  text?: string;
  /** 이 턴에 저장한 결과물. 화면에서 바로 열어 본다. */
  file?: string;
  error?: TurnError;
}

export class ConversationError extends Error {
  constructor(readonly code: 'BUSY' | 'NEEDS_RESTART') {
    super(code);
  }
}

export interface ConversationOptions {
  config: WebConfig;
  locks?: readonly Lock[];
  turnTimeout?: number;
  /** 평가에서 어떤 도구를 불렀는지 볼 때 쓴다. */
  onTool?: (name: string, args: Record<string, unknown>) => void;
}

/** 대화 하나의 상태. 턴이 진행되는 동안에는 agy 쪽만, 쉬는 동안에는 여기서만 기록을 쓴다. */
export class Conversation {
  private agy?: AgyProcess;
  private runId = '';
  private mcp?: ProcessRef;
  private busy = false;
  private stopping = false;
  private needsRestart = false;
  private lastTurn?: LastTurn;
  private stuck: number[] = [];
  /** 이번 턴에 저장하려 한 결과물 */
  private savedSteps: Array<{ goalId: string; stepId: number }> = [];
  private running: Promise<void> = Promise.resolve();
  /** 마지막으로 시작한 세션 쓰기 */
  private sessionWrite: Promise<unknown> = Promise.resolve();
  private readonly storage: NotesStorage;

  constructor(private readonly options: ConversationOptions) {
    this.storage = new NotesStorage(options.config.notesDir);
  }

  async state() {
    const request = this.busy ? undefined : await this.pendingApproval();
    return {
      mode: this.options.config.mode,
      alive: this.agy?.alive ?? false,
      busy: this.busy || this.stopping,
      needsRestart: this.needsRestart,
      approval: request && { id: request.id, fact: request.fact },
      lastTurn: this.lastTurn,
      /** 끝내지 못한 프로세스 번호. 직접 끝내야 한다. */
      stuck: this.stuck,
    };
  }

  /** 시작만 확인하고 바로 돌려준다. 듣는 쪽이 떠나도 턴은 끝까지 간다. */
  start(
    text: string,
    onEvent: (event: ScreenEvent) => void,
  ): { turnId: string; done: Promise<void> } {
    if (this.busy || this.stopping) throw new ConversationError('BUSY');
    if (this.needsRestart) throw new ConversationError('NEEDS_RESTART');
    this.busy = true;
    const turnId = randomUUID();
    this.lastTurn = { turnId, status: 'running' };
    this.running = this.run(turnId, text, onEvent);
    return { turnId, done: this.running };
  }

  async restart(fresh: boolean): Promise<void> {
    if (this.stopping) throw new ConversationError('BUSY');
    this.stopping = true;
    try {
      await this.shutdown();
      if (fresh) {
        await this.updateSession(() => this.emptySession());
        this.lastTurn = undefined;
      }
      this.needsRestart = false;
    } finally {
      this.stopping = false;
    }
  }

  async approve(id: string, action: AboutMeAction): Promise<void> {
    if (this.busy || this.stopping) throw new ConversationError('BUSY');
    this.busy = true;
    try {
      await chooseAboutMe(this.storage, id, action);
      await this.finishApproval();
    } finally {
      this.busy = false;
    }
  }

  async close(): Promise<void> {
    this.stopping = true;
    await this.shutdown();
  }

  private async run(turnId: string, text: string, onEvent: (event: ScreenEvent) => void) {
    const emit = (event: ScreenEvent) => {
      try {
        onEvent(event);
      } catch {
        // 화면이 닫혔다. 답은 lastTurn에 남는다.
      }
    };
    emit({ type: 'status', text: THINKING });
    this.savedSteps = [];
    const startedAt = Date.now();
    let result: TurnResult;
    try {
      result = await this.takeTurn(text, emit);
    } catch (err) {
      const message = err instanceof NoteError ? err.message : '메시지를 준비하지 못했어요.';
      result = { ok: false, error: { code: 'AGY_ERROR', message } };
    }
    if (!result.ok && NEEDS_RESTART.has(result.error.code)) {
      this.needsRestart = true;
      // 종료를 확인하기 전에는 busy를 풀지 않는다. 남은 프로세스가 기록을 쓰고 있을 수 있다.
      if (!this.stopping) await this.stopAgy();
    }
    if (!result.ok && this.stopping) result = STOPPED;
    const file = result.ok ? await this.savedFile(startedAt) : undefined;
    this.lastTurn = result.ok
      ? { turnId, status: 'done', text: result.text, file }
      : { turnId, status: 'failed', error: result.error };
    this.busy = false;
    emit(
      result.ok
        ? { type: 'done', text: result.text, file }
        : { type: 'error', error: result.error },
    );
    const approval = await this.pendingApproval();
    if (approval) emit({ type: 'approval', id: approval.id, fact: approval.fact });
  }

  private async takeTurn(text: string, emit: (event: ScreenEvent) => void): Promise<TurnResult> {
    await this.finishApproval().catch((err: unknown) => {
      const reason = err instanceof NoteError ? err.message : '기록 파일을 확인해 주세요.';
      emit({ type: 'notice', text: `나에 대한 사실을 아직 처리하지 못했어요. ${reason}` });
    });
    await this.sessionWrite;
    let session = await this.loadSession();
    const snapshot: VoyageSnapshot = {
      ...(await loadSnapshot(this.storage)),
      aboutMeResult: session.aboutMeResult,
    };
    const hash = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const changed = hash !== session.lastSnapshotHash || session.aboutMeResult !== undefined;
    await this.ensureStarted(session);
    let result = await this.send(composeMessage(text, changed ? snapshot : undefined), emit);

    if (!result.ok && result.missingConversation) {
      emit({
        type: 'notice',
        text: '지난 대화를 찾지 못해 새 대화로 이어 가요. 저장한 기록은 그대로 있어요.',
      });
      await this.stopAgy();
      // 새 대화는 요약을 받은 적이 없다.
      session = await this.updateSession((old) => ({
        ...old,
        conversationId: undefined,
        lastSnapshotHash: undefined,
      }));
      await this.ensureStarted(session);
      result = await this.send(composeMessage(text, snapshot), emit);
    }
    if (!result.ok) return result;
    if (!(await this.mcpConnected())) {
      return {
        ok: false,
        error: {
          code: 'MCP_UNAVAILABLE',
          message:
            '기록 도구와의 연결이 끊겼어요. 저장된 것이 있을 수 있으니 기록에서 확인하고 다시 시작해 주세요.',
          detail: result.text,
        },
      };
    }
    if (result.denied) emit({ type: 'notice', text: PERMISSION_HELP });
    // 성공한 턴에 보낸 것만 모델이 안다고 본다.
    await this.updateSession(({ aboutMeResult: _, ...rest }) => ({
      ...rest,
      lastSnapshotHash: hash,
    })).catch(() =>
      emit({ type: 'notice', text: '대화를 이어 갈 정보를 적지 못했어요. 기록은 저장돼 있어요.' }),
    );
    return result;
  }

  private send(message: string, emit: (event: ScreenEvent) => void): Promise<TurnResult> {
    const onEvent = (event: AgyEvent) => {
      if (event.type === 'status' || event.type === 'delta') emit(event);
      if (event.type === 'tool') {
        this.options.onTool?.(event.name, event.args);
        if (event.name === 'save_step_file') {
          const { data } = stepRefSchema.safeParse(event.args);
          if (data) this.savedSteps.push(data);
        }
      }
      if (!this.mcp) this.noticeMcp().catch(() => undefined);
    };
    const agy = this.agy;
    if (!agy || this.stopping) return Promise.resolve(STOPPED);
    return agy.send(message, onEvent, this.options.turnTimeout ?? 120_000);
  }

  /** 저장이 거절되면 옛 글이 남아 있다. 이번 턴에 바뀐 파일 중 마지막 것만 알려 준다. */
  private async savedFile(since: number): Promise<string | undefined> {
    for (const { goalId, stepId } of [...this.savedSteps].reverse()) {
      const savedAt = await this.storage.stepFileSavedAt(goalId, stepId).catch(() => undefined);
      // 파일 시각의 소수점 아래가 잘려도 이번 턴의 저장으로 본다.
      if (savedAt !== undefined && savedAt >= since - 1) return stepFile(goalId, stepId);
    }
    return undefined;
  }

  private async ensureStarted(session: Session): Promise<void> {
    if (this.agy?.alive) return;
    const { config } = this.options;
    const old = await readReady(config.home);
    if (old && (await isAlive(old))) {
      throw new NoteError(
        'STORAGE_ERROR',
        `이전 기록 도구가 아직 끝나지 않았어요 (번호 ${old.pid}).`,
      );
    }
    await clearReady(config.home);
    this.mcp = undefined;
    this.runId = randomUUID();
    const cwd = await writeWorkspace(config, this.runId);
    this.agy = new AgyProcess({
      command: config.command,
      model: config.model,
      cwd,
      conversationId: session.conversationId,
      onInit: (conversationId) => {
        // 적지 못하면 다음에 이어 가지 못할 뿐이라 이번 턴은 계속한다.
        this.updateSession((old) => ({ ...old, conversationId })).catch(() => undefined);
      },
    });
    await this.track();
  }

  private async noticeMcp(): Promise<void> {
    const ready = await readReady(this.options.config.home);
    if (this.mcp || ready?.runId !== this.runId) return;
    this.mcp = { pid: ready.pid, startedAt: ready.startedAt };
    await this.track();
  }

  private async mcpConnected(): Promise<boolean> {
    await this.noticeMcp();
    return this.mcp !== undefined && isAlive(this.mcp);
  }

  private async track(): Promise<void> {
    const children = [await this.agy?.describe(), this.mcp].filter((p) => p !== undefined);
    for (const lock of this.options.locks ?? []) await lock.track(children);
  }

  private async shutdown(): Promise<void> {
    await this.stopAgy();
    await this.running;
    // 멈추라고 하는 사이에 막 시작한 것이 있을 수 있다.
    await this.stopAgy();
    await this.sessionWrite;
  }

  private async stopAgy(): Promise<void> {
    const agy = this.agy;
    if (!agy) return;
    await this.noticeMcp();
    do {
      this.stuck = await agy.stop(this.mcp);
    } while (this.stuck.length > 0);
    this.agy = undefined;
    this.mcp = undefined;
    await clearReady(this.options.config.home);
    await this.track();
  }

  private async pendingApproval() {
    const request = await this.storage.readAboutMeRequest().catch(() => undefined);
    return request?.chosen ? undefined : request;
  }

  private finishApproval(): Promise<void> {
    return finishAboutMe(this.storage, async (aboutMeResult: AboutMeResult) => {
      await this.updateSession((old) => ({ ...old, aboutMeResult }));
    });
  }

  private get sessionFile(): string {
    return path.join(this.options.config.home, 'session.json');
  }

  private emptySession(): Session {
    return { schemaVersion: 1, notesDir: this.options.config.notesDir };
  }

  /** 읽지 못하면 새 대화로 본다. 잃는 것은 대화의 맥락뿐이고 기록은 따로 있다. */
  private async loadSession(): Promise<Session> {
    try {
      const session = sessionSchema.parse(JSON.parse(await fs.readFile(this.sessionFile, 'utf-8')));
      return session.notesDir === this.options.config.notesDir ? session : this.emptySession();
    } catch {
      return this.emptySession();
    }
  }

  /** 읽고 고쳐 쓰는 일이 겹치지 않게 차례로 한다. */
  private updateSession(change: (session: Session) => Session): Promise<Session> {
    const written = this.sessionWrite.then(async () => {
      const session = change(await this.loadSession());
      await fs.mkdir(this.options.config.home, { recursive: true });
      const temporary = `${this.sessionFile}.${randomUUID()}`;
      try {
        await fs.writeFile(temporary, JSON.stringify(session, null, 2));
        await fs.rename(temporary, this.sessionFile);
      } finally {
        await fs.rm(temporary, { force: true });
      }
      return session;
    });
    this.sessionWrite = written.catch(() => undefined);
    return written;
  }
}
