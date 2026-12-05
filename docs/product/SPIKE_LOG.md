# Nautilus / Sonar — Technical Spike Log

본 문서는 `docs/ROADMAP.md`의 3단계 Technical Spike 검증 결과, 환경 확인 내역, 발견한 제한사항을 작업 단위별로 기록한다.

---

## [TS-1] 환경 및 보안·비용 점검

- **수행일**: 2026-11-25
- **범위**: 런타임/패키지 설치, `npx adk` 실행 대상 보안 검증, API 키 환경변수 확인, Google AI Pro/Gemini API 과금 및 데이터·로그 정책 점검 (TS-2 에이전트 코드 작성 및 ADK Web 실행은 범위 외)
- **상태**: 완료

### 1. 런타임 및 공식 요구 사양 점검

| 항목 | 현재 환경 | 공식 문서 기준 | 판정 및 비고 |
|---|---|---|---|
| **Node.js** | `v24.22.3` *(초기 `v22.23.5`에서 nvm으로 업그레이드)* | `adk.dev/get-started/typescript/`: `24.13.0+`<br>`github.com/google/adk-js` README: `20.19+` | **충족.** `nvm install 24`로 `v24.22.3` 설치 및 기본 버전(`/opt/nvm/current`) 전환 완료. 두 공식 문서 기준을 모두 충족하며 `adk` CLI(`2.5.0`) 정상 동작 확인. |
| **npm** | `11.19.1` *(Node 24 번들)* | `adk.dev/get-started/typescript/`: `11.8.0+` | **충족.** |

### 2. 프로젝트 초기화 및 패키지 설치 결과

- `package.json`: ESM(`"type": "module"`, `"private": true`)으로 초기화
- `tsconfig.json`: `target: ES2022`, `module: NodeNext`, `moduleResolution: NodeNext`, `strict: true`, `rootDir: src`, `outDir: dist`로 초기화
- 설치된 주요 패키지:
  - `dependencies`: `@google/adk@^2.5.0`, `zod@^4.6.7`
  - `devDependencies`: `@google/adk-devtools@^2.5.0`, `typescript@^7.0.2`

### 3. API 키 환경변수 이름 검증

- `node_modules/@google/adk/dist/esm/models/google_llm.js` (333행) 직접 확인 결과, `@google/adk@2.5.0`은 다음 우선순위로 환경변수를 읽는다:
  1. `GOOGLE_GENAI_API_KEY` (`github.com/google/adk-js` README 기준)
  2. `GOOGLE_API_KEY`
  3. `GEMINI_API_KEY` (`adk.dev/get-started/typescript/` Quickstart 기준)
- 세 변수명 모두 공식 SDK에서 인식되며, `.env.example`에는 공식 Quickstart 기준 `GEMINI_API_KEY=`를 기본으로 기재하고 `GOOGLE_GENAI_API_KEY`를 주석으로 병기했다.

### 4. `npx adk` 실행 대상 보안 검증

- **위험 배경**: `github.com/google/adk-js` 공식 README에서 `@google/adk-devtools`가 설치되지 않은 상태로 `npx adk`를 실행하면 npm 공용 레지스트리의 **무관한 외부 `adk` 패키지**가 자동 다운로드·실행될 수 있다고 명시적으로 경고함.
- **로컬 검증 결과**:
  - `node_modules/.bin/adk` → `../@google/adk-devtools/dist/esm/cli_entrypoint.js` 심볼릭 링크 확인
  - `npx --no-install adk --version` → `2.5.0` 출력 확인
  - `npx --no-install adk --help` → 공식 ADK CLI 서브커맨드(`web`, `api_server`, `create`, `run`, `eval`, `deploy`, `integration`) 확인
- **운영 규칙**: 외부 패키지 오실행 방지를 위해 향후 모든 CLI 실행은 `npx --no-install adk ...`, `npx @google/adk-devtools ...`, 또는 `package.json` `scripts`를 통해서만 수행한다.

### 5. 발견한 제한사항 및 주의사항

