# Nautilus 문서 안내판 (`docs/README.md`)

이 문서는 `docs/` 폴더의 **유일한 입구 안내판(Hub)**입니다. 문서를 처음 보거나 오랜만에 돌아왔을 때 이 파일 하나만 읽으면 **"어느 폴더에 무엇이 있고, 무엇을 고쳐도 되는지"** 바로 알 수 있습니다.

---

## 1. 큰 그림 한눈에 보기 (공장 · 문서 · 코드)

우리 저장소는 레고 블록처럼 필요한 덩어리만 떼어가거나 갈아끼우기 쉽도록 3개 영역으로 나눕니다.

* **`.agents/`** — **공장 직원 매뉴얼**: 코드를 짜는 AI 도우미가 지키는 작업 규칙과 절차
* **`docs/`** — **문서 방 (현재 위치)**: 설계서, 기술 선택 이유, 제품 기획서
* **`guardrails/`** — **자동 가드레일**: 커밋 유출 차단(`commit_guard.ts`)과 문서 감시(`doc_guard.ts`)
* **`src/`** — **순수 제품 코드 방**: 에이전트별 응집 모듈 (`agents/<모듈명>/`: `domain/`, `tools/`, `evals/`)

---

## 2. 왜 3개 폴더로 나눴나? (언제 열고, 언제 고치나?)

문서를 열어볼 때 **궁금한 질문**과 **고치는 타이밍**이 다르기 때문입니다.

| 경로 | 언제 여나? (질문) | 성격 (비유) | 수정 원칙 |
|---|---|---|---|
| [`docs/specs/`](./specs/) | *"이 기능 만들 때 어떤 파일·규칙으로 합의했지?"* | **불변 기록 · 공사 도면** (`Point-in-Time`) | 승인 후 과거 설계서를 연쇄 수정하지 않습니다. 최신 설정 원본은 실제 파일(`.agents/hooks.json`, `package.json`)을 봅니다. |
| [`docs/adr/`](./adr/) | *"A랑 B 중에 왜 이걸 골랐지?"* | **불변 기록 · 선택 메모** (`Point-in-Time`) | 원본 본문을 보존합니다. 결정이 바뀌면 새 ADR을 추가하거나 상단에 짧은 후속 주석만 남깁니다. |
| [`docs/product/`](./product/) | *"지금 우리 제품이 뭐 하는 거지?"* | **살아있는 문서 · 메뉴판** (`Living`) | 현재 제품 상태와 일치하도록 필요 시 갱신합니다. *(단, 동작 규칙을 바꾸면 실제 코드도 함께 맞춥니다.)* |
| `docs/product/*/archive/` | *"예전 실험·테스트 기록이 남아 있나?"* | **보관 창고** (`Archive`) | 일상 작업 시 수정하지 않으며, **활성 문서에서 링크하지 않습니다.** |

> **한 줄 구분**: `specs/`는 **"정확히 어떻게 만들지"**(파일·규칙·테스트), `adr/`은 **"왜 이걸 골랐지"**(선택 이유)를 기록합니다.

---

## 3. 문서가 서로 엉키지 않는 4가지 규칙

1. **파일 하나만 열어도 바로 이해되게 쓰기** *(단독 완결)* — 앞뒤 문서를 먼저 읽어야 이해되는 표현을 피합니다.
2. **같은 내용 복붙 금지, 원본 파일 1곳만 믿기** *(SSOT)* — 보호 경로·스크립트 목록 같은 최신 설정은 실제 설정 파일(`.agents/hooks.json`, `package.json`) 한 곳만 원본으로 둡니다.
3. **이 안내판(`docs/README.md`)에서 아래로만 연결** *(단방향 Hub → Spoke)* — 개별 문서끼리 서로를 가리키는 순환 참조를 만들지 않습니다.
4. **창고(`archive/`)는 완전 격리** — `archive/`를 통째로 치워도 활성 문서가 깨지지 않아야 합니다. *(활성 문서가 `archive/`를 링크하면 `npm run guard:docs`가 자동 차단합니다.)*

---

