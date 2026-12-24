import { type ChildProcess, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import {
  type AgyEvent,
  explainFailure,
  isDenied,
  isMissingConversation,
  parseAgyLine,
  type TurnError,
} from '../domain/agy_events.js';
import { describeProcess, isAlive, type ProcessRef } from '../tools/process_info.js';

const API_KEYS = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_API_KEY'];
const CLOSE_WAIT = 5000;
const TERM_WAIT = 2000;
const KILL_WAIT = 2000;

export type TurnResult =
  | { ok: true; text: string; denied?: boolean }
  | { ok: false; error: TurnError; missingConversation?: boolean };

export interface AgyOptions {
  command: readonly string[];
  model: string;
  cwd: string;
  conversationId?: string;
  onInit: (conversationId: string) => void;
}

/** 뜻하지 않게 유료 API 키로 실행되지 않게 한다. */
export function agyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !API_KEYS.includes(key)));
}

/** agy 프로세스 하나. 한 번에 한 턴만 주고받는다. */
export class AgyProcess {
  private readonly child: ChildProcess;
  private stderr = '';
  private resultError = '';
  private started = false;
  private exited = false;
  private listener?: (event: AgyEvent | { type: 'broken' } | { type: 'exit' }) => void;

  constructor(private readonly options: AgyOptions) {
    const [file = '', ...prefix] = options.command;
    const args = [
      ...prefix,
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--agent',
      'wayfinder',
      '--model',
      options.model,
      ...(options.conversationId ? ['--conversation', options.conversationId] : []),
    ];
    // 별도 그룹으로 띄워야 agy가 띄운 프로세스까지 함께 끝낼 수 있다.
    this.child = spawn(file, args, {
      cwd: options.cwd,
      env: agyEnv(process.env),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    const done = (reason = '') => {
      if (this.exited) return;
      this.stderr += reason;
      this.exited = true;
      this.listener?.({ type: 'exit' });
    };
    this.child.once('error', (err: NodeJS.ErrnoException) =>
      done(err.code === 'ENOENT' ? 'agy-command-missing' : err.message),
    );
    this.child.once('close', () => done());
    // 하위 프로세스가 출력을 붙잡고 있으면 close가 오지 않는다. 남은 출력을 읽을 틈만 준다.
    this.child.once('exit', () => setTimeout(done, 1000));
    // 끝난 프로세스에 쓰면 나는 오류. 종료는 위에서 따로 다룬다.
    this.child.stdin?.on('error', () => undefined);
    this.child.stderr?.setEncoding('utf-8').on('data', (text: string) => {
      this.stderr = (this.stderr + text).slice(-8000);
    });
    if (this.child.stdout) {
      this.child.stdout.setEncoding('utf-8');
      createInterface({ input: this.child.stdout }).on('line', (line) => this.receive(line));
    }
  }

  get alive(): boolean {
    return !this.exited;
  }

  async describe(): Promise<ProcessRef | undefined> {
    return this.child.pid ? describeProcess(this.child.pid) : undefined;
  }

  send(message: string, onEvent: (event: AgyEvent) => void, timeout: number): Promise<TurnResult> {
    if (!this.exited) {
      this.stderr = '';
      this.resultError = '';
    }
    return new Promise((resolve) => {
      const finish = (result: TurnResult) => {
        clearTimeout(timer);
        this.listener = undefined;
        resolve(result);
      };
      const fail = (error: TurnError) => finish({ ok: false, error });
      const timer = setTimeout(
        () =>
          fail({
            code: 'TIMEOUT',
            message:
              '답이 너무 오래 걸려 멈췄어요. 저장된 것이 있을 수 있으니 기록에서 확인하세요.',
          }),
        timeout,
      );
      this.listener = (event) => {
        if (event.type === 'exit') return finish(this.explainExit());
        if (event.type === 'broken') {
          return fail({
            code: 'BAD_OUTPUT',
            message: 'agy의 답을 읽지 못했어요. 버전이 바뀌었을 수 있어요.',
          });
        }
        if (event.type !== 'result') return onEvent(event);
        // 답은 이미 정해졌다. 곧바로 끝나거나 이상한 줄이 와도 바꾸지 않는다.
        this.listener = undefined;
        clearTimeout(timer);
        this.resultError = event.error;
        // 거절이나 실패의 이유는 결과보다 조금 늦게 표준 오류로 온다.
        setTimeout(() => {
          if (!event.ok) return finish(this.explain(explainFailure));
          finish({ ok: true, text: event.text, denied: isDenied(this.stderr) });
        }, 150);
      };
      if (this.exited) return this.listener({ type: 'exit' });
      const line = JSON.stringify({ event: 'user', message: { content: message } });
      this.child.stdin?.write(`${line}\n`);
    });
  }

  /** agy와 MCP 서버가 모두 끝난 것을 확인한다. 남은 것이 있으면 그 번호를 돌려준다. */
  async stop(mcp?: ProcessRef): Promise<number[]> {
    this.child.stdin?.end();
    const gone = async () => {
      const left = mcp && (await isAlive(mcp)) ? [mcp.pid] : [];
      return this.exited && !this.groupAlive() ? left : [...left, this.child.pid ?? 0];
    };
    if (await settles(gone, CLOSE_WAIT)) return [];
    for (const [signal, wait] of [
      ['SIGTERM', TERM_WAIT],
      ['SIGKILL', KILL_WAIT],
    ] as const) {
      this.signalGroup(signal);
      if (mcp && (await isAlive(mcp))) ignoreMissing(() => process.kill(mcp.pid, signal));
      if (await settles(gone, wait)) return [];
    }
    return gone();
  }

  private receive(line: string): void {
    if (!line.trim()) return;
    let events: AgyEvent[];
    try {
      events = parseAgyLine(line);
    } catch {
      this.listener?.({ type: 'broken' });
      return;
    }
    for (const event of events) {
      if (event.type === 'init') {
        this.started = true;
        this.options.onInit(event.conversationId);
      }
      this.listener?.(event);
    }
  }

  private explainExit(): TurnResult {
    if (this.stderr.includes('agy-command-missing')) {
      return {
        ok: false,
        error: {
          code: 'AGY_NOT_FOUND',
          message:
            'agy를 찾지 못했어요. brew install --cask antigravity-cli로 설치한 뒤 다시 시작해 주세요.',
        },
      };
    }
    return this.explain((output) => {
      const known = explainFailure(output);
      if (known.code !== 'AGY_ERROR') return known;
      const message = 'agy가 갑자기 끝났어요. 다시 시작해 주세요.';
      return { code: 'AGY_EXITED', message, detail: known.detail };
    });
  }

  /** 결과를 받자마자 끝나기도 하므로, 결과의 오류와 표준 오류를 함께 본다. */
  private explain(toError: (output: string) => TurnError): TurnResult {
    const output = `${this.resultError}\n${this.stderr}`;
    const missingConversation = !this.started && isMissingConversation(output);
    return { ok: false, error: toError(output), missingConversation };
  }

  private groupAlive(): boolean {
    const { pid } = this.child;
    if (!pid) return false;
    try {
      process.kill(-pid, 0);
      return true;
    } catch (err) {
      return err instanceof Error && 'code' in err && err.code === 'EPERM';
    }
  }

  private signalGroup(signal: NodeJS.Signals): void {
    const { pid } = this.child;
    if (pid) ignoreMissing(() => process.kill(-pid, signal));
  }
}

function ignoreMissing(run: () => void): void {
  try {
    run();
  } catch {
    // 그 사이에 스스로 끝났다.
  }
}

async function settles(left: () => Promise<number[]>, wait: number): Promise<boolean> {
  const until = Date.now() + wait;
  for (;;) {
    if ((await left()).length === 0) return true;
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
