# LLD-02: 안전망 기초 세트 (Safety-Net Foundation)

- **상태**: `Approved` *(Gate 1 독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건 + 인간 최종 승인 GO: 2026-12-01)*
- **대상 단계**: `루트 가이드(AGENTS.md) + 로컬 가드(hooks.json/pre-commit) + Fail-Closed CI(ci-gate)`
- **상위 요구사항 요약**: 1인 AI-Native 개발 환경의 기반으로서 ① 100줄 이내 루트 가이드(`AGENTS.md`)와 `.agents/` 분리, ② 로컬 위험 명령·민감 파일(`cards/`, `.env`, 로그) 1차 차단, ③ 타입체크·린트·테스트·치트 탐지(`as any`, `@ts-ignore`, `biome-ignore`, 테스트 스킵/삭제, 보호 설정 무단 수정)를 수행하고 `skipped`를 불합격 처리하는 단일 집계 CI 게이트(`ci-gate`)를 구축한다.
- **적용 범위**: `jian0211/nautilus` 저장소 (향후 범용 템플릿 분리 가능하도록 제품 로직과 분리, 저장소 특화 민감 경로는 설정으로 격리)
- **제외 범위 (Non-Goals)**: GitHub Projects v2 칸반/이슈 자동화, Git Worktree 자동화 및 Showboat 실행 증명, 교차 AI PR 리뷰·Auto-Merge, 주간 퀴즈·`/learn`·`doc-gardening`, 이미 공개 커밋된 `cards/2026-11-25-learning-retrieval-practice.md`의 Git 히스토리 강제 재작성(force-push)

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `AGENTS.md` | 저장소 루트 진입 가이드 (100줄 이내 엄수: 디렉터리 목차, 초기 설정 `npm run hooks:install`, 핵심 명령어, 하드 금지 규칙만 기재) |
| `.agents/hooks.json` | 로컬 1차 차단 및 보호 경로 선언 파일 (위험 셸 명령 패턴, 커밋 금지 민감 파일 패턴, 보호 대상 설정 경로 정의; 저장소 특화 `cards/` 규칙은 별도 ID로 구분해 템플릿 이식 시 쉽게 커스터마이징 가능) |
| `.githooks/pre-commit` | 실행 권한(`100755`)을 가진 Git 훅; `git rev-parse --show-toplevel`로 루트 이동 후 `npm run guard:pre-commit` 실행 |
| `biome.json` | `@biomejs/biome` v2 설정 파일 (`src/**` 린트 대상, 기존 Sonar MVP 코드 스타일 `space/2/single/100` 및 `noNonNullAssertion: off` 호환) |
| `.gitignore` | `cards/**` 제외(`!cards/.gitkeep`, `!cards/2026-11-25-learning-retrieval-practice.md`만 예외) 및 `.env`/원문 로그 제외 유지 |
| `src/scripts/hooks_config.ts` | 이미 설치된 `zod`로 `.agents/hooks.json` 스키마 검증, 정규식 컴파일, `allowExact`·`protectedConfigPaths` 매칭을 일원화하는 공용 모듈 |
| `src/scripts/local_guard.ts` | `hooks_config.ts`를 사용해 ① 위험 셸 명령 검사(`--check-cmd <cmd>`) ② Git 스테이징 파일 민감정보 검사(`--pre-commit`)를 수행하는 결정론적 CLI |
| `src/scripts/check_cheats.ts` | TypeScript 경량 어휘 스캐너(주석 vs 코드 분리)로 치트 패턴 탐지, `AGENTS.md` 줄 수 검증, `hooks.json` 검증, 그리고 `--require-diff` 시 3-dot Git Diff 기반 테스트 파일 삭제·보호 설정 변경 탐지를 수행하는 Fail-Closed 검사기 |
| `.github/workflows/ci-gate.yml` | `push(main)` 및 `pull_request(main)` 트리거로 `typecheck`, `lint`, `test`, `design-gate`, `cheat-guard` 실행 후 `skipped`를 불합격 처리하는 단일 집계 잡(`ci-gate`) 워크플로 |
| `src/tests/safety_net.test.ts` | `hooks_config`, `local_guard`, `check_cheats`(주석/코드 어휘 스캐너, `node:test` 스킵 변형, 3-dot Diff/rename, `AGENTS.md` EOF 개행 경계)를 검증하는 단위 테스트 (`node:test`) |
| `package.json` | `@biomejs/biome` devDependency 및 `lint`, `check:cheats`, `guard:pre-commit`, `hooks:install` 스크립트 추가 |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 `.agents/hooks.json` 스키마 (`HooksConfig`, `zod` 검증)
```typescript
export interface HooksConfig {
  version: 1;
  blockedCommandPatterns: Array<{
    id: string;
    pattern: string;       // JS RegExp 패턴 (대소문자 무시 `i` 플래그로 컴파일)
    reason: string;
  }>;
  blockedFilePatterns: Array<{
    id: string;            // 예: "env_secrets", "repo_specific_cards"
    pattern: string;       // POSIX `/` 상대경로 대상 RegExp (`i` 플래그로 컴파일 — `.ENV` 등 대소문자 우회 차단)
    allowExact?: string[]; // 해당 패턴 내부에서만 유효한 정확 일치 예외 경로(POSIX 상대경로, 대소문자 무시 비교)
    reason: string;
  }>;
  /**
   * 단일 매칭 규격(glob 미사용, zero-dependency):
   * - `/`로 끝나면 디렉터리 prefix 매칭 (`normalizedPath.startsWith(entry)`)
   * - 그 외에는 정확 일치 매칭 (`normalizedPath === entry`)
   */
  protectedConfigPaths: string[];
}
```
- **`protectedConfigPaths` 고정 목록 (보안 경계 전수 포함)**:
  - 디렉터리 prefix: `.github/workflows/`, `.agents/rules/`, `.githooks/`
  - 정확 파일 경로: `.agents/hooks.json`, `biome.json`, `package.json`, `tsconfig.json`, `src/scripts/hooks_config.ts`, `src/scripts/local_guard.ts`, `src/scripts/check_cheats.ts`, `src/scripts/verify_design_gate.ts`

