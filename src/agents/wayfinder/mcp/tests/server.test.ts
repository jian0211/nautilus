import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { goal, GOAL_ID, withStorage } from '../../tools/tests/test_helpers.js';

const SERVER = path.resolve('dist/agents/wayfinder/mcp/server.js');
const SKILLS = path.resolve('src/agents/wayfinder/skills');

async function withClient(root: string, run: (client: Client) => Promise<void>, extra = {}) {
  const env = {
    PATH: process.env.PATH ?? '',
    WAYFINDER_NOTES_DIR: root,
    WAYFINDER_SKILLS_DIR: SKILLS,
    WAYFINDER_READY_FILE: path.join(root, 'ready.json'),
    WAYFINDER_RUN_ID: 'run-1',
    ...extra,
  };
  // 저장소가 아닌 곳에서 띄워, 실행 위치에 기대지 않는지 함께 본다.
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    env,
    cwd: os.tmpdir(),
    stderr: 'ignore',
  });
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(transport);
  try {
    await run(client);
  } finally {
    await client.close();
  }
}
async function call(client: Client, name: string, args = {}) {
  const { content } = await client.callTool({ name, arguments: args });
  return JSON.parse((content as Array<{ text: string }>)[0]?.text ?? '');
}

describe('MCP 서버', () => {
  it('도구를 알려 주고 준비 표시를 남기며, 저장 결과와 거절을 돌려준다', () =>
    withStorage((storage, root) =>
      withClient(root, async (client) => {
        const { tools } = await client.listTools();
        assert.equal(tools.length, 15);
        assert.ok(!tools.some((t) => t.name === 'save_about_me'));
        const ready = JSON.parse(await fs.readFile(path.join(root, 'ready.json'), 'utf-8'));
        assert.equal(ready.runId, 'run-1');
        assert.ok(ready.pid > 0 && ready.startedAt);

        const args = { slug: 'half-closet', title: '옷장 줄이기', card: goal().card };
        assert.equal((await call(client, 'save_goal', args)).status, 'saved');
        assert.equal((await call(client, 'save_goal', args)).code, 'ACTIVE_GOAL_EXISTS');
        assert.equal((await call(client, 'none')).code, 'NOT_FOUND');
        assert.match(
          (await call(client, 'load_skill', { name: 'map-my-steps' })).instructions,
          /걸음/,
        );
        assert.equal((await storage.readGoals()).items.length, 1);
      }),
    ));

  it('겹쳐 온 저장을 하나도 잃지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await withClient(root, async (client) => {
        const texts = Array.from({ length: 12 }, (_, i) => `할 일 ${i}`);
        const clue = { topic: 't', target: 'instruction', what: 'x', explicitComplaint: false };
        await Promise.all([
          ...texts.map((addLater) => call(client, 'update_goal', { goalId: GOAL_ID, addLater })),
          ...texts.map(() => call(client, 'log_clue', clue)),
        ]);
      });
      assert.equal((await storage.getGoal(GOAL_ID)).later.length, 12);
      assert.equal((await storage.readImprovements()).clues.length, 12);
    }));

  it('상대 경로거나 스킬이 없으면 시작하지 않는다', () =>
    withStorage(async (_, root) => {
      for (const extra of [{ WAYFINDER_NOTES_DIR: 'outputs' }, { WAYFINDER_SKILLS_DIR: root }]) {
        await assert.rejects(withClient(root, async () => assert.fail('시작했습니다.'), extra));
      }
    }));
});
