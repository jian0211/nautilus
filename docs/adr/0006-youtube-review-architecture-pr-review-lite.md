# ADR-0006: `pr-review-lite` 기반 리뷰 아키텍처 도입 및 `REVIEW.md` 환류 체계 전환

- **Status**: `accepted`
- **Domain**: `dev-system`
- **Date**: `2026-12-08`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

[`ADR-0005`](./0005-lightweight-root-guardrails-and-biome.md)에서 커스텀 하네스 9,379줄을 슬림화한 이후, Stage 05(PR 리뷰)가 수동 대화형 절차로만 남아 PR 전 AI 셀프리뷰·위험 등급 자동 분류·일관된 리뷰 컨텍스트(`REVIEW.md`)가 비어 있었다.
또한 Stage 06의 세션 수동 회고(`/learn`)는 습관에 의존해 PR 리뷰 품질과 직접 연결되지 않는 문제가 있었다.

## Decision Drivers

* [`ADR-0005`](./0005-lightweight-root-guardrails-and-biome.md)의 단순성 원칙(외부 의존성 0개, 최소 코드)을 훼손하지 않는 경량 PR 리뷰 자동화
* PR 생성 전 로컬 AI 셀프리뷰와 PR 생성 후 GitHub Actions 리뷰가 동일한 단일 진실원(`REVIEW.md`)을 공유하는 일관성
* `nautilus` 고유 민감 경로(보호 설정·가드레일·핵심 `domain/`·`REVIEW.md`·`AGENTS.md`)는 반드시 `🔴 HIGH (72+)`로 차단해 인간 Gate 2 검토를 강제하고, `ci-gate` 통과 + `🟢/🟠` PR은 Auto Merge로 리뷰 병목 해소
* 머지 후 포스트 프로덕션 모니터링은 상시 배포 단계 전까지 명시적 Non-Goal로 제외

## Considered Options

* Option 1: **`jha0313/pr-review-lite`(Python 표준 라이브러리 단일 스크립트) 이식 + `nautilus` 민감 경로 커스터마이징 + Auto Merge(`on`) + `REVIEW.md` PR 히스토리 환류**
* Option 2: TypeScript로 리뷰 스크립트를 처음부터 재작성하고 기존 수동 `/learn` 세션 회고 유지

## Decision Outcome

Chosen option: **Option 1 (`pr-review-lite` 이식 + `nautilus` 민감 경로 커스터마이징 + Auto Merge + `REVIEW.md` 환류)**, because:
1. 제품 에이전트(`src/`)는 TypeScript/Node를 유지하되, PR 리뷰 도구는 이미 검증된 Python 표준 라이브러리 단일 스크립트(`.github/pr-review-lite/review.py`)를 그대로 활용하면 `tsc`/`biome` 빌드 부담 없이 즉시 운영할 수 있다.
2. `score()`에 `nautilus` 민감 경로(`.github/workflows/`, `.github/pr-review-lite/`, `.agents/rules/`, `.agents/hooks.json`, `.githooks/`, `guardrails/`, `src/agents/*/domain/`, `AGENTS.md`, `REVIEW.md`, `biome.json`, `package.json`, `tsconfig.json`)를 최우선 `HIGH (72+)`로 매핑하면, Auto Merge를 켜더라도 보호 설정과 핵심 도메인 변경은 반드시 사람 Gate 2에 도달한다.
3. Stage 06(`learn-feedback`)을 세션 수동 회고 대신 `review.py review-md` 기반 PR 히스토리 수집과 `REVIEW.md` (`R-XX`) 승격으로 전환하면 리뷰 루프가 닫힌다.

## Consequences

* Good, because PR 전 로컬 셀프리뷰(`review.py local`)와 원격 Actions 리뷰(`pr-review-lite.yml`)가 동일한 `REVIEW.md` 규칙(`R-01`~`R-06`)과 5축 신호등(🟢🟠🔴)으로 동작한다.
* Good, because `PR_REVIEW_OPENAI_API_KEY` 미설정 시에도 0원으로 결정론적 위험 점수·라벨·게이트가 동작하며, 시크릿 등록만으로 Codex 리뷰가 즉시 켜진다.
* Bad, because Auto Merge(`GITHUB_TOKEN`)는 브랜치 보호 규칙에서 필수 승인 리뷰를 요구할 경우 차단될 수 있으며, `GITHUB_TOKEN`으로 머지된 커밋은 `main` `push` 워크플로를 재트리거하지 않는다(PR 단계의 `ci-gate` 통과가 선행 조건이므로 안전).