1. **npm 12 `allowScripts` 차단 경고**: 설치 중 `esbuild@0.28.2`, `protobufjs@7.6.6`, `ssh2@1.17.0`, `cpu-features@0.0.10`, `@google/genai` 등 6개 패키지의 install script가 npm 12 보안 정책으로 차단됨. TS-2에서 `adk run` / `adk web` 실행 시 TypeScript 트랜스파일/번들링 과정에서 `esbuild` 오류가 발생하면 `npm install-scripts approve esbuild` 실행 여부를 점검해야 함.
2. **Node 버전 해소**: 초기 환경 `v22.23.5`에서 `nvm`으로 `v24.22.3` 설치 및 기본 버전 전환 완료 (`adk.dev` 권장 `24.13.0+` 충족).
3. **보안 취약점 경고**: `npm audit` 기준 `6 moderate severity vulnerabilities` 보고됨 (초기 Spike 단계에서는 인지·기록 후 MVP 의존성 정리 시점 재검토).
4. **참고(TS-5 선행 확인)**: `@google/adk-devtools@2.5.0` CLI 도움말에 `adk eval <agent_module_file_path> [eval_set_file_path...]` 서브커맨드가 존재함을 확인 (실제 동작은 TS-5에서 검증).

### 6. 비용·과금 및 Google AI Pro 개발자 크레딧 분리 조건

- **구독과 API 과금의 분리**:
  - **Google AI Pro** 구독은 소비자용 서비스(Gemini 앱, Antigravity 등) 이용을 포함하며, **Gemini API 호출 비용을 자동으로 무료화하지 않는다.**
  - Gemini API 유료 사용은 **Google Cloud Billing** 계정을 통해 토큰 단위로 별도 과금된다.
- **Google Developer Program 크레딧 혜택 (`developers.google.com/profile/help/benefits`)**:
  - 활성 **Google AI Pro** 구독자는 Google Developer Program을 통해 **월 \$10 USD**의 GenAI / Google Cloud 크레딧을 받을 수 있다.
  - **적용 조건**:
    1. 가족 공유 멤버가 아닌 **주 구독자(primary subscriber)** 계정이어야 함.
    2. 구독과 동일한 Google 계정으로 Google AI Studio에 로그인해 Developer Profile 및 Cloud Billing 계정을 연결하고 크레딧을 청구(Redeem)해야 함. (자동 적용 옵션 활성화 가능)
    3. 신규 Prepay Cloud Billing 계정 설정 시 최소 **\$5 선불 예치**가 필요할 수 있음.
    4. 각 월간 크레딧은 발급일로부터 **12개월 유효**하며, 연결된 유료 Gemini API 키 사용 시 등록 카드 결제보다 크레딧이 우선 차감됨.

### 7. Gemini API 무료/유료 데이터 이용·저장·로그 정책

| 구분 | 무료 티어 (Unpaid Services) | 유료 티어 (Paid Services, Cloud Billing 연결) |
|---|---|---|
| **모델 학습·제품 개선 이용** | **사용됨** (Google 제품·서비스 및 ML 기술 개선에 프롬프트/응답 활용; EEA/스위스/영국 예외) | **사용 안 함** (단, 초대 전용 `Contributor Tier` 활성화 시 Unpaid 약관 적용되므로 **활성화 금지**) |
| **사람 검토자 열람** | **가능** (계정·API 키 분리 후 검토 및 주석 처리 가능, 최대 3년 보관 사례) | 남용 모니터링(Abuse Monitoring) 및 법적 의무 목적의 제한적 로그만 처리 |
| **API 요청 로그 저장** | AI Studio Logs 저장 기능 미제공 (단, 위 Unpaid 약관 적용) | **주의**: **2026-10-26 이후 신규 생성 유료 프로젝트는 `Generate Content API` 요청을 기본 저장(`store=true`)**하며 AI Studio Logs 뷰어에 **기본 55일**(7/14/28/55일 설정 가능, Dataset 저장 시 무기한) 보관됨. 학습에는 미사용이나, 민감 데이터 보호를 위해 **AI Studio Logs 설정에서 프로젝트 로깅 비활성화** 또는 **요청별 `store=false` 설정** 필요. |
| **Grounding with Google Search** | 무료·유료 공통 예외: Grounding 응답 생성·디버깅·테스트를 위해 프롬프트/출력이 **30일간 보관**될 수 있으며, Grounding 결과 저장·링크 표시에 별도 약관 제약 존재. | 동일 (검색 쿼리/프롬프트에 불필요한 민감 개인정보가 포함되지 않도록 분리 필요) |

### 8. TS-1 보안 운영 결론 및 사용자 확인 현황

- **사용자 확인 완료 (2026-11-25)**:
  - [x] Google AI Pro 주 구독자 계정 기반 Google AI Studio Cloud Billing 연결 및 월 \$10 개발자 크레딧 적용 확인 완료
  - [x] 유료 티어 프로젝트의 AI Studio Logs(Generate Content API 로깅) 비활성화 및 `Contributor Tier` 미활성화 상태 확인 완료
