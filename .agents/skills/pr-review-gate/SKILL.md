---
name: pr-review-gate
description: 05단계 PR 리뷰 및 Gate 2 절차. ci-gate 통과 확인, 필요 시 독립 읽기 전용 서브에이전트 리뷰, 인간 최종 확인 및 머지를 수행한다.
---

# Stage 05: PR 리뷰 및 Gate 2

1. **CI 확인**: GitHub Actions의 `ci-gate`(`typecheck`, `lint`, `test`, `doc-guard`)가 전원 통과했는지 확인한다.
2. **독립 리뷰 (중요 변경 시)**: 아키텍처·보안·핵심 도메인 변경은 작성 세션과 분리된 읽기 전용 서브에이전트로 리뷰를 받는다.
3. **인간 최종 승인 (Gate 2)**: 핵심 판단 포인트와 트레이드오프를 요약해 사용자 확인 후 머지한다.