## 4. 문서 지도 (전체 목차)

### A. 개발 시스템 (AI-Native SDLC)

* **상세설계 스냅샷 (`docs/specs/`)**
  * [`01-requirements-design-gate.md`](./specs/01-requirements-design-gate.md) — 01단계 요건·설계 게이트 (초기 스냅샷)
  * [`02-safety-net-foundation.md`](./specs/02-safety-net-foundation.md) — 안전망 기초 (초기 스냅샷)
  * [`03-github-task-management.md`](./specs/03-github-task-management.md) — 02단계 GitHub 태스크 관리 (초기 스냅샷)
  * [`04-isolated-build-and-proof.md`](./specs/04-isolated-build-and-proof.md) — 03단계 격리 Worktree·실행 증명 (초기 스냅샷)
  * [`05-cross-ai-pr-review.md`](./specs/05-cross-ai-pr-review.md) — 05단계 자동 AI PR 리뷰 (초기 스냅샷)
  * [`06-learning-and-feedback-loop.md`](./specs/06-learning-and-feedback-loop.md) — 06단계 학습·문서 정원사·메타 평가 (초기 스냅샷)
  * [`07-wayfinder.md`](./specs/07-wayfinder.md) — 제품 모듈 `wayfinder` (방향 → 목표 → 실행 → 회고 길잡이) 승인 스냅샷
* **아키텍처 결정 기록 (`docs/adr/`)**
  * [`0001-safety-net-biome-and-githooks.md`](./adr/0001-safety-net-biome-and-githooks.md) — Biome + `.githooks` + 단일 `ci-gate` 선택
  * [`0002-github-issues-as-task-ssot.md`](./adr/0002-github-issues-as-task-ssot.md) — GitHub Issues/Projects v2 태스크 SSOT 결정
  * [`0003-cross-ai-pr-review-and-shadow-mode.md`](./adr/0003-cross-ai-pr-review-and-shadow-mode.md) — PR 리뷰 워크플로 분리·봇 마커·Shadow Mode 결정
  * [`0004-learning-feedback-and-doc-gardening.md`](./adr/0004-learning-feedback-and-doc-gardening.md) — 0원 결정론적 학습·정원사 코어 및 주간 Issue 다이제스트 결정
  * [`0005-lightweight-root-guardrails-and-biome.md`](./adr/0005-lightweight-root-guardrails-and-biome.md) — Biome 위임 및 루트 `guardrails/` 2종 체제 슬림화 결정
  * [`0006-agy-headless-web.md`](./adr/0006-agy-headless-web.md) — `agy` 헤드리스와 로컬 웹을 쓰는 결정
  * [`0007-local-headless-v01-decisions.md`](./adr/0007-local-headless-v01-decisions.md) — 로컬 웹 v0.1의 세부 결정
  * [`0008-wayfinder-on-agy.md`](./adr/0008-wayfinder-on-agy.md) — `goal_explorer`를 `agy` 기반 `wayfinder`로 대체하는 결정

### B. 프로덕트 (Nautilus)

* [`product/VISION.md`](./product/VISION.md) — 제품 전체 비전, 모듈 경계(`goal_explorer` → `Helm` → `Chamber`) 및 모듈 간 인계 계약
* [`product/goal-explorer/DESIGN.md`](./product/goal-explorer/DESIGN.md) — `goal_explorer` 논리 설계 (원칙·워크플로·상태 모델)
* [`product/goal-explorer/EVALUATION.md`](./product/goal-explorer/EVALUATION.md) — `goal_explorer` 평가 루브릭 (`V1~V4`, `B1~B4`, `S1~S4`, 시나리오)
* *(신규 모듈 `Helm` 이후 상세설계는 `docs/specs/NN-*.md`에 `도메인: product` 및 `수명주기` 헤더로 작성; 기존 `01~06`은 불변 스냅샷으로 보존)*

### C. 템플릿

* [`specs/_template.md`](./specs/_template.md) — LLD 4대 표준 템플릿
* [`adr/_template.md`](./adr/_template.md) — MADR 4.0 ADR 템플릿
