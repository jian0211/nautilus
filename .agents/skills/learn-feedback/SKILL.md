---
name: learn-feedback
description: 06단계 학습·환류 및 문서 점검 절차. 세션 종료 회고(/learn), 반복 실수의 규칙/스킬 승격 또는 가지치기, npm run guard:docs 문서 정합성 점검을 수행한다.
---

# Stage 06: 학습 · 환류 (Learn & Feedback)

1. **세션 회고 (`/learn`)**: 작업 중 발생한 실패·사용자 교정을 돌아보고 1회성 실수는 버린다.
2. **반복 패턴 승격**: 2회 이상 반복되는 절차나 실수만 알맞은 계층에 PR로 반영한다.
   - 제품 에이전트 동작 문제 → `src/agents/<모듈>/` (`instruction.ts`, `domain/`, `evals/scenarios.ts`)
   - 저장소 공통 절차 문제 → `.agents/skills/` 또는 `.agents/rules/`
   - 범용 도구/스킬 노하우 → 상위 공용 `dev-tools/` 저장소
3. **규칙 가지치기 & 문서 점검**: 불필요해진 오래된 규칙은 삭제하고, `npm run guard:docs`로 깨진 링크·`archive/` 역참조·`docs/README.md` 누락이 0건인지 확인한다.
