---
name: design-gate
description: 01단계 요건·설계 게이트 절차. 모호성 및 Non-Goals 잠금, 4대 표준 LLD 및 MADR 4.0 ADR 작성, Gate 1 독립 AI 레드팀 선감사, 인간 최종 승인(GO) 요청까지 순차 수행한다.
---

# Stage 01: 요건 · 설계 게이트 (Design Gate)

신규 Phase 또는 신규 제품 모듈 착수 전, 아래 절차를 순서대로 수행한다.

1. **요건 · Non-Goals 잠금**: 범위 밖(Non-Goals)과 핵심 제약을 먼저 합의한다.
2. **LLD 작성 (`docs/specs/NN-<name>.md`)**: `docs/specs/_template.md`를 복사해 4대 필수 표준(`파일 경로 및 역할`, `입출력 스키마`, `예외 · 실패`, `검증 방법`)을 빠짐없이 작성한다. 상태는 `Draft`로 시작한다.
3. **ADR 작성 (`docs/adr/NNNN-<name>.md`)**: 중요한 아키텍처·트레이드오프 결정이 있으면 `docs/adr/_template.md`로 MADR 4.0 결정을 남긴다.
4. **독립 레드팀 감사 (Gate 1)**: 작성 세션과 분리된 읽기 전용 서브에이전트(`.agents/agents/red-team-auditor.md`)로 감사해 `blocker: 0`을 확인한 뒤 상태를 `Audited`로 올린다.
5. **인간 최종 승인 (GO)**: 사용자 승인 후 상태를 `Approved`로 바꾸고 `docs/README.md` 인덱스에 등록한 뒤 `npm run guard:docs`를 통과시킨다.
