import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { wayfinderTools } from '../../tools/index.js';
import { clearReady, readReady, writeWorkspace } from '../workspace.js';
import { withConfig } from './test_helpers.js';

describe('작업 폴더', () => {
  it('웹 검색 말고는 기본 도구를 주지 않고, 기록 도구는 모두 바로 쓰게 한다', () =>
    withConfig(async (config) => {
      const dir = await writeWorkspace(config, 'run-1');
      const agent = await fs.readFile(path.join(dir, '.agents/agents/wayfinder.md'), 'utf-8');
      const [, front = '', body = ''] = agent.split('---\n');
      assert.match(front, /^excludeDefaultComponents: true$/m);
      assert.deepEqual(front.match(/^ {2}- .+$/gm), ['  - search_web']);
      assert.match(body, /길잡이 wayfinder/);

      const { mcpServers } = JSON.parse(
        await fs.readFile(path.join(dir, '.agents/mcp_config.json'), 'utf-8'),
      );
      assert.deepEqual(Object.keys(mcpServers), ['wayfinder']);
      const { args, env, tools } = mcpServers.wayfinder;
      assert.deepEqual(Object.keys(tools).sort(), wayfinderTools.map((t) => t.name).sort());
      assert.ok(Object.values(tools).every((t) => (t as { eager: boolean }).eager));
      assert.equal(env.WAYFINDER_RUN_ID, 'run-1');
      for (const p of [
        ...args,
        env.WAYFINDER_NOTES_DIR,
        env.WAYFINDER_SKILLS_DIR,
        env.WAYFINDER_READY_FILE,
      ]) {
        assert.ok(path.isAbsolute(p), p);
      }
    }));

  it('준비 표시가 없거나 깨졌으면 없는 것으로 본다', () =>
    withConfig(async (config) => {
      await fs.mkdir(config.home, { recursive: true });
      const file = path.join(config.home, 'mcp-ready.json');
      assert.equal(await readReady(config.home), undefined);
      await fs.writeFile(file, '{');
      assert.equal(await readReady(config.home), undefined);
      const ready = { runId: 'r', pid: 1, startedAt: 's' };
      await fs.writeFile(file, JSON.stringify(ready));
      assert.deepEqual(await readReady(config.home), ready);
      await clearReady(config.home);
      assert.equal(await readReady(config.home), undefined);
    }));
});
