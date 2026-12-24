import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describeProcess } from '../../tools/process_info.js';
import { withStorage } from '../../tools/tests/test_helpers.js';
import { acquireLock } from '../lock.js';

const sleeper = async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  await once(child, 'spawn');
  const ref = await describeProcess(child.pid ?? 0);
  assert.ok(ref);
  return { child, ref };
};

describe('잠금', () => {
  it('한 폴더를 둘이 쓰지 못하고, 풀면 다시 쓸 수 있다', () =>
    withStorage(async (_, root) => {
      const lock = await acquireLock(root);
      await assert.rejects(acquireLock(root), new RegExp(String(process.pid)));
      await lock.release();
      await (await acquireLock(root)).release();
      assert.deepEqual(await fs.readdir(root), []);
    }));

  it('서버가 꺼져도 agy가 살아 있으면 이어받지 않고, 끝나면 이어받는다', () =>
    withStorage(async (_, root) => {
      const { child, ref } = await sleeper();
      const dead = { pid: process.pid, startedAt: 'Mon Jan 1 00:00:00 2001' };
      await fs.writeFile(path.join(root, '.lock'), JSON.stringify({ processes: [dead, ref] }));
      await assert.rejects(acquireLock(root), new RegExp(`번호 ${ref.pid}\\)`));
      child.kill('SIGKILL');
      await once(child, 'exit');
      await (await acquireLock(root)).release();
    }));

  it('띄운 프로세스를 함께 적고, 읽지 못하는 잠금은 지우지 않는다', () =>
    withStorage(async (_, root) => {
      const file = path.join(root, '.lock');
      const { child, ref } = await sleeper();
      const lock = await acquireLock(root);
      await lock.track([ref]);
      const { processes } = JSON.parse(await fs.readFile(file, 'utf-8'));
      assert.deepEqual(
        processes.map((p: { pid: number }) => p.pid),
        [process.pid, ref.pid],
      );
      child.kill('SIGKILL');
      await fs.writeFile(file, '깨짐');
      await assert.rejects(acquireLock(root), /지워 주세요/);
      assert.equal(await fs.readFile(file, 'utf-8'), '깨짐');
    }));
});
