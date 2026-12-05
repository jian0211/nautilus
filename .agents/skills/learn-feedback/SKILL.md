---
name: learn-feedback
description: 06단계 학습·환류 및 개발 시스템 메타 평가 절차. 1분 이해 카드(learn:card), 주간 30분 퀴즈(learn:quiz), 세션 종료 /learn 회고 환류, 주간 doc-gardening 문서 동기화(doc:garden), 규칙 가지치기 및 개발 시스템 메타 평가(meta:eval)를 수행한다.
---
# Stage 06: 학습 · 환류 및 개발 시스템 메타 평가 (`learn-feedback`)

작업 중 쌓인 인지 부채와 문서·규칙 괴리를 정기적으로 해소하고, 시스템 자체의 건강도를 검증하는 06단계 실행 매뉴얼이다.

## 1. 언제 이 스킬을 사용하는가
- **PR 머지 직후 / 세션 종료 (`/learn`)**: 오늘 작업에서 배운 패턴·실수·오탐을 정리해 규칙 추가 또는 불필요 규칙 가지치기 후보를 뽑을 때
- **Tier 1 변경 빠르게 복습할 때**: `npm run learn:card`로 1분 이해 카드(80% ASD-STE100 간결 문체)를 생성해 핵심만 확인할 때
- **주간 30분 퀴즈·문서 정원사 점검**: `npm run learn:quiz`, `npm run doc:garden`, `npm run meta:eval` 결과를 확인하고 주간 다이제스트 이슈를 검토할 때

## 2. 핵심 명령어
```bash
# 1) PR 변경 1분 이해 카드 생성 (비용 0원 기본, --with-gemini 선택)
npm run learn:card -- --base HEAD~1

# 2) 최근 7일 변경 기반 주간 30분 퀴즈 생성
npm run learn:quiz -- --days 7

# 3) 주간 문서 정원사 & 규칙 가지치기 점검
npm run doc:garden

# 4) 개발 시스템 메타 평가 (스킬 정적 검사 + 트리거 회귀 + Revert율)
npm run meta:eval

# 5) 주간 다이제스트 이슈 미리보기 (기본 --dry-run)
npm run learn:digest -- --dry-run
```

## 3. 세션 종료 `/learn` 환류 절차
1. **세션 회고 수집**: 이번 세션에서 ① 반복된 시행착오, ② 불필요하게 마찰을 유발한 규칙(오탐), ③ 코드와 어긋난 문서를 3줄 이내로 분류한다.
2. **문서·메타 정적 점검**: `npm run doc:garden`과 `npm run meta:eval`을 실행해 깨진 링크, 유령 스크립트, 규칙 토큰 예산(`>= 70%`), 방치된 미승인 설계서(`>= 14일`)를 확인한다.
3. **인간 승인 후 반영 (절대 자동 직접 커밋 금지)**:
   - 규칙 추가·가지치기·문서 동기화 후보를 사용자에게 요약 제안한다.
   - 사용자가 승인한 항목만 격리 Worktree(`npm run worktree:create`)에서 수정하고 PR을 통해 반영한다.
4. **개인 학습 기록 격리**: `--out`으로 저장하는 카드·퀴즈 파일은 반드시 `/tmp/...` 등 저장소 외부 경로를 사용하며 `outputs/**` 또는 저장소 내부에 커밋하지 않는다.
