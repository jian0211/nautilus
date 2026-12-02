---
name: pr-review-gate
description: 05단계 교차 AI PR 리뷰 및 Gate 2 절차. CodeRabbit OSS + Paid Gemini 교차 리뷰, 3라운드 수렴 캡 및 동일 에러 2회 반복 중단, Tier 1 Shadow 관찰 및 서킷 브레이커, Tier 2·3 Gate 2 Blind Review 질문 3개 응답 후 인간 머지를 수행한다.
---

# PR Review Gate Skill (Stage 05)

GitHub Pull Request를 교차 AI 리뷰하고 인간 리뷰(Gate 2) 및 머지로 연결할 때 이 절차를 따른다.

## 실행 절차

### 1단계: 자동 교차 리뷰 확인
1. PR이 열리면 `ci-gate.yml`(필수 빌드·테스트·치트 게이트)과 `pr-review.yml`(티어 분류·3라운드 캡·서킷 브레이커·선택적 Paid Gemini 리뷰)이 실행된다.
2. Public 저장소에서 CodeRabbit 앱이 연결된 경우 `.coderabbit.yaml` 기준으로 CodeRabbit OSS 리뷰도 함께 도착한다.
3. 로컬 사전 점검 시 아래 명령으로 무료 정책 결과를 미리 볼 수 있다:
   ```bash
   npm run review:pr -- --base main
   ```

### 2단계: 신규 Diff 중심 수정 (최대 3라운드 수렴 캡)
1. 리뷰 지적사항 중 타당한 `blocker`/`warning`만 수정하고 커밋·푸시한다.
2. 2라운드 이상 재리뷰는 직전 라운드 커밋 이후의 **신규 증분 Diff**를 우선 검토한다.
3. **강제 중단 조건**:
   - 수정 라운드가 **3회를 초과**(`HALT_MAX_ROUNDS`)하거나
   - **동일한 에러 지문이 2회 반복**(`HALT_REPEATED_ERROR`)되거나
   - 상태 마커 손상(`HALT_CORRUPT_STATE`)이 발생하면
   AI 자동 수정 루프를 즉시 중단하고 인간에게 원인과 대안을 브리핑한다.

### 3단계: 티어별 최종 승인 및 머지
- **Tier 1 (Shadow Mode)**: `autoMergeEligible` 상태와 서킷 브레이커(`CLOSED`/`OPEN`)를 관찰한 뒤 인간이 최종 머지한다.
  - 만약 `origin/main` 최근 커밋에 `Revert "..."`가 발생해 서킷이 `OPEN`이면 자동 머지 후보에서 즉시 제외하며, 원인 해결 후 인간이 `vars.CIRCUIT_RESET_SHA`를 갱신해 복구한다.
- **Tier 2 · 3 (Gate 2 인간 리뷰 필수)**:
  - PR 코멘트 최상단의 **Blind Review 질문 3개**를 인간이 직접 확인·답변하며 핵심 로직·보안 경계를 검증한 뒤 승인·머지한다.
  - 보호 설정 변경이 포함된 `tier-3` PR은 인간이 직접 `allow-config-change` 라벨을 부여한다.
