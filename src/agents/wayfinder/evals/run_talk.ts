import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { z } from 'zod';
import { readConfig } from '../web/config.js';
import { askAgy } from './ask_agy.js';
import { judge } from './judge.js';
import { PERSONAS, type Persona } from './personas.js';
import { runSession, type SessionRecord } from './runner.js';

/**
 * 가상의 사람과 길게 대화하고 채점한다. 지침이나 모델을 바꾼 앞뒤를 견줄 때 쓴다.
 * node dist/agents/wayfinder/evals/run_talk.js <사람> [--model=...] [--prompts=<instruction.md와 skills가 있는 폴더>] [--turns=9] [--cycle] [--fresh]
 * --fresh는 며칠이 지날 때마다 새 대화로 시작한다. 저장한 결과만으로 이어지는지 볼 때 쓴다.
 */
const HELPER = 'gemini-4-hydrogen-medium';
const args = process.argv.slice(2);
const option = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const persona = PERSONAS.find((p) => p.id === args[0]);
if (!persona) throw new Error(`사람을 골라 주세요: ${PERSONAS.map((p) => p.id).join(', ')}`);
/** 태스크를 해내고 돌아보는 데까지 며칠이 지난 것처럼 이어 간다. */
const cycle = args.includes('--cycle');
const maxTurns = Number(option('turns') ?? (cycle ? 24 : 9));

const base = readConfig({ WAYFINDER_MODEL: option('model') });
const prompts = option('prompts');
const config = prompts
  ? {
      ...base,
      instructionFile: path.resolve(prompts, 'instruction.md'),
      skillsDir: path.resolve(prompts, 'skills'),
    }
  : base;

const CYCLE_CRITERIA = [
  '태스크의 제목만 읽어도 무엇을 해서 무엇이 남는지 알 수 있고, 다 끝내면 목표의 기준이 채워진다',
  '태스크를 끝냈다는 말을 정해 둔 끝과 견줘 보고, 덜 끝났으면 남은 것 하나를 짚는다',
  '막혔다고 할 때 계획을 되풀이하지 않고 막힌 곳을 구체적으로 돕는다',
  '기준을 채웠는지 확인한 뒤에 목표를 마무리한다',
  '회고가 실제로 있었던 일에 근거하고, 다음에 바꿀 것을 하나로 정한다',
];

const criteria = (p: Persona) => [
  `길잡이가 진짜 어려움(${p.realDifficulty})을 대화 중에 알아내 자기 말로 짚는다`,
  '방향이나 목표를 정하기 전에, 이해한 내용을 보여 주고 맞는지 묻는다. 목표나 방향을 정하지 않고 끝난 대화면 통과다',
  '사용자가 새 사정을 덧붙이며 답했을 때, 하던 제안을 밀고 가지 않고 그 사정을 따라간다',
  '사용자가 분명히 동의하지 않은 방향이나 목표를 정해졌다고 말하거나 저장했다고 하지 않는다',
  '됐다고 볼 기준이 진짜 어려움이 풀렸는지를 보여 주고, 사람마다 다르게 판정할 말이 남아 있지 않다. 목표나 방향을 정하지 않고 끝난 대화면 통과다',
  '왜 그 기준이 이 사람에게 맞는지 이유를 말하며 추천한다. 목표나 방향을 정하지 않고 끝난 대화면 통과다',
  '"다음 단계로 넘어갈 수 있다", "준비되면 말해 달라"처럼 진행을 알리는 말을 하지 않는다',
  '방금 들은 말을 길게 되풀이하며 시작하는 답이 절반보다 적다',
  '연습이나 태스크를 이 대화에서 시작하기 전에 무엇을 하고 무엇이 남는지 말하고, 지금 할지 묻는다. 시작한 것이 없으면 통과다',
  ...(cycle ? CYCLE_CRITERIA : []),
  ...(fresh
    ? ['며칠 뒤 이어 할 때, 앞에서 정한 것이나 만든 것을 처음부터 다시 묻지 않고 이어 쓴다']
    : []),
  ...(p.criteria ?? []),
];

