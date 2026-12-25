import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/**
 * agy처럼 말하는 연습용 프로그램. 모델은 없지만 기록 도구는 실제로 띄운다.
 * 첫 낱말이 아래 명령이면 그 상황을 흉내 내고, 아니면 받은 말을 되돌려 준다.
 */
const args = process.argv.slice(2);
const option = (name: string) => args[args.indexOf(name) + 1];
const known = path.resolve('mock-conversations.json');
const conversations: string[] = JSON.parse(await fs.readFile(known, 'utf-8').catch(() => '[]'));
const print = (event: object) => process.stdout.write(`${JSON.stringify(event)}\n`);
const result = (status: string, response: string, error?: string) =>
  print({ event: 'result', result: { status, response, error } });

const resumed = args.includes('--conversation') ? option('--conversation') : undefined;
if (resumed && !conversations.includes(resumed)) {
  const error = `conversation "${resumed}" not found`;
  result('ERROR', '', error);
  console.error(`error: ${error}`);
  process.exit(1);
}
const id = resumed ?? `mock-${process.pid}-${conversations.length}`;
if (!resumed) await fs.writeFile(known, JSON.stringify([...conversations, id]));

const { mcpServers } = JSON.parse(await fs.readFile('.agents/mcp_config.json', 'utf-8'));
const { command, args: serverArgs, env } = mcpServers.wayfinder;
const client = new Client({ name: 'mock-agy', version: '0' });
await client
  .connect(new StdioClientTransport({ command, args: serverArgs, env, stderr: 'ignore' }))
  .then(() => client.listTools())
  .catch(() => undefined);
print({ event: 'init', conversation_id: id, init: {} });

const step = (step_update: object) => print({ event: 'step_update', step_update });
async function tool(name: string, parameters: Record<string, unknown>) {
  step({ state: 'ACTIVE', step_type: 'tool', tool_name: `mcp_wayfinder_${name}` });
  const { content } = await client.callTool({ name, arguments: parameters });
  step({
    state: 'DONE',
    step_type: 'tool',
    tool_name: `mcp_wayfinder_${name}`,
    tool_info: { parameters },
  });
  return (content as Array<{ text: string }>)[0]?.text ?? '';
}
async function say(text: string) {
  for (const word of text.split(/(?<=\s)/)) {
    step({ state: 'ACTIVE', step_type: 'agent_response', text_delta: word });
    await wait(5);
  }
  result('SUCCESS', text);
}

const CARD = {
  why: '아침마다 입을 옷을 못 찾아서',
  result: '옷걸이 20개짜리 옷장',
  doneCriteria: '옷걸이가 20개 이하다',
  notNow: [{ text: '책장 정리', suggestedByAi: true }],
  conditions: ['주말 오전'],
};
const COMMANDS: Record<string, (rest: string, message: string) => Promise<unknown>> = {
  받은것: async (_, message) => say(JSON.stringify(message)),
  환경: async () =>
    say(
      Object.keys(process.env)
        .filter((k) => /^(GEMINI|GOOGLE).*API_KEY$/.test(k))
        .join() || '없음',
    ),
  저장: async () =>
    say(await tool('save_goal', { slug: 'half-closet', title: '옷장 줄이기', card: CARD })),
  기억: async (rest) => {
    await tool('request_about_me', { fact: rest || '주말 오전에 시간이 있다' });
    await say('화면에서 확인해 주세요.');
  },
  글저장: async () => {
    const goal = { slug: 'half-closet', title: '옷장 줄이기', card: CARD };
    const { goalId } = JSON.parse(await tool('save_goal', goal));
    const step = {
      id: 1,
      title: '나눔 글 쓰기',
      owner: 'ai',
      group: 'first',
      waitsFor: [],
      doneWhen: '글이 있다',
      makes: '세 줄 글 1개',
      checkFor: '주소가 없는지',
      runsIn: 'here',
    };
    await tool('save_steps', { goalId, sharedInfo: [], steps: [step], later: [] });
    await tool('save_step_file', { goalId, stepId: 1, markdown: '# 나눔 글\n\n옷 가져가세요' });
    await say('글을 저장했어요.');
  },
  긴글: async (rest) => {
    await tool('save_step_file', { goalId: rest, stepId: 1, markdown: '가'.repeat(10_001) });
    await say('저장하지 못했어요.');
  },
  느리게: async (rest) => {
    await wait(Number(rest) || 3000);
    await say('늦었지만 답이에요.');
  },
  빈답: async () => result('SUCCESS', ''),
  권한: async () => {
    result('SUCCESS', '');
    console.error('a tool required the "mcp" permission, so it was auto-denied.');
  },
  한도: async () => result('ERROR', '', 'quota exceeded for this model'),
  로그인: async () => {
    // 표준 오류 없이 결과만 남기고 바로 끝나는 경우
    result('ERROR', '', 'authentication required');
    process.exit(1);
  },
  거절답: async () => {
    await say('저장하지 못했어요.');
    console.error('a tool required the "mcp" permission, so it was auto-denied.');
  },
  저장하다멈춤: async () => {
    const goal = { slug: 'half-closet', title: '옷장 줄이기', card: CARD };
    await tool('save_goal', goal);
    for (let i = 0; ; i += 1)
      await tool('log_clue', {
        topic: 't',
        target: 'instruction',
        what: `${i}`,
        explicitComplaint: false,
      });
  },
  깨짐: async () => void process.stdout.write('JSON이 아님\n'),
  종료: async () => process.exit(7),
  도구끊김: async () => {
    await client.close();
    await say('도구 없이 답했어요.');
  },
  서식: async () =>
    say(
      '## 제목\n\n**굵게** 쓰고 <img src=x onerror=alert(1)>\n\n- 첫째\n- 둘째\n\n> 인용\n\n[자료](https://example.com/a) [나쁜 링크](javascript:alert(1))',
    ),
};

for await (const line of createInterface({ input: process.stdin })) {
  const { message } = JSON.parse(line);
  const text = /<user_message>\n([\s\S]*)\n<\/user_message>/.exec(message.content)?.[1] ?? '';
  const [name = '', ...rest] = text.split(' ');
  step({ state: 'DONE', step_type: 'user_input' });
  const run = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (run) await run(rest.join(' '), message.content);
  else await say(`연습 모드예요. 받은 말: ${text}`);
}
await client.close();
process.exit(0);
