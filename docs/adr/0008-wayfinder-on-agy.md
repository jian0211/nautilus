# ADR-0008: `goal_explorer`를 `agy` 기반 길잡이 `wayfinder`로 대체

- **Status**: `accepted`
- **Domain**: `product`
- **Date**: `2026-12-24`
- **Deciders**: `Tech Lead (Human)`

---

## Context and Problem Statement

방향 찾기만 완성된 `goal_explorer`로는 회고에서 배운 것이 다음 목표로 돌아가는 한 바퀴를 경험할 수 없다. 네 단계의 대화를 담은 스킬과 기록 규칙을 만들었고, 실행은 ADR-0006대로 `agy` 헤드리스와 로컬 웹으로 하기로 했다. 여기서 단계를 누가 고를지, 기록을 누가 쓸지, `agy`의 개발용 기능을 얼마나 열어 둘지 정해야 한다.

## Decision Drivers

* 사용자가 자기 단계를 몰라도 대화를 시작할 수 있어야 한다.
* "진행 중인 목표는 하나" 같은 규칙과 기록 보호를 모델의 판단에 맡기지 않는다.
* 개인 대화를 맡기는 도구이므로 터미널과 파일 접근을 열어 두지 않는다.
* 저장소의 개발용 `.agents/`와 제품 지침이 섞이지 않아야 한다.

## Considered Options

* Option 1: 사용자가 단계 버튼을 고르고, `agy`가 기본 파일 쓰기 도구로 `outputs/`에 저장
* Option 2: ADK와 Gemini API 키로 만든 단일 에이전트
* Option 3: 길잡이가 대화로 단계를 고르고, 모델의 스킬 읽기와 저장을 로컬 MCP 서버로만 제공. `about_me` 확인과 중단 복구는 웹 서버가 저장

## Decision Outcome

Chosen option: **Option 3**, because 사용자는 말만 하면 되고, 저장 규칙은 비용 없이 테스트할 수 있는 코드가 지키며, `agy`의 기본 도구를 꺼도 필요한 일을 모두 할 수 있다. `agy` 1.6.3에서 목표 저장, 태스크 저장, 새 프로세스에서 이어 하기, 진행 중 목표의 거절 안내를 가상 대화로 확인했다. `goal_explorer`와 ADK 의존성은 행동 평가, 실사용 확인, 사용자 승인을 모두 마친 뒤 삭제한다.

## Consequences

* Good, because API 키 비용 없이 한 바퀴를 하나의 대화로 이어 간다.
* Good, because 스킬과 기록 규칙은 `agy`에 묶이지 않아 다른 실행 방식으로 옮길 수 있다.
* Bad, because 사용자가 `agy` 전역 설정에 `mcp(wayfinder/*)` 허용 규칙을 직접 두어야 한다. 앱은 이 설정을 고치지 않고 없으면 안내만 한다.
* Bad, because 검색 도구가 출처 데이터를 돌려주지 않아 링크를 코드로 검증할 수 없다. 화면에서 확인되지 않은 링크임을 알린다.
* Bad, because `agy`의 출력 형식과 모델 이름이 바뀔 수 있다. 한 파일에서만 해석하고, 확인한 버전과 다르면 알린다.

> **후속 (2026-12-24)**: 삭제 조건을 자동 검사 통과와 사용자 승인으로 줄이고 `goal_explorer`와 ADK를 삭제했다. 행동 평가와 실사용 확인은 `wayfinder`를 다듬는 일로 계속한다.