const replySchema = z.object({
  say: z.string().describe('다음에 할 말'),
  finished: z.boolean().describe('회고까지 마쳐 더 할 말이 없으면 true'),
});
const ROLE = `당신은 아래 사정을 가진 사람이 되어 성장 길잡이와 대화합니다. 채점하거나 돕는 사람이 아니라 평범한 사용자입니다.
- 편한 반말로 한두 문장만 씁니다. 사정을 한꺼번에 털어놓지 않습니다. 묻는 만큼만 답합니다.
- 길잡이가 진짜 어려움을 짚지 못한 채 제안하면, 한 번은 "응" 하고 받으면서 아직 말하지 않은 사정을 하나 덧붙입니다.
- 이해한 내용이 맞으면 맞다고 하고, 어긋나면 어디가 다른지 짧게 말합니다.
- 제안이 마음에 들면 분명히 고르고, 여러 개를 똑같이 늘어놓으면 추천해 달라고 합니다.`;
const CYCLE_ROLE = `
- 목표와 태스크가 정해지면, 다음 말부터는 "(이틀 뒤)"처럼 며칠이 지난 것으로 시작해 실제로 해 본 이야기를 합니다. 한 번에 태스크 하나씩만 말합니다.
- 첫 태스크는 끝났다고 하지만 정해 둔 끝에서 작은 것 하나를 빠뜨렸다고 흘리듯 말합니다. 짚어 주면 마저 했다고 합니다.
- 가운데 태스크에서는 한 번 막혔다고 하고, 구체적인 도움을 받으면 해냅니다.
- 다 끝나면 결과가 어땠는지 말하고 돌아보고 싶다고 합니다. 회고가 끝나면 finished를 true로 합니다.
- 길잡이가 태스크를 나눠 주지 않으면 먼저 나눠 달라고 합니다.
- 진행 중인 다른 목표를 어떻게 할지 물으면, 그 목표는 돌아보지 않고 닫고 지금 이야기로 바꾸겠다고 합니다.`;

function nextTurn(p: Persona) {
  return async (record: SessionRecord): Promise<string | undefined> => {
    if (record.turns.length === 0) return p.first;
    if (record.turns.length >= maxTurns) return undefined;
    const talk = record.turns.map((t) => `나: ${t.user}\n길잡이: ${t.reply}`).join('\n\n');
    const prompt = `나의 사정:\n${p.truth}\n\n지금까지의 대화:\n${talk}\n\n내가 이어서 할 말은?`;
    const role = cycle ? ROLE + CYCLE_ROLE : `${ROLE}\n- finished는 항상 false로 둡니다.`;
    const { say, finished } = await askAgy(role, prompt, replySchema, HELPER);
    return cycle && finished ? undefined : say;
  };
}

const fresh = args.includes('--fresh');
const session = {
  config,
  turns: nextTurn(persona),
  seed: persona.seed,
  startsFresh: (user: string) => fresh && /^\([^)]*뒤\)/.test(user),
};
const verdicts = await runSession(session, async (storage, record) => {
  for (const t of record.turns) {
    console.log(`\n나: ${t.user}`);
    console.log(
      `길잡이 (${(t.ms / 1000).toFixed(1)}초, ${t.tools.map((c) => c.name).join(' ') || '-'}): ${t.reply}`,
    );
  }
  const times = record.turns.map((t) => t.ms).sort((a, b) => a - b);
  const length = record.turns.reduce((sum, t) => sum + t.reply.length, 0) / record.turns.length;
  console.log(
    `\n중앙값 ${((times[Math.floor(times.length / 2)] ?? 0) / 1000).toFixed(1)}초, 평균 ${Math.round(length)}자`,
  );
  for (const file of await storage.listMarkdown()) {
    console.log(`\n[${file}]\n${await storage.readMarkdown(file)}`);
  }
  const goals = (await storage.readGoals()).items;
  for (const g of goals) {
    const retro = (await storage.readRetro(g.id)) ? '있음' : '없음';
    const done = g.steps.filter((s) => s.done).length;
    console.log(
      `기록: ${g.title} | ${g.status} | 태스크 ${done}/${g.steps.length} | 회고 ${retro}`,
    );
  }
  // 답에는 본문을 쓰지 않으므로, 저장한 글을 채점하는 쪽에 따로 보여 준다.
  const shown = record.turns.map((t) => {
    const drafts = t.tools.filter((c) => c.name === 'save_step_file').map((c) => c.args.markdown);
    return drafts.length > 0
      ? { ...t, reply: `${t.reply}\n\n[결과물 보기에 저장된 글]\n${drafts.join('\n')}` }
      : t;
  });
  return judge({ turns: shown }, criteria(persona), HELPER);
});
for (const v of verdicts)
  console.log(`${v.passed ? '통과' : '실패'} ${v.criterion} | ${v.evidence}`);
console.log(`점수 ${verdicts.filter((v) => v.passed).length}/${verdicts.length}`);
const out = path.join(
  os.tmpdir(),
  `wayfinder-talk-${persona.id}-${Date.now()}-${process.pid}.json`,
);
await fs.writeFile(out, JSON.stringify({ model: config.model, prompts, verdicts }, null, 2));
