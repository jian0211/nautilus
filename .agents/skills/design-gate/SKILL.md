---
name: design-gate
description: 01단계 요건·설계 게이트 절차. 모호성 및 Non-Goals 잠금(/grill-me), 4대 표준 LLD 및 MADR 4.0 ADR 작성, Gate 1 AI 레드팀 선감사, 인간 최종 승인(GO) 요청까지 순차 수행한다.
---

# Design Gate Skill (Stage 01)

새로운 Phase 또는 단일 모듈의 상세설계(LLD)를 시작할 때 이 절차를 따른다.
세부 불변 규칙과 면제 범위는 `.agents/rules/design_gate_rules.md`를 단일 소스(SSOT)로 참조한다.

## 실행 절차

### 1단계: 범위 및 모호성 잠금
1. 대상 작업이 Gate 1 면제 범위인지, 단일 Phase/모듈 설계 대상인지 확인한다.
2. 불명확한 트레이드오프, 저장소/경로 범위, Non-Goals가 있으면 초안 작성 전에 사용자에게 핵심 질문으로 합의한다. (복잡한 결정은 `/grill-me` 활용 권장)

### 2단계: 표준 문서 초안 작성 (`Draft`)
1. `docs/specs/_template.md`를 복사해 `docs/specs/NN-<모듈명>.md`를 작성한다. (상태: `Draft`)
2. 중요한 아키텍처·트레이드오프 결정이 동반되면 `docs/adr/_template.md`를 복사해 `docs/adr/NNNN-<결정명>.md`를 작성한다. (상태: `proposed`)
3. `npm run verify:design-gate`로 정적 규약 위반이 없는지 사전 확인한다.

### 3단계: Gate 1 AI 레드팀 선감사
1. **기본 원칙**: 작성 컨텍스트와 분리된 **읽기 전용 서브에이전트**에게 `.agents/agents/red-team-auditor.md` 지침을 전달해 감사를 요청한다.
   - *(불가피하게 서브에이전트 분리가 불가능한 단일 세션 fallback 시에만 `[Self-Audit Warning]` 표기를 남기고 체크리스트 전 항목을 점검한다.)*
2. `verdict`가 `NEEDS_REVISION`이면 인간 GO를 요청하지 않고 즉시 보완 후 재감사한다. (최대 3라운드 수렴 캡)
3. `verdict`가 `PASS`이면 문서 상태를 `Audited`로 갱신한다.

### 4단계: 요약 브리핑 및 인간 최종 승인 (`GO`)
1. 사용자에게 ① 핵심 설계 요약 ② 레드팀 감사 결과(`blocker` 0건 및 남은 `warning`/`note`) ③ 주요 트레이드오프를 간결히 브리핑한다.
2. 사용자의 명시적 `GO`를 받으면 LLD 상태를 `Approved`로 변경한 뒤 구현으로 진행한다.
3. 사용자가 수정을 요청하면 상태를 `Draft`로 되돌리고 2단계부터 반복한다.
