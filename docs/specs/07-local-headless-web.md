# LLD-07: 로컬 웹 + Headless `agy` 실험 모듈 (Draft)

- **상태**: `Draft` *(사용자 최종 검토·승인 전 — 임의 확정 항목을 아래에 명확히 분리)*
- **도메인**: `product`
- **수명주기**: `Living` *(초안 검토 단계; 승인 후 `Point-in-Time` 스냅샷 전환 여부 결정)*
- **대상 단계**: 단일 실험 모듈 (`local-headless-web` v0.1)
- **적용 범위**: `jian0211/nautilus` 내 별도 실험 경로 *(세부 디렉터리 위치는 검토 중, 기존 `src/agents/goal_explorer/` 미수정)*
- **제외 범위 (Non-Goals)**: *(초안 제안 — 최종 확정 필요)* 원격 외부 접속(`0.0.0.0`, Tailscale), DB/벡터 DB, 로그인/다중 사용자, 다중 세션 목록 UI(v0.2 검토), 프론트엔드 빌드 프레임워크(React/Vite 등), 클린 컨텍스트 리뷰어 분리(v0.2 검토)

---

## 0. 확정 사항 vs 미확정 항목 (세션 인수인계)

### 사용자가 확정한 방향
- **궁극 목표**: 프로젝트를 진행하며 **사용자 본인이 성장하는 것** *(스킬 설계력 → 실전 성장 루프 → 필요한 지점만 하네싱)*.
- **저장소**: 별도 저장소 대신 기존 `jian0211/nautilus` 안에서 진행.
- **5가지 설계 결정 (ADR-0007 반영)**:
  1. `AGY_MODE=mock|agy` 명시 지정 (기본값 `agy`) + 화면 상단 배지 (`MOCK` / `AGY`). 자동 폴백 금지.
  2. `.agents/skills/<stage>/SKILL.md` 직접 연동 *(추상적인 "모드" 용어 대신 구체적 단계 + 예시 문장으로 표기)*.
  3. 현재 세션 1개만 자동 복원 *(다중 세션 목록 UI는 v0.2 검토)*.
  4. `outputs/` 목록 조회 + 읽기 전용 미리보기만 허용. 쓰기는 단일 쓰기 원칙대로 채팅 승인 후 `agy`가 수행.
  5. 비정상 종료 시 오류 안내 + 수동 "세션 재시작" 버튼 (자동 재시작 없음).

### 확인된 환경 사실 (0단계 Spike)
- 원격 VM Node.js: `v22.23.5` (`nvm`/`fnm` 없음), 최신 LTS 기준: `26.15.1` (2026-12-21 확인).
- 원격 VM `agy` CLI: **미설치 (`command not found`)**. 실제 `agy` 로그인·출력 키·`.agents/skills/` 자동 인식 여부는 사용자 로컬 PC에서 확인 필요.

### 미확정 항목 (AI 초안 제안 — 구현 전 사용자와 하나씩 결정 필요)
- **단계 이름 · 예시 문장**: `explore` / `helm` / `retro` 각 단계의 최종 라벨과 예시 문장
- **실험 코드 배치 경로**: 예) `apps/local-headless-web/` 또는 별도 폴더
- **Non-Goals 세부 범위**: 위 제외 범위 초안 확정
- **인터페이스 계약 및 Critique 보완**: 아래 2절 참고

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 (초안) | 단일 책임 및 역할 |
|---|---|
| `<실험경로>/mock-agy.mjs` | 원격 개발·자동 테스트용 `stdin`/`stdout` NDJSON 파이프 Mock 프로세스 |
| `<실험경로>/server.mjs` | `127.0.0.1` 로컬 웹 서버, `AGY_MODE` 분기, SSE 스트리밍 중계, 서버측 스킬 주입 상태 추적 |
| `<실험경로>/public/index.html` | 상단 `MOCK`/`AGY` 배지, 단계+예시 버튼, 스트리밍 채팅, 전송 잠금, 오류/재시작 UI, `outputs/` 미리보기 |
| `<실험경로>/.agents/skills/<stage>/SKILL.md` *(위치 확인 필요)* | 단계별 지침 파일 (기존 `nautilus/.agents/skills/` SDLC 스킬과 구분) |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 입출력 스키마 (초안 — 미확정)
```text
GET  /api/status        -> { mode: "mock" | "agy", busy: boolean, alive: boolean, stages: [...] }
GET  /api/stream        -> SSE (text_delta, tool_call, result, error, exit)
POST /api/chat          -> { message: string, stage: string }  # isStageFirstTurn은 브라우저가 아닌 서버가 추적
POST /api/restart       -> 프로세스 정리 후 수동 재시작
GET  /api/outputs       -> outputs/*.md 파일명 목록 (.gitkeep 제외)
GET  /api/outputs/:name -> 단일 파일명 검증 후 UTF-8 텍스트 반환
```