### 2.2 치트 탐지 결과 스키마 (`CheatCheckResult`) 및 어휘 스캐너 규격
```typescript
export interface CheatViolation {
  ruleId:
    | 'AS_ANY'
    | 'EXPLICIT_ANY'
    | 'TS_DIRECTIVE_IGNORE'
    | 'BIOME_IGNORE'
    | 'SKIPPED_OR_ONLY_TEST'
    | 'TEST_FILE_DELETED'
    | 'PROTECTED_CONFIG_MODIFIED'
    | 'AGENTS_MD_TOO_LONG'
    | 'HOOKS_CONFIG_INVALID'
    | 'DIFF_BASE_INVALID';
  file: string;
  line?: number;
  detail: string;
}

export interface CheatCheckResult {
  passed: boolean;
  violations: CheatViolation[];
  checkedFiles: number;
  agentsMdLines: number;
}
```
- **경량 TypeScript 어휘 스캐너 규격** (문자열·정규식 리터럴을 건너뛰고, 주석은 줄 수를 유지한 공백으로 치환해 `as/*c*/any` 합침 우회를 막으며, 템플릿 리터럴 내 `${ ... }` 보간 표현식은 코드 영역으로 스캔):
  - **주석(`//`, `/* */`) 내부에서만 탐지**:
    - `TS_DIRECTIVE_IGNORE`: `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`
    - `BIOME_IGNORE`: `biome-ignore`, `biome-ignore-all`, `biome-ignore-start`, `biome-ignore-end`
  - **코드 영역(주석·문자열 외부, `${...}` 보간 포함)에서만 탐지**:
    - `AS_ANY`: `\bas\s+any\b` (개행 포함)
    - `EXPLICIT_ANY`: `:\s*any\b` 또는 `<any>`
    - `SKIPPED_OR_ONLY_TEST`: `\b(?:it|test|describe|suite)\.(?:skip|only|todo)\b`, `\{\s*(?:skip|only|todo)\s*:`, `\bt\.skip\s*\(`
- **`AGENTS.md` 줄 수 계산 규격**: CRLF(`\r\n`)를 LF(`\n`)로 정규화한 뒤 파일 끝 단일 개행(`\n`) 1개를 제거하고 줄 수를 센다(빈 파일은 `0`, POSIX 100줄 파일은 `100`, `101` 이상은 `AGENTS_MD_TOO_LONG`).

### 2.3 Biome, Node.js, 스크립트 및 환경변수 설정
- **CI Node.js 런타임**: `22` (LTS, 현재 VM `v22.23.5` 및 `node:test`/TS7 호환 확인)
- **Biome 설정 (`biome.json`, `@biomejs/biome` v2)**:
  - `npm run lint`: `biome lint src` *(기존 Sonar MVP 코드에 불필요한 대량 포매팅 diff를 유발하지 않고 실제 린트 결함만 차단; 포매터는 `indentStyle: "space"`, `indentWidth: 2`, `quoteStyle: "single"`, `lineWidth: 100`으로 기존 코드 스타일과 일치시켜 필요 시 `biome format` 지원)*
  - `linter.rules.recommended = true`, 단 기존 `src/eval/scenarios.ts`의 `state!.` 단언(약 25건)을 Sonar 제품 코드 수정이나 `biome-ignore` 없이 호환하기 위해 `linter.rules.style.noNonNullAssertion = "off"` 설정