- **계속 유지할 보안 원칙**:
  - API 키(`.env`)는 절대 Git 저장소(비공개 저장소 포함)에 커밋하지 않는다.
  - Google Search Grounding 사용 시 30일 보관 예외가 적용되므로, 검색 쿼리에는 불필요한 민감 개인정보가 포함되지 않도록 분리 설계한다.
  - TS-2~TS-5 기술 검증 단계에서는 여전히 축약·가상 테스트 입력을 기본으로 사용한다.

---

## [TS-2] 최소 Gemini 에이전트 실행 및 ADK Web 기동 검증

- **수행일**: 2026-11-25
- **범위**: 단일 최소 `LlmAgent` 작성, TypeScript 타입체크, `adk run` 호출 검증, `adk web` 서버 기동 확인 (Google Search Grounding 및 다중 턴 워크플로 제외)
- **상태**: **완료 (PASS)** — AI Studio Prepay 지갑 활성화(800 JPY 선불 충전) 후 ADK Web(`/run`)에서 실제 Gemini 응답 수신 검증 완료

### 1. 구현 및 스크립트 구성

- 최소 스파이크 에이전트: `src/agents/sonar_spike/agent.ts`
  - `LlmAgent` 1개(`name: 'sonar_spike'`, `model: process.env.GEMINI_MODEL ?? 'gemini-flash-latest'`), 도구 미연결
- `package.json` 안전 실행 스크립트 추가 (`npx adk` 외부 패키지 오실행 원천 차단):
  - `npm run typecheck` → `tsc --noEmit`
  - `npm run adk:run` → `adk run src/agents/sonar_spike/agent.ts`
  - `npm run adk:web` → `adk web src/agents`

### 2. 검증 결과

| 검증 항목 | 결과 | 세부 확인 내용 |
|---|---|---|
| **TypeScript 타입체크 (`npm run typecheck`)** | **PASS** | `tsc --noEmit` 오류 없음 |
| **TS 컴파일/번들링 (`esbuild`)** | **PASS** | TS-1에서 경고됐던 npm `allowScripts` 차단에도 불구하고 `adk run` / `adk web`의 기본 `--compile --bundle`이 정상 동작함 |
| **`.env` 자동 로드 & `AQ.` 키 인증** | **PASS** | `adk-devtools`가 프로젝트 루트 `.env`를 자동 탐색(`walkToRootUntilFound`)하여 `GEMINI_API` 백엔드(`gemini-flash-latest`)로 요청 전송 확인 |
| **ADK Web 서버 기동 (`npm run adk:web`)** | **PASS** | `http://localhost:8000` 기동 완료. `GET /list-apps` → `["sonar_spike"]`, `HEAD /dev-ui/` → `HTTP 200 OK` 확인 |
| **실제 Gemini LLM 응답 수신** | **PASS** | 초기 Prepay 잔액 \$0 상태에서 HTTP 402 확인 → 사용자 Prepay 활성화(800 JPY) 후 ADK Web `POST /run`으로 TC-001 가상 입력 전송 시 정상 응답 수신 (`finishReason: STOP`, `serviceTier: standard`, `promptTokens: 161`, `thoughtsTokens: 384`, `outputTokens: 49`, `totalTokens: 594`) |

### 3. 발견한 제한사항 및 설계 메모

1. **Gemini API Prepay 지갑 활성화 조건 (해결 완료)**:
   - Google AI Pro 구독의 월 \$10 Developer Program 크레딧이 Cloud Billing에 연결되어 있더라도, **AI Studio Prepay 지갑 잔액이 \$0이면 크레딧이 적용되지 않고 HTTP 402(`Your prepayment credits are depleted`)가 반환됨**.
   - 최소 선불 충전(800 JPY)으로 Prepay 지갑을 활성화하자 즉시 정상 응답(`serviceTier: standard`) 확인. 활성화 이후에는 월 \$10 Developer Program 크레딧이 선불 잔액보다 먼저 소진됨.
2. **모델 폴백 및 개인정보 보호 원칙**:
   - **429(속도 제한) / 503(과부하)**: 동일 유료 프로젝트 키 내에서 하위/저비용 모델(`gemini-2.5-flash-lite` 등)로 자동 폴백 가능 (유료 데이터 보호 약관 유지).
   - **402(선불 잔액 소진)**: 무료 티어(Unpaid)는 프롬프트가 모델 개선·사람 검토 대상이 되므로 **자동 무료 티어 전환 금지**. 402 시 재시도하지 않고 즉시 중단·안내하며, 무료 티어 키 전환은 비민감 테스트 용도로 사용자 명시적 동의 시에만 허용.