- **미확인 (로컬 PC Spike 확인 대상)**:
  1. 실제 로컬 `agy --input-format stream-json --output-format stream-json`의 `stdout` 이벤트 키 이름 및 에러 페이로드 형식
  2. 실제 `agy`가 `.agents/skills/`를 자동 인식하는지 여부 (전체 주입 시 이중 주입 위험)

### 2.2 설정 키 및 환경변수
- `AGY_MODE`: `"mock"` | `"agy"` (기본값 `"agy"`, 미지정·오타 시 즉시 실패 또는 명시 안내)

### 2.3 트리거 조건 (EARS 초안)
- **Ubiquitous**: 시스템은 로컬 웹 서버를 `127.0.0.1`에만 바인딩해야 한다.
- **Ubiquitous**: 시스템은 환경변수 `AGY_MODE=mock|agy` (기본값 `agy`)로만 실행 엔진을 결정하고, 화면 상단에 현재 배지를 표시해야 한다.
- **Event-driven**: 사용자가 단계 버튼 선택 후 첫 메시지를 전송하면, 서버가 현재 프로세스 기준 주입 여부를 판단해 `.agents/skills/<stage>/SKILL.md`를 1회 참조/주입하고 응답을 SSE로 스트리밍해야 한다.
- **State-driven**: 이전 턴의 `result` 수신 전인 동안 브라우저의 추가 전송을 차단해야 한다.
- **Event-driven**: 브라우저 새로고침 시 현재 세션 1개의 대화 내역과 마지막 선택 단계를 화면에 복원해야 한다 *(단, `localStorage` 화면 복원과 새 `agy` 프로세스의 내부 맥락은 별개이며, `memory/` 로딩 규칙은 별도 확정 필요)*.
- **Event-driven**: 사용자가 `outputs/` 목록의 `.md` 파일을 선택하면 경로 탈출 검증 후 읽기 전용으로 표시해야 한다.

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 조건
- `AGY_MODE=agy`에서 `agy` 실행 파일이 없거나 실행 실패 시 **Mock으로 자동 폴백하지 않고** 오류 안내를 표시한다.
- `GET /api/outputs/:name` 요청에서 경로 탈출(`..`, 슬래시, `.md` 외 확장자)이 감지되면 즉시 차단(`400`/`403`)한다.
- 응답 수신 전(`busy === true`) 들어온 중복 채팅 요청은 차단한다.

### 3.2 예외 및 롤백 처리
- 백엔드 프로세스가 응답 중 비정상 종료되면 전송 잠금을 해제하고 오류 원인 + 수동 **세션 재시작** 버튼을 표시한다.
- 프로세스 종료 시 `stdin`을 명시적으로 닫아 고아 프로세스를 방지한다.

---

## 4. 검증 방법 (Verification Methods)

*(각 EARS 항목 ↔ 자동 테스트/검증 명령 1:1 매핑은 Spec 확정 시 함께 완성)*
- **자동 검증 (예정)**: `mock-agy.mjs` 1턴 왕복 테스트, `127.0.0.1` 바인딩 확인, `AGY_MODE=agy` 실패 시 Fail-Closed 확인, 경로 탈출 차단 테스트, `npm run guard:docs`
- **수동/메타 검증**: 사용자 로컬 PC에서 실제 `agy --input-format stream-json --output-format stream-json` 1턴 출력 및 `.agents/skills/` 자동 인식 여부 확인
