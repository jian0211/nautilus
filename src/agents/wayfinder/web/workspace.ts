import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { wayfinderTools } from '../tools/index.js';
import type { WebConfig } from './config.js';

const readySchema = z.object({ runId: z.string(), pid: z.number(), startedAt: z.string() });
export type McpReady = z.infer<typeof readySchema>;

const readyFile = (home: string) => path.join(home, 'mcp-ready.json');
export const workspaceDir = (home: string) => path.join(home, 'workspace');

/**
 * agy가 읽을 폴더를 만든다. 저장소 안에 두면 개발용 .agents가 함께 읽힐 수 있어 밖에 둔다.
 * 기본 도구를 끄면 터미널과 파일 도구가 사라진다. 스킬도 함께 꺼지므로 load_skill로 준다.
 */
export async function writeWorkspace(config: WebConfig, runId: string): Promise<string> {
  const instruction = (await fs.readFile(config.instructionFile, 'utf-8')).trim();
  if (!instruction) throw new Error('instruction.md가 비어 있습니다.');
  const dir = workspaceDir(config.home);
  const agents = path.join(dir, '.agents', 'agents');
  await fs.mkdir(agents, { recursive: true });
  const agent = [
    '---',
    'name: wayfinder',
    'description: 성장 길잡이',
    'excludeDefaultComponents: true',
    'tools:',
    '  - search_web',
    '---',
    '',
    instruction,
    '',
  ].join('\n');
  await fs.writeFile(path.join(agents, 'wayfinder.md'), agent);
  const server = {
    command: process.execPath,
    args: [config.mcpServer],
    env: {
      WAYFINDER_NOTES_DIR: config.notesDir,
      WAYFINDER_SKILLS_DIR: config.skillsDir,
      WAYFINDER_READY_FILE: readyFile(config.home),
      WAYFINDER_RUN_ID: runId,
    },
    tools: Object.fromEntries(wayfinderTools.map((t) => [t.name, { eager: true }])),
  };
  const mcp = { mcpServers: { wayfinder: server } };
  await fs.writeFile(path.join(dir, '.agents', 'mcp_config.json'), JSON.stringify(mcp, null, 2));
  return dir;
}

export async function readReady(home: string): Promise<McpReady | undefined> {
  try {
    return readySchema.parse(JSON.parse(await fs.readFile(readyFile(home), 'utf-8')));
  } catch {
    return undefined;
  }
}

export async function clearReady(home: string): Promise<void> {
  await fs.rm(readyFile(home), { force: true });
}
