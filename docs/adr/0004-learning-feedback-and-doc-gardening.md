# ADR-0004: 0원 결정론적 학습·문서 정원사 코어, 주간 Issue 다이제스트 및 동적 frontmatter 트리거 회귀 검증

- **Status**: `accepted`
- **Date**: `2026-12-03`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

6단계 SDLC의 마지막 단계인 06단계(학습 · 환류)에서는 ① Tier 1 PR용 1분 이해 카드(80% ASD-STE100), ② 주간 30분 퀴즈, ③ 세션 종료 `/learn`, ④ 주간 `doc-gardening` 및 규칙 가지치기, ⑤ 개발 시스템 메타 평가(스킬 정적 검사, 트리거 회귀 테스트, Revert율 추적)를 구축해야 한다.
1인 개발 환경에서 외부 유료 평가 도구나 자동 코드 커밋 봇을 무리하게 도입하면 유지보수 비용과 CI 권한 실패 위험이 급증하므로, 안정적이고 저비용인 아키텍처 기준을 결정해야 한다.

## Decision Drivers

* **비용 0원 기본 동작**: `GEMINI_API_KEY`가 없거나 API 장애가 나도 학습 카드, 주간 퀴즈, 문서 정원사, 메타 평가가 깨지지 않고 결정론적으로 동작해야 한다.
* **최소 권한 및 GitHub Actions 호환성**: 기본 `GITHUB_TOKEN` 권한 환경에서도 주간 워크플로가 권한 거부 없이 안정적으로 알림을 전달하고, `main` 브랜치를 자동 오염시키지 않아야 한다.
* **개인 데이터 격리**: 학습 카드나 퀴즈 출력물이 저장소 내부(`outputs/**` 포함)에 무단 커밋되지 않아야 한다.
* **범용 이식성**: 외부 바이너리나 앱 전용 런타임(`@google/adk`) 없이 표준 Node.js + `zod` + `git`/`gh`만으로 동작해야 한다.

## Considered Options

* Option 1: **0원 결정론적 코어(`learning_digest.ts`, `doc_gardening.ts`, `meta_eval.ts`) + 선택적 Paid Gemini 보강 + 주간 최소 권한(`issues: write`) 멱등 GitHub Issue 다이제스트 + `SKILL.md` frontmatter 동적 추출 트리거 회귀 테스트**
* Option 2: 주간 `doc-gardening` 워크플로가 자동으로 문서를 수정·커밋하고 PR을 생성하며, 매 CI마다 Promptfoo LLM 호출로 스킬 트리거를 평가하는 구조

## Decision Outcome

Chosen option: **Option 1 (0원 결정론적 코어 + 선택적 Paid Gemini 보강 + 주간 Issue 다이제스트 + 동적 frontmatter 트리거 회귀)**, because:
1. 많은 GitHub 저장소에서 기본 `GITHUB_TOKEN`은 `Allow GitHub Actions to create and approve pull requests`가 꺼져 있어 자동 PR 생성이 HTTP 403으로 실패한다. 반면 `issues: write`는 최소 권한으로 항상 안정 동작하며, `<!-- nautilus-weekly-digest: YYYY-Www -->` 마커로 주차당 단일 이슈만 갱신해 노이즈를 막는다.
2. 매 실행마다 LLM을 호출하는 트리거 테스트는 비결정적 플래키 실패와 API 비용을 유발한다. 오직 각 `SKILL.md` frontmatter(`name`, `description`)에서 동적 추출한 토큰으로 트리거 회귀와 네거티브 케이스를 검증하면 하드코딩 조작 없이 0원으로 즉시 회귀를 탐지할 수 있다.
3. 모든 `--out` 경로는 `validateSafeOutPath`(dangling 심볼릭 링크 차단 포함)로 저장소 내부 쓰기를 막고, 선택적 Paid Gemini 호출 전 `blockedFilePatterns` 제외 + `redactSensitiveOutput` + `24KB` UTF-8 안전 절단을 강제한다.

## Consequences

* Good, because API 키 없이도 100% 결정론적 검증·학습 리포트가 동작하며 월 비용이 사실상 0원이다.
* Good, because `GITHUB_TOKEN` 최소 권한(`issues: write`)만으로 주간 자동화가 안정 동작하고, 진단 실패 시에도 실패 리포트를 이슈에 먼저 기록한 뒤 알람을 발생시킨다.
* Bad, because 문서 깨짐 발견 시 PR을 자동 생성하지 않고 주간 리포트 이슈를 확인한 뒤 인간이 `/learn` 및 Worktree로 수정 PR을 열어야 한다(1인 개발에서는 무단 자동 수정 방지 이점이 크다).