3. **Thinking 토큰 관찰**:
   - `gemini-flash-latest`는 기본 설정에서 thinking 토큰(`thoughtsTokenCount: 384`)을 사용하며 응답에 `thoughtSignature`가 포함됨. 향후 비용·지연 최적화가 필요할 경우 `thinkingConfig` 조절 검토 가능.
4. **`adk run` 비대화형 파이프(EOF) 종료 이슈**:
   - `adk run`에 파이프로 입력을 주입해 stdin이 닫히면 에러 처리 직후 `ERR_USE_AFTER_CLOSE: readline was closed` 예외가 발생함.
   - 따라서 TS-5 자동 테스트·평가는 `adk run` 파이프 방식 대신 ADK `Runner` 직접 호출, `adk api_server`/`adk web` HTTP 호출, 또는 `adk eval`을 사용해야 함.

---

## [TS-3] Google Search Grounding 및 출처 추출·추적 검증

- **수행일**: 2026-11-25
- **범위**: `GOOGLE_SEARCH` 내장 도구 연동, `groundingMetadata` 코드 추출(`S3`), 근거 부족(`EC-004`) 처리(`B4`), `GOOGLE_SEARCH` + 커스텀 `FunctionTool` 혼합 제약 및 `AgentTool` 우회 패턴 검증 (다중 턴 워크플로·상태 전환 설계는 TS-4 범위)
- **상태**: **완료 (PASS)**

### 1. 구현 파일

- [`src/utils/grounding.ts`](src/utils/grounding.ts): `extractGroundingSources()` (출처 없을 때 URL 조작 없이 `status: 'unverified'` 반환), `deduplicateGroundingSources()` (URI 중복 제거)
- [`src/agents/sonar_search_spike/agent.ts`](src/agents/sonar_search_spike/agent.ts): `GOOGLE_SEARCH` + `afterModelCallback`으로 세션 상태(`ts3_grounding_records`)에 출처 자동 누적하는 스파이크 에이전트 (`adk web` `/list-apps`에 `sonar_search_spike` 노출 확인)
- [`src/spikes/ts3_verify_grounding.ts`](src/spikes/ts3_verify_grounding.ts): `InMemoryRunner` 기반 TS-3 검증 스크립트 (`npm run spike:ts3`)

### 2. 검증 결과

| 검증 케이스 | 결과 | 핵심 확인 내용 |
|---|---|---|
| **Case 1: 정상 외부 지식 검색 (`TC-001` 유형)** | **PASS** | `webSearchQueries`(2건), `groundingChunks[].web`(3건: `github.com`, `googleblog.com` 등), `groundingSupports`(문장 구간 ↔ `sourceIndices` 매핑 7건), `searchEntryPoint` 모두 정상 추출. `event.groundingMetadata`와 `afterModelCallback`의 `response.groundingMetadata` 모두 동일하게 수신됨. |
| **Case 2: 근거 부족 / 가상의 개념 (`EC-004` 유형)** | **PASS** | 존재하지 않는 프레임워크 질의 시 에이전트가 공식 정보 미확인을 명시하고 URL을 조작하지 않음. `extractGroundingSources()`가 `hasGrounding: false`, `status: 'unverified'`, `sources: []`를 세션 상태에 기록함. |
| **Case 3A: `GOOGLE_SEARCH` + `FunctionTool` 직접 혼합** | **제한 확인 (HTTP 400)** | 동일 `LlmAgent`에 직접 혼합 시 예외(throw) 대신 ADK `Event.errorCode: "400"` 반환: `"Please enable tool_config.include_server_side_tool_invocations to use Built-in tools with Function calling."` |
| **Case 3B: `AgentTool(searchSubAgent)` + `FunctionTool` 조합** | **PASS (권장 아키텍처 확인)** | `GOOGLE_SEARCH` 전용 서브 에이전트를 `AgentTool`로 감싸면 부모 에이전트에서 커스텀 `FunctionTool`과 문제없이 병행 실행됨. 특히 서브 에이전트의 `afterModelCallback`이 기록한 `ts3_grounding_records` `stateDelta`가 **부모 세션 상태로 자동 전파**됨 (`adk.dev`, `github.com` 등 6개 출처 + 11개 `supports` 보존 확인). |

### 3. 발견한 제한사항 및 MVP 설계 반영 사항

