# Code & Directory Structure Rules

적용 범위: 전역 (`src/**`, `guardrails/**`)

## 1. 최상위 경계 (Must)
1. **`src/`는 100% 순수 제품 코드**: 저장소 자동 가드레일·커밋/문서 검사 스크립트는 루트 `guardrails/`에만 둔다.
2. **ADK 스캔 경계 준수**: `adk web src/agents`는 `src/agents/<name>/agent.ts`를 에이전트로 인식한다.
   - 에이전트 모듈은 `src/agents/<agent_name>/` (`snake_case`)에 배치한다.
   - 2개 이상 에이전트가 공유하는 범용 유틸은 `src/shared/`에 두며, 절대 `src/agents/` 하위에 공용 폴더를 만들지 않는다.

## 2. 에이전트 모듈 표준 레이아웃 (`src/agents/<agent_name>/`)
```text
src/agents/<agent_name>/
├── agent.ts                  # LlmAgent 조립 전용 (비즈니스 로직 금지)
├── instruction.ts            # 동적 시스템 지침 (tools/ 직접 import 금지)
├── *.subagent.ts             # 서브에이전트 (파일명으로 역할 명시)
├── instruction.md            # (agy 실행) 고정 지침. 실행할 때 작업 폴더로 옮긴다
├── skills/                   # (선택) 모델이 실행 중에 읽는 스킬
│   └── <skill-name>/SKILL.md # kebab-case, 스크립트 금지
├── domain/                   # 순수 도메인 로직 (ADK·fs·tools·evals 금지, Biome 강제)
│   ├── <concept>.ts
│   └── tests/<concept>.test.ts
├── tools/                    # 모델이 부르는 도구 및 외부 I/O 어댑터
│   ├── index.ts              # 도구 배열 조립(barrel) 전용 (핸들러 구현 금지)
│   ├── <tool_or_adapter>.ts  # 1도구 = 1파일 원칙
│   └── tests/<tool_or_adapter>.test.ts
├── mcp/                      # (agy 실행) tools/를 MCP로 제공하는 서버
├── web/                      # (agy 실행) 로컬 웹 서버, 프로세스 관리, public/ 화면
└── evals/                    # 시나리오·러너·Judge·실행 스크립트
    ├── <module>.ts
    └── tests/<module>.test.ts
```

`skills/`는 제품이 실행 중에 읽는 대화 지침이다. 개발용 매뉴얼인 `.agents/skills/`와 섞지 않는다.

## 3. 파일 분리 및 1:1 테스트 원칙 (Must)
1. **`tools/` — 1도구 = 1파일 + 1테스트**:
   - 모델이 부르는 도구는 독립 진입점이므로 도구 이름과 일치하는 단일 파일(`<tool_name>.ts`)에 작성한다.
   - 같은 레이어의 `tools/tests/<tool_name>.test.ts`를 1:1로 둔다.
   - `tools/index.ts`는 도구 목록을 묶어 export하는 조립 전용 파일로만 유지한다.
2. **`domain/` — 1 도메인 개념 = 1파일 + 1테스트 (상한 300줄 기준)**:
   - 같은 데이터 모델과 상태 규칙을 다루는 순수 함수는 개념 단위 파일(`<concept>.ts`)로 묶고 `domain/tests/<concept>.test.ts`와 1:1로 대응한다.
   - 한 파일이 300줄을 넘고 책임이 2개 이상(예: 스키마/빌드/렌더링)으로 커지면 역할별로 분리한다.
3. **테스트 파일 면제 범위**:
   - 선언·조립 전용 진입점 (`agent.ts`, `*.subagent.ts`, `index.ts`, `web/main.ts`)
   - 빌드 없이 제공하는 화면 조립 (`web/public/app.js`). 순수 함수는 따로 나눠 테스트한다
   - 라이브 LLM API를 직접 호출하는 CLI 실행 스크립트 (`evals/run_eval.ts`, `evals/run_e2e.ts`)

## 4. 아키텍처 Import 경계 (Never — `biome.json` 강제)
1. `domain/`에서 `@google/adk`, `node:fs`, `node:fs/promises`, `../tools/*`, `../mcp/*`, `../web/*`, `../evals/*`, `../agent*`, `../instruction*`, `../*.subagent*` import 금지.
2. `instruction.ts`에서 `./tools/*` 직접 import 금지 (세션 상태는 `domain/`에서만 읽는다).
3. 다른 에이전트 내부(`../other_agent/**`) 직접 import 금지 (공유가 필요하면 `src/shared/`로 승격한다).
