# ADR-0007: 로컬 Headless 웹 v0.1 MVP 5대 설계 결정

- **Status**: `accepted`
- **Domain**: `product`
- **Date**: `2026-12-21`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

`local-headless-web` v0.1 구현 착수 전에 5가지 설계 갈림길(실행 모드 전환, 스킬 선택 UI 용어·동작, 대화 내역 유지 범위, `outputs/` 파일 권한, 비정상 종료 복구 방식)을 명확히 잠글 필요가 있었다.

## Decision Drivers

* 실패를 조용히 숨기지 않는 Fail-Closed 안전성
* 스킬 파일(`SKILL.md`)을 빠르게 다듬어 실사용에 반영할 수 있는 학습 효율
* v0.1 최소 복잡도와 사용자 직관성

## Considered Options

* 실행 모드: `AGY_MODE=mock|agy` 명시 지정 vs `agy` 미설치 시 자동 Mock 폴백
* 스킬 UI: `.agents/skills/<stage>/SKILL.md` 연동 + "단계 · 예시 문장" 표기 vs 코드 하드코딩 / 추상적 "모드" 라벨
* 대화 내역: 현재 세션 1개만 자동 복원 vs 메모리 전용 vs 다중 세션 목록 UI
* `outputs/` 권한: 읽기 전용 미리보기만 vs 웹 "확정 저장" 버튼 및 쓰기 API
* 비정상 종료: 오류 안내 + 수동 재시작 버튼 vs 자동 백오프 재시작

## Decision Outcome

Chosen option: 아래 5가지를 v0.1 기준으로 채택한다.

1. **실행 모드 전환**: `AGY_MODE=mock|agy` 명시 지정 (기본값 `agy`) + 상단 배지(`MOCK`/`AGY`).
2. **스킬 UI**: `.agents/skills/<stage>/SKILL.md` 직접 연동하되, 추상적인 "모드" 용어 대신 **구체적 단계와 예시 문장**으로 표기한다.
3. **대화 내역 유지**: 현재 세션 1개만 `localStorage` 등으로 화면 복원한다 *(다중 세션 목록은 v0.2 검토; 화면 복원과 `agy` 프로세스 내부 맥락은 별개)*.
4. **`outputs/` 권한**: 목록 조회 + 읽기 전용 미리보기만 허용한다. 쓰기는 채팅 승인 후 `agy`가 수행한다.
5. **비정상 종료**: 오류 안내 + 수동 "세션 재시작" 버튼을 제공한다.

## Consequences

* Good, because Fail-Closed 원칙을 지키면서 v0.1 구현 범위를 얇게 유지하고 스킬 설계에 집중할 수 있다.
* Bad, because 자동 재시작이나 다중 세션 전환·웹 직접 저장은 지원하지 않는다. 실사용에서 반복 불편이 확인되면 별도 후속 스펙으로 확장한다.

> **후속 (2026-12-24)**: 2번(단계 버튼과 `.agents/skills/` 연동)과 4번(쓰기 주체)은 ADR-0008로 바뀌었다. 모델의 저장은 로컬 MCP 서버가 하고, 사용자가 화면에서 누르는 `about_me` 확인과 중단된 저장의 복구만 웹 서버가 한다. 기록 보기는 그대로 읽기 전용이다. 1·3·5번은 그대로 따른다.
