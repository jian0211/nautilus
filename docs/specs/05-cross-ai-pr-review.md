# LLD-05: 교차 AI PR 리뷰 및 안전장치 (CodeRabbit OSS + Paid Gemini + 3라운드 캡 + Gate 2 + 서킷 브레이커)

- **상태**: `Approved` *(Gate 1 독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건 + 인간 최종 승인 GO: 2026-12-02)*
- **대상 단계**: `6단계 SDLC 중 05 교차 AI 리뷰`
- **상위 요구사항 요약**: Public 저장소 기준 무료 CodeRabbit OSS 설정(`.coderabbit.yaml`)과 Paid Gemini 도메인 리뷰를 교차 적용한다. ① PR Diff 기반 리스크 티어(`tier-1`/`tier-2`/`tier-3`)를 자동 분류하고, ② `tier-2`·`tier-3` PR에는 **Gate 2 Blind Review 질문 3개**를 상단에 선제시하며, ③ AI 리뷰-수정 루프를 **최대 3라운드** 및 **동일 에러 2회 반복 즉시 중단**으로 제한하고, ④ `origin/main` 브랜치에서 `git revert` 1회 발생 시 자동 머지를 즉시 정지하는 **서킷 브레이커**와 초기 **Shadow Mode(관찰 전용)**를 구현한다.
- **적용 범위**: `jian0211/nautilus` 저장소 (향후 범용 템플릿 이식 가능하도록 `@google/adk` 제품 런타임에 비의존 — 표준 Node `fetch` + `zod` + `git`/`gh`만 사용)
- **제외 범위 (Non-Goals)**: 초기 단계 네이티브 Auto-Merge 즉시 활성화(기본 Shadow Mode로 시작), 외부 CodeRabbit 앱 자동 설치(사용자가 Public 전환 시 GitHub Marketplace에서 1회 설치), AI 리뷰 코멘트 기반 자동 코드 커밋 봇, 06단계 1분 이해 카드·주간 퀴즈·`doc-gardening`, 다중 사용자 승인 워크플로

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `docs/specs/05-cross-ai-pr-review.md` | 본 모듈(05단계 교차 AI PR 리뷰 및 안전장치)의 상세설계 문서 |
| `docs/adr/0003-cross-ai-pr-review-and-shadow-mode.md` | `ci-gate`/`pr-review` 워크플로 분리, 봇 작성자 검증 PR 코멘트 상태 저장, 초기 Shadow Mode 도입 결정 기록(MADR 4.0) |
| `.coderabbit.yaml` | CodeRabbit 공식 v2 스키마 기반 설정 파일 (`tier-3` 보호 대상; 한국어 리뷰, 버그·보안 집중, `!dist/**`·`!package-lock.json`·`!outputs/**` 제외) |
| `.agents/hooks.json` | `protectedConfigPaths`에 `.coderabbit.yaml`, `src/scripts/pr_review_policy.ts`, `src/scripts/pr_review_runner.ts` 추가 *(보호 경로 — PR 시 인간 `allow-config-change` 라벨 필요)* |
| `.agents/skills/pr-review-gate/SKILL.md` | 05단계 실행 매뉴얼 (YAML frontmatter `name`, `description` 필수; 교차 리뷰 확인 → 신규 Diff 중심 최대 3라운드 수정 → 동일 에러 2회 반복 시 즉시 중단 및 인간 호출 → Tier 1 Shadow 관찰 / Tier 2·3 Gate 2 Blind Review 3질문 응답 후 인간 머지) |
| `src/scripts/pr_review_policy.ts` | API 비용 0원의 결정론적 정책 엔진: 화이트리스트 기반 리스크 티어 분류(`tier-1`/`2`/`3`), 3라운드 수렴 캡·동일 커밋 멱등·동일 에러 2회 반복 중단 판정, `origin/main` `git revert` 서킷 브레이커 판정, 봇 작성자 검증 Base64URL 상태 마커 파서 및 Markdown 렌더러 |
| `src/scripts/pr_review_runner.ts` | Git 3-dot Diff/numstat 수집, 증분 Diff force-push 폴백, 락파일 제외·UTF-8 안전 `40KB` 절단·민감정보 선마스킹, 정책 엔진 실행, 선택적 Paid Gemini 도메인 리뷰(표준 `fetch` + `zod` + Blind Review 3질문 보정), `--paginate` 봇 코멘트 단일 갱신 CLI(`npm run review:pr`) |
| `.github/workflows/pr-review.yml` | 내부 브랜치 `pull_request` 전용 워크플로 *(보호 경로 — PR 시 인간 `allow-config-change` 라벨 필요; `pull_request_target` 금지, Fork/봇 PR 안전 가드, `concurrency` 직렬화, `git fetch origin main`, `actions/checkout@v7` + `actions/setup-node@v7`)* |
| `src/tests/pr_review.test.ts` | 티어 분류(화이트리스트·`R` 이동·바이너리·대소문자 보안 경로), 3라운드·동일 커밋 재실행·동일 에러 2회 중단, 서킷 브레이커(`origin/main`·`CIRCUIT_RESET_SHA` 조상/무효 Fail-Closed), 스푸핑 코멘트 무시·Base64URL 손상 차단, force-push 증분 폴백, Mock Gemini 2/4개 질문 보정·API 장애 폴백·민감정보 마스킹·`40KB` UTF-8 절단, `.coderabbit.yaml` v2 규칙 검증 단위 테스트 (`node:test`) |
| `package.json` | `review:pr` npm 스크립트 추가 *(보호 경로 — PR 시 인간 `allow-config-change` 라벨 필요)* |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 정책 엔진 스키마 (`src/scripts/pr_review_policy.ts`)
```typescript
export type RiskTier = 'tier-1' | 'tier-2' | 'tier-3';
export type AutoMergeMode = 'shadow' | 'disabled'; // 초기 기본값 'shadow' (네이티브 자동 머지 실행 금지)
export type LoopStatus = 'CONTINUE' | 'HALT_MAX_ROUNDS' | 'HALT_REPEATED_ERROR' | 'HALT_CORRUPT_STATE';
export type CircuitState = 'CLOSED' | 'OPEN';

export interface PrChangedFile {
  path: string;            // POSIX 상대경로 (rename/copy 시 새 경로)
  oldPath?: string;        // rename/copy 시 기존 경로 (양쪽 모두 티어 판정에 포함)
  status: string;          // A | M | D | R... | C...
  additions: number;
  deletions: number;
  isBinary?: boolean;      // git diff --numstat에서 '-'일 때 true (최소 tier-2)
}

export interface ReviewRoundRecord {
  round: number;               // 1-based
  commitSha: string;           // PR HEAD short/full SHA
  errorFingerprints: string[]; // trim().toLowerCase(), 빈 값 제거, 라운드 내 중복 제거
}

export interface ReviewStateMarker {
  version: 1;
  rounds: ReviewRoundRecord[];
}

export interface PolicyEvaluation {
  tier: RiskTier;
  tierReasons: string[];
  requiresGate2HumanReview: boolean; // tier-2 또는 tier-3이면 true
  autoMergeMode: AutoMergeMode;
  autoMergeEligible: boolean;        // tier-1 && circuit.state === 'CLOSED' && loop.status === 'CONTINUE' && blockerCount === 0 && (!geminiRequested || geminiSucceeded)
  loop: {
    currentRound: number;
    maxRounds: 3;
    status: LoopStatus;
    repeatedFingerprints: string[];
    isSameCommitRerun: boolean;      // latestRound.commitSha === headSha 시 라운드 추가 증가 방지
  };
  circuit: {
    state: CircuitState;
    checkedRef: string;              // "origin/main" (또는 로컬 "main")
    triggerCommit?: { sha: string; subject: string };
    invalidResetSha?: string;
  };
}
```