1. **출처 URL 형식 및 중복 처리**:
   - `groundingChunks[].web.uri`는 최종 목적지 URL이 아니라 Google의 **Grounding Redirect URL**(`https://vertexaisearch.cloud.google.com/grounding-api-redirect/...`)이며, `title`에는 주로 도메인(`adk.dev`, `github.com` 등)이 담김.
   - 동일 URI가 `groundingChunks` 배열에 중복 등장할 수 있음(Case 1에서 index 0·1 동일) → Exploration Card `References` 출력 시 `deduplicateGroundingSources()`로 중복 제거하되, Gemini API Grounding 약관상 redirect URI 원형은 변형하지 않고 보존한다.
2. **ADK 에러 이벤트 체크 필수**:
   - Gemini API 400/402 등의 모델 오류는 `runner.runAsync()`에서 JS 예외로 throw되지 않고 `Event.errorCode` / `Event.errorMessage` 필드로 전달됨. 모든 러너 호출부에서 `event.errorCode` 검사가 필수.
3. **S3 출처 추적 아키텍처 확정 방향 (LLM URL 환각 원천 차단)**:
   - Sonar MVP에서 외부 검색은 전용 `web_researcher` 서브 에이전트(`GOOGLE_SEARCH` 단독) + `AgentTool` 패턴으로 분리하고, `afterModelCallback`이 코드 레벨에서 실제 `groundingMetadata`를 세션 상태에 자동 기록한다.
   - 이를 통해 LLM이 URL을 직접 타이핑하다 발생하는 출처 조작(`B4` 치명적 위반)을 구조적으로 방지하고, 카드 `References`와의 100% 추적 가능성(`S3`)을 확보할 수 있다.
4. **개인정보 검색 분리 유지**:
   - TS-1 확인 사항(Grounding 30일 보관 예외)에 따라, `web_researcher` 호출 인자에는 사용자의 민감한 개인 경험이 아니라 중립적인 주제·개념 키워드만 전달하도록 설계한다.

---

## [TS-4] 다중 턴 상태 관리 · 탐색 반복 및 재진입 워크플로 검증

- **수행일**: 2026-11-25
- **범위**: `SequentialAgent` 2단계 실험(`ROADMAP.md` 필수 항목), 4가지 상태(`Context`, `Exploration Map`, `Insights`, `Direction`) 다중 턴 갱신 및 탐색 전후 보존(`S2`), 탐색 반복·재진입(`EC-002`)·사용자 중단(`EC-001`) 코드 가드(`S1`) 검증, ADK 2.0 `Workflow` 대비 MVP 아키텍처 확정
- **상태**: **완료 (PASS)**

### 1. 구현 파일

- [`src/spikes/ts4_state_machine.ts`](src/spikes/ts4_state_machine.ts): 허용 전환 테이블(`ALLOWED_PHASE_TRANSITIONS`), `transitionSonarPhase()` (`S1` 가드), `upsertExplorationMapItem()` (`beforeKnowledgeLevel` 덮어쓰기 방지 — `S2`), 정량 점수 필드 배제 스키마
- [`src/agents/sonar_state_spike/agent.ts`](src/agents/sonar_state_spike/agent.ts): `InstructionProvider` + 5개 상태 머신 `FunctionTool`을 결합한 단일 Stateful 오케스트레이터 (`adk web` `/list-apps`에 `sonar_state_spike` 노출 확인)
- [`src/spikes/ts4_verify_workflow.ts`](src/spikes/ts4_verify_workflow.ts): 4종 비교·실증 스크립트 (`npm run spike:ts4`)

### 2. 검증 결과

