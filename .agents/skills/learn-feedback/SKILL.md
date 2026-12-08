---
name: learn-feedback
description: 06단계 REVIEW.md 환류 및 문서 정합성 점검 절차. 최근 PR 히스토리를 REVIEW.md로 수집하고 반복 리뷰 지적을 R-XX 규칙으로 승격하며 npm run guard:docs를 검증한다.
---

# Stage 06: `REVIEW.md` 환류 & 문서 점검 (PR-History Driven)

## 언제 쓰나
- 반복된 PR 리뷰 지적·버그 패턴을 다음 PR 리뷰 컨텍스트(`REVIEW.md`)에 영구 반영할 때.
- 주기적으로 최근 PR 이력을 수집해 위험 경로·규칙을 최신화하고 문서 정합성을 점검할 때.

## 순서
1. **최근 PR 히스토리 수집 (`REVIEW.md` 갱신)**:
   ```bash
   python3 .github/pr-review-lite/review.py review-md --repo jian0211/nautilus --days 30 --out REVIEW.md
   ```
   - 기존 `## 규칙 / Rules`와 `## 검사 / Checks` 섹션은 보존되고, 위험 경로와 최근 PR 이력만 최신화된다.
   - 완료 기준: `REVIEW.md`가 오류 없이 갱신됨.
2. **반복 패턴 규칙 승격 (`R-XX`)**:
   - PR 리뷰에서 반복되거나 놓치면 치명적인 도메인/아키텍처 불변식을 `REVIEW.md`의 `## 규칙 / Rules`에 한 줄 규칙(`- **R-XX** · 경로 · 지킬 것 · 확인 방법`)으로 추가한다.
   - 1회성 실수나 `biome`/`tsc`가 이미 자동 차단하는 항목은 넣지 않는다.
   - 완료 기준: 추가한 규칙마다 근거 파일 또는 실행 가능한 확인 명령이 명시됨.
3. **가지치기 & 문서 정합성 점검**:
   - 더 이상 유효하지 않은 오래된 `R-XX` 규칙은 삭제하고, `npm run guard:docs`로 깨진 링크·`archive/` 역참조·`docs/README.md` 누락이 0건인지 확인한다.
   - 완료 기준: `npm run guard:docs` PASS.

## 하지 말 것
- 리뷰와 무관한 일반 세션 메모나 장문 회고를 `REVIEW.md`에 누적하지 않는다(`REVIEW.md`는 앞 20KB 이내로 간결하게 유지).
- 근거 파일이나 확인 명령이 없는 추상적인 규칙을 추가하지 않는다.