### 2.2 Paid Gemini 구조화 리뷰 및 PR 코멘트 클라이언트 스키마
```typescript
export interface GeminiReviewFinding {
  severity: 'blocker' | 'warning' | 'nit';
  file: string;
  issue: string;
  suggestion: string;
  errorFingerprint?: string;
}

export interface GeminiReviewResult {
  summary: string;
  blindReviewQuestions: string[]; // Zod에서 string[] 수용 후, tier-2/3는 정확히 3개로 정규화(초과 시 절단, 부족 시 결정론적 기본 질문 보충)
  findings: GeminiReviewFinding[];
  errorFingerprints: string[];
}

export interface GeminiReviewer {
  review(input: {
    tier: RiskTier;
    changedFiles: PrChangedFile[];
    redactedDiff: string;
    diffTruncated: boolean;
    previousFingerprints: string[];
    isIncrementalDiff: boolean;
  }): Promise<GeminiReviewResult>;
}

export interface PrCommentRecord {
  id: number;
  authorLogin: string;
  body: string;
}

export interface PrCommentClient {
  getTrustedBotLogins(): string[]; // ['github-actions[bot]', 현재 인증 사용자 login]
  listPrComments(repo: string, prNumber: number): PrCommentRecord[];
  createPrComment(repo: string, prNumber: number, body: string): number;
  updatePrComment(repo: string, commentId: number, body: string): void;
}
```

