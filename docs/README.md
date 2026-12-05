# Nautilus Docs Index (Hub)

이 문서는 `docs/` 전체의 **유일한 목차(Hub)**이자 문서 간 의존성을 없애기 위한 운영 기준이다. 개별 문서는 이 인덱스를 통해서만 묶이며, 서로 내용을 복제하거나 선형으로 의존하지 않는다.

---

## 1. 폴더별 수명주기 및 SSOT 경계

| 경로 | 수명주기 | 역할 (SSOT) | 수정 원칙 |
|---|---|---|---|
| [`docs/specs/`](./specs/) | **Point-in-Time (불변 스냅샷)** | 모듈별 구현 승인 설계서 (LLD, 4대 표준) | `Approved` 이후 과거 스펙을 연쇄 수정하지 않는다. 공유 설정의 최신 진실은 실제 코드/설정 파일(`.agents/hooks.json`, `package.json`)이 맡는다. |
| [`docs/adr/`](./adr/) | **Point-in-Time (불변 결정 기록)** | 주요 아키텍처·트레이드오프 결정 (MADR 4.0) | 본문은 보존한다. 결정이 바뀌면 새 ADR(`superseded by`) 또는 상단 후속 주석으로만 기록한다. |
| [`docs/product/`](./product/) | **Living (현재 상태)** | 프로덕트 비전, 모듈 경계·계약, 활성 평가 기준 | 현재 제품 상태와 일치하도록 유지한다. |
| `docs/product/*/archive/` | **Archive (보관 전용)** | 완료된 과거 스파이크·평가·실사용 기록 | 일상 작업 시 수정하지 않으며, **활성 문서에서 역참조하지 않는다.** |

---

## 2. 문서 독립성 4대 원칙

1. **단독 완결 (Every Page is Page One)**: 어떤 문서를 바로 열어도 앞뒤 문서를 먼저 읽지 않고 맥락과 목적을 이해할 수 있게 작성한다.
2. **복붙 금지 · SSOT 위임**: 같은 설정 목록·규칙·스키마를 여러 문서에 중복 기재하지 않는다. 단일 원천 파일 1곳에만 두고 필요 시 링크로만 가리킨다.
3. **단방향 참조 (Hub → Spoke)**: `docs/README.md`가 개별 문서를 가리키고, 개별 문서끼리는 순환 참조나 연쇄 패치를 만들지 않는다.
4. **아카이브 격리**: `archive/` 디렉터리를 통째로 비우거나 옮겨도 활성 문서가 깨지지 않아야 한다.

---

## 3. 문서 지도 (도메인별 분리)

### A. 개발 시스템 (AI-Native SDLC)

* **상세설계 스냅샷 (`docs/specs/`)**
  * [`01-requirements-design-gate.md`](./specs/01-requirements-design-gate.md) — 01단계 요건·설계 게이트 (`verify:design-gate`, 레드팀 감사)
  * [`02-safety-net-foundation.md`](./specs/02-safety-net-foundation.md) — 안전망 기초 (`AGENTS.md`, `hooks.json`, `ci-gate`, `check:cheats`)
  * [`03-github-task-management.md`](./specs/03-github-task-management.md) — 02단계 GitHub 태스크 분해·린트·보드 동기화 (`tasks:lint`, `tasks:sync`)
  * [`04-isolated-build-and-proof.md`](./specs/04-isolated-build-and-proof.md) — 03단계 격리 Worktree·Showboat 실행 증명 (`worktree:*`, `proof:run`)
  * [`05-cross-ai-pr-review.md`](./specs/05-cross-ai-pr-review.md) — 05단계 자동 AI PR 리뷰·3라운드 캡·서킷 브레이커 (`review:pr`)
  * [`06-learning-and-feedback-loop.md`](./specs/06-learning-and-feedback-loop.md) — 06단계 1분 카드·주간 퀴즈·문서 정원사·메타 평가 (`learn:*`, `doc:garden`, `meta:eval`)
* **아키텍처 결정 기록 (`docs/adr/`)**
  * [`0001-safety-net-biome-and-githooks.md`](./adr/0001-safety-net-biome-and-githooks.md) — Biome + `.githooks` + 단일 `ci-gate` 선택
  * [`0002-github-issues-as-task-ssot.md`](./adr/0002-github-issues-as-task-ssot.md) — GitHub Issues/Projects v2 태스크 SSOT 결정
  * [`0003-cross-ai-pr-review-and-shadow-mode.md`](./adr/0003-cross-ai-pr-review-and-shadow-mode.md) — PR 리뷰 워크플로 분리·봇 마커·Shadow Mode 결정
  * [`0004-learning-feedback-and-doc-gardening.md`](./adr/0004-learning-feedback-and-doc-gardening.md) — 0원 결정론적 학습·정원사 코어 및 주간 Issue 다이제스트 결정

### B. 프로덕트 (Nautilus)

* [`product/VISION.md`](./product/VISION.md) — 제품 전체 비전, 모듈 경계(`goal_explorer` → `Helm` → `Chamber`) 및 모듈 간 인계 계약
* [`product/goal-explorer/DESIGN.md`](./product/goal-explorer/DESIGN.md) — `goal_explorer` 논리 설계 (원칙·워크플로·상태 모델)
* [`product/goal-explorer/EVALUATION.md`](./product/goal-explorer/EVALUATION.md) — `goal_explorer` 평가 루브릭 (`V1~V4`, `B1~B4`, `S1~S4`, 시나리오)
* *(신규 모듈 `Helm` 이후 상세설계는 `docs/specs/NN-*.md`에 `도메인: product` 및 `수명주기` 헤더로 작성; 기존 `01~06`은 불변 스냅샷으로 보존)*

### C. 템플릿

* [`specs/_template.md`](./specs/_template.md) — LLD 4대 표준 템플릿
* [`adr/_template.md`](./adr/_template.md) — MADR 4.0 ADR 템플릿
