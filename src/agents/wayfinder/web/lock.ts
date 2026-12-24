import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import {
  describeProcess,
  isAlive,
  type ProcessRef,
  processRefSchema,
} from '../tools/process_info.js';

const lockSchema = z.object({ processes: z.array(processRefSchema) });

export interface Lock {
  /** 이 서버가 띄운 프로세스까지 적는다. 서버가 갑자기 꺼져도 그것들이 끝나야 이어받는다. */
  track: (children: readonly ProcessRef[]) => Promise<void>;
  release: () => Promise<void>;
}

/** 한 폴더를 서버 하나만 쓰게 한다. 살아 있는 프로세스가 적혀 있으면 던진다. */
export async function acquireLock(dir: string): Promise<Lock> {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, '.lock');
  const self = await describeProcess(process.pid);
  if (!self) throw new Error('이 프로세스의 정보를 읽지 못해 시작할 수 없습니다.');

  const write = async (processes: readonly ProcessRef[]) => {
    const temporary = `${file}.${randomUUID()}`;
    await fs.writeFile(temporary, JSON.stringify({ processes }), { flag: 'wx' });
    return temporary;
  };
  const temporary = await write([self]);
  try {
    // 내용을 다 쓴 파일을 한 번에 걸어, 비어 있는 잠금이 보이는 순간을 없앤다.
    await fs.link(temporary, file).catch(async (err: unknown) => {
      if (!(err instanceof Error && 'code' in err && err.code === 'EEXIST')) throw err;
      await removeStale(file);
      await fs.link(temporary, file);
    });
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return {
    track: async (children) => fs.rename(await write([self, ...children]), file),
    release: () => fs.rm(file, { force: true }),
  };
}

async function removeStale(file: string): Promise<void> {
  let processes: ProcessRef[];
  try {
    processes = lockSchema.parse(JSON.parse(await fs.readFile(file, 'utf-8'))).processes;
  } catch {
    throw new Error(
      `잠금 파일을 읽지 못했습니다. 다른 서버가 없는지 확인한 뒤 지워 주세요: ${file}`,
    );
  }
  const alive = await Promise.all(processes.map(isAlive));
  const running = processes.filter((_, i) => alive[i]).map((p) => p.pid);
  if (running.length > 0) {
    throw new Error(
      `이미 쓰고 있는 프로세스가 있습니다 (번호 ${running.join(', ')}). 끝낸 뒤 다시 시작해 주세요. 잠금 파일: ${file}`,
    );
  }
  await fs.rm(file, { force: true });
}