### 2.3 `.coderabbit.yaml` 공식 v2 스키마 계약
```yaml
# yaml-language-server: $schema=https://coderabbit.ai/integrations/schema.v2.json
language: ko-KR
reviews:
  profile: assertive
  poem: false
  high_level_summary: true
  path_filters:
    - "!dist/**"
    - "!package-lock.json"
    - "!outputs/**"
    - "!.adk/**"
  auto_review:
    enabled: true
    drafts: false
    base_branches:
      - main
```
- 부정 접두사 `!`가 누락되면 지정 경로만 리뷰하는 역전 버그가 생기므로 단위 테스트에서 `!dist/**`, `!package-lock.json`, `!outputs/**` 존재를 정적 검증한다.

### 2.4 설정 키 · 상수 · 티어 화이트리스트 · API/코멘트 계약
- `MAX_REVIEW_ROUNDS = 3`, `SAME_ERROR_REPEAT_LIMIT = 2`, `TIER1_MAX_CHANGED_LINES = 150`
- `MAX_DIFF_BYTES_FOR_LLM = 40_000`: LLM Diff 생성 시 `package-lock.json` 등 락파일 본문은 제외(`changedFiles`에는 유지), `src/`·`.github/`·`.agents/` 파일을 우선 정렬, `redactSensitiveOutput` 적용 후 UTF-8 코드포인트 경계를 깨지 않고 40KB로 절단하며 `[DIFF TRUNCATED]`를 표기한다.
- `CIRCUIT_BREAKER_LOOKBACK_COMMITS = 20`: PR `HEAD`가 아니라 **`origin/main`**(원격 없는 로컬 저장소는 `main` 폴백) 최근 20커밋을 조회한다. `CIRCUIT_RESET_SHA`가 지정되면 `/^[0-9a-f]{7,40}$/i` + `git rev-parse --verify "${sha}^{commit}"` + `git merge-base --is-ancestor <resolvedSha> <mainRef>`를 모두 통과한 경우에만 `<resolvedSha>..<mainRef>` 범위를 검사하며, 하나라도 실패하면 Fail-Closed(`CircuitState = 'OPEN'`, `invalidResetSha` 기록)한다.
- **리스크 티어 판정 (Fail-Safe 우선순위 + `tier-1` 엄격 화이트리스트)**:
  1. **`tier-3`**: `oldPath` 또는 `path` 중 하나라도 `hooks.json` `protectedConfigPaths`( `.coderabbit.yaml`, `pr_review_policy.ts`, `pr_review_runner.ts` 포함), `.github/`, `.agents/rules/`, `hooks.json` `blockedFilePatterns`(대소문자 무시), 또는 대소문자 무시 보안 키워드(`auth`, `secret`, `token`, `security`, `credential`, `\.env`)에 매치 시
  2. **`tier-2`**: `changedFiles.length === 0`(빈 diff Fail-Closed), 바이너리 파일(`isBinary === true`), 테스트 파일 삭제(`D`) 또는 `^src/tests/[^/]+\.test\.ts$` 밖으로의 이동(`R`), 총 변경량 `> 150줄`, 또는 아래 `tier-1` 화이트리스트에 속하지 않는 모든 파일(`src/**` 제품·스크립트 코드, `.gitignore`, `package-lock.json` 등) 포함 시
  3. **`tier-1` (엄격 화이트리스트)**: 위 `tier-3`/`tier-2` 조건이 모두 거짓이고, 모든 변경 파일이 `docs/**`, `README.md`, `AGENTS.md`, `.agents/skills/**`, 또는 `A`/`M` 상태의 `^src/tests/[^/]+\.test\.ts$`에만 속하며 총 변경량 `<= 150줄`일 때만 허용