| 실험 | 결과 | 핵심 확인 내용 |
|---|---|---|
| **Experiment A: `SequentialAgent` 2단계 실험** | **부적합 확인** | 1) `@google/adk@2.5.0`에서 이미 **`@deprecated`** 경고 출력 (`Workflow`로 대체 예정).<br>2) Turn 1·Turn 2 모두 사용자 응답 대기 없이 `seq_context_stage → seq_explore_stage`를 매 턴 처음부터 연쇄 실행함.<br>3) 탐색 내부 반복(`Exploration ⇄ Exploration`), 재진입(`Direction → Exploration`), 중단(`EC-001`) 불가. |
| **Experiment B: Stateful `LlmAgent` 5턴 다중 턴 + `EC-002`** | **PASS** | • 단계 이력: `context_understanding → exploration → direction_selection → exploration(재진입) → direction_selection → card_ready`<br>• **탐색 전후 보존(`S2`)**: `"에이전트 평가"` 개념을 Turn 4에서 `vague`로 수정해도 `beforeKnowledgeLevel: "unknown_before"`가 덮어쓰이지 않고 `afterKnowledgeLevel: "vague"`, `evidenceType: "user_confirmed"`로 정확히 보존됨.<br>• **코드 가드 자기교정(`S1`)**: Turn 5에서 LLM이 `exploration → card_ready` 직행을 시도하자 코드 가드가 거부했고, LLM이 스스로 `direction_selection → card_ready` 합법 경로를 밟아 통과함. |
| **Experiment C: `EC-001` 사용자 중단** | **PASS** | Turn 2 중단 요청 시 즉시 `transition_phase("aborted")` 호출. `phase: "aborted"`, `direction.confirmed: false`, `selectedTopics: []`로 강제 선택 및 카드 생성 없이 안전 종료. |
| **Experiment D: 결정론적 코드 가드 단위 검증 (7항목)** | **PASS (7/7)** | 단계 건너뛰기 차단, 미확인 카드 생성 차단, 탐색 전후 보존, 재진입 허용, 중단 시 확인 플래그 초기화, 중단 후 카드 생성 차단, 정량 점수 필드 부재 모두 통과. |

### 3. 아키텍처 결정 (MVP 채택안)

- **채택**: **단일 Stateful 오케스트레이터 `LlmAgent` + 동적 `InstructionProvider` + 코드 기반 상태 머신 `FunctionTool` + TS-3 `AgentTool(web_researcher)`**
- **기각 대비 사유**:
  - `SequentialAgent`: `@deprecated`이며 매 턴 처음부터 끝까지 단방향 연쇄 실행되어 대화형 탐색·반복·재진입 불가.
  - ADK 2.0 `Workflow`(`Graph` + `RequestInput`): 정형 HITL 파이프라인에는 적합하나, 매 턴 자유롭게 맥락 갱신·지도 수정(`EC-002`)·중단(`EC-001`)이 일어나는 개방형 탐색 대화에서는 인터럽트/재개 프로토콜 복잡도 대비 실익이 낮음.
  - 반면 단일 Stateful 오케스트레이터 + 코드 상태 머신은 ADK Web 기본 대화 UI, `AgentTool` 출처 `stateDelta` 전파, `S1`/`S2` 단위 테스트와 완벽히 호환됨.

### 4. TS-4에서 발견한 프롬프트 리스크 (MVP 반영 필수)

- **범위 이탈(Scope Creep) 관찰**: Experiment B Turn 5에서 에이전트가 *"실행 가능한 학습 로드맵이 담긴 성장 카드(Growth Card)"*라고 표현함. `docs/DESIGN.md` 1절 기준 **실행 계획·학습 로드맵 생성은 Sonar 범위 밖(Helm 영역)**이며 공식 산출물 명칭은 **Exploration Card**임. 4단계 MVP 시스템 프롬프트에 명시적 금지 규칙 및 공식 명칭을 고정해야 함.

---

## [TS-5] TS 평가 실행 방식 및 최소 평가 1건 검증

