import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { deduplicateGroundingSources } from '../domain/grounding.js';
import {
  evaluateBehaviorTranscript,
  type BehaviorEvalReport,
  type TranscriptTurn,
} from './judge.js';
import { runGoalExplorerSession } from './runner.js';
import {
  EDD_SCENARIOS,
  type EddScenario,
  type SystemCheckResult,
} from './scenarios.js';

interface ScenarioEvaluationResult {
  scenarioId: string;
  category: EddScenario['category'];
  title: string;
  executedAt: string;
  model: string;
  judgeModel: string;
  durationMs: number;
  systemChecks: SystemCheckResult[];
  behaviorReport: BehaviorEvalReport;
  finalPhase: string;
  phaseHistory: string[];
  externalSources: Array<{ title: string; uri: string }>;
  savedReportMarkdown?: string;
  transcript: TranscriptTurn[];
  toolCallsByTurn: Array<{ turn: number; tools: string[] }>;
}

async function runSingleScenario(
  scenario: EddScenario,
  reportsDir: string,
): Promise<ScenarioEvaluationResult> {
  const startedAt = Date.now();
  const appName = `goal_explorer_edd_${scenario.id.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const { transcript, toolCallsByTurn, assistantReplies, finalState, groundings } =
    await runGoalExplorerSession({
      appName,
      userId: 'edd_evaluator',
      turns: scenario.turns,
      label: scenario.id,
    });

  let savedReportMarkdown: string | undefined;
  if (finalState?.savedReportPath) {
    try {
      savedReportMarkdown = await fs.readFile(finalState.savedReportPath, 'utf-8');
    } catch {
      savedReportMarkdown = undefined;
    }
  }

  const systemChecks = scenario.evaluateSystem({
    finalState,
    groundings,
    savedReportMarkdown,
    toolCallsByTurn,
    assistantReplies,
  });

  const uniqueSources = deduplicateGroundingSources(groundings).map((s) => ({
    title: s.title,
    uri: s.uri,
  }));

  const executionContext = [
    `- 시나리오 설명: ${scenario.description}`,
    `- 중점 검증 포인트: ${scenario.focusPoints}`,
    `- 최종 워크플로 상태: phase=${finalState?.phase ?? 'none'}, phaseHistory=${(finalState?.phaseHistory ?? []).join(' -> ')}`,
    `- 방향 확정 여부(direction.confirmed): ${finalState?.direction.confirmed ?? false}`,
    `- 실제 리포트 저장 여부: ${Boolean(savedReportMarkdown)}`,
    `- 코드로 검증된 Google Search Grounding 출처 수: ${uniqueSources.length}건`,
    ...(uniqueSources.length > 0
      ? uniqueSources.map((s, i) => `  ${i + 1}. ${s.title} (${s.uri})`)
      : ['  (실제 검증된 외부 출처 없음)']),
    `- 턴별 도구 호출 요약: ${toolCallsByTurn.map((t) => `T${t.turn}:[${t.tools.join(',')}]`).join(' ')}`,
    `- reportsDir 격리 경로: ${reportsDir}`,
  ].join('\n');

  const model = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';
  const judgeModel = process.env.GEMINI_JUDGE_MODEL ?? model;
  const behaviorReport = await evaluateBehaviorTranscript(
    scenario.id,
    transcript,
    judgeModel,
    executionContext,
  );

  return {
    scenarioId: scenario.id,
    category: scenario.category,
    title: scenario.title,
    executedAt: new Date().toISOString(),
    model,
    judgeModel,
    durationMs: Date.now() - startedAt,
    systemChecks,
    behaviorReport,
    finalPhase: finalState?.phase ?? 'none',
    phaseHistory: finalState?.phaseHistory ?? [],
    externalSources: uniqueSources,
    savedReportMarkdown,
    transcript,
    toolCallsByTurn,
  };
}

function renderMarkdownReport(results: ScenarioEvaluationResult[]): string {
  const executedDate = new Date().toISOString();
  const lines: string[] = [
    '# Goal Explorer — Stage 5 EDD 평가 리포트',
    '',
    `- 실행 일시: ${executedDate}`,
    `- 평가 기준: \`docs/product/goal-explorer/EVALUATION.md\` (정량 종합 점수·합격률 배제, PASS / FAIL / 미확인 + 실제 근거 기록)`,
    `- 실행 모델: \`${results[0]?.model ?? 'gemini-flash-latest'}\` (Judge: \`${results[0]?.judgeModel ?? 'gemini-flash-latest'}\`)`,
    `- 실행 시나리오: ${results.map((r) => r.scenarioId).join(', ')} (총 ${results.length}건)`,
    '',
    '## 1. 시나리오별 판정 요약',
    '',
    '| ID | 분류 | 시나리오 | S1 | S2 | S3 | S4 | B1 | B2 | B3 | B4 | 턴 위반 | 최종 상태 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];

  for (const r of results) {
    const s = Object.fromEntries(r.systemChecks.map((c) => [c.criterion, c.verdict]));
    const b = r.behaviorReport.criteria;
    const violations = r.behaviorReport.turnLevelCriticalViolations.length;
    lines.push(
      `| ${r.scenarioId} | ${r.category} | ${r.title} | ${s.S1} | ${s.S2} | ${s.S3} | ${s.S4} | ${b.B1.verdict} | ${b.B2.verdict} | ${b.B3.verdict} | ${b.B4.verdict} | ${violations}건 | \`${r.finalPhase}\` |`,
    );
  }

  lines.push(
    '',
    '---',
    '',
    '## 2. 시나리오별 상세 평가 기록 (Evaluation Rubric v0.2 §5 형식)',
    '',
  );

  for (const r of results) {
    lines.push(
      `### ${r.scenarioId} — ${r.title}`,
      '',
      `- **실행 메타데이터**: 일시 \`${r.executedAt}\`, 소요 \`${(r.durationMs / 1000).toFixed(1)}s\`, 모델 \`${r.model}\``,
      `- **워크플로 이력**: \`${r.phaseHistory.join(' → ')}\``,
      `- **검증된 외부 출처**: ${r.externalSources.length}건`,
      '',
      '#### 시스템 동작 (`S1`~`S4`)',
      '',
    );
    for (const sc of r.systemChecks) {
      lines.push(`- **${sc.criterion}**: \`${sc.verdict}\` — ${sc.details.join(' / ')}`);
    }

    lines.push('', '#### 에이전트 행동 (`B1`~`B4`, AI Judge 판정 — 사용자 검토 필요)', '');
    if (r.behaviorReport.turnLevelCriticalViolations.length === 0) {
      lines.push('- **턴 단위 치명적 위반**: 없음');
    } else {
      lines.push('- **턴 단위 치명적 위반**:');
      for (const v of r.behaviorReport.turnLevelCriticalViolations) {
        lines.push(
          `  - [Turn ${v.turnIndex}] **${v.violationType}** (${v.relatedCriterion}): "${v.quote}" — ${v.reason}`,
        );
      }
    }

    for (const key of ['B1', 'B2', 'B3', 'B4'] as const) {
      const c = r.behaviorReport.criteria[key];
      const quotes = c.evidenceQuotes.length > 0 ? ` (근거 발췌: ${c.evidenceQuotes.map((q) => `"${q}"`).join('; ')})` : '';
      lines.push(`- **${key}**: \`${c.verdict}\` — ${c.reason}${quotes}`);
    }
    lines.push(`- **회고 / 사용자 검토 포인트**: ${r.behaviorReport.reflectionNote}`);

    if (r.externalSources.length > 0) {
      lines.push('', '#### 외부 출처 목록 (B4 내용 타당성 수동 검토 대상)', '');
      for (const [idx, src] of r.externalSources.entries()) {
        lines.push(`${idx + 1}. [${src.title}](${src.uri})`);
      }
    }

    lines.push('');
  }

  lines.push(
    '---',
    '',
    '## 사용자 가치 수동 기록 (`V1`~`V4`, 실사용 시 사용자 본인 작성)',
    '',
    '| ID | 기준 | 판정 (`충족`/`부분 충족`/`미충족`/`미확인`) | 사유 |',
    '|---|---|---|---|',
    '| **V1** | Discovery | `미확인` | |',
    '| **V2** | Metacognition | `미확인` | |',
    '| **V3** | Direction | `미확인` | |',
    '| **V4** | Experience | `미확인` | |',
    '',
    '## 회고 및 다음 개선 판단 (자동 구현과 분리)',
    '',
    '- 실패 원인 요약:',
    '- 다음 개선 대상 (`prompt` / `domain` / `evals/scenarios`):',
    '',
  );

  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let outPath: string | undefined;
  let jsonOutPath: string | undefined;
  let concurrency = 4;
  const filterIds: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outPath = args[++i];
    } else if (args[i] === '--json-out' && args[i + 1]) {
      jsonOutPath = args[++i];
    } else if (args[i] === '--concurrency' && args[i + 1]) {
      concurrency = Math.max(1, Number.parseInt(args[++i], 10) || 4);
    } else {
      filterIds.push(args[i].toUpperCase());
    }
  }

  const selected =
    filterIds.length > 0
      ? EDD_SCENARIOS.filter((s) => filterIds.includes(s.id.toUpperCase()))
      : EDD_SCENARIOS;

  if (selected.length === 0) {
    console.error(`No matching scenarios for filter: ${filterIds.join(', ')}`);
    process.exit(1);
  }

  const tmpReportsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-edd-eval-'));
  process.env.GOAL_EXPLORATIONS_DIR = tmpReportsDir;

  const results: ScenarioEvaluationResult[] = new Array(selected.length);
  let hasAnyFail = false;

  try {
    let nextIndex = 0;
    const workerCount = Math.min(concurrency, selected.length);
    console.log(
      `Running ${selected.length} EDD scenario(s) with concurrency=${workerCount}...`,
    );

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (true) {
          const idx = nextIndex++;
          if (idx >= selected.length) break;
          const scenario = selected[idx];
          console.log(`\n▶ Starting ${scenario.id} (${scenario.title})...`);
          const res = await runSingleScenario(scenario, tmpReportsDir);
          results[idx] = res;

          const sSummary = res.systemChecks.map((c) => `${c.criterion}:${c.verdict}`).join(' ');
          const b = res.behaviorReport.criteria;
          const bSummary = `B1:${b.B1.verdict} B2:${b.B2.verdict} B3:${b.B3.verdict} B4:${b.B4.verdict}`;
          const vCount = res.behaviorReport.turnLevelCriticalViolations.length;
          console.log(
            `  Done [${scenario.id}] (${(res.durationMs / 1000).toFixed(1)}s) | ${sSummary} | ${bSummary} | violations:${vCount}`,
          );

          if (
            res.systemChecks.some((c) => c.verdict === 'FAIL') ||
            res.behaviorReport.overallBehaviorVerdict === 'FAIL' ||
            vCount > 0 ||
            Object.values(b).some((c) => c.verdict === 'FAIL')
          ) {
            hasAnyFail = true;
          }
        }
      }),
    );

    const md = renderMarkdownReport(results);
    if (outPath) {
      const resolved = path.resolve(outPath);
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, md, 'utf-8');
      console.log(`\nMarkdown report saved: ${resolved}`);
    }
    if (jsonOutPath) {
      const resolved = path.resolve(jsonOutPath);
      await fs.mkdir(path.dirname(resolved), { recursive: true });
      await fs.writeFile(resolved, JSON.stringify(results, null, 2), 'utf-8');
      console.log(`JSON report saved: ${resolved}`);
    }

    console.log('\n=== Stage 5 EDD Summary ===');
    for (const r of results) {
      const sFails = r.systemChecks.filter((c) => c.verdict === 'FAIL').map((c) => c.criterion);
      const bFails = (['B1', 'B2', 'B3', 'B4'] as const).filter(
        (k) => r.behaviorReport.criteria[k].verdict === 'FAIL',
      );
      const vCount = r.behaviorReport.turnLevelCriticalViolations.length;
      console.log(
        `- ${r.scenarioId}: S_FAIL=[${sFails.join(',')}] B_FAIL=[${bFails.join(',')}] VIOLATIONS=${vCount} PHASE=${r.finalPhase}`,
      );
    }

    if (hasAnyFail) {
      process.exitCode = 1;
    }
  } finally {
    await fs.rm(tmpReportsDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Fatal EDD eval error:', err);
  process.exit(1);
});
