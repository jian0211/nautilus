import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describeProcess, isAlive } from '../process_info.js';
import { withStorage } from './test_helpers.js';

describe('process_info', () => {
  it('끝난 프로세스와 번호만 같은 프로세스를 구분한다', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    await once(child, 'spawn');
    const ref = await describeProcess(child.pid ?? 0);
    assert.ok(ref);
    assert.equal(await isAlive(ref), true);
    assert.equal(await isAlive({ ...ref, startedAt: 'Mon Jan 1 00:00:00 2001' }), false);
    child.kill('SIGKILL');
    await once(child, 'exit');
    assert.equal(await isAlive(ref), false);
  });

  it('컴퓨터의 시간대가 바뀌어도 같은 프로세스로 본다', () =>
    withStorage(async (_, root) => {
      // TZ를 정해 주지 않으면 그때그때의 시간대로 답하는 ps
      const ps = path.join(root, 'ps');
      const zone = path.join(root, 'zone');
      const real = `PATH="${process.env.PATH}"`;
      await fs.writeFile(
        ps,
        `#!/bin/sh\n[ -n "$TZ" ] || export TZ="$(cat '${zone}')"\n${real} exec ps "$@"\n`,
      );
      await fs.chmod(ps, 0o755);
      const before = process.env.PATH;
      process.env.PATH = `${root}:${before}`;
      try {
        await fs.writeFile(zone, 'Asia/Seoul');
        const ref = await describeProcess(process.pid);
        await fs.writeFile(zone, 'America/New_York');
        assert.ok(ref && (await isAlive(ref)));
      } finally {
        process.env.PATH = before;
      }
    }));
});
