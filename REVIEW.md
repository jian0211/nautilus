# REVIEW.md

이 저장소의 PR을 리뷰할 때 지킬 규칙이에요. PR Review Lite의 Codex 리뷰는 기본 브랜치의 이 파일을 읽고, 규칙을 쓴 지적에 `[R-01]`처럼 ID를 붙여요.
Review rules for this repository. PR Review Lite's Codex review reads this file from the default branch and tags findings with rule IDs such as `[R-01]`.

## 규칙 / Rules

- **R-01** · `src/agents/*/domain/` · 순수 도메인 모듈은 `@google/adk`, `node:fs`, `node:fs/promises`, 상위 `tools/`·`evals/`·`agent.ts`·`instruction.ts`에 의존하지 않는다. · 확인: `npm run lint` (`biome.json`)
- **R-02** · `src/agents/*/instruction.ts` · `instruction.ts`는 `tools/`에 역의존하지 않고 `domain/`만 참조한다. · 확인: `npm run lint` (`biome.json`)
- **R-03** · `src/**`, `guardrails/**` · `as any`, `: any`, `<any>`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `biome-ignore`, 테스트 `.skip`/`.only`/`.todo`를 추가하지 않는다. · 확인: `npm run lint && npm run guard:pre-commit`
- **R-04** · `.env*`, `outputs/**`, `*.pem`, `*.key`, `logs/`, `.adk/` · 민감 키, 원문 대화 로그, 개인 실행 출력물은 절대 커밋하지 않는다(`.env.example`, `.gitkeep` 제외). · 확인: `guardrails/commit_guard.ts` (`npm run guard:pre-commit`)
- **R-05** · `AGENTS.md`, `docs/**` · `AGENTS.md`는 항상 100줄 이내를 유지하고, 활성 문서에서 `archive/`를 역참조하거나 `docs/README.md` 인덱스를 누락하지 않는다. · 확인: `npm run guard:docs`
- **R-06** · `.agents/rules/`, `.agents/hooks.json`, `.github/workflows/`, `.github/pr-review-lite/`, `guardrails/`, `REVIEW.md` · 보호 설정·가드레일·리뷰 규칙 변경은 `🔴 HIGH`로 분류되어 인간 Gate 2 검토 없이 머지하지 않는다. · 확인: `python3 -m unittest discover -s .github/pr-review-lite -p "test_*.py" -v`

## 검사 / Checks

- 필수 CI 게이트: `npm run typecheck && npm run lint && npm test && npm run guard:docs`
- 로컬 PR 셀프리뷰: `python3 .github/pr-review-lite/review.py local . --base main --head HEAD --markdown`
- 리뷰 스크립트 단위 테스트: `python3 -m unittest discover -s .github/pr-review-lite -p "test_*.py" -v`
- 에이전트 평가 (LLM 동작 변경 시, `.env` 필요): `npm run eval:agent` / `npm run verify:e2e`

## 위험 경로 / Risky paths

