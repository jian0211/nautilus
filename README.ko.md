# Nautilus

[日本語 (Japanese)](./README.md) | **한국어**

**Nautilus**는 개인의 성장 탐색을 돕는 AI 에이전트 **Sonar**와, 1인 개발자가 AI 에이전트와 고품질·저비용으로 협업하기 위한 **6단계 AI-Native 개발 시스템**을 설계·구현한 프로젝트입니다.

---

## 배경과 의도 (Why Nautilus)

- **강요하지 않는 AI 탐색 경험**: 막연한 목표에 답을 단정 짓지 않고, 대화와 근거 기반 검색(Google Search Grounding)을 통해 사용자 스스로 발견하고 성장 방향을 선택할 수 있는 경험을 목표로 했습니다.
- **AI 개발의 구조적 문제를 시스템으로 해결**: AI 코딩에서 반복되는 "설계 없는 구현", "테스트 스킵·타입 우회", "리뷰 무한 루프", "문서 노후화"를 사람의 주의력이 아닌 자동 가드레일로 방지합니다.
- **결정론적 검증과 LLM의 분리**: 핵심 도메인과 개발 시스템 안전 검증을 LLM 런타임에서 분리해, API 비용 0원으로 재현 가능한 자동 테스트(72건)와 Fail-Closed CI를 구축했습니다.

---

## 시스템 전체 흐름 (6단계 AI-Native 개발 파이프라인)

사람은 **Gate 1(설계 승인)** 과 **Gate 2(중요 PR 검토 · 머지)** 에 집중하고, 태스크 검증·격리 구현·치트 탐지·교차 리뷰·주간 점검은 자동화합니다.

```mermaid
flowchart LR
  S1["01 요건 · 설계<br/>독립 레드팀 감사"] -->|Gate 1: 인간 GO| S2["02 태스크 관리<br/>Task Lint / Projects"]
  S2 --> S3["03 격리 구현<br/>Git Worktree / 실행 증명"]
  S3 --> S4["04 Fail-Closed CI<br/>로컬 훅 + 6개 잡"]
  S4 --> S5["05 교차 AI 리뷰<br/>Gemini + CodeRabbit"]
  S5 -->|Gate 2: 질문 3개 · 인간 머지| S6["06 학습 · 환류<br/>1분 카드 / 주간 점검"]
  S6 -.->|/learn 규칙 개선| S1
```

---

## 주요 구성

### 1. Sonar MVP — 성장 탐색 AI 에이전트
Google ADK와 Gemini API를 기반으로, 개인의 관심사·문제 탐색부터 구조화된 카드 출력까지 일관되게 지원합니다.

- **대화 흐름**: 맥락 이해 → 지식·자기·문제 탐색(출처 URL 추출) → 성장 방향 선택 → `Exploration Card`(Markdown) 생성
- **아키텍처**: 상태 머신·출처 추출·카드 렌더링을 ADK 비의존 순수 TypeScript(`src/domain/`)로 분리
- **평가 주도 개발 (EDD)**: 단위 테스트 기반 시스템 동작 검증과 구조화 AI Judge 기반 8개 시나리오 행동 평가 수행

### 2. 1인 AI-Native 개발 시스템 (6단계 SDLC)
1. **01 요건 · 설계 게이트**: 4대 표준 상세설계(`docs/specs/`)와 MADR 4.0 ADR(`docs/adr/`)을 작성하고 독립 레드팀 감사와 인간 승인 후 구현 착수
2. **02 GitHub 태스크 관리**: 150줄 목표 수직 슬라이스로 분해해 `tasks:lint`와 `--dry-run` 확인을 거쳐 GitHub Issues / Projects 보드에 멱등 등록
3. **03 격리 구현 · 실행 증명**: 이슈별 Git Worktree에서 구현하고 실제 테스트 종료 코드·로그를 담은 실행 증명(`proof:run`)을 PR에 첨부
4. **04 Fail-Closed CI**: 로컬 `pre-commit` 훅과 GitHub Actions 6개 잡 `ci-gate`(타입·린트·테스트·설계·치트 탐지, `skipped` 불합격)로 이중 검증
5. **05 교차 AI PR 리뷰**: 변경 Diff로 리스크 티어를 자동 판정하고 Paid Gemini와 CodeRabbit으로 교차 리뷰(최대 3라운드·Revert 서킷 브레이커·Blind Review 질문 3개)
6. **06 학습 · 환류 · 메타 평가**: 1분 이해 카드·주간 30분 퀴즈·문서 정원사(`doc:garden`)·스킬 트리거 회귀 평가(`meta:eval`)를 매주 자동 실행

---

## 주요 설계 결정 기록 (Architecture Decision Records)

핵심 아키텍처 트레이드오프는 MADR 4.0 표준으로 기록했습니다.

- [ADR-0001: 로컬 훅 · Biome v2 · Fail-Closed CI 채택](./docs/adr/0001-safety-net-biome-and-githooks.md) — 최소 의존성과 로컬·서버 이중 차단
- [ADR-0002: GitHub Issues / Projects 태스크 단일 진실원(SSOT) 채택](./docs/adr/0002-github-issues-as-task-ssot.md) — Git 파일과의 상태 괴리 제거
- [ADR-0003: PR 리뷰 워크플로 분리 및 초기 Shadow Mode 도입](./docs/adr/0003-cross-ai-pr-review-and-shadow-mode.md) — 외부 API 장애로부터 필수 CI 격리 및 점진적 위임
- [ADR-0004: 0원 결정론적 학습 코어 · 주간 Issue 다이제스트 · 동적 트리거 회귀](./docs/adr/0004-learning-feedback-and-doc-gardening.md) — 최소 권한 기반 안정적 주간 점검

---

## 기술 스택

- **언어 / 런타임**: TypeScript 7 (`7.0.2`), Node.js (`v24 LTS`), `zod` (`4.6.7`), `node:test`
- **AI / 에이전트**: Google ADK (`@google/adk 2.5.0`), Gemini API (`gemini-flash-latest`), Google Search Grounding
- **품질 / CI**: Biome (`2.6.10`), GitHub Actions (`ci-gate`, `pr-review`, `weekly-gardening`), GitHub CLI (`gh`), CodeRabbit
- **설계 문서**: 상세설계서(`docs/specs/`) · ADR(`docs/adr/`) · 에이전트 가이드([`AGENTS.md`](./AGENTS.md))

---

## 빠른 시작

```bash
npm ci                     # 의존성 설치
npm run hooks:install      # 로컬 pre-commit 훅 활성화 (최초 1회)
npm test                   # 단위·통합 테스트 실행 (API 키 불필요)
npm run adk:web            # Sonar 에이전트 로컬 UI 실행 (.env 필요)
```

> 개발 시스템 전체 명령어 목록(`verify:design-gate`, `doc:garden`, `meta:eval`, `proof:run` 등)은 [`AGENTS.md`](./AGENTS.md)와 `package.json`을 참조하세요.
