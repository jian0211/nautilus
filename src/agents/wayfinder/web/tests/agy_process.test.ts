import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AgyEvent } from '../../domain/agy_events.js';
import { describeProcess, isAlive } from '../../tools/process_info.js';
import { withStorage } from '../../tools/tests/test_helpers.js';
import { AgyProcess, agyEnv, type TurnResult } from '../agy_process.js';

/** 정해 둔 코드를 agy 대신 띄운다. */
function withScript(code: string, run: (agy: AgyProcess) => Promise<void>): Promise<void> {
  return withStorage(async (_, root) => {
    const file = path.join(root, 'fake.mjs');
    await fs.writeFile(file, code);
    const agy = new AgyProcess({
      command: [process.execPath, file],
      model: 'm',
      cwd: root,
      onInit: () => undefined,
    });
    try {
      await run(agy);
    } finally {
      await agy.stop();
    }
  });
}
const code = (r: TurnResult) => (r.ok ? 'ok' : r.error.code);
const ON_LINE = "process.stdin.on('data', async () => {";

describe('agy 프로세스', () => {
  it('글자 중간에서 잘려 온 한글과 한 번에 온 여러 줄을 바르게 잇는다', () => {
    const lines = [
      {
        event: 'step_update',
        step_update: { step_type: 'agent_response', text_delta: '안녕하세요' },
      },
      { event: 'result', result: { status: 'SUCCESS', response: '안녕하세요' } },
    ];
    const text = `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`;
    const script = `const b = Buffer.from(${JSON.stringify(text)}); ${ON_LINE}
      for (let i = 0; i < b.length; i += 7) { process.stdout.write(b.subarray(i, i + 7)); await new Promise((r) => setTimeout(r, 1)); }
    });`;
    return withScript(script, async (agy) => {
      const events: AgyEvent[] = [];
      const result = await agy.send('x', (e) => events.push(e), 5000);
      assert.deepEqual(result, { ok: true, text: '안녕하세요', denied: false });
      assert.deepEqual(events, [{ type: 'delta', text: '안녕하세요' }]);
    });
  });

  it('시간 초과, 읽을 수 없는 답, 갑작스러운 종료를 구분한다', async () => {
    await withScript('process.stdin.resume();', async (agy) => {
      assert.equal(code(await agy.send('x', () => undefined, 100)), 'TIMEOUT');
    });
    await withScript(`${ON_LINE} console.log('?') });`, async (agy) => {
      assert.equal(code(await agy.send('x', () => undefined, 5000)), 'BAD_OUTPUT');
    });
    await withScript('process.exit(3);', async (agy) => {
      assert.equal(code(await agy.send('x', () => undefined, 5000)), 'AGY_EXITED');
      assert.equal(agy.alive, false);
    });
  });

  it('명령이 없으면 설치를 안내한다', () =>
    withStorage(async (_, cwd) => {
      const agy = new AgyProcess({
        command: ['no-such-agy'],
        model: 'm',
        cwd,
        onInit: () => undefined,
      });
      assert.equal(code(await agy.send('x', () => undefined, 5000)), 'AGY_NOT_FOUND');
      assert.deepEqual(await agy.stop(), []);
    }));

  it('입력을 닫아도 끝나지 않는 프로세스와 그 자식까지 끝낸다', { timeout: 20_000 }, () =>
    withStorage(async (_, root) => {
      const file = path.join(root, 'fake.mjs');
      const child = "require('node:child_process')";
      await fs.writeFile(
        file,
        `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
         process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);
         const c = ${child}.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"]);
         require('node:fs').writeFileSync('child', String(c.pid));`,
      );
      const agy = new AgyProcess({
        command: [process.execPath, file],
        model: 'm',
        cwd: root,
        onInit: () => undefined,
      });
      const pidFile = path.join(root, 'child');
      while (!(await fs.readFile(pidFile, 'utf-8').catch(() => '')))
        await new Promise((r) => setTimeout(r, 20));
      assert.deepEqual(await agy.stop(), []);
      const pid = Number(await fs.readFile(pidFile, 'utf-8'));
      assert.throws(() => process.kill(pid, 0));
    }),
  );

  it('API 키를 넘기지 않는다', () => {
    const env = agyEnv({
      PATH: '/bin',
      GEMINI_API_KEY: 'a',
      GOOGLE_API_KEY: 'b',
      GOOGLE_GENAI_API_KEY: 'c',
    });
    assert.deepEqual(env, { PATH: '/bin' });
  });

  it('답을 내고 바로 끝나거나 이상한 줄을 더 보내도 받은 답을 지킨다', async () => {
    const line = JSON.stringify({
      event: 'result',
      result: { status: 'SUCCESS', response: '완성된 답' },
    });
    for (const after of ['process.exit(0)', 'process.exit(3)', "console.log('?')"]) {
      await withScript(
        `${ON_LINE} console.log(${JSON.stringify(line)}); ${after} });`,
        async (agy) => {
          const result = await agy.send('x', () => undefined, 5000);
          assert.deepEqual(result, { ok: true, text: '완성된 답', denied: false }, after);
        },
      );
    }
  });

  it('결과를 내고 바로 끝나도 원인을 잃지 않는다', async () => {
    const cases = {
      'quota exceeded': 'USAGE_LIMIT',
      'authentication required': 'LOGIN_REQUIRED',
      'conversation "x" not found': 'AGY_EXITED',
    };
    for (const [error, expected] of Object.entries(cases)) {
      const line = JSON.stringify({ event: 'result', result: { status: 'ERROR', error } });
      await withScript(
        `${ON_LINE} console.log(${JSON.stringify(line)}); process.exit(1) });`,
        async (agy) => {
          const result = await agy.send('x', () => undefined, 5000);
          assert.ok(!result.ok);
          assert.ok(result.error.code === expected || expected === 'AGY_EXITED', result.error.code);
          assert.equal(result.missingConversation, expected === 'AGY_EXITED');
        },
      );
    }
  });

  it('다른 그룹에 남은 기록 도구까지 끝낸다', { timeout: 20_000 }, () =>
    withScript(
      "process.stdin.on('data', () => {}).on('end', () => process.exit(0));",
      async (agy) => {
        const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
          detached: true,
        });
        await once(other, 'spawn');
        const ref = await describeProcess(other.pid ?? 0);
        assert.ok(ref);
        assert.deepEqual(await agy.stop(ref), []);
        assert.equal(await isAlive(ref), false);
      },
    ),
  );
});
