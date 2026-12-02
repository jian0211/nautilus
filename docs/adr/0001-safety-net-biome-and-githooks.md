# ADR-0001: 안전망 기초 세트 기술 선택 (Biome + Git `.githooks` + 단일 `ci-gate`)

- **Status**: `accepted`
- **Date**: `2026-12-01`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

1인 AI-Native 개발 환경의 안전망으로서 ① 100줄 이내 루트 가이드(`AGENTS.md`), ② 로컬 위험 명령·민감 파일 1차 차단(`hooks.json`), ③ 타입체크·린트·테스트·치트 탐지(`as any`, `@ts-ignore`, `biome-ignore`, 테스트 스킵/삭제, 보호 설정 수정)를 수행하고 `skipped`를 불합격 처리하는 Fail-Closed CI(`ci-gate`)를 `jian0211/nautilus`에 도입해야 한다.
초기 유지보수 부담과 의존성 복잡도를 최소화하면서도 기존 Sonar MVP 코드와 충돌 없이 도입하고, 향후 공용 템플릿 저장소로 쉽게 이식할 수 있는 도구 조합을 선택해야 한다.

## Decision Drivers

* 1인 개발자가 학습하며 관리할 수 있는 낮은 설정 복잡도와 빠른 실행 속도
* 기존 Sonar MVP 코드(`src/eval/scenarios.ts`의 Non-Null Assertion 등)를 불필요하게 수정하지 않으면서 실제 린트 결함을 차단하는 호환성
* 외부 런타임에 종속되지 않고 로컬과 GitHub Actions에서 동일하게 동작하는 결정론적 검증
* Public 저장소 보안 원칙(`pull_request_target` 금지 — `pull_request` + `push(main)` 트리거, 최소 권한 `contents: read`, 무료 CI 한도 내 운영)

## Considered Options

* Option 1: **Biome(`biome lint src`) + Git 네이티브 `.githooks/pre-commit` + 단일 집계 잡 `ci-gate`**
* Option 2: ESLint + Prettier + Husky + 개별 Required Status Checks

## Decision Outcome

Chosen option: **Option 1 (Biome + Git 네이티브 `.githooks/pre-commit` + 단일 집계 잡 `ci-gate`)**, because:
1. Biome은 단일 패키지·단일 설정(`biome.json`)으로 초고속 린트를 제공하며, `biome lint src` + `noNonNullAssertion: off` 조합으로 기존 Sonar MVP 코드의 대규모 포매팅 변경이나 `biome-ignore` 없이 안전하게 도입할 수 있다.
2. Husky 대신 Git 내장 `core.hooksPath=.githooks`를 사용하면 추가 의존성과 `prepare` 스크립트 부작용 없이 `.agents/hooks.json` 기반 로컬 가드를 실행할 수 있다.
3. GitHub Rulesets에 개별 잡을 일일이 등록하는 대신 단일 집계 잡 `ci-gate`(`if: always()` + 전 선행 잡 `result == 'success'` 검사) 하나만 필수로 걸면 `skipped` 우회를 원천 차단하고 향후 잡 추가 시 Ruleset 수정이 필요 없다.

## Consequences

* Good, because 의존성이 `@biomejs/biome` 1개만 추가되어 설치·CI 실행이 빠르고 템플릿 이식이 단순하다.
* Good, because `ci-gate`가 `skipped` 상태를 명시적으로 실패 처리하고, `pull_request`에서만 Diff 기반 보호 설정 게이트를 강제해 `main` 머지 후 `push` 교착을 방지한다.
* Bad, because 로컬 클론 후 개발자가 `npm run hooks:install`을 1회 실행해야 `.githooks/pre-commit`이 활성화된다(완화: `AGENTS.md` 초기 설정에 명시하고, 로컬 훅을 건너뛰더라도 GitHub `ci-gate`가 2차로 차단한다).