- **Paid Gemini REST API 계약**:
  - 모델: `process.env.GEMINI_REVIEW_MODEL?.trim() || 'gemini-flash-latest'` (경로 인젝션 방지를 위해 `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/` 검증)
  - 엔드포인트: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent` (`x-goog-api-key` 헤더 전달, URL 쿼리 금지)
  - 요청 설정: `generationConfig: { responseMimeType: 'application/json', responseJsonSchema: ..., maxOutputTokens: 2048 }` + `AbortSignal.timeout(60_000)`. *(참고: Gemini REST `v1beta:generateContent`는 OpenAI `store: false` 파라미터를 지원하지 않으므로 본문에 넣지 않고, 유료 티어 AI Studio 로깅 OFF + `redactSensitiveOutput` 선마스킹 + Diff 비신뢰 데이터 경계 프롬프트로 데이터를 보호한다.)*
  - `GEMINI_API_KEY?.trim()`이 비어 있거나 API 오류 시: 무료 정책 모드 + `tier-2`/`tier-3`용 결정론적 기본 Blind Review 질문 3개를 출력해 Gate 2 공백을 방지한다.
- **PR 코멘트 마커 & 신뢰 작성자 계약**:
  - 식별 마커: `<!-- nautilus-pr-review-gate -->`
  - 상태 마커: `<!-- review-state: <base64url-json> -->` (`MAX_REVIEW_STATE_BYTES = 16_384`, `/^[A-Za-z0-9_-]+$/` 선검증, 마커 개수가 정확히 `1`이 아니거나 Zod 검증 실패 시 `HALT_CORRUPT_STATE`)
  - **스푸핑 방어**: `gh api --paginate --slurp "repos/<owner>/<repo>/issues/<pr>/comments?per_page=100"`으로 전 페이지 조회 후, **`authorLogin`이 신뢰 봇/작성자(`github-actions[bot]` 또는 현재 인증 토큰 사용자)인 코멘트만** 게이트 코멘트로 인정하고 타 사용자의 위조 마커 코멘트는 무시한다. 기존 신뢰 코멘트가 있으면 `PATCH /repos/<owner>/<repo>/issues/comments/<id>`로 갱신, 없으면 `POST /repos/<owner>/<repo>/issues/<pr>/comments`로 생성한다.
- **CLI 명령어 (`package.json`)**:
  - `"review:pr": "npm run build && node dist/scripts/pr_review_runner.js"`
  - `npm run review:pr -- --base <sha|ref> [--pr <num>] [--repo <owner/repo>] [--post-comment] [--with-gemini] [--fail-on-halt] [--out /tmp/review.md]`

### 2.5 트리거 조건 (`.github/workflows/pr-review.yml`)
- `on: pull_request: { branches: [main], types: [opened, synchronize, reopened] }` *(내부 PR 전용, `pull_request_target` 금지)*
- `permissions: { contents: read, pull-requests: write }`
- `concurrency: { group: pr-review-${{ github.event.pull_request.number }}, cancel-in-progress: false }` *(동시 푸시 시 코멘트 상태 레이스 방지)*
- 잡 실행 가드: `if: github.event.pull_request.head.repo != null && github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]'`
- 스텝: `actions/checkout@v7` (`fetch-depth: 0`) → `git fetch --no-tags origin main:refs/remotes/origin/main` → `actions/setup-node@v7` (`node-version: '22'`, `cache: 'npm'`) → `npm ci` → `npm run review:pr -- --base "${{ github.event.pull_request.base.sha }}" --pr "${{ github.event.pull_request.number }}" --post-comment` (`env`: `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}`, `CIRCUIT_RESET_SHA: ${{ vars.CIRCUIT_RESET_SHA }}`, 키 존재 시 `--with-gemini` 자동 전달).

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 및 CLI 종료 코드 매트릭스
1. **사전(Pre-LLM) vs 사후(Post-LLM) 루프 차단 흐름**:
   - 기존 신뢰 코멘트의 상태 마커를 읽어 현재 `headSha`가 `latestRound.commitSha`와 같으면 **동일 커밋 재실행**으로 간주해 라운드를 추가 증가시키지 않는다.
   - 신규 커밋이면 `nextRound = rounds.length + 1`로 계산해 ① `nextRound > 3`(`HALT_MAX_ROUNDS`), ② 기존 누적 지문 중 이미 2회 반복 존재(`HALT_REPEATED_ERROR`), ③ 마커 손상(`HALT_CORRUPT_STATE`) 중 하나라도 해당되면 **Paid Gemini를 호출하지 않고** 즉시 `[HUMAN ESCALATION REQUIRED]` 코멘트를 게시한다.
   - `CONTINUE`로 Gemini 리뷰를 수행한 뒤에는 `findings[].errorFingerprint`와 `errorFingerprints[]`를 `trim().toLowerCase()` + 빈 문자열 제거 + `Set` 중복 제거로 병합해 현재 라운드를 기록하고, 누적 2회 반복 지문이 새로 발생했으면 즉시 상태를 `HALT_REPEATED_ERROR`로 전환해 코멘트에 경보를 출력한다.
