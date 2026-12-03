# LLD-06: 학습 · 환류 및 개발 시스템 메타 평가 (1분 이해 카드 · 주간 퀴즈 · `/learn` · `doc-gardening` · 메타 평가)

- **상태**: `Approved` *(Gate 1 독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건·warning 0건 + 인간 최종 승인 GO: 2026-12-03)*
- **대상 단계**: `6단계 SDLC 중 06 학습 · 환류`
- **상위 요구사항 요약**: AI 고속 개발로 발생하는 인지 부채(코드를 이해하지 못한 채 머지)와 의도 부채(문서·규칙과 실제 코드의 괴리)를 방어한다. ① Tier 1 PR용 **1분 이해 카드**(80% ASD-STE100 간결 문체 적용), ② 최근 `origin/main` 변경 기반 **주간 30분 퀴즈**(단순 암기 금지, 실패 추적·판단 원칙 중심), ③ 세션 종료 **`/learn` 환류 스킬**, ④ **주간 `doc-gardening` 문서 동기화·규칙 가지치기 점검**, ⑤ **개발 시스템 메타 평가**(스킬 정적 검사, frontmatter 동적 추출 기반 결정론적 트리거 회귀 테스트, Revert율 추적)를 구축한다.
- **적용 범위**: `jian0211/nautilus` 저장소 (범용 템플릿 이식을 위해 `@google/adk` 제품 런타임에 비의존 — 표준 Node `fetch` + `zod` + `git`/`gh`만 사용)
- **제외 범위 (Non-Goals)**: 개별 프로덕트(Sonar) 전용 `V1~V4`/`B1~B4`/`S1~S4` 평가 루브릭 혼입, `cards/**` 또는 저장소 내부에 개인 학습 기록 자동 커밋, `main` 브랜치 자동 직접 커밋·머지, 외부 유료 평가 SaaS(Promptfoo 클라우드 등) 강제 의존, 기존 `pr-review.yml`에 `learn:card` 자동 삽입(추후 별도 판단)

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `docs/specs/06-learning-and-feedback-loop.md` | 본 모듈(06단계 학습 · 환류 및 개발 시스템 메타 평가)의 상세설계 문서 |
| `docs/adr/0004-learning-feedback-and-doc-gardening.md` | 0원 결정론적 학습·정원사 코어 + 선택적 Paid Gemini 보강, 주간 GitHub Issue 다이제스트 방식, frontmatter 동적 추출 트리거 회귀 테스트 채택 결정 기록(MADR 4.0) |
| `.agents/skills/learn-feedback/SKILL.md` | 06단계 실행 매뉴얼 (YAML frontmatter `name`, `description` 필수; 세션 종료 `/learn` 환류 절차, 1분 이해 카드 점검, 주간 30분 퀴즈, `doc-gardening` 및 규칙 가지치기 후 인간 승인 반영 절차) |
| `src/scripts/learning_digest.ts` | ① `card` 서브커맨드: PR Diff 기반 **1분 이해 카드** 생성 및 ASD-STE100 간결도(`>= 80%`) 검증·폴백, ② `quiz` 서브커맨드: 최근 N일 `origin/main` 커밋 기반 **주간 30분 퀴즈**(정상 경로·실패 추적·판단 원칙 3~5문항 + 접이식 해설) 생성, ③ `post-digest` 서브커맨드: 주간 정원사·메타 평가·퀴즈 리포트를 단일 멱등 GitHub Issue(`<!-- nautilus-weekly-digest: YYYY-Www -->`)로 안전 게시(기본 `--dry-run`) |
| `src/scripts/doc_gardening.ts` | 주간 문서 정원사(`npm run doc:garden`): 활성 문서의 깨진 로컬 마크다운 링크·심볼릭 링크 탈출(유효/dangling 포함) 탐지, 실행 가이드의 존재하지 않는 `npm run` 참조 탐지, `.agents/hooks.json` 존재하지 않는 보호 경로 탐지, `.agents/rules/` 토큰 예산(`>= 70%` 경고)·`AGENTS.md` 줄 수(`>= 85줄` 경고)·`git log` 기준 14일 이상 방치된 미승인 설계서 경고 리포트 생성 |
| `src/scripts/meta_eval.ts` | 개발 시스템 메타 평가기(`npm run meta:eval`): ① `.agents/skills/` 심볼릭 링크 차단 및 `SKILL.md` 전수 정적 검사(frontmatter `name === dirName`, `description >= 20자`, 본문 `>= 100B`, 참조 `npm run` 실존), ② 오직 `SKILL.md` frontmatter에서 동적 추출한 토큰만 사용하는 결정론적 트리거 회귀 테스트(13건: 5개 스킬×2 + 네거티브 3건), ③ `origin/main` 최근 30커밋 `Revert`율(`<= 20%`) 및 안전망 건강도 집계 |
| `src/scripts/proof_of_work.ts` | 기승인 `validateSafeOutPath`의 dangling 심볼릭 링크 선검사 보강(`existsSync` 대신 `lstatSync` 직접 검사 — Gate 1 면제 버그 수정) |
| `.github/workflows/weekly-gardening.yml` | 매주 월요일 00:00 UTC(`0 0 * * 1`) 및 수동(`workflow_dispatch`) 실행 워크플로 *(보호 경로 — `contents: read`, `issues: write`, `timeout-minutes: 15`, `concurrency` 직렬화, 1회 빌드, 종료 코드 캡처 후 `post-digest` 선게시 및 최종 알람 전파)* |
| `.agents/hooks.json` | `protectedConfigPaths`에 `src/scripts/learning_digest.ts`, `src/scripts/doc_gardening.ts`, `src/scripts/meta_eval.ts` 추가 *(보호 경로 — PR 시 인간 `allow-config-change` 라벨 필요)* |
| `package.json` | `learn:card`, `learn:quiz`, `learn:digest`, `doc:garden`, `meta:eval` npm 스크립트 추가 *(보호 경로 — PR 시 인간 `allow-config-change` 라벨 필요)* |
| `src/tests/learning_feedback.test.ts` | 1분 이해 카드·ASD-STE100 80% 검사·Gemini STE100 미달 폴백·빈 Diff·`blockedFilePatterns` 제외, 주간 퀴즈·Mock Gemini 폴백·민감정보 마스킹, `doc:garden` 깨진 링크·디렉터리 링크·dangling 심볼릭 링크·유령 스크립트·가지치기 경고, `meta:eval` 동적 트리거 회귀·동점 차단·심볼릭 링크·Revert율 판정, `post-digest` PR 제외·페이징·마커 인젝션 무력화·중복 Fail-Closed·ISO 주차 연도 경계, `validateSafeOutPath` dangling 심볼릭 링크 차단 단위·통합 테스트 (`node:test`) |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 1분 이해 카드 · 주간 30분 퀴즈 · 주간 다이제스트 스키마 (`src/scripts/learning_digest.ts`)
```typescript
export interface Ste100CheckResult {
  totalSentences: number;
  compliantSentences: number;
  ratio: number;                 // totalSentences === 0 ? 1 : compliantSentences / totalSentences
  passed: boolean;               // ratio >= 0.80
  violations: string[];          // 20어절 초과 또는 금지 완곡어 포함 문장 목록
}

export interface OneMinuteCard {
  tier: 'tier-1' | 'tier-2' | 'tier-3';
  baseRef: string;
  headSha: string;
  headline: string;              // 1문장 핵심 결론 (20어절 이내)
  whyChanged: string;            // 변경 이유 1~2문장
  keyFiles: string[];            // 최대 5개 핵심 변경 파일
  verificationSummary: string;   // 검증 방법 1문장
  rollbackHint: string;          // 롤백 방법 1문장
  ste100: Ste100CheckResult;
  usedGemini: boolean;
  fallbackNotice?: string;
}

export type QuizQuestionType = 'normal-path' | 'failure-trace' | 'principle-impact';

export interface WeeklyQuizQuestion {
  type: QuizQuestionType;
  relatedFiles: string[];
  question: string;
  choices: [string, string, string];
  correctIndex: 0 | 1 | 2;
  explanation: string;
}

export interface WeeklyQuizDigest {
  ref: string;
  days: number;
  commitCount: number;
  revertCount: number;
  changedFiles: string[];
  questions: WeeklyQuizQuestion[]; // 3~5문항 (단순 약어·용어 암기 금지)
  usedGemini: boolean;
  fallbackNotice?: string;
}

export interface LearningEnricher {
  enrichCard(input: {
    baseSummary: OneMinuteCard;
    redactedDiff: string;
  }): Promise<{ headline: string; whyChanged: string; verificationSummary: string; rollbackHint: string }>;
  enrichQuiz(input: {
    ref: string;
    days: number;
    commits: Array<{ sha: string; subject: string }>;
    changedFiles: string[];
  }): Promise<WeeklyQuizQuestion[]>;
}

export interface WeeklyIssueRecord {
  number: number;
  title: string;
  authorLogin: string;
  body: string;
  isPullRequest: boolean;
}

export interface WeeklyDigestIssueClient {
  getTrustedAuthors(): string[]; // GITHUB_ACTIONS==='true' -> ['github-actions[bot]']; 로컬 -> ['github-actions[bot]', localLogin]
  listOpenIssues(repo: string): WeeklyIssueRecord[]; // REST --paginate --slurp 후 !item.pull_request 필터
  createIssue(repo: string, title: string, body: string): number;
  updateIssue(repo: string, issueNumber: number, title: string, body: string): void;
}
```

