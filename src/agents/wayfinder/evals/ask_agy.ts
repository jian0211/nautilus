import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { agyEnv } from '../web/agy_process.js';

/**
 * 평가를 돕는 agy에 한 번 묻고 정해진 모양의 답을 받는다.
 * 대화 속에 지시가 섞여 있어도 할 수 있는 일이 없도록, 결과를 내는 finish만 준다.
 */
export async function askAgy<T>(
  instruction: string,
  prompt: string,
  schema: z.ZodType<T>,
  model: string,
): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wayfinder-ask-'));
  try {
    const agents = path.join(dir, '.agents', 'agents');
    await fs.mkdir(agents, { recursive: true });
    const front =
      'name: helper\ndescription: 평가 도우미\nexcludeDefaultComponents: true\ntools:\n  - finish';
    await fs.writeFile(path.join(agents, 'helper.md'), `---\n${front}\n---\n\n${instruction}\n`);
    const { $schema: _, ...shape } = z.toJSONSchema(schema);
    const args = ['-p', prompt, '--agent', 'helper', '--model', model, '--output-format', 'json'];
    const run = promisify(execFile)('agy', [...args, '--json-schema', JSON.stringify(shape)], {
      cwd: dir,
      env: agyEnv(process.env),
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    // 입력이 열려 있으면 agy가 더 받을 것이 있는지 기다린다.
    run.child.stdin?.end();
    const { status, structured_output: output } = JSON.parse((await run).stdout);
    if (!output) throw new Error(`정해진 모양의 답을 받지 못했습니다: ${status}`);
    return schema.parse(output);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