- AGENTS.md · 🔴 94 · #9, #14
- README.ko.md · 🔴 94 · #9
- README.md · 🔴 94 · #9
- docs/README.md · 🔴 94 · #9, #14
- docs/adr/0003-cross-ai-pr-review-and-shadow-mode.md · 🔴 94 · #9
- docs/adr/\_template.md · 🔴 94 · #9
- docs/product/VISION.md · 🔴 94 · #9, #12, #19, #8
- docs/product/goal-explorer/DESIGN.md · 🔴 94 · #9, #12, #19, #22, #8
- docs/product/goal-explorer/EVALUATION.md · 🔴 94 · #9, #19, #8
- docs/specs/\_template.md · 🔴 94 · #9
- src/scripts/doc\_gardening.ts · 🔴 94 · #9, #14
- src/tests/learning\_feedback.test.ts · 🔴 94 · #9, #14
- biome.json · 🔴 94 · #12, #14, #16
- package.json · 🔴 94 · #12, #14, #20
- src/agents/goal\_explorer/agent.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/domain/exploration\_card.ts · 🔴 94 · #12, #17
- src/agents/goal\_explorer/domain/grounding.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/domain/state.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/domain/tests/exploration\_card.test.ts · 🔴 94 · #12, #17
- src/agents/goal\_explorer/domain/tests/grounding.test.ts · 🔴 94 · #12
- src/agents/goal\_explorer/domain/tests/state.test.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/evals/judge.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/evals/run\_e2e.ts · 🔴 94 · #12, #17, #19, #16
- src/agents/goal\_explorer/evals/run\_eval.ts · 🔴 94 · #12, #17, #19, #16
- src/agents/goal\_explorer/evals/scenarios.ts · 🔴 94 · #12, #17, #19, #16, #22
- src/agents/goal\_explorer/instruction.ts · 🔴 94 · #12, #17, #19
- src/agents/goal\_explorer/tools/card\_storage.ts · 🔴 94 · #12
- src/agents/goal\_explorer/tools/index.ts · 🔴 94 · #12, #17, #19, #21
- src/agents/goal\_explorer/tools/tests/card\_storage.test.ts · 🔴 94 · #12, #17
- src/agents/goal\_explorer/web\_researcher.subagent.ts · 🔴 94 · #12, #17
- src/tests/goal\_explorer.test.ts · 🔴 94 · #12
- .agents/hooks.json · 🔴 94 · #14, #7
- .agents/skills/design-gate/SKILL.md · 🔴 94 · #14
- .agents/skills/isolated-build/SKILL.md · 🔴 94 · #14
- .agents/skills/learn-feedback/SKILL.md · 🔴 94 · #14
- .agents/skills/pr-review-gate/SKILL.md · 🔴 94 · #14, #7
- .agents/skills/task-manager/SKILL.md · 🔴 94 · #14
- .github/workflows/ci-gate.yml · 🔴 94 · #14, #7, #15
- .github/workflows/pr-review.yml · 🔴 94 · #14, #20
- .github/workflows/weekly-gardening.yml · 🔴 94 · #14
- docs/adr/0005-lightweight-root-guardrails-and-biome.md · 🔴 94 · #14
- guardrails/arch\_guard.ts · 🔴 94 · #14, #13
- guardrails/tests/arch\_guard.test.ts · 🔴 94 · #14, #13
- src/scripts/check\_cheats.ts · 🔴 94 · #14
- src/scripts/github\_task\_sync.ts · 🔴 94 · #14
- src/scripts/hooks\_config.ts · 🔴 94 · #14
- src/scripts/learning\_digest.ts · 🔴 94 · #14
- src/scripts/local\_guard.ts · 🔴 94 · #14
- src/scripts/meta\_eval.ts · 🔴 94 · #14, #7
- src/scripts/pr\_review\_policy.ts · 🔴 94 · #14
- src/scripts/pr\_review\_runner.ts · 🔴 94 · #14
- src/scripts/proof\_of\_work.ts · 🔴 94 · #14, #5
- src/scripts/task\_lint.ts · 🔴 94 · #14
- src/scripts/verify\_design\_gate.ts · 🔴 94 · #14
- src/scripts/worktree\_manager.ts · 🔴 94 · #14
- src/tests/design\_gate.test.ts · 🔴 94 · #14
- src/tests/isolated\_build.test.ts · 🔴 94 · #14, #5
- src/tests/pr\_review.test.ts · 🔴 94 · #14, #7
- src/tests/safety\_net.test.ts · 🔴 94 · #14
- src/tests/task\_management.test.ts · 🔴 94 · #14
- src/agents/goal\_explorer/evals/runner.ts · 🔴 94 · #17, #19, #16
- examples/goal-exploration-sample.md · 🔴 94 · #19
- src/agents/goal\_explorer/domain/exploration\_report.ts · 🔴 94 · #19, #22
- src/agents/goal\_explorer/domain/tests/exploration\_report.test.ts · 🔴 94 · #19, #22
- src/agents/goal\_explorer/evals/tests/runner.test.ts · 🔴 94 · #19, #16
- src/agents/goal\_explorer/tools/report\_storage.ts · 🔴 94 · #19, #22
- src/agents/goal\_explorer/tools/tests/report\_storage.test.ts · 🔴 94 · #19
- .gitignore · 🔴 84 · #13
- guardrails/commit\_guard.ts · 🔴 84 · #13
- guardrails/doc\_guard.ts · 🔴 84 · #13
- guardrails/tests/commit\_guard.test.ts · 🔴 84 · #13
- guardrails/tests/doc\_guard.test.ts · 🔴 84 · #13
- guardrails/tsconfig.json · 🔴 84 · #13
- guardrails/pr\_review.ts · 🔴 84 · #20
- guardrails/tests/pr\_review.test.ts · 🔴 84 · #20
- src/agents/goal\_explorer/domain/exploration\_report\_renderer.ts · 🔴 84 · #22
- src/agents/goal\_explorer/domain/tests/exploration\_report\_renderer.test.ts · 🔴 84 · #22
- src/agents/goal\_explorer/tools/preview\_exploration\_report.ts · 🔴 84 · #22, #21
- .coderabbit.yaml · 🔴 72 · #7
- docs/specs/05-cross-ai-pr-review.md · 🔴 72 · #7
- .agents/rules/code\_structure\_rules.md · 🔴 72 · #18
- src/agents/goal\_explorer/tools/add\_remaining\_question.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/record\_insight.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/remove\_exploration\_concept.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/save\_exploration\_report.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/state\_io.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/add\_remaining\_question.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/preview\_exploration\_report.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/record\_insight.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/remove\_exploration\_concept.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/save\_exploration\_report.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/state\_io.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/test\_helpers.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/transition\_phase.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/update\_context.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/update\_direction.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/tests/upsert\_exploration\_concept.test.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/transition\_phase.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/update\_context.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/update\_direction.ts · 🟠 54 · #21
- src/agents/goal\_explorer/tools/upsert\_exploration\_concept.ts · 🟠 54 · #21
- docs/product/EVALUATION.md · 🟠 42 · #8
- docs/product/goal-explorer/archive/EVAL\_REPORT.md · 🟠 42 · #8
- docs/product/goal-explorer/archive/REAL\_USE\_LOG.md · 🟠 42 · #8
- docs/product/goal-explorer/archive/ROADMAP.md · 🟠 42 · #8
- docs/product/goal-explorer/archive/SPIKE\_LOG.md · 🟠 42 · #8
- docs/product/goal-explorer/archive/TEST\_CASES.md · 🟠 42 · #8
- src/agents/goal\_explorer/prompts.ts · 🟠 42 · #8
- src/domain/exploration\_card.ts · 🟠 42 · #8
- src/eval/behavior\_judge.ts · 🟠 42 · #8
- src/scripts/run\_edd\_eval.ts · 🟠 42 · #8
- src/scripts/verify\_mvp\_e2e.ts · 🟠 42 · #8

