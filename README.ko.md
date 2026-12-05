# Nautilus

[日本語 (Japanese)](./README.md) | **한국어**

**Nautilus**는 개인의 성장 탐색을 돕는 AI 에이전트와, 1인 개발자가 AI와 고품질·저비용으로 협업하기 위한 **AI-Native 개발 시스템**을 설계·구현하는 프로젝트입니다.

---

## 배경과 의도 (Why Nautilus)

- **강요하지 않는 AI 탐색 경험**: 막연한 목표에 답을 단정 짓지 않고, 대화와 근거 기반 검색(Google Search Grounding)을 통해 사용자 스스로 발견하고 성장 방향을 선택할 수 있는 경험을 지향합니다.
- **AI 개발의 구조적 문제를 시스템으로 해결**: AI 코딩에서 반복되는 "설계 없는 구현", "테스트 회피·치트", "리뷰 무한 루프", "문서 노후화"를 사람의 주의력이 아닌 자동 가드레일로 방지합니다.
- **결정론적 검증과 LLM의 분리**: 핵심 도메인과 안전 검증을 LLM 런타임에서 분리해, API 비용 0원으로 재현 가능한 자동 테스트와 Fail-Closed CI를 기반으로 삼습니다.

---

## 개발 라이프사이클 (AI-Native 개발 흐름)

사람은 **Gate 1(설계 승인)** 과 **Gate 2(중요 PR 판단 · 머지)** 에 집중하고, 그 외 검증·관리·회고 사이클은 자동화합니다.

```mermaid
flowchart LR
  S1["01 요건 · 설계<br/>독립 레드팀 감사"] -->|Gate 1: 인간 승인| S2["02 태스크 관리<br/>GitHub Issues / Board"]
  S2 --> S3["03 격리 구현<br/>Git Worktree / 실행 증명"]
  S3 --> S4["04 Fail-Closed CI<br/>로컬 훅 + 자동 검증"]
  S4 --> S5["05 교차 AI 리뷰<br/>리스크 분류 / 안전 중단"]
  S5 -->|Gate 2: 인간 머지| S6["06 학습 · 환류<br/>회고 / 정기 점검"]
  S6 -.->|규칙 · 문서 개선| S1
```

---

## 주요 구성

- **성장 탐색 AI 에이전트 (Sonar)**: 맥락 이해·근거 기반 탐색·방향 선택·구조화 카드 출력을 담당하는 에이전트입니다. 상태 머신과 출처 추출 같은 핵심 로직은 에이전트 프레임워크 비의존 순수 TypeScript로 분리해 평가 주도 개발(EDD)로 품질을 검증합니다.
- **1인 AI-Native 개발 시스템**: 설계 게이트·태스크 분해·격리 구현·Fail-Closed CI·교차 AI PR 리뷰·학습 및 정기 점검까지 일관된 가드레일로 통합했습니다.

---

## 기술 스택 및 문서 (SSOT)

구체적인 버전·스크립트·설계 결정 목록은 항상 최신 단일 진실원(SSOT)을 직접 참조하도록 구성했습니다.

- **핵심 기술**: TypeScript · Node.js · Google ADK · Gemini API (Google Search Grounding) · Zod · Biome · GitHub Actions
- **버전 · 명령어 목록**: [`package.json`](./package.json)
- **개발 규칙 · 워크플로**: [`AGENTS.md`](./AGENTS.md)
- **상세설계서 / 아키텍처 결정 기록**: [`docs/specs/`](./docs/specs) · [`docs/adr/`](./docs/adr)

---

## 빠른 시작

```bash
npm ci                     # 의존성 설치
npm run hooks:install      # 로컬 pre-commit 훅 활성화 (최초 1회)
npm test                   # 자동 테스트 실행 (API 키 불필요)
```
