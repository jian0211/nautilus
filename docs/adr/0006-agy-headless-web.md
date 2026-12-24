# ADR-0006: 별도 API 없이 `agy` Headless + 로컬 웹으로 실험한다

- **Status**: `accepted`
- **Domain**: `product`
- **Date**: `2026-12-21`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

프로젝트의 궁극 목표는 제품 완성 자체보다 **직접 설계·실험하며 개인이 성장하는 것**(스킬 설계력 → 실전 성장 루프 → 필요한 지점만 하네싱)이다. 기존 `src/agents/goal_explorer/`는 ADK + Gemini API 키 기반이며, 복수 에이전트로 확장할수록 보일러플레이트와 직렬 호출 지연 부담이 커졌다. 별도 API 키 과금 없이 클라우드 모델을 쓰면서 로컬 웹 브라우저에서 대화하고 전용 UI를 실험할 방법이 필요하다.

## Decision Drivers

* 별도 Gemini API 키 비용 없이 기존 Antigravity 로그인을 재사용할 수 있을 것
* 프로세스 생명주기·스트리밍·UI를 직접 다루며 실질적인 하네싱 경험을 얻을 수 있을 것
* 기존 `src/agents/goal_explorer/` 자산을 훼손하지 않고 병행 실험할 수 있을 것

## Considered Options

* Option 1: 기존 방식 확장 (ADK + Gemini API + 복수 에이전트)
* Option 2: Antigravity Web + Remote Control만 사용
* Option 3: `agy` Headless(`stream-json`) + 초경량 로컬 웹(`server.mjs` + `index.html`)

## Decision Outcome

Chosen option: **Option 3 (`agy` Headless + 초경량 로컬 웹)**, because 별도 API 키 없이 CLI 로그인을 재사용하면서 스킬 중심 성장 루프와 경량 하네싱 경험을 동시에 얻을 수 있기 때문이다. *(처음에는 별도 저장소 `nautilus-lab`으로 시작했다가, 관리 단순화를 위해 기존 `jian0211/nautilus` 내부로 통합 진행하기로 결정함.)*

## Consequences

* Good, because API 추가 비용 없이 스트리밍 채팅·스킬 전환·전용 로컬 UI를 실험할 수 있다.
* Bad, because ADK의 `afterModelCallback` 같은 SDK 레벨 강제 훅은 없으며, `agy`가 설치·로그인된 로컬 머신에서만 실제 연동 검증이 가능하다. *(원격 환경에서는 Mock 어댑터로 선검증해 완화한다.)*

> **후속 (2026-12-24)**: `agy` 1.6.3에서 여러 턴 대화와 도구 연결을 실제로 확인했다. 기존 `goal_explorer`는 병행하지 않고 ADR-0008에 따라 대체한다.