2. **증분 Diff 안전 폴백**: 2라운드 이상에서 직전 라운드의 `prevRoundSha`가 존재하면 `git rev-parse --verify "${prevRoundSha}^{commit}"`과 `git merge-base --is-ancestor "${prevRoundSha}" HEAD`를 먼저 확인하고, force-push/rebase로 소실되었으면 `baseSha...HEAD` 전체 PR Diff(`isIncrementalDiff: false`)로 안전 폴백한다.
3. **CLI 종료 코드 매트릭스**:

| 상황 | 코멘트 게시 | 기본 종료 코드 | `--fail-on-halt` 시 |
|---|---|---|---|
| CLI 플래그 오류 / `--base` 무효 / `hooks.json` 손상 / `--out` 저장소 내부 / Git Diff 실패 / PR 코멘트 게시 API 오류 | 불가(또는 실패) | **`exit 1`** | **`exit 1`** |
| 정상 리뷰 완료 (`CONTINUE`) | 게시/갱신 | **`exit 0`** | **`exit 0`** |
| Gemini API 장애/타임아웃/Zod 불일치 (무료 정책 + 기본 3질문 폴백) | `[GEMINI REVIEW UNAVAILABLE]` 게시 | **`exit 0`** | **`exit 0`** |
| `HALT_MAX_ROUNDS` / `HALT_REPEATED_ERROR` / `HALT_CORRUPT_STATE` / `CIRCUIT OPEN` | 경보 배너 게시 | **`exit 0`** *(알람 전달 우선)* | **`exit 1`** |