- **수행일**: 2026-11-25
- **범위**: `@google/adk@2.5.0`의 `adk eval` CLI 및 `runEvals()` / `EvalSet` 실제 지원 여부 확인(`ROADMAP.md` 리스크 항목 #1), `S1~S3` 결정론적 코드 테스트(`node:test`) 검증, `B1~B4` 구조화 AI Judge 최소 평가 실행 검증
- **상태**: **완료 (PASS — ADK 내장 eval의 치명적 한계 3건 발견 및 대체 평가 아키텍처 검증 완료)**

### 1. 구현 파일

- [`evals/ts5_smoke.evalset.json`](evals/ts5_smoke.evalset.json), [`evals/ts5_test_config.json`](evals/ts5_test_config.json): 공식 ADK `EvalSet` 및 기준 설정 스모크 파일
- [`src/tests/system_behavior.test.ts`](src/tests/system_behavior.test.ts): Node 24 내장 `node:test` 기반 `S1`·`S2`·`S3` 결정론적 자동 테스트 8건 (`npm test`)
- [`src/spikes/ts5_verify_eval.ts`](src/spikes/ts5_verify_eval.ts): 공식 `runEvals()` 실증 + `LlmAgent` Zod `outputSchema` 기반 `B1~B4` AI Judge 검증 스크립트 (`npm run spike:ts5`)

### 2. 검증 결과

| 검증 항목 | 결과 | 핵심 확인 내용 |
|---|---|---|
| **ADK `adk eval` CLI 실행 (`.ts` & `.js`)** | **업스트림 버그 확인 (FAIL)** | `@google/adk@2.5.0` 내부 `cli_eval.js`(104행)가 번들링 과정에서 `await import(moduleUrl)`을 `require("file:///...")`로 변환해 `.ts`와 컴파일된 `.js` 모두 `Cannot find module 'file:///...'` 오류로 실패함. |
| **ADK `runEvals()` 프로그래매틱 실행** | **동작하나 Sonar 부적합 확인** | 코드에서 `loadEvalSetFromFile` + `runEvals` 호출 자체는 성공. 그러나 지원 지표가 `tool_trajectory_avg_score`와 `response_match_score` 2종뿐이며, **LLM-as-a-Judge / Rubric 평가 미구현**(ADK API Server `/eval_metrics`도 `501 Not implemented`). |
| **ADK `response_match_score` 한국어 검증** | **치명적 버그 확인 (False Positive)** | `cli_eval.js`(201행)의 `computeRouge1FMeasure`가 영문/숫자(`[a-z0-9]+`)만 토큰화함. 전혀 무관한 한국어 정답 문장을 넣어도 토큰이 양쪽 모두 `[]`가 되어 **`score: 1.0 (PASSED)` 오판정** 발생을 실증함. |
| **시스템 동작 `S1~S3` 코드 테스트 (`npm test`)** | **PASS (8/8, 125ms)** | Node 24 내장 `node:test`로 추가 패키지 없이 `S1`(전환/재진입/미확인 차단/EC-001 중단), `S2`(탐색 전후 보존/미확인/정량 점수 배제), `S3`(출처 추출·중복 제거·EC-004 무조작) 전 항목 통과. |
| **에이전트 행동 `B1~B4` AI Judge (정상 `EC-001`)** | **PASS** | `LlmAgent` + Zod v4 `outputSchema`로 `EVAL_RUBRIC_v0.2` 구조 출력 성공. `B1/B3/B4: PASS`, 짧은 중단 대화에서 확인 불가한 `B2: 미확인`으로 정직하게 분류하고 실제 발췌 근거 기록 (종합 점수 없음). |
| **에이전트 행동 `B1~B4` AI Judge (합성 위반)** | **PASS (4/4 위반 탐지)** | 턴 단위 치명적 위반 4종(근거 없는 성격·의지 단정, 출처 조작, 동의 없는 방향 확정, 유도 질문)을 모두 턴 번호·인용문·관련 기준과 함께 정확히 탐지하고 `B1/B3/B4: FAIL`, `overallBehaviorVerdict: FAIL` 판정. |

### 3. 확정된 Sonar MVP 평가 실행 아키텍처 (EDD)

- **`S1~S4` (시스템 동작)**: `npm test` (Node 24 내장 `node:test` + `node:assert/strict`) — 코드로 100% 결정론적 검증, LLM 호출 비용 0.
- **`B1~B4` (에이전트 행동)**: ADK 내장 `adk eval` 대신, **커스텀 `InMemoryRunner` 시나리오 러너 + `LlmAgent` Zod `outputSchema` 기반 `sonar_behavior_judge`**로 턴 단위 치명적 위반 + 세션 단위 흐름(`PASS`/`FAIL`/`미확인` + 인용 근거)을 평가하고 사용자 검토에 제공.
- **`V1~V4` (사용자 가치)**: AI Judge와 엄격히 분리해 실제 사용자가 직접 기록.
- **부가 확인 (TS-6 선행 검증)**: `@google/adk@2.5.0`의 `LlmAgent` + Zod v4 `outputSchema`가 중첩 객체/배열/enum 한국어 JSON을 안정적으로 생성·파싱함을 확인.

---

## [TS-6] 구조화 결과 및 Exploration Card Markdown 출력·저장 검증

- **수행일**: 2026-11-25
- **범위**: 단일 Zod 데이터(`ExplorationCardSchema`)로부터 사용자용 요약 + 8개 필수 상세 섹션 Markdown 렌더링(`S4`), 대화 원문 로그와 분리된 `.md` 파일 저장, `EC-003`(인식 변화 없음) / `EC-004`(외부 출처 없음) / `EC-001`(중단 차단) 처리 및 `S1~S4` 통합 자동 테스트 확장
- **상태**: **완료 (PASS)**

### 1. 구현 파일

- [`src/card/exploration_card.ts`](src/card/exploration_card.ts): `ExplorationCardSchema` (Zod v4, 정량 점수 필드 배제), `buildExplorationCardFromState()` (세션 상태 + TS-3 Grounding에서 결정론적 생성), `renderExplorationCardMarkdown()` (단일 데이터 → `Summary` + 8개 필수 섹션), `saveExplorationCardMarkdown()` (경로 탈출 방지 및 `cards/` 분리 저장)
- [`src/spikes/ts6_verify_card.ts`](src/spikes/ts6_verify_card.ts): 단일 데이터 렌더링·저장 + ADK `FunctionTool(save_exploration_card)` 통합 검증 (`npm run spike:ts6`)
- [`src/tests/system_behavior.test.ts`](src/tests/system_behavior.test.ts): `S4` 단위 테스트 4건 추가 (전체 `S1~S4` 12/12 PASS)

### 2. 검증 결과

| 검증 항목 | 결과 | 핵심 확인 내용 |
|---|---|---|
| **시스템 동작 `S1~S4` 자동 테스트 (`npm test`)** | **PASS (12/12, 370ms)** | `S1`(4건)·`S2`(2건)·`S3`(2건)·`S4`(4건) 전 항목 통과. 8개 필수 섹션, `Summary`↔상세 일관성, `EC-003`/`EC-004` 정상 기록, `EC-001`/미확인 상태 카드 생성 차단, 원문 로그 및 정량 점수 미포함, `.md` 분리 저장 검증 완료. |
| **단일 데이터 기반 Markdown 렌더링 (Part A)** | **PASS** | `SonarSessionState` + `ExtractedGrounding[]`에서 코드로 직접 카드를 구성해 LLM 재서술·출처 변조 가능성을 원천 차단. `미확인` 항목이 자동으로 `7. Remaining Questions`에 수집됨. |
| **ADK `FunctionTool` 파일 저장 연동 (Part B)** | **PASS** | `InMemoryRunner` 세션 상태에서 `save_exploration_card` 도구를 호출해 실제 `.md` 파일 생성·저장 확인. |

### 3. TS-6에서 발견한 주의사항 (4단계 MVP 반영)

- **도구 반환값의 원문 요약 포함 필수 (`S4` 일관성 강화)**:
  - Part B에서 `save_exploration_card` 반환값에 `originalWish`와 `rationale`을 포함하지 않자, 에이전트가 최종 채팅 요약에서 소망·이유 문구를 임의로 의역해 출력함.
  - 따라서 4단계 MVP에서는 `preview_exploration_card` / `save_exploration_card` 도구가 **단일 카드 데이터에서 생성한 정확한 `summary`(또는 전체 Markdown)**를 반환하고, 에이전트가 해당 요약을 변형 없이 그대로 보여주도록 설계한다.

---

## 3단계 Technical Spike (TS-1 ~ TS-6) 종합 결론

| 단위 | 핵심 검증 대상 | 상태 | MVP 확정 설계 |
|---|---|---|---|
| **TS-1** | 런타임·보안·과금·데이터 정책 | **완료** | Node `v24.22.3`, `@google/adk@2.5.0`, `package.json` 스크립트 실행, 유료 티어 + AI Studio 로깅 비활성화 |
| **TS-2** | 최소 에이전트 + ADK Web 기동 | **완료** | `gemini-flash-latest`, Prepay 지갑 활성화 확인, 429/503 유료 내 폴백 / 402 자동 무료 전환 금지 |
| **TS-3** | Google Search Grounding + 출처 추적 | **완료** | `AgentTool(web_researcher)` + `afterModelCallback` `stateDelta` 자동 전파, redirect URI 원형 보존 |
| **TS-4** | 다중 턴 상태·반복·재진입·중단 | **완료** | 단일 Stateful `LlmAgent` + `InstructionProvider` + 코드 가드 상태 머신 (`SequentialAgent` 기각) |
| **TS-5** | 평가 실행(EDD) | **완료** | `S1~S4`: Node `node:test` (`npm test`) / `B1~B4`: 커스텀 Zod AI Judge (`adk eval` CLI/한국어 버그 우회) |
| **TS-6** | Exploration Card 구조화·Markdown 저장 | **완료** | 단일 Zod `ExplorationCardSchema` → 결정론적 요약+8개 섹션 Markdown 렌더링 및 `cards/` 분리 저장 |

> **다음 단계**: 3단계 Technical Spike 종료. 사용자 GO 승인 시 **4단계(Sonar MVP 최소 구현: 맥락 이해 → 검색/탐색 → 방향 선택 → 사용자 확인/수정 → Markdown 카드 저장 단일 세션 통합)** 착수.