- **npm 스크립트**:
  - `lint`: `biome lint src`
  - `check:cheats`: `npm run build && node dist/scripts/check_cheats.js`
  - `guard:pre-commit`: `npm run build && node dist/scripts/local_guard.js --pre-commit && node dist/scripts/check_cheats.js` *(빌드 1회만 실행)*
  - `hooks:install`: `git config core.hooksPath .githooks`
- **환경변수 및 CLI 플래그**:
  - `CHEAT_BASE_REF`: Diff 기반 검사 기준 SHA/Ref. `--require-diff` 지정 시 공백·미지정·`0000000000000000000000000000000000000000`·해석 불가 Ref는 `DIFF_BASE_INVALID`(`exit 1`)로 즉시 차단한다.
  - `ALLOW_PROTECTED_CONFIG_CHANGE=1` / `ALLOW_TEST_DELETION=1`: `pull_request`에서 인간이 직접 부여한 `allow-config-change` / `allow-test-deletion` PR 라벨에 의해서만 워크플로가 주입한다.

### 2.4 트리거 조건 및 `pull_request` vs `push` 책임 분리
1. **로컬 Git 훅**: `.githooks/pre-commit` → `npm run guard:pre-commit`
   - 스테이징 목록 조회는 `git diff --cached --name-only -z --diff-filter=ACMR` 사용 (`-z`로 한글 `core.quotepath` 이스케이프 무력화, `D` 제외로 기존 민감 파일 `git rm` 정리 허용, `\` → `/` 정규화)
2. **로컬 명령 검사 CLI 규약**: `node dist/scripts/local_guard.js --check-cmd "<command>"` (수동 및 에이전트 사전 검사 계약; 빈 인자나 알 수 없는 플래그는 `exit 1` Fail-Closed)
3. **GitHub Actions (`.github/workflows/ci-gate.yml`)**:
   - **트리거**:
     - `push`: `branches: [main]`
     - `pull_request`: `branches: [main]`, `types: [opened, synchronize, reopened, labeled, unlabeled]` *(라벨 추가·제거 시 재평가 보장, `pull_request_target` 금지)*
   - **보안·안정성 제약**: 최상위 `permissions: contents: read`, 최상위 `paths`/`paths-ignore` 금지, `concurrency: { group: ci-gate-${{ github.ref }}, cancel-in-progress: ${{ github.event_name == 'pull_request' }} }`
   - **이벤트별 책임 분리 (닭과 달걀 교착 방지)**:
     - **`cheat-guard` 잡**:
       - `pull_request`: `fetch-depth: 0` 체크아웃 + `CHEAT_BASE_REF=${{ github.event.pull_request.base.sha }}` + `--require-diff` 실행 (3-dot `git diff --name-status -z <base>...HEAD`, rename `R` 포함 검사). PR 라벨 `allow-config-change` / `allow-test-deletion` 존재 시에만 대응 환경변수 주입.
       - `push` (`main`): 정적 치트·`AGENTS.md`·`hooks.json` 검증만 실행(이미 PR 승인 머지된 커밋이나 Stage 02 초기 부트스트랩 푸시가 라벨 부재로 실패하는 교착 방지).
     - **`design-gate` 잡**:
       - `fetch-depth: 0` 체크아웃 후 `pull_request`에서 3-dot `git diff --name-only -z <base>...HEAD -- src/`를 조회해 `src/**` 변경이 포함되었거나 `push` (`main`)이거나 diff 판별이 실패(Fail-Closed 폴백)하면 `npm run verify:design-gate -- --strict-approved` 실행.
       - `pull_request`가 정상 판별된 문서 전용(`src/**` 변경 0건, 예: Stage 01 설계 리뷰 PR)인 경우에만 표준 `npm run verify:design-gate` 실행.
   - **단일 집계 게이트 (`ci-gate` 잡)**:
     - `needs: [typecheck, lint, test, design-gate, cheat-guard]`, `if: always()`
     - 5개 잡의 `needs.<job>.result`가 **모두 정확히 `'success'`**일 때만 `exit 0`, 하나라도 `'failure'`/`'cancelled'`/`'skipped'`이면 `exit 1`.

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 조건
1. **민감 파일 스테이징 차단 (`local_guard --pre-commit`)**: `.env`, `.env.*`(`.env.example` 제외), `cards/**`(`cards/.gitkeep`, `cards/2026-11-25-learning-retrieval-practice.md` 제외), `*.pem`/`*.key`, 원문 로그(`logs/`, `conversations/`, `raw-logs/`, `transcripts/`, `.adk/`) 스테이징 시 `exit 1`.
2. **위험 셸 명령 차단 (`local_guard --check-cmd`)**: `rm` 강제 루트 삭제(`rm -rf /`, `rm -fr /`, `rm -r -f`), 강제 푸시(`git push -f`, `--force`, `+main`), `git reset --hard`, 훅 우회(`--no-verify`, `git commit -n`, `core.hooksPath=`), 원격 스크립트 파이프(`curl|wget ... | sh|bash|zsh`), 인라인 가드 우회(`ALLOW_PROTECTED_CONFIG_CHANGE=`, `ALLOW_TEST_DELETION=`, `gh pr edit ... --add-label`) 탐지 및 빈 인자/미지원 플래그 시 `exit 1`.
3. **치트·규약·Diff 위반 차단 (`check_cheats`)**: 어휘 스캐너 위반, `AGENTS.md` 누락/100줄 초과, `hooks.json` Zod/정규식 오류, `--require-diff` 기준 SHA 오류, 승인 라벨 없는 테스트 삭제/이탈(`^src/tests/[^/]+\.test\.ts$` 삭제 또는 해당 패턴 밖으로 이름·폴더 변경) 또는 `protectedConfigPaths` 수정 시 `exit 1`.
4. **CI 집계 차단 (`ci-gate`)**: 선행 5개 잡 중 하나라도 `'success'`가 아니면(`skipped` 포함) `exit 1`.

### 3.2 위협 모델 · 예외 · 롤백 처리
- **Public 저장소 PR 자가 변조 위협 경계**: `pull_request` 워크플로는 PR 브랜치의 `ci-gate.yml`과 `check_cheats.ts`를 실행하므로, ① GitHub Actions 설정의 *Require approval for all external contributors*(권장)로 외부 Fork 무단 실행을 차단하고, ② `protectedConfigPaths` 변경은 인간이 GitHub Ruleset 및 Gate 2(직접 리뷰)로 최종 통제한다.
- **Stage 02 초기 부트스트랩**: Stage 02 구현 PR에는 인간이 `allow-config-change` 라벨을 붙여 `ci-gate`를 검증하거나, 초기 1회 `main` 푸시 후 GitHub Branch Ruleset(`ci-gate` 필수 + PR 머지 강제)을 활성화한다.
- **롤백**: 로컬 훅 문제는 `git config --unset core.hooksPath`로 즉시 해제 가능하며, Biome 린트 오류는 `biome-ignore` 대신 코드 수정 또는 명시적 `biome.json` 합의로 해결한다.

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위 테스트 (`npm test`)**:
   - `src/tests/safety_net.test.ts`로 아래 항목을 `node:test` + `os.tmpdir()` 임시 Git 저장소에서 자동 검증:
     - `hooks_config`: 유효/무효 JSON, 잘못된 정규식, `allowExact` 패턴별 격리, `protectedConfigPaths` prefix/exact 매칭
     - `local_guard`: 위험 명령 변형(`-n`, `-fr`, `core.hooksPath=`, 인라인 env 우회 등) 차단, 빈 인자 Fail-Closed, 한글 파일명(`cards/내카드.md`)·대문자(`.ENV`)·`git rm` 삭제 허용 테스트
     - `check_cheats`: 주석 내 `@ts-ignore`/`@ts-nocheck`/`biome-ignore-all` 차단 vs 문자열 리터럴 무오탐, 코드 내 `as\nany`/`: any`/`it.skip`/`{ skip: true }`/`t.skip()` 차단, `AGENTS.md` 100줄(EOF `\n` 포함) 통과 vs 101줄 차단, 3-dot Diff에서 테스트 삭제·rename·보호 설정 수정 차단 및 `ALLOW_*` 허용 플래그, `--require-diff` 빈/0000 SHA Fail-Closed
2. **로컬 통합 검증**:
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify:design-gate -- --strict-approved`, `npm run check:cheats`, `npm run hooks:install` 및 `.githooks/pre-commit` 파일 모드(`100755`) 확인
3. **GitHub Actions 및 Ruleset 실전 검증**:
   - 푸시 후 GitHub Actions `ci-gate` 6개 잡 전원 `success`를 `gh run list` / `gh run view`로 확인
   - GitHub 저장소 Ruleset에 단일 필수 체크 `ci-gate` 등록 상태(또는 사용자 수동 등록 가이드 확인)를 점검한다.
