import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';

const run = promisify(execFile);

/** 번호는 재사용되므로 시작 시각까지 같아야 같은 프로세스로 본다. */
export const processRefSchema = z.object({
  pid: z.number().int().positive(),
  startedAt: z.string().min(1),
});
export type ProcessRef = z.infer<typeof processRefSchema>;

export async function describeProcess(pid: number): Promise<ProcessRef | undefined> {
  try {
    const { stdout } = await run('ps', ['-o', 'stat=,lstart=', '-p', String(pid)], {
      // 노트북을 들고 시간대를 옮겨도 같은 프로세스의 시각이 달라지지 않게 한다.
      env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' },
    });
    const [stat = '', ...started] = stdout.trim().split(/\s+/);
    // 이미 끝났지만 정리되지 않은 프로세스(Z)는 아무것도 쓰지 못한다.
    if (!stat || stat.startsWith('Z')) return undefined;
    return { pid, startedAt: started.join(' ') };
  } catch {
    return undefined;
  }
}

export async function isAlive(ref: ProcessRef): Promise<boolean> {
  return (await describeProcess(ref.pid))?.startedAt === ref.startedAt;
}