## 있었던 일 / History

| PR | 상태 / State | 위험 / Risk | 바뀐 곳 / Files | 의도 / Intent | 물을 것 / Question |
| --- | --- | --- | --- | --- | --- |
| #9 docs: decouple docs via hub index and enforce archive/index rules in doc:garden | closed | 🔴 94 | AGENTS.md, README.ko.md, README.md, docs/README.md, docs/adr/0003-cross-ai-pr-review-and-shadow-mode.md, docs/adr/\_template.md, docs/product/VISION.md, docs/product/goal-explorer/DESIGN.md, docs/product/goal-explorer/EVALUATION.md, docs/specs/\_template.md, src/scripts/doc\_gardening.ts, src/tests/learning\_feedback.test.ts | \#\# Linked Issue | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #12 refactor(goal-explorer): colocate domain/tools/evals and split unit tests | closed | 🔴 94 | biome.json, docs/product/VISION.md, docs/product/goal-explorer/DESIGN.md, package.json, src/agents/goal\_explorer/agent.ts, src/agents/goal\_explorer/domain/exploration\_card.ts, src/agents/goal\_explorer/domain/grounding.ts, src/agents/goal\_explorer/domain/state.ts, src/agents/goal\_explorer/domain/tests/exploration\_card.test.ts, src/agents/goal\_explorer/domain/tests/grounding.test.ts, src/agents/goal\_explorer/domain/tests/state.test.ts, src/agents/goal\_explorer/evals/judge.ts, src/agents/goal\_explorer/evals/run\_e2e.ts, src/agents/goal\_explorer/evals/run\_eval.ts, src/agents/goal\_explorer/evals/scenarios.ts, src/agents/goal\_explorer/instruction.ts, src/agents/goal\_explorer/tools/card\_storage.ts, src/agents/goal\_explorer/tools/index.ts, src/agents/goal\_explorer/tools/tests/card\_storage.test.ts, src/agents/goal\_explorer/web\_researcher.subagent.ts, src/tests/goal\_explorer.test.ts | \#\# Linked Issue | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #14 refactor(guardrails): wire root guardrails + Biome arch rules and remove legacy scripts | closed | 🔴 94 | .agents/hooks.json, .agents/skills/design-gate/SKILL.md, .agents/skills/isolated-build/SKILL.md, .agents/skills/learn-feedback/SKILL.md, .agents/skills/pr-review-gate/SKILL.md, .agents/skills/task-manager/SKILL.md, .github/workflows/ci-gate.yml, .github/workflows/pr-review.yml, .github/workflows/weekly-gardening.yml, AGENTS.md, biome.json, docs/README.md, docs/adr/0005-lightweight-root-guardrails-and-biome.md, guardrails/arch\_guard.ts, guardrails/tests/arch\_guard.test.ts, package.json, src/scripts/check\_cheats.ts, src/scripts/doc\_gardening.ts, src/scripts/github\_task\_sync.ts, src/scripts/hooks\_config.ts, src/scripts/learning\_digest.ts, src/scripts/local\_guard.ts, src/scripts/meta\_eval.ts, src/scripts/pr\_review\_policy.ts, src/scripts/pr\_review\_runner.ts, src/scripts/proof\_of\_work.ts, src/scripts/task\_lint.ts, src/scripts/verify\_design\_gate.ts, src/scripts/worktree\_manager.ts, src/tests/design\_gate.test.ts, src/tests/isolated\_build.test.ts, src/tests/learning\_feedback.test.ts, src/tests/pr\_review.test.ts, src/tests/safety\_net.test.ts, src/tests/task\_management.test.ts | \#\# Linked Issue | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #17 refactor(goal-explorer): rename legacy Sonar identifiers to GoalExplorer | closed | 🔴 94 | src/agents/goal\_explorer/agent.ts, src/agents/goal\_explorer/domain/exploration\_card.ts, src/agents/goal\_explorer/domain/grounding.ts, src/agents/goal\_explorer/domain/state.ts, src/agents/goal\_explorer/domain/tests/exploration\_card.test.ts, src/agents/goal\_explorer/domain/tests/state.test.ts, src/agents/goal\_explorer/evals/judge.ts, src/agents/goal\_explorer/evals/run\_e2e.ts, src/agents/goal\_explorer/evals/run\_eval.ts, src/agents/goal\_explorer/evals/runner.ts, src/agents/goal\_explorer/evals/scenarios.ts, src/agents/goal\_explorer/instruction.ts, src/agents/goal\_explorer/tools/index.ts, src/agents/goal\_explorer/tools/tests/card\_storage.test.ts, src/agents/goal\_explorer/web\_researcher.subagent.ts | \#\# 요약 | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #19 refactor(goal-explorer): rename Exploration Card to Exploration Report | closed | 🔴 94 | docs/product/VISION.md, docs/product/goal-explorer/DESIGN.md, docs/product/goal-explorer/EVALUATION.md, examples/goal-exploration-sample.md, src/agents/goal\_explorer/agent.ts, src/agents/goal\_explorer/domain/exploration\_report.ts, src/agents/goal\_explorer/domain/grounding.ts, src/agents/goal\_explorer/domain/state.ts, src/agents/goal\_explorer/domain/tests/exploration\_report.test.ts, src/agents/goal\_explorer/domain/tests/state.test.ts, src/agents/goal\_explorer/evals/judge.ts, src/agents/goal\_explorer/evals/run\_e2e.ts, src/agents/goal\_explorer/evals/run\_eval.ts, src/agents/goal\_explorer/evals/runner.ts, src/agents/goal\_explorer/evals/scenarios.ts, src/agents/goal\_explorer/evals/tests/runner.test.ts, src/agents/goal\_explorer/instruction.ts, src/agents/goal\_explorer/tools/index.ts, src/agents/goal\_explorer/tools/report\_storage.ts, src/agents/goal\_explorer/tools/tests/report\_storage.test.ts | \#\# 요약 | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #13 feat(guardrails): add lightweight root guardrails (commit, doc, arch) | closed | 🔴 84 | .gitignore, guardrails/arch\_guard.ts, guardrails/commit\_guard.ts, guardrails/doc\_guard.ts, guardrails/tests/arch\_guard.test.ts, guardrails/tests/commit\_guard.test.ts, guardrails/tests/doc\_guard.test.ts, guardrails/tsconfig.json | \#\# Linked Issue | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #16 refactor(goal-explorer): remove non-null assertions and extract evals/runner with tests | closed | 🔴 84 | biome.json, src/agents/goal\_explorer/evals/run\_e2e.ts, src/agents/goal\_explorer/evals/run\_eval.ts, src/agents/goal\_explorer/evals/runner.ts, src/agents/goal\_explorer/evals/scenarios.ts, src/agents/goal\_explorer/evals/tests/runner.test.ts | \#\# Summary | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #20 ci(review): add lightweight Gemini AI PR review workflow and guardrail | closed | 🔴 84 | .github/workflows/pr-review.yml, guardrails/pr\_review.ts, guardrails/tests/pr\_review.test.ts, package.json | \#\# 요약 | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #22 refactor(goal-explorer): split report renderer from domain and deduplicate eval headings | closed | 🔴 84 | docs/product/goal-explorer/DESIGN.md, src/agents/goal\_explorer/domain/exploration\_report.ts, src/agents/goal\_explorer/domain/exploration\_report\_renderer.ts, src/agents/goal\_explorer/domain/tests/exploration\_report.test.ts, src/agents/goal\_explorer/domain/tests/exploration\_report\_renderer.test.ts, src/agents/goal\_explorer/evals/scenarios.ts, src/agents/goal\_explorer/tools/preview\_exploration\_report.ts, src/agents/goal\_explorer/tools/report\_storage.ts | \#\# 요약 | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #7 fix(ci): fetch full history in test job and remove CodeRabbit config | closed | 🔴 72 | .agents/hooks.json, .agents/skills/pr-review-gate/SKILL.md, .coderabbit.yaml, .github/workflows/ci-gate.yml, docs/specs/05-cross-ai-pr-review.md, src/scripts/meta\_eval.ts, src/tests/pr\_review.test.ts | \#\# Risk Tier | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #15 ci: consolidate ci-gate into a single runner job | closed | 🔴 72 | .github/workflows/ci-gate.yml | \#\# Summary | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #18 docs(rules): add code and directory structure rules for agents | closed | 🔴 72 | .agents/rules/code\_structure\_rules.md | \#\# 요약 | 영향받는 경로의 실패·재시도 사례를 어떤 검사로 확인했나요? |
| #21 refactor(goal-explorer): split tools into 1-tool-per-file with 1:1 unit tests | closed | 🟠 54 | src/agents/goal\_explorer/tools/add\_remaining\_question.ts, src/agents/goal\_explorer/tools/index.ts, src/agents/goal\_explorer/tools/preview\_exploration\_report.ts, src/agents/goal\_explorer/tools/record\_insight.ts, src/agents/goal\_explorer/tools/remove\_exploration\_concept.ts, src/agents/goal\_explorer/tools/save\_exploration\_report.ts, src/agents/goal\_explorer/tools/state\_io.ts, src/agents/goal\_explorer/tools/tests/add\_remaining\_question.test.ts, src/agents/goal\_explorer/tools/tests/preview\_exploration\_report.test.ts, src/agents/goal\_explorer/tools/tests/record\_insight.test.ts, src/agents/goal\_explorer/tools/tests/remove\_exploration\_concept.test.ts, src/agents/goal\_explorer/tools/tests/save\_exploration\_report.test.ts, src/agents/goal\_explorer/tools/tests/state\_io.test.ts, src/agents/goal\_explorer/tools/tests/test\_helpers.ts, src/agents/goal\_explorer/tools/tests/transition\_phase.test.ts, src/agents/goal\_explorer/tools/tests/update\_context.test.ts, src/agents/goal\_explorer/tools/tests/update\_direction.test.ts, src/agents/goal\_explorer/tools/tests/upsert\_exploration\_concept.test.ts, src/agents/goal\_explorer/tools/transition\_phase.ts, src/agents/goal\_explorer/tools/update\_context.ts, src/agents/goal\_explorer/tools/update\_direction.ts, src/agents/goal\_explorer/tools/upsert\_exploration\_concept.ts | \#\# 요약 | 기존 호출 경로에서 예상 동작을 확인할 검사가 있나요? |
| #8 docs: reorganize product docs into VISION SSOT and goal-explorer module | closed | 🟠 42 | docs/product/EVALUATION.md, docs/product/VISION.md, docs/product/goal-explorer/DESIGN.md, docs/product/goal-explorer/EVALUATION.md, docs/product/goal-explorer/archive/EVAL\_REPORT.md, docs/product/goal-explorer/archive/REAL\_USE\_LOG.md, docs/product/goal-explorer/archive/ROADMAP.md, docs/product/goal-explorer/archive/SPIKE\_LOG.md, docs/product/goal-explorer/archive/TEST\_CASES.md, src/agents/goal\_explorer/prompts.ts, src/domain/exploration\_card.ts, src/eval/behavior\_judge.ts, src/scripts/run\_edd\_eval.ts, src/scripts/verify\_mvp\_e2e.ts | \#\# Risk Tier | 기존 호출 경로에서 예상 동작을 확인할 검사가 있나요? |
| #5 chore(proof): include allowed CLI options hint on unknown flag error | closed | 🟠 32 | src/scripts/proof\_of\_work.ts, src/tests/isolated\_build.test.ts | \#\# 요약 (Summary) | 기존 호출 경로에서 예상 동작을 확인할 검사가 있나요? |
| #6 docs: note personal portfolio scope in README | closed | 🟢 8 | README.md | \#\# Risk Tier | 변경된 화면이나 문서의 예시를 확인했나요? |
| #10 docs: simplify docs/README.md with plain Korean guide | closed | 🟢 8 | docs/README.md | \#\# Linked Issue | 변경된 화면이나 문서의 예시를 확인했나요? |

## 근거 / Source

PR 17건 / 17 PRs · `jian0211/nautilus` 열린 PR 전체와 최근 30일 안에 업데이트된 닫힌 PR / all open PRs and closed PRs updated in the last 30 days
