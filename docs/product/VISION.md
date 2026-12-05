# Nautilus — Product Vision & Module Map (SSOT)

- **프로젝트 성격**: 개인 한 명의 목표 탐색 · 목표 설정 · 실행 · 회고를 통한 지속적 성장을 지원하는 AI 에이전트 프로젝트 (다중 사용자 서비스는 범위 밖)
- **핵심 가치**:
  - **Discovery**: 기존에 몰랐던 지식·관점·문제 해결 가능성을 발견한다.
  - **Metacognition**: 자신의 지식 수준·사고방식·판단과 행동에 대한 이해를 높인다.
  - **Direction**: 발견과 자기 이해를 바탕으로 성장 방향과 목표를 스스로 선택한다.

---

## 1. 모듈 지도 및 책임 경계

```mermaid
flowchart LR
  M1["1. goal_explorer (구현 완료)<br/>막연한 소망 탐색 · 방향 선택"] -->|outputs/goal-explorations/*.md| M2["2. Helm (설계 예정)<br/>목표 문장 · 성공 조건 · 실행 구조화"]
  M2 -->|목표 명세 전달| M3["3. Chamber (장기 구상)<br/>실행 · 회고 성장 사이클 기록"]
```

| 모듈 | 상태 | 단일 책임 | 명확한 제외 범위 (경계) | 기준 문서 (SSOT) |
|---|---|---|---|---|
| **1. `goal_explorer`** *(초기 코드명: Sonar)* | MVP 완료 | 막연한 소망 탐색, 근거 기반 지식 지도 구성, 성장 방향 선택 및 Exploration Card 출력 | 목표 문장 확정, 성공 조건 정의, 실행 계획·주차별 로드맵 생성 | [`goal-explorer/DESIGN.md`](./goal-explorer/DESIGN.md) · [`EVALUATION.md`](./goal-explorer/EVALUATION.md) |
| **2. `Helm`** *(가칭 — 설계 시 직관적 명칭 확정)* | 설계 예정 | 선택한 방향을 구체적 **목표 문장 · 성공 조건 · 목표/태스크 구분**으로 명확화 (목표 문장은 사용자가 작성, AI는 피드백) | 방향 재탐색(앞단 책임), 장기 실행 추적·회고(뒷단 책임) | 착수 시 `docs/specs/07-*.md` 단일 LLD로 작성 |
| **3. `Chamber`** *(가칭)* | 장기 구상 | 목표 설정 → 실행 → 회고의 지속적 성장 사이클 기록 | 초기 MVP 범위 밖 | 추후 LLD 작성 |

---

## 2. `goal_explorer` → `Helm` 인계 계약 (Handoff Contract)

- **입력 데이터 경로**: `outputs/goal-explorations/*.md` (공개 샘플: [`examples/goal-exploration-sample.md`](../../examples/goal-exploration-sample.md), 스키마: `src/domain/exploration_card.ts`)
- **Helm이 직접 활용하는 핵심 입력 섹션**:
  1. **`6. Selected Direction`**: 사용자가 확정 선택한 주제와 선택 이유
  2. **`2. Context`**: 동기, 현재 상황, 관련 경험, 시간/환경 제약 조건
  3. **`7. Remaining Questions`**: 앞단에서 미확인으로 남겨둔 제약 조건 및 추가 확인 항목
- **앞단 실사용에서 인계된 공통 설계 원칙 · 교훈**:
  - **4대 원칙 계승 (`P1~P4`)**: Human Agency(사용자가 직접 결정), Adaptive Interaction, Meaningful Interaction(한 턴에 반응 대상 하나), Intellectual Integrity(사실·추론 구분, 정량 점수·성격 단정 배제).
  - **UX 교훈 (응답 지연 최소화)**: `goal_explorer` 실사용에서 턴당 직렬 모델 호출(2~5회)과 `stream: false` 대기로 11~65초 지연이 체감됨 → Helm 설계 시 도구 호출 최소화·스트리밍·응답 지연 예산을 초기부터 고려한다.

---

## 3. 프로덕트 문서 운영 원칙 (이중 관리 금지)

- 본 파일(`docs/product/VISION.md`)은 **제품 전체 비전·모듈 경계·모듈 간 계약**만 유지하는 단일 진입점이다.
- **신규 모듈(Helm 이후)의 상세설계**는 `docs/product/`에 별도 설계서를 중복 생성하지 않고, 6단계 개발 시스템의 공식 **LLD (`docs/specs/NN-*.md`)** 1개만 단일 진실원(SSOT)으로 작성한다.
- 완료된 과거 스파이크·평가·실사용 기록은 [`goal-explorer/archive/`](./goal-explorer/archive)에 보관하며 일상 작업 시 수정하지 않는다.
