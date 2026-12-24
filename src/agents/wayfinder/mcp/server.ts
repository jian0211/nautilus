import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { wayfinderTools } from '../tools/index.js';
import { defaultStorage } from '../tools/notes_storage.js';
import { describeProcess } from '../tools/process_info.js';
import { checkSkills, skillsDirFromEnv } from '../tools/skill_files.js';

// 표준 출력은 agy와 주고받는 통로라 로그를 쓰면 연결이 깨진다.
const fail = (message: string): never => {
  console.error(`[wayfinder-mcp] ${message}`);
  process.exit(1);
};

/** 웹 서버가 저장 도구의 연결과 이 프로세스의 종료를 확인할 수 있게 표시를 남긴다. */
async function markReady(): Promise<void> {
  const file = process.env.WAYFINDER_READY_FILE;
  const runId = process.env.WAYFINDER_RUN_ID;
  if (!file || !path.isAbsolute(file) || !runId) {
    throw new Error('WAYFINDER_READY_FILE과 WAYFINDER_RUN_ID가 필요합니다.');
  }
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(
    temporary,
    JSON.stringify({ runId, ...(await describeProcess(process.pid)), pid: process.pid }),
  );
  await fs.rename(temporary, file);
}

const server = new Server({ name: 'wayfinder', version: '0.1.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => {
  await markReady();
  return {
    tools: wayfinderTools.map(({ name, description, parameters }) => {
      const { $schema: _, ...inputSchema } = z.toJSONSchema(parameters, { io: 'input' });
      return { name, description, inputSchema: { ...inputSchema, type: 'object' as const } };
    }),
  };
});

/** 저장은 읽고 고쳐 통째로 쓰는 일이라, 겹치면 하나가 사라진다. 한 번에 하나씩 한다. */
let queue: Promise<unknown> = Promise.resolve();

server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
  const tool = wayfinderTools.find((t) => t.name === params.name);
  const turn = queue.then(async () => {
    const result = tool
      ? await tool.execute(params.arguments ?? {})
      : { status: 'rejected', code: 'NOT_FOUND', error: `없는 도구입니다: ${params.name}` };
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
  });
  queue = turn.catch(() => undefined);
  return turn;
});

try {
  defaultStorage();
  await checkSkills(skillsDirFromEnv());
} catch (err) {
  fail(err instanceof Error ? err.message : '시작하지 못했습니다.');
}

// 연결이 끊기면 하던 쓰기를 마치고 끝낸다.
const finish = () => queue.then(() => process.exit(0));
process.stdin.on('end', finish);
process.stdin.on('close', finish);
process.on('SIGTERM', finish);
await server.connect(new StdioServerTransport());
