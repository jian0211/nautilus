# ADR-0005: 커스텀 하네스 스크립트 슬림화 — Biome 위임 및 루트 `guardrails/` 2종 체제 전환

- **Status**: `accepted`
- **Domain**: `dev-system`
- **Date**: `2026-12-07`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

기존 `src/scripts/`에는 6단계 SDLC 전체를 감싸는 15개 커스텀 스크립트(총 9,379줄)와 6개 대형 테스트 파일이 누적되어, 실제 제품 코드보다 개발 시스템 검사 코드가 훨씬 비대해지는 하네스 과설계 문제가 발생했다.
또한 제품 코드(`src/agents/`)와 저장소 관리 도구가 `src/` 내부에 혼재해 직관성과 템플릿 이식성이 떨어졌다.

## Decision Drivers

* 1인 개발자가 전체 구조를 한눈에 파악하고 유지보수할 수 있는 단순성
* 이미 검증된 표준 도구(Biome, `tsc`, GitHub Push Protection·Branch Rulesets)와 최신 AI 모델의 역량을 신뢰하고, 표준 도구가 못 잡는 핵심 위험만 커스텀 코드로 최소화
* `src/`를 100% 제품 코드 전용(`src/agents/<name>/{domain,tools,evals}`)으로 분리해 향후 모듈 확장과 공용 가드레일 이식성 확보

## Considered Options

* Option 1: **표준 도구 위임(Biome `noExplicitAny`/`noTsIgnore`/`noRestrictedImports` + GitHub Ruleset) + 루트 `guardrails/` 2종(`commit_guard.ts`, `doc_guard.ts`) + 개발 절차는 `.agents/skills/` 위임**
* Option 2: 기존 `src/scripts/` 15개 파일(9,379줄)과 `pr-review.yml`·`weekly-gardening.yml` 전체 유지

## Decision Outcome

Chosen option: **Option 1 (Biome 위임 + 루트 `guardrails/` 2종 체제)**, because:
1. `any` 금지, `@ts-ignore` 금지, `domain/` 순수성 및 `instruction.ts -> tools/` 역의존 차단은 `biome.json` 설정만으로 코드 0줄로 강제할 수 있다.
2. 표준 도구가 못 잡는 영역(`.env`·`outputs/` 개인 기록 커밋 차단, 위험 셸 명령, `biome-ignore`/테스트 스킵 차단, `docs/` 깨진 링크·`archive/` 역참조·`docs/README.md` 목차 누락)만 루트 `guardrails/` 2개 파일(~430줄)로 격리해 `src/`를 순수 제품 코드 전용으로 비웠다.
3. GitHub Ruleset의 단일 필수 체크 `ci-gate` 이름은 그대로 유지하면서 업스트림 잡을 `typecheck`, `lint`, `test`, `doc-guard` 4개로 단순화했다.

## Consequences

* Good, because 커스텀 검사 코드가 약 9,379줄에서 약 430줄로 95% 이상 줄어들어 유지보수 부담과 인지 부채가 대폭 감소한다.
* Good, because `src/`는 100% 제품 코드, `guardrails/`는 저장소 자동 검사, `.agents/`는 개발 절차 매뉴얼로 경계가 명확해졌다.
* Bad, because 자동 PR 코멘트 봇(`pr-review.yml`)과 주간 퀴즈 이슈 생성(`weekly-gardening.yml`)을 제거했으므로 PR 리뷰와 회고는 인간과 AI가 대화형으로 직접 수행한다(필요 시 향후 경량 재도입 가능).
