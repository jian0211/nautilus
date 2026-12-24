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
  S4 --> S5["05 자동 AI PR 리뷰<br/>리스크 분류 / 안전 중단"]
  S5 -->|Gate 2: 인간 머지| S6["06 학습 · 환류<br/>회고 / 정기 점검"]
  S6 -.->|규칙 · 문서 개선| S1
```

---

## 주요 구성

- **목표 탐색 AI 에이전트 (`goal_explorer`)**: 맥락 이해·근거 기반 탐색·방향 선택·구조화 요약 출력을 담당하는 에이전트입니다. 상태 머신과 출처 추출 같은 핵심 로직은 에이전트 프레임워크 비의존 순수 TypeScript로 분리해 평가 주도 개발(EDD)로 품질을 검증합니다.
- **성장 길잡이 (`wayfinder`, 실험 중)**: 원하는 것 찾기, 목표 다듬기, 태스크 나누기, 회고를 한 바퀴로 이어 주는 로컬 웹 에이전트입니다. API 키 없이 Antigravity CLI(`agy`)로 대화하고, 기록 규칙은 순수 TypeScript와 로컬 MCP 서버가 지킵니다. `goal_explorer`를 대체할 예정입니다. [실행 방법](#wayfinder-실행)
- **1인 AI-Native 개발 시스템**: 설계 게이트·태스크 분해·격리 구현·Fail-Closed CI·자동 AI PR 리뷰·학습 및 정기 점검까지 일관된 가드레일로 통합했습니다.

---

## wayfinder 실행

1. [Antigravity CLI](https://antigravity.google/docs/cli/headless)를 설치하고 `agy`를 한 번 실행해 로그인합니다.
2. `~/.gemini/antigravity-cli/settings.json`에 기록 도구를 허용합니다. 이미 파일이 있으면 `allow` 목록에 한 줄만 더합니다. 터미널이나 파일 접근은 허용하지 않습니다.
   ```json
   { "permissions": { "allow": ["mcp(wayfinder/*)"] } }
   ```
3. `npm ci` 후 `npm run wayfinder`를 실행하고 `http://127.0.0.1:47613`을 엽니다. `agy` 없이 화면만 보려면 `npm run wayfinder:mock`을 씁니다.

**알아 둘 점**
- 대화와 기록 요약은 `agy`를 거쳐 Google로 전송되고, Antigravity 요금제의 사용량을 씁니다.
- 기록은 `outputs/voyages/`에 저장되며 커밋되지 않습니다. 화면의 대화는 브라우저(localStorage)에 남고 "새 대화"를 누르면 지워집니다. 확인한 `about_me` 문장은 다음 답을 받을 때까지 `~/.nautilus/wayfinder/session.json`에도 남습니다. `agy`는 대화를 `~/.gemini/antigravity-cli/`에 따로 보관하고, 이 앱은 그것을 지우지 않습니다.
- `agy`에 전역으로 등록한 다른 MCP 서버의 도구도 길잡이에게 보입니다. 전역으로 허용해 둔 도구는 실행될 수 있습니다.
- 모델은 `WAYFINDER_MODEL`, 포트는 `WAYFINDER_PORT`로 바꿀 수 있습니다.

---

## 기술 스택 및 문서 (SSOT)

구체적인 버전·스크립트·설계 결정 목록은 항상 최신 단일 진실원(SSOT)을 직접 참조하도록 구성했습니다.

- **핵심 기술**: TypeScript · Node.js · Google ADK · Gemini API (Google Search Grounding) · Zod · Biome · GitHub Actions
- **버전 · 명령어 목록**: [`package.json`](./package.json)
- **개발 규칙 · 워크플로**: [`AGENTS.md`](./AGENTS.md)
- **설계 · 의사결정 문서**: [`docs/README.md`](./docs/README.md)
- **실행 결과 샘플**: [`examples/`](./examples)