### 3.2 예외 · 복구 및 롤백 처리
- **서킷 브레이커 리셋**: 결함 수정 및 인간 승인 후 `origin/main`의 복구 커밋 SHA를 Repository Variable `vars.CIRCUIT_RESET_SHA`에 등록하면, 해당 커밋이 `origin/main`의 유효한 조상임이 검증된 뒤 서킷이 `CLOSED`로 복귀한다.
- **CodeRabbit 비활성화 롤백**: `.coderabbit.yaml`에서 `reviews.auto_review.enabled: false`로 즉시 비활성화할 수 있다(보호 경로이므로 인간 승인 PR 필요).

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위 테스트 (`npm test`)**:
   - `src/tests/pr_review.test.ts`에서 네트워크·외부 API 없이 Mock `GeminiReviewer` + Mock `PrCommentClient` + 임시 Git 저장소로 아래 케이스 검증:
     - **티어 분류**: 보호 경로(`.coderabbit.yaml` 포함)·보안 경로(`.ENV`, `AuthMiddleware.ts`) → `tier-3`; `src/` 로직·`>150줄`·빈 diff·바이너리 `numstat('-')`·테스트 삭제(`D`) 및 `R` 이동·미분류 루트 파일 → `tier-2`; 화이트리스트 문서 및 `<=150줄` `src/tests/*.test.ts` A/M → `tier-1`
     - **루프 수렴 캡**: 1~3라운드 `CONTINUE`, 동일 `commitSha` 재실행 시 라운드 비증가, 4라운드 `HALT_MAX_ROUNDS`(Gemini 미호출), 동일 지문 2회 `HALT_REPEATED_ERROR`(pre-LLM 및 post-LLM 모두 검증), `[]` 빈 지문 무오탐
     - **서킷 브레이커**: `origin/main` 정상 `CLOSED`, `Revert "..."` 감지 시 `OPEN`(`autoMergeEligible: false`), 유효 `CIRCUIT_RESET_SHA` 이후 `CLOSED`, 비조상/무효 `CIRCUIT_RESET_SHA` 및 `origin/main` 미존재 시 Fail-Closed `OPEN`
     - **코멘트 스푸핑·마커·페이징**: 타 사용자 위조 마커 코멘트 무시, 다중 페이지 조회에서 봇 코멘트 정확 갱신, Base64URL 잘못된 문자·`16KB` 초과·마커 중복 시 `HALT_CORRUPT_STATE`
     - **증분 Diff & Gemini 보안/보정**: `prevRoundSha` force-push 소실 시 `base...HEAD` 폴백, 락파일 제외·`40KB` UTF-8 안전 절단·민감정보 `[REDACTED]` 선마스킹, Gemini가 Blind Review 질문을 2개 또는 4개 반환하거나 API 오류 발생 시 `tier-2/3` 정확히 3질문 보정, `tier-1`에 Gemini `blocker` 1건 시 `autoMergeEligible: false`
     - **`.coderabbit.yaml` 정적 검증**: v2 스키마 주석, `language: ko-KR`, `!dist/**`, `!package-lock.json`, `!outputs/**` 부정 접두사 존재 검증
     - **CLI Fail-Closed**: 잘못된 플래그, `--post-comment`인데 `--pr` 누락, `--out` 저장소 내부 차단, `--fail-on-halt` 종료코드 확인
2. **로컬 통합 검증**:
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify:design-gate -- --strict-approved`, `npm run check:cheats`
   - 실제 저장소에서 `npm run review:pr -- --base HEAD~1` 무료 정책 모드 실동작 확인
3. **GitHub CI 검증**:
   - 커밋·푸시 후 `ci-gate` 6개 잡 전원 `success` 확인