### 2.2 문서 정원사 & 규칙 가지치기 스키마 (`src/scripts/doc_gardening.ts`)
```typescript
export type GardenSeverity = 'error' | 'warning';

export interface GardenFinding {
  severity: GardenSeverity;
  ruleId:
    | 'BROKEN_LOCAL_LINK'
    | 'SYMLINK_ESCAPE'
    | 'MISSING_NPM_SCRIPT'
    | 'MISSING_PROTECTED_PATH'
    | 'RULES_BUDGET_HIGH'
    | 'AGENTS_MD_NEAR_LIMIT'
    | 'STALE_UNAPPROVED_SPEC';
  file: string;
  line?: number;
  detail: string;
}

export interface DocGardeningReport {
  passed: boolean;          // 기본: errorCount === 0, --strict: errorCount === 0 && warningCount === 0
  checkedDocs: number;
  checkedLinks: number;
  checkedScripts: number;
  rulesEstimatedTokens: number;
  rulesBudgetRatio: number; // rulesEstimatedTokens / 20_000
  agentsMdLines: number;
  errorCount: number;
  warningCount: number;
  findings: GardenFinding[];
  markdown: string;
}
```

### 2.3 개발 시스템 메타 평가 스키마 (`src/scripts/meta_eval.ts`)
```typescript
export interface ParsedSkillFrontmatter {
  dirName: string;
  skillName: string;
  description: string;
  body: string;
  tokens: Set<string>; // 오직 SKILL.md frontmatter(name + description)에서만 동적 추출
}

export interface SkillAuditItem {
  dirName: string;
  skillName: string | null;
  descriptionLength: number;
  passed: boolean;
  issues: string[];
}

export interface TriggerRegressionCase {
  id: string;
  prompt: string;
  expectedSkill: string | null; // null이면 어떤 스킬에도 매칭되지 않아야 함(오트리거 검증)
}

export interface TriggerRegressionResult {
  caseId: string;
  prompt: string;
  expectedSkill: string | null;
  matchedSkill: string | null;
  score: number;
  passed: boolean;
}

export interface MetaEvalReport {
  passed: boolean; // 모든 스킬 정적 검사 PASS && 트리거 회귀 100% PASS && totalCommits > 0 && revertRate <= MAX_REVERT_RATE
  skills: SkillAuditItem[];
  triggerRegressions: TriggerRegressionResult[];
  revertMetrics: {
    checkedRef: string;
    totalCommits: number;
    revertCommits: number;
    revertRate: number;
    maxAllowedRevertRate: number; // 0.20 (20%)
  };
  specHealth: {
    totalSpecs: number;
    approvedSpecs: number;
    rulesTokenUsageRatio: number;
  };
  markdown: string;
}
```

