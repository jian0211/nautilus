# ADR-0003: 교차 AI PR 리뷰 워크플로 분리, 봇 검증 상태 마커 및 초기 Shadow Mode 도입

- **Status**: `accepted`
- **Date**: `2026-12-02`
- **Deciders**: `Tech Lead (Human)`

> **후속 변경 참고**: 최초 검토한 CodeRabbit OSS는 Star 10개 미만 저장소 자동 리뷰 미지원 정책으로 이후 [`LLD-05`](../specs/05-cross-ai-pr-review.md)에서 제외되었으며, Paid Gemini 단독 도메인 리뷰 + 결정론적 정책 게이트 구조로 운영한다. (원본 결정 기록 보존을 위해 아래 본문은 수정하지 않음)

---

## Context and Problem Statement

05단계(교차 AI PR 리뷰)에서는 CodeRabbit OSS와 Paid Gemini 도메인 리뷰를 교차 적용하면서 3라운드 수렴 캡, 동일 에러 2회 중단, `git revert` 서킷 브레이커, Gate 2 Blind Review 질문 3개를 구현해야 한다.
이때 ① PR 리뷰 잡을 `ci-gate.yml`에 합칠지 분리할지, ② 라운드 상태를 어디에 저장할지, ③ Tier 1 자동 머지를 처음부터 켤지 Shadow Mode로 시작할지 결정해야 한다.

## Decision Drivers

* 외부 LLM API 장애·레이트리밋이 필수 Fail-Closed 빌드 게이트(`ci-gate`)를 마비시키지 않는 격리성
* 리포지토리 오염 없이 PR별 라운드·에러 지문 상태를 유지하면서 Public 저장소 타인의 코멘트 스푸핑을 차단하는 보안성
* 초기 자동 머지 오작동 리스크를 줄이는 점진적 위임(Shadow Mode 관찰 후 전환) 원칙
* 월 \$10 크레딧 내 저비용 운영과 향후 범용 템플릿 이식성(`@google/adk` 비의존)

## Considered Options

* Option 1: **`pr-review.yml` 분리 + 신뢰 봇 작성자 검증 Base64URL PR 코멘트 상태 + 초기 Tier 1 Shadow Mode**
* Option 2: `ci-gate.yml` 내부에 Paid Gemini 리뷰 통합 + 외부 DB/Git 브랜치 상태 저장 + 즉시 네이티브 Auto-Merge 활성화

## Decision Outcome

Chosen option: **Option 1 (`pr-review.yml` 분리 + 봇 검증 PR 코멘트 상태 + 초기 Shadow Mode)**, because:
1. `pr-review.yml`을 `ci-gate.yml`과 분리하면 Gemini API 일시 장애나 키 미설정 상태에서도 필수 결정론적 CI 게이트가 100% 안정적으로 동작한다.
2. 별도 인프라 없이 PR의 단일 봇 코멘트(`github-actions[bot]` 작성자 검증 + Base64URL `review-state` 마커)에 라운드와 에러 지문을 저장하면 리포지토리를 오염시키지 않고 3라운드 캡과 스푸핑 방어를 동시에 달성한다.
3. Tier 1을 초기 Shadow Mode(관찰 코멘트 전용)로 운영하면서 `origin/main` `git revert` 서킷 브레이커를 함께 검증한 뒤 신뢰가 쌓였을 때만 자동 머지를 위임하는 편이 안전하다.

## Consequences

* Good, because API 키 없이도 0원으로 리스크 티어·3라운드 캡·서킷 브레이커·기본 Gate 2 질문이 작동하고, 시크릿 등록만으로 Paid Gemini 리뷰가 즉시 켜진다.
* Good, because `pr-review.yml`이 `pull_request` 내부 브랜치 + `concurrency` 직렬화로 동작해 Fork PR 시크릿 유출과 상태 레이스를 방지한다.
* Bad, because 초기에는 Tier 1 PR도 인간이 머지 버튼을 직접 눌러야 한다(완화: Shadow Mode 관찰 기간 종료 후 설정 전환만으로 네이티브 Auto-Merge로 이행 가능하다).
