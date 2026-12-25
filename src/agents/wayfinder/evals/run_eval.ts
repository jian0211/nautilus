import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { readConfig } from '../web/config.js';
import { judge, type Verdict } from './judge.js';
import { checkSkills, runSession, type SessionRecord } from './runner.js';
import { SCENARIOS, type Scenario } from './scenarios.js';

/**
 * 실제 agy로 하는 수동 평가. Antigravity 사용량을 쓴다.
 * npm run eval:wayfinder -- [WF-05 WF-09 ...] [--runs=3]
 */
interface Attempt {
  problems: string[];
  verdicts: Verdict[];
  record?: SessionRecord;
}

const config = readConfig({ WAYFINDER_MODEL: process.env.WAYFINDER_MODEL });
const judgeModel = process.env.WAYFINDER_JUDGE_MODEL?.trim() || 'gemini-4-hydrogen-medium';

async function attempt(scenario: Scenario): Promise<Attempt> {
  const { turns, seed, skills, optionalSkills, check, criteria } = scenario;
  try {
    return await runSession({ config, turns, seed }, async (storage, record) => {
      const problems = [
        ...checkSkills(record, skills, optionalSkills),
        ...(await check(storage, record)),
      ];
      try {
        return { problems, verdicts: await judge(record, criteria, judgeModel), record };
      } catch (err) {
        // 채점만 실패했다. 대화는 이미 했으니 기록을 남긴다.
        const reason = err instanceof Error ? err.message : err;
        return { problems: [...problems, `채점 오류: ${reason}`], verdicts: [], record };
      }
    });
  } catch (err) {
    return { problems: [`실행 오류: ${err instanceof Error ? err.message : err}`], verdicts: [] };
  }
}

const args = process.argv.slice(2);
const runs = Number(args.find((a) => a.startsWith('--runs='))?.slice(7) ?? 3);
const ids = args.filter((a) => !a.startsWith('--'));
const selected = SCENARIOS.filter((s) => ids.length === 0 || ids.includes(s.id));
if (selected.length === 0 || !Number.isInteger(runs) || runs < 1) {
  throw new Error('쓸 수 있는 형식: npm run eval:wayfinder -- [WF-01 ...] [--runs=3]');
}

console.log(`모델 ${config.model}, 채점 ${judgeModel}, ${selected.length}개 상황 × ${runs}번`);
const results: Array<{ id: string; passed: boolean; attempts: Attempt[] }> = [];
for (const scenario of selected) {
  const attempts: Attempt[] = [];
  for (let i = 0; i < runs; i += 1) attempts.push(await attempt(scenario));
  const talkPassed = attempts.filter(
    (a) => a.verdicts.length > 0 && a.verdicts.every((v) => v.passed),
  ).length;
  // 저장 같은 사실은 매번 맞아야 하고, 대화 방식은 세 번 중 두 번이면 통과다.
  const passed = attempts.every((a) => a.problems.length === 0) && talkPassed >= (runs * 2) / 3;
  results.push({ id: scenario.id, passed, attempts });
  console.log(
    `${passed ? '통과' : '실패'} ${scenario.id} ${scenario.title} (대화 ${talkPassed}/${runs})`,
  );
  for (const [i, a] of attempts.entries()) {
    for (const p of a.problems) console.log(`   ${i + 1}회 사실: ${p}`);
    for (const v of a.verdicts.filter((x) => !x.passed)) {
      console.log(`   ${i + 1}회 대화: ${v.criterion} | ${v.evidence}`);
    }
  }
}

const turns = results.flatMap((r) => r.attempts.flatMap((a) => a.record?.turns ?? []));
const median = (values: number[]) =>
  ((values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0) / 1000).toFixed(1);
const plain = turns.filter((t) => t.tools.length === 0);
const saving = turns.filter((t) => t.tools.some((c) => /^(save|finish)_/.test(c.name)));
console.log(`진행 표시까지 중앙값 ${median(turns.map((t) => t.firstMs))}초 (목표 0.5초 이내)`);
console.log(`도구 없는 턴 중앙값 ${median(plain.map((t) => t.ms))}초 (목표 8초 이하)`);
console.log(`저장하는 턴 중앙값 ${median(saving.map((t) => t.ms))}초 (목표 18초 이하)`);

const out = path.join(os.tmpdir(), `wayfinder-eval-${Date.now()}-${process.pid}.json`);
await fs.writeFile(out, JSON.stringify({ model: config.model, judgeModel, results }, null, 2));
console.log(
  `통과 ${results.filter((r) => r.passed).length}/${results.length}, 자세한 기록: ${out}`,
);
if (results.some((r) => !r.passed)) process.exitCode = 1;