### 2.4 설정 키 · 스캔 범위 · 라우팅 규칙 · CLI 계약
- **ASD-STE100 간결도 상수 & 문장 분리**:
  - `STE100_MIN_RATIO = 0.80`, `STE100_MAX_WORDS_PER_SENTENCE = 20`, 금지 추측 완곡어 `/(?:아마도|일반적으로|일지도|어느 정도|대체로|보통은)/`
  - 문장 분리 전 파일명·버전·소수점(`word.ext`, `0.80` 등 `[A-Za-z0-9_]\.[A-Za-z0-9_]`) 내부의 마침표를 보호해 오분리를 방지한다.
  - `--with-gemini` 보강 결과가 `ste100.passed === false`이면 보강 결과를 폐기하고 결정론적 기본 카드(`ste100.passed === true`)로 폴백하며 `fallbackNotice`를 남긴다.
- **문서 정원사 (`doc:garden`) 스캔 범위 및 상수**:
  - **로컬 링크·심볼릭 링크 검사 대상(활성 시스템 문서 고정)**: `AGENTS.md`, `README.md`, `docs/specs/*.md`, `docs/adr/*.md`, `.agents/rules/*.md`, `.agents/skills/*/SKILL.md`, `.github/**/*.md` (과거 스파이크 이력 `SPIKE_LOG.md`, 제품 문서, `.gitignore` 경로인 `cards/`·`logs/`·`node_modules/`·`dist/`는 명시 제외).
  - **로컬 링크 처리 규칙**: 펜스 코드블록(` ``` ` / ` ~~~ `)과 인라인 코드(`` `...` ``) 내부는 무시한다. `#anchor` 단독, `http://`, `https://`, `mailto:`, `file://`, `conversation://`, `<placeholder>`는 건너뛴다. 대상 경로에서 `#fragment`와 `?query`를 제거한 뒤 마크다운 파일 부모 디렉터리 기준으로 해석하며, 파일뿐 아니라 존재하는 디렉터리 경로(`../cards` 등)도 유효로 인정한다. 디렉터리 순회 시 심볼릭 링크 디렉터리 진입을 차단(`SYMLINK_ESCAPE`)하고, 링크 대상은 `lstat` + 조상 `realpathSync`로 유효/dangling 외부 심볼릭 링크 모두 `SYMLINK_ESCAPE`로 분류한다.
  - **`npm run` 스크립트 참조 검사 대상(실행 가이드 고정)**: `AGENTS.md`, `README.md`, `.agents/skills/*/SKILL.md`의 셸/무언어 코드 펜스(`bash`, `sh`, `shell`, `zsh`, 빈 언어) 및 인라인 코드를 검사한다(`docs/specs/*.md`·`docs/adr/*.md`의 가상 예시 문구와 분리). `npm run` 뒤의 `--silent`/`-s`/`--if-present` 플래그와 `<...>` 플레이스홀더는 무시하고 `Object.hasOwn(pkg.scripts, scriptName)`으로 실존 여부를 검증한다.
  - **경고 임계치 (모든 경계 연산자 `>=` 통일)**:
    - `RULES_WARN_RATIO = 0.70` (`rulesBudgetRatio >= 0.70` 시 `RULES_BUDGET_HIGH`)
    - `AGENTS_MD_WARN_LINES = 85` (`agentsMdLines >= 85` 시 `AGENTS_MD_NEAR_LIMIT`)
    - `STALE_SPEC_WARN_DAYS = 14` (`Draft`/`Audited` 설계서의 `git log -1 --format=%ct -- <file>` 기준 경과 일수 `>= 14`일 시 `STALE_UNAPPROVED_SPEC`; 미커밋 신규 파일은 0일 취급)
- **메타 평가 (`meta:eval`) 정적 검사 · 동적 트리거 회귀 · Revert율**:
  - `.agents/skills` 루트, 각 스킬 디렉터리, 내부 파일 전체에 `lstat` 심볼릭 링크 차단을 적용한다.
  - YAML frontmatter 파서는 최상단 `---` 블록의 단일행(따옴표·값 내부 콜론 포함) 및 멀티라인(`>` / `|`) `name`·`description`을 파싱한다. `name`은 `/^[a-z0-9-]+$/` 및 `name === dirName`, `description.length >= 20`, 본문 `>= 100` bytes, `SKILL.md` 내 모든 `npm run` 참조 실존을 검증한다.
  - **트리거 라우팅 매처(하드코딩 금지)**: 각 스킬의 `SKILL.md` frontmatter `name`과 `description`에서 동적으로 추출한 정규화 토큰(한글·영문 2자 이상, `-`/`/` 분리 토큰 포함, 조사/불용어 제거)만으로 프롬프트를 채점한다(`exactTokenHit * 2` + `stemSubstringHit * 1`, 쿼리 토큰당 최대 2점 상한). `MIN_TRIGGER_SCORE = 3`, 최고점 동점 시 `null` 반환(Fail-Closed). 내장 `SKILL_TRIGGER_CASES`는 5개 스킬 각 2건(10건) + 비관련 네거티브 3건 = 총 13건 이상을 검증한다.
  - **Revert율**: `origin/main`(원격 미존재 시 `main` 폴백) 최근 `META_REVERT_LOOKBACK_COMMITS = 30`커밋에서 `/^Revert\s+"/i` 매치 수를 집계한다. `totalCommits === 0`이거나 `origin/main`·`main` 모두 조회 실패 시 Fail-Closed(`passed: false`, `exit 1`). `1..29`커밋일 때는 실제 `totalCommits` 분모로 `revertRate = revertCommits / totalCommits`를 계산하며 `MAX_ALLOWED_REVERT_RATE = 0.20` 이하일 때 통과한다.
- **Paid Gemini 선택 보강 (`--with-gemini`) 및 프롬프트 보안**:
  - `GEMINI_API_KEY?.trim()`이 있을 때만 호출하며, `GEMINI_REVIEW_MODEL` 검증(`/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`), `x-goog-api-key` 헤더, `AbortSignal.timeout(60_000)`, Zod 검증을 적용한다.
  - `learn:card` Diff는 락파일·바이너리·`hooks.json` `blockedFilePatterns` 매치 파일을 모두 제외하고, `redactSensitiveOutput` 선마스킹 + `</untrusted_` 태그 무력화 + `24_000` UTF-8 바이트 안전 절단 후 `<untrusted_pr_diff>` 경계로 전달한다.
  - `learn:quiz` 커밋 제목/파일 목록도 `redactSensitiveOutput` + `</untrusted_` 무력화 + `24_000` UTF-8 바이트 안전 절단 후 `<untrusted_git_history>` 경계로 전달한다.
- **ISO 8601 UTC 주차 & `post-digest` 이슈 게시 계약**:
  - 주차 문자열 `YYYY-Www`는 UTC 목요일 기준 ISO 8601 week-year 알고리즘으로 계산한다(예: `2024-12-30` → `2025-W01`).
  - 마커: `<!-- nautilus-weekly-digest: YYYY-Www -->` (단독 행) / 제목: `[Weekly Digest] YYYY-Www 학습 · 문서 정원사 · 메타 평가`
  - 조회: `gh api --paginate --slurp "repos/${repo}/issues?state=open&per_page=100"` 결과를 평탄화하고 `!item.pull_request`로 PR을 제외한 뒤, 신뢰 작성자(`GITHUB_ACTIONS==='true'`이면 `github-actions[bot]`만, 로컬은 `github-actions[bot]` + 인증 사용자)이면서 제목 접두사 `[Weekly Digest] `와 해당 주차 단독 행 마커를 가진 이슈만 매칭한다.
  - 조립 전 입력 리포트 텍스트에서 기존 `nautilus-weekly-digest` 마커 패턴을 모두 제거(`[STRIPPED_DIGEST_MARKER]`)하고 `redactSensitiveOutput`을 적용한 뒤 맨 하단에 정규 마커 1개만 부착한다.
- **CLI 플래그 표 (`package.json` 스크립트 & `--out` 선기록 보장)**:
  - `npm run learn:card -- --base <sha|ref> [--with-gemini] [--out /tmp/card.md]`
  - `npm run learn:quiz -- [--days 1..90] [--ref <ref>] [--with-gemini] [--out /tmp/quiz.md]`
  - `npm run learn:digest -- [--garden-file <path>] [--meta-file <path>] [--quiz-file <path>] [--repo <owner/repo>] [--week YYYY-Www] [--dry-run | --apply] [--out /tmp/digest.md]` *(기본값 `--dry-run`, `--dry-run`과 `--apply` 동시 지정 차단)*
  - `npm run doc:garden -- [--strict] [--json] [--out /tmp/garden.md]`
  - `npm run meta:eval -- [--json] [--out /tmp/meta.md]`
  - 모든 CLI는 `--out`을 `validateSafeOutPath`(dangling 심볼릭 링크 차단 보강 포함)로 선검증하며, 진단 실패(`exit 1`) 시에도 유효한 `--out` 경로에는 리포트를 먼저 저장한 뒤 종료한다.

### 2.5 트리거 조건 (`.github/workflows/weekly-gardening.yml`)
- `on`: `schedule: [{ cron: '0 0 * * 1' }]` (매주 월요일 00:00 UTC) + `workflow_dispatch`
- `permissions: { contents: read, issues: write }` *(최소 권한 — `main` 브랜치 쓰기 권한 없음)*
- `concurrency: { group: weekly-gardening, cancel-in-progress: false }`
- `timeout-minutes: 15`
- 스텝:
  1. `actions/checkout@v7` (`fetch-depth: 0`) → `git fetch --no-tags origin +main:refs/remotes/origin/main`
  2. `actions/setup-node@v7` (`node-version: '22'`, `cache: 'npm'`) → `npm ci` → `npm run build` *(1회 빌드)*
  3. 진단 3종을 종료 코드 캡처 방식으로 순차 실행 (`GARDEN_EXIT=0`, `META_EXIT=0`, `QUIZ_EXIT=0`, 실패 시에도 `/tmp/*.md` 선기록 보장; `GEMINI_API_KEY` 존재 시 `quiz`에 `--with-gemini` 전달, `env`: `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}`, `GEMINI_REVIEW_MODEL: ${{ vars.GEMINI_REVIEW_MODEL }}`)
  4. `node dist/scripts/learning_digest.js post-digest --garden-file /tmp/doc-garden.md --meta-file /tmp/meta-eval.md --quiz-file /tmp/weekly-quiz.md --repo "${{ github.repository }}" --apply` 실행 *(진단 실패 여부와 무관하게 주간 이슈에 실패 내역 반드시 보고; 누락된 입력 파일은 섹션 내 오류 안내로 안전 대체)*
  5. 최종 스텝에서 `GARDEN_EXIT != 0 || META_EXIT != 0 || QUIZ_EXIT != 0`이면 `exit 1`로 워크플로 알람 발생.

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 및 종료 코드 규칙
1. **CLI 인자·경로 오류**: 알 수 없는 서브커맨드/플래그, `--base` 무효, `--days` 범위 이탈(`1..90` 외), `--week` 형식 오류(`/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/` 외), `--dry-run`+`--apply` 동시 지정, `--out`이 저장소/Worktree 내부 또는 유효/dangling 심볼릭 링크일 때 실행 전 즉시 **`exit 1`** 차단한다.
2. **문서 정원사 (`doc:garden`)**:
   - `BROKEN_LOCAL_LINK`, `SYMLINK_ESCAPE`, `MISSING_NPM_SCRIPT`, `MISSING_PROTECTED_PATH`는 **`error`** 로 분류해 유효한 `--out` 저장 후 **`exit 1`** 을 반환한다.
   - `RULES_BUDGET_HIGH`(`>= 0.70`), `AGENTS_MD_NEAR_LIMIT`(`>= 85줄`), `STALE_UNAPPROVED_SPEC`(`>= 14일`)는 **`warning`** 으로 리포트하며 기본 `exit 0`, `--strict` 지정 시 `exit 1`을 반환한다.
3. **메타 평가 (`meta:eval`)**:
   - `.agents/skills/` 내 심볼릭 링크·`SKILL.md` 누락·frontmatter 오류·유령 `npm run` 참조가 1건이라도 있거나, 트리거 회귀 테스트(13건)가 1건이라도 실패하거나, `totalCommits === 0` 또는 `origin/main`+`main` 조회 실패이거나, `revertRate > 0.20`이면 유효한 `--out` 저장 후 **`exit 1`** 을 반환한다.
4. **학습 다이제스트 (`learn:card` / `learn:quiz` / `learn:digest`)**:
   - `GEMINI_API_KEY` 부재, Gemini API 장애/타임아웃/Zod 불일치, 또는 `learn:card` Gemini 결과의 `ste100.passed === false` 시 민감정보를 마스킹한 경고만 기록하고 **0원 결정론적 결과로 안전 폴백(`exit 0`)** 한다.
   - `learn:card` 빈 Diff는 변경 없음 1분 카드로 정상 출력(`exit 0`), `learn:quiz` 커밋 0건은 핵심 안전장치 복습 3문항으로 정상 출력(`exit 0`).
   - `learn:digest`(`post-digest`)는 동일 주차 신뢰 이슈가 2건 이상이거나 매칭 이슈 내 마커가 2개 이상이거나 GitHub API 오류가 발생하면 Fail-Closed **`exit 1`** 을 반환한다.

### 3.2 롤백 및 비활성화 절차
- **주간 워크플로 중단**: `.github/workflows/weekly-gardening.yml`의 `schedule` 트리거를 제거하거나 GitHub Actions UI에서 워크플로를 Disable하면 즉시 중단된다(보호 경로 변경은 인간 승인 PR 필요).
- **규칙 가지치기 롤백**: `.agents/skills/learn-feedback/SKILL.md` 절차에 따라 규칙·문서 수정은 절대 자동 직접 커밋하지 않고 별도 브랜치/PR로 제안해 인간이 승인·머지하며, 문제 시 단일 `git revert`로 복구한다.

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위·통합 테스트 (`npm test`)**:
   - `src/tests/learning_feedback.test.ts`에서 네트워크·외부 API 없이 임시 Git 저장소 + Mock `LearningEnricher` + Mock `WeeklyDigestIssueClient`로 아래 케이스 검증:
     - **1분 이해 카드 & ASD-STE100**: 파일명 마침표 보호 문장 분리, 20어절 초과·추측 완곡어 감지 및 `ratio >= 0.80` 판정, 빈 Diff 처리, `blockedFilePatterns`·락파일 Diff 제외, Mock Gemini 보강·STE100 미달 폴백·API 장애 폴백 + 민감정보 `[REDACTED]` 마스킹
     - **주간 30분 퀴즈**: 임시 Git 저장소 최근 커밋 기반 3유형(정상 경로·실패 추적·판단 원칙) 퀴즈 생성 및 `<details>` 해설 포함, 커밋 0건 폴백, `--days 0`/`--days 91` Fail-Closed 차단, Mock Gemini 보강·실패 폴백·프롬프트 경계 이스케이프
     - **문서 정원사 (`doc:garden`)**: 정상 저장소 통과, 깨진 상대 링크·디렉터리 링크 허용·유효/dangling 외부 심볼릭 링크·존재하지 않는 npm 스크립트 참조·존재하지 않는 `hooks.json` 보호 경로 감지(`error`, `exit 1` 및 `--out` 선기록), 코드 펜스 내부 링크 무시, `AGENTS.md >= 85줄`·규칙 토큰 `>= 70%`·14일 방치 `Draft` `warning`(`--strict` 시 `exit 1`)
     - **메타 평가 (`meta:eval`)**: 실제 저장소 5개 스킬(`design-gate`, `task-manager`, `isolated-build`, `pr-review-gate`, `learn-feedback`) 전수 정적 검사 + 13건 동적 frontmatter 트리거 회귀 테스트(네거티브 3건 포함) 100% PASS, 폴더명 불일치·동점 `null` 차단·심볼릭 링크·유령 스크립트·Revert율 `> 20%`·커밋 0건 Fail-Closed 검증
     - **주간 다이제스트 멱등 게시 (`post-digest`) & ISO 주차**: `2024-12-30` → `2025-W01` ISO UTC 주차 경계, `--dry-run` 쓰기 0건, PR 혼입(`isPullRequest: true`) 제외, 타 사용자 위조 마커 이슈 무시, 입력 리포트 내 마커 인젝션 무력화, 중복 신뢰 이슈/마커 Fail-Closed, 기존 봇 이슈 `PATCH` 갱신 및 신규 `POST` 생성
     - **보안·CLI Fail-Closed**: `validateSafeOutPath`의 dangling 심볼릭 링크 차단, 알 수 없는 서브커맨드/플래그, `--dry-run`+`--apply` 동시 지정, 저장소 내부 `--out` 차단 확인
2. **로컬 통합 검증**:
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify:design-gate -- --strict-approved`, `npm run check:cheats`
   - 실제 저장소에서 `npm run doc:garden`, `npm run meta:eval`, `npm run learn:card -- --base HEAD~1`, `npm run learn:quiz -- --days 7`, `npm run learn:digest -- --dry-run` 실동작 확인
3. **GitHub CI 검증**:
   - 커밋·푸시 후 `ci-gate` 6개 잡 전원 `success` 확인
