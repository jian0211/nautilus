# ADR-0002: 태스크 관리의 단일 진실 소스(SSOT)를 GitHub Issues/Projects v2로 고정하고 하네싱을 2층으로 분리

- **Status**: `accepted`
- **Date**: `2026-12-01`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

02단계(GitHub 태스크 관리)에서는 승인된 상세설계(`docs/specs/NN-*.md`)를 150~200줄 이하 수직 슬라이스 단위로 분해하고 `Task Lint` 검증 후 GitHub 이슈와 Projects v2 칸반 보드에 등록해야 한다.
이때 ① 분해된 태스크 목록 파일을 Git 리포지토리(`docs/tasks/`)에 영구 저장할지 GitHub Issues/Projects v2만 사용할지, ② 좋은 작은 태스크의 품질 기준을 어디까지 코드(`Task Lint`)로 강제하고 어디까지 스킬 프롬프트(`SKILL.md`)에 위임할지 결정해야 한다.

## Decision Drivers

* 1인 개발 + AI 협업에서 과도한 통제를 피하고 LLM의 자율성을 보장하는 최소 하네싱(Ratchet 원칙: 실제 실패가 확인된 제약만 코드로 고정)
* 아티팩트별 단일 진실 소스(SSOT) 유지 — 영구 지식(`docs/specs/`, `docs/adr/`)은 Git에, 쓰고 닫는 작업 상태는 GitHub 보드 한 곳에만 보관
* 실증 연구 근거: AI 코딩 에이전트 이슈 3,180건 분석(`arXiv:2512.21426`)에서 짧고 자족적이며 정상+예외 동작을 명시한 이슈가 PR 머지율을 `+31.2%p` 높였고, 검증 게이트 없는 정적 분해(`arXiv:2605.15425`)는 오히려 재시도 비용을 `80.5%` 증가시킴
* Google Small CLs 원칙: 단순 줄 수뿐 아니라 파일 확산도(File Spread), 테스트 동봉, 리팩터링 분리, 명시적 금지 범위(`outOfScope`)가 리뷰·머지 품질을 좌우함

## Considered Options

* Option 1: **GitHub Issues & Projects v2 단일 소스(리포지토리 비저장) + 2층 하네싱(`Task Lint` 객관 규칙 / `SKILL.md` 6대 분해 원칙)**
* Option 2: `docs/tasks/NN-*.tasks.json`을 리포지토리에 영구 커밋하고 모든 품질 규칙을 정적 린터·CI에 하드코딩

## Decision Outcome

Chosen option: **Option 1 (GitHub Issues & Projects v2 단일 소스 + 2층 하네싱)**, because:
1. 오래 남는 설계·결정 지식은 `docs/specs/`·`docs/adr/`에 보관하고, 진행·종료되는 작업 상태는 GitHub Issues/Projects v2 한 곳에서만 관리해 상태 불일치를 원천 차단한다(`Closes #<num>`으로 PR 머지 시 보드 `Done` 자동 이동).
2. 이슈 동기화 CLI(`tasks:sync`) 안에 `Task Lint`(승인 LLD·200줄 상한·파일 확산도 경고·순환 의존·`hooks.json` 명령 안전성)와 `<!-- task-key: LLD-NN/T-NN -->` 중복 검사를 내장하면 리포지토리 파일 없이도 멱등성과 핵심 안전장치를 모두 보장할 수 있다.
3. 줄 수·순환·보안 같은 객관적 불변식은 `Task Lint`가 결정론적으로 차단하고, 자족성·정상/예외 동작·리팩터링/외부설정 분리·`outOfScope` 같은 맥락 판단은 `.agents/skills/task-manager/SKILL.md`의 권고 체크리스트에 맡겨 LLM 자율성과 품질을 함께 확보한다.

## Consequences

* Good, because 리포지토리가 깨끗하게 유지되고, GitHub 칸반 보드에서 이슈를 자유롭게 수정·완료해도 Git 파일과 충돌하지 않는다.
* Good, because 기본 `--dry-run` + 내장 `Task Lint` + 6대 분해 원칙 체크리스트 + 사후 4대 관찰 지표(1차 통과율, 범위 이탈, 되물음 빈도, 10분 내 리뷰 가능 여부)로 딱 필요한 만큼만 하네싱한다.
* Bad, because GitHub Actions CI에서 과거 태스크 JSON 자체를 재검증할 수는 없다(완화: 태스크 분해는 구현 시작 전 1회성 작업이므로 생성 직전 로컬 `tasks:sync` 내장 `Task Lint`로 충분하며, 실제 PR 코드 품질은 `ci-gate`가 검증한다).
