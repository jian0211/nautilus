import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describeProcess } from '../../tools/process_info.js';
import { goal } from '../../tools/tests/test_helpers.js';
import { ConversationError } from '../conversation.js';
import { answer, errorCode, withConversation } from './test_helpers.js';

const is = (code: string) => (err: unknown) =>
  err instanceof ConversationError && err.code === code;
const until = async (check: () => Promise<boolean>) => {
  while (!(await check())) await new Promise((r) => setTimeout(r, 20));
};

describe('대화', () => {
  it('기록 요약은 처음과 바뀐 뒤에만 보낸다', () =>
    withConversation(async ({ say, storage }) => {
      assert.match(answer(await say('받은것')), /voyage_notes/);
      assert.doesNotMatch(answer(await say('받은것')), /voyage_notes/);
      await storage.saveGoal(goal());
      assert.match(answer(await say('받은것')), /voyage_notes.*옷장/);
      assert.doesNotMatch(answer(await say('받은것')), /voyage_notes/);
    }));

  it('실패한 턴에 보낸 요약은 보내지 않은 것으로 친다', () =>
    withConversation(async ({ say }) => {
      assert.equal(errorCode(await say('한도')), 'USAGE_LIMIT');
      assert.match(answer(await say('받은것')), /voyage_notes/);
    }));

  it('저장 도구가 실제로 저장하고, 진행 표시를 보여 준다', () =>
    withConversation(async ({ say, storage }) => {
      const events = await say('저장');
      assert.match(answer(events), /"status":"saved"/);
      assert.ok(events.some((e) => e.type === 'status' && e.text === '기록하고 있어요'));
      assert.equal((await storage.readGoals()).items.length, 1);
      assert.match(answer(await say('저장')), /ACTIVE_GOAL_EXISTS/);
    }));

  it('답하는 동안에는 다른 말, 확인을 받지 않는다', () =>
    withConversation(async ({ conversation }) => {
      const { done } = conversation.start('느리게 200', () => undefined);
      assert.throws(() => conversation.start('또', () => undefined), is('BUSY'));
      await assert.rejects(conversation.approve('x', 'save'), is('BUSY'));
      assert.equal((await conversation.state()).lastTurn?.status, 'running');
      await done;
      const { lastTurn, busy } = await conversation.state();
      assert.deepEqual(
        [busy, lastTurn?.status, lastTurn?.text],
        [false, 'done', '늦었지만 답이에요.'],
      );
    }));

  it('듣는 쪽이 사라져도 턴을 끝내고 답을 남긴다', () =>
    withConversation(async ({ conversation }) => {
      await conversation.start('느리게 50', () => {
        throw new Error('화면이 닫혔다');
      }).done;
      assert.equal((await conversation.state()).lastTurn?.text, '늦었지만 답이에요.');
    }));

  it('저장한 결과물의 위치를 그 턴의 답에만 붙이고, 새로고침 뒤에도 알 수 있다', () =>
    withConversation(async ({ conversation, storage, say }) => {
      const file = (await say('글저장')).find((e) => e.type === 'done')?.file ?? '';
      assert.match(file, /\/steps\/1\.md$/);
      assert.match(await storage.readMarkdown(file), /옷 가져가세요/);
      assert.equal((await conversation.state()).lastTurn?.file, file);
      const goalId = file.split('/')[1];
      for (const text of ['안녕', `긴글 ${goalId}`]) {
        assert.equal((await say(text)).find((e) => e.type === 'done')?.file, undefined, text);
      }
    }));

  it('빈 답과 권한 거절을 성공으로 보이지 않는다', () =>
    withConversation(async ({ say }) => {
      assert.equal(errorCode(await say('빈답')), 'AGY_ERROR');
      assert.equal(errorCode(await say('권한')), 'PERMISSION_MISSING');
      assert.match(answer(await say('안녕')), /안녕/);
    }));

  for (const [text, code] of [
    ['종료', 'AGY_EXITED'],
    ['깨짐', 'BAD_OUTPUT'],
    ['도구끊김', 'MCP_UNAVAILABLE'],
  ] as const) {
    it(`${text}: 다시 시작하기 전까지 말을 받지 않는다`, () =>
      withConversation(async ({ conversation, say }) => {
        await say('안녕');
        assert.equal(errorCode(await say(text)), code);
        assert.equal((await conversation.state()).needsRestart, true);
        assert.throws(() => conversation.start('안녕', () => undefined), is('NEEDS_RESTART'));
        await conversation.restart(false);
        assert.match(answer(await say('안녕')), /안녕/);
      }));
  }

  it('시간이 넘으면 끝내고 다시 시작을 기다린다', () =>
    withConversation(
      async ({ conversation, say }) => {
        assert.equal(errorCode(await say('느리게 60000')), 'TIMEOUT');
        const { alive, needsRestart } = await conversation.state();
        assert.deepEqual([alive, needsRestart], [false, true]);
      },
      { turnTimeout: 1500 },
    ));

  it('답하는 중에 다시 시작하면 턴을 멈추고 바로 다시 말할 수 있다', () =>
    withConversation(async ({ conversation, say }) => {
      await say('안녕');
      const { done } = conversation.start('느리게 60000', () => undefined);
      await conversation.restart(false);
      await done;
      const { lastTurn, needsRestart } = await conversation.state();
      assert.deepEqual([lastTurn?.status, needsRestart], ['failed', false]);
      assert.match(answer(await say('안녕')), /안녕/);
    }));

  it('껐다 켜도 같은 대화를 잇고, 새 대화면 잇지 않는다', () =>
    withConversation(async (talk) => {
      const { say, config } = talk;
      const id = async () =>
        JSON.parse(await fs.readFile(path.join(config.home, 'session.json'), 'utf-8'))
          .conversationId;
      await say('안녕');
      const first = await id();
      assert.ok(first);
      await talk.reopen();
      assert.doesNotMatch(answer(await say('받은것')), /voyage_notes/);
      assert.equal(await id(), first);
      await talk.conversation.restart(true);
      assert.equal((await talk.conversation.state()).lastTurn, undefined);
      assert.match(answer(await say('받은것')), /voyage_notes/);
      assert.notEqual(await id(), first);
    }));

  it('지난 대화를 찾지 못하면 알리고, 보낸 말을 새 대화에 한 번만 다시 보낸다', () =>
    withConversation(async (talk) => {
      await talk.say('안녕');
      await talk.reopen();
      await fs.writeFile(path.join(talk.config.home, 'workspace', 'mock-conversations.json'), '[]');
      const events = await talk.say('받은것');
      assert.equal(events.filter((e) => e.type === 'notice').length, 1);
      assert.equal(events.filter((e) => e.type === 'done').length, 1);
      assert.match(answer(events), /voyage_notes/);
    }));

  it('확인 버튼을 눌러야 저장하고, 결과를 다음 말에 한 번 알린다', () =>
    withConversation(async (talk) => {
      const { say, storage } = talk;
      const events = await say('기억 주말 오전에 시간이 있다');
      const asked = events.at(-1);
      assert.ok(asked?.type === 'approval');
      assert.deepEqual((await storage.readAboutMe()).facts, []);
      await talk.reopen();
      assert.equal((await talk.conversation.state()).approval?.id, asked.id);
      await talk.conversation.approve(asked.id, 'save');
      assert.equal((await storage.readAboutMe()).facts[0]?.text, '주말 오전에 시간이 있다');
      assert.equal((await talk.conversation.state()).approval, undefined);
      await talk.reopen();
      assert.match(answer(await say('받은것')), /aboutMeResult.*saved/);
      assert.doesNotMatch(answer(await say('받은것')), /aboutMeResult/);
    }));

  it('저장하지 않기로 한 것도 모델에 알린다. 대화가 없어도 누를 수 있다', () =>
    withConversation(async (talk) => {
      await talk.say('기억 저녁형이다');
      await talk.conversation.restart(true);
      const id = (await talk.conversation.state()).approval?.id ?? '';
      await talk.conversation.approve(id, 'decline');
      assert.match(answer(await talk.say('받은것')), /aboutMeResult.*declined/);
      assert.deepEqual((await talk.storage.readAboutMe()).facts, []);
    }));

  it('확인을 마저 끝내지 못해도 대화는 이어진다', () =>
    withConversation(async ({ conversation, say, storage, config }) => {
      await say('기억 저녁형이다');
      await fs.writeFile(path.join(config.notesDir, 'about_me.json'), '깨짐');
      const id = (await conversation.state()).approval?.id ?? '';
      await assert.rejects(conversation.approve(id, 'save'));
      const events = await say('안녕');
      assert.match(answer(events), /안녕/);
      assert.ok(events.some((e) => e.type === 'notice'));
      assert.equal((await storage.readAboutMeRequest())?.chosen, 'save');
      await fs.unlink(path.join(config.notesDir, 'about_me.json'));
      await say('안녕');
      assert.equal((await storage.readAboutMe()).facts.length, 1);
    }));

  it('띄운 프로세스를 잠금에 적고, 끝나면 지운다', async () => {
    let tracked: number[] = [];
    const lock = {
      track: async (p: readonly { pid: number }[]) => {
        tracked = p.map((x) => x.pid);
      },
      release: async () => undefined,
    };
    await withConversation(
      async ({ say, conversation }) => {
        await say('안녕');
        assert.equal(new Set(tracked).size, 2);
        const pids = tracked;
        await conversation.close();
        assert.deepEqual(tracked, []);
        await until(async () =>
          pids.every((pid) => {
            try {
              process.kill(pid, 0);
              return false;
            } catch {
              return true;
            }
          }),
        );
      },
      { locks: [lock] },
    );
  });

  it('새 대화로 바꾼 뒤 실패해도, 다음 말에 요약을 다시 보낸다', () =>
    withConversation(async (talk) => {
      await talk.say('안녕');
      await talk.reopen();
      await fs.writeFile(path.join(talk.config.home, 'workspace', 'mock-conversations.json'), '[]');
      assert.equal(errorCode(await talk.say('한도')), 'USAGE_LIMIT');
      assert.match(answer(await talk.say('받은것')), /voyage_notes/);
    }));

  it('정리하는 동안에는 말을 받지 않는다', () =>
    withConversation(async ({ conversation, say }) => {
      await say('안녕');
      const restarting = conversation.restart(true);
      assert.throws(() => conversation.start('안녕', () => undefined), is('BUSY'));
      assert.equal((await conversation.state()).busy, true);
      await restarting;
      assert.match(answer(await say('안녕')), /안녕/);
    }));

  it('기록 도구가 뜨지 않으면, 살아 있는 다른 실행의 표시가 있어도 알아챈다', () =>
    withConversation(async (talk) => {
      talk.config.mcpServer = path.join(talk.config.home, 'none.js');
      const other = { runId: 'other', ...(await describeProcess(process.pid)) };
      const { done } = talk.conversation.start('느리게 500', () => undefined);
      await until(async () => (await talk.conversation.state()).alive);
      await fs.writeFile(path.join(talk.config.home, 'mcp-ready.json'), JSON.stringify(other));
      await done;
      assert.equal((await talk.conversation.state()).lastTurn?.error?.code, 'MCP_UNAVAILABLE');
    }));

  it('로그인이 풀려도 이어 갈 대화를 잃지 않는다', () =>
    withConversation(async (talk) => {
      const id = async () =>
        JSON.parse(await fs.readFile(path.join(talk.config.home, 'session.json'), 'utf-8'))
          .conversationId;
      await talk.say('안녕');
      const first = await id();
      assert.equal(errorCode(await talk.say('로그인')), 'LOGIN_REQUIRED');
      assert.match(answer(await talk.say('안녕')), /안녕/);
      assert.equal(await id(), first);
    }));

  it('글이 있는 답이어도 도구가 거절됐으면 허용 방법을 알린다', () =>
    withConversation(async ({ say }) => {
      const events = await say('거절답');
      assert.match(answer(events), /저장하지 못했어요/);
      assert.ok(events.some((e) => e.type === 'notice' && e.text.includes('mcp(wayfinder/*)')));
    }));

  it('쓰는 중에 시간이 넘어도 기록이 깨지지 않는다', () =>
    withConversation(
      async ({ say, storage, conversation }) => {
        assert.equal(errorCode(await say('저장하다멈춤')), 'TIMEOUT');
        assert.equal((await storage.readGoals()).items.length, 1);
        const { length } = (await storage.readImprovements()).clues;
        assert.ok(length > 0);
        await new Promise((r) => setTimeout(r, 200));
        assert.equal((await storage.readImprovements()).clues.length, length);
        assert.deepEqual(
          (await fs.readdir(storage.root)).filter((n) => n.endsWith('.tmp')),
          [],
        );
        await conversation.restart(false);
      },
      { turnTimeout: 5000 },
    ));

  it('이어 갈 정보를 적지 못해도 서버가 죽지 않고 답을 준다', () =>
    withConversation(async ({ config, say }) => {
      await fs.mkdir(path.join(config.home, 'session.json'), { recursive: true });
      const events = await say('안녕');
      assert.match(answer(events), /안녕/);
      assert.ok(events.some((e) => e.type === 'notice'));
    }));
});
