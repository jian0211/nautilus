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

