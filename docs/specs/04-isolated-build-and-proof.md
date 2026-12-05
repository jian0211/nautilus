# LLD-04: 격리 구현 및 실행 증명 (Git Worktree + Showboat-Style Proof of Work + PR Template)

- **상태**: `Approved` *(Gate 1 독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건 + 인간 최종 승인 GO: 2026-12-02)*
- **대상 단계**: `6단계 SDLC 중 03 격리 구현`
- **상위 요구사항 요약**: GitHub 보드(`Nautilus Dev Board`)에서 선택한 이슈 1건을 `main` 작업 트리와 분리된 Git Worktree 브랜치에서 안전하게 구현하고, 실제 검증 명령을 실행해 Git 커밋 SHA·종료 코드·출력을 캡처한 **Showboat 스타일 실행 증명(Markdown)**을 생성해 `Closes #<번호>`가 포함된 GitHub PR 본문에 첨부한다.
- **적용 범위**: `jian0211/nautilus` 저장소 (향후 범용 템플릿 이식 가능하도록 `package.json` 스크립트·Git 표준 명령만 사용, 외부 Go/Python 바이너리 비의존)
- **제외 범위 (Non-Goals)**: 외부 `simonw/showboat` 바이너리 설치 및 UI 스크린샷 첨부(`showboat image`), 다중 에이전트 병렬 오케스트레이션 자동화, PR 자동 생성/자동 머지(05단계), 교차 AI PR 리뷰 및 Gate 2 Blind Review 질문 자동 생성(05단계 — PR 템플릿에는 05단계용 빈 자리 표시자만 배치), 리포지토리 내 실행 증명 `.md` 파일 영구 커밋

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `docs/specs/04-isolated-build-and-proof.md` | 본 모듈(03단계 격리 구현 및 실행 증명)의 상세설계 문서 |
| `.agents/skills/isolated-build/SKILL.md` | 03단계 실행 매뉴얼 (YAML frontmatter `name`, `description` 필수; 이슈 선행 `Depends On` 완료 확인 → `worktree:create`로 Worktree·의존성 생성 → `Out of Scope` 준수 Red/Green TDD → `proof:run -- --strict-clean` → 인간 확인 후 `Closes #번호` PR 생성, `allow-*` 라벨 자가 부여 금지 → 머지 후 `worktree:clean`) |
| `.github/PULL_REQUEST_TEMPLATE.md` | GitHub PR 표준 양식 (`Closes #<이슈번호>`, 02단계와 정렬된 Risk Tier `tier-1`/`tier-2`/`tier-3` 체크박스, 변경 요약, **Execution Proof (Showboat-Style)** 섹션, 05단계 연계용 **Gate 2 Blind Review 질문 3개** 빈 플레이스홀더 포함) |
| `src/scripts/worktree_manager.ts` | `git worktree list --porcelain` 기반 메인 저장소 루트 해석, 이슈 번호 기반 격리 Worktree 생성(`create` + `npm ci --prefer-offline` 부트스트랩 및 실패 롤백), 목록 조회(`list`), 안전 정리(`clean` — CWD 보호·정확 경계 매칭·머지 선검사) CLI |
| `src/scripts/proof_of_work.ts` | `package.json`의 허용 검증 스크립트를 크로스 플랫폼 실행(`spawnSync`, `--silent`, 타임아웃·버퍼 제한)하고, 민감정보 마스킹·동적 코드펜스 이스케이프·Git SHA·종료 코드를 포함한 Showboat 스타일 Markdown 증명서를 생성하는 CLI(`proof:run`) |
| `src/tests/isolated_build.test.ts` | `worktree_manager`와 `proof_of_work`의 정상·Worktree 내부 재실행·CWD 보호·`issue-1` vs `issue-10` 비충돌·미머지 차단·실패 롤백·민감정보 마스킹·코드펜스 탈출·`--out` 심볼릭 링크/교차 저장소 차단·Fail-Closed CLI 케이스를 검증하는 단위 테스트 (`node:test`) |
| `package.json` | `worktree:create`, `worktree:list`, `worktree:clean`, `proof:run` npm 스크립트 추가 *(보호 경로이므로 PR 머지 시 인간이 `allow-config-change` 라벨 부여)* |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 Git Worktree 관리 스키마 (`WorktreeManager`)
```typescript
export interface WorktreeInfo {
  path: string;          // 정규화된 절대경로
  head: string;
  branch: string | null; // detached HEAD면 null (예: "refs/heads/feat/issue-12-slug")
  isMain: boolean;       // git worktree list --porcelain의 첫 non-bare 엔트리
  isLocked: boolean;
  isPrunable: boolean;
}

export interface ListWorktreesResult {
  passed: boolean;
  mainRepoRoot?: string;
  worktrees: WorktreeInfo[];
  error?: string;
}

export interface CreateWorktreeOptions {
  issueNumber: number;    // 양의 정수 (/^[1-9]\d*$/)
  slug: string;           // /^[a-z0-9][a-z0-9-]{1,40}$/
  baseRef?: string;       // 기본값 "main", 선행 `-` 금지 및 git rev-parse --verify 통과 필수
  skipInstall?: boolean;  // 기본값 false (true 시 npm ci 생략 — 단위 테스트/오프라인용)
}

export interface CreateWorktreeResult {
  passed: boolean;
  branchName?: string;    // "feat/issue-<N>-<slug>"
  worktreePath?: string;  // "<parentOfMainRepo>/<mainRepoDirName>-wt-issue-<N>"
  installedDeps?: boolean;
  error?: string;
}

export interface CleanWorktreeOptions {
  issueNumber: number;    // 양의 정수
  deleteBranch?: boolean; // true 시 기본 `git branch -d`(머지 선검사 통과 필수), --force 시 `-D`
  force?: boolean;        // 기본값 false (미커밋 변경 또는 미머지 브랜치 시 Fail-Closed 차단)
}

export interface CleanWorktreeResult {
  passed: boolean;
  removedPath?: string;
  deletedBranch?: string;
  error?: string;
}
```
- **메인 저장소 루트(`mainRepoRoot`) 해석 규칙**: 현재 `cwd`가 기존 Worktree 내부나 하위 폴더여도 `git worktree list --porcelain`의 첫 non-bare 엔트리를 `mainRepoRoot` SSOT로 사용한다(bare 저장소는 Fail-Closed 차단).
- **정확 경계 매칭 규칙 (`issue-1` vs `issue-10` 충돌 방지)**:
  - Worktree 디렉터리: `path.basename(wt.path) === "${mainRepoDirName}-wt-issue-${N}"`
  - 브랜치 ref: `/^refs\/heads\/feat\/issue-${N}-[a-z0-9-]+$/`

### 2.2 실행 증명 스키마 (`ProofOfWork`) 및 Showboat Markdown 포맷
```typescript
export interface ProofOfWorkOptions {
  scripts?: string[];     // 미지정 시 DEFAULT_PROOF_SCRIPTS
  strictClean?: boolean;  // 기본값 false (true 시 실행 전 Fail-Fast 및 실행 후 clean 재검사)
  outPath?: string;       // 선택: 저장소·모든 Worktree·git-common-dir 외부 파일 경로만 허용
  timeoutMs?: number;     // 스텝별 타임아웃, 기본값 180_000 (3분)
}

export interface ProofStepResult {
  script: string;         // package.json scripts 키
  command: string;        // "npm run --silent <script>"
  exitCode: number;       // spawnSync status ?? 1 (타임아웃/시그널 종료는 non-zero)
  durationMs: number;
  passed: boolean;
  outputTail: string;     // 민감정보 마스킹 후 최대 20줄 / 1500자 이내 tail
}

export interface ProofOfWorkResult {
  passed: boolean;        // 모든 스텝 exitCode === 0 && (!strictClean || !isDirty)
  git: {
    branch: string;
    commitSha: string;    // git rev-parse --short HEAD
    isDirty: boolean;
  };
  generatedAt: string;    // ISO 8601 UTC
  steps: ProofStepResult[];
  markdown: string;       // Showboat 스타일 Markdown 증명서
  writtenPath?: string;
  error?: string;
}
```
- **Showboat 스타일 Markdown 포맷 규칙**:
  - 헤더: `### Execution Proof (Showboat-Style)` + `- Commit / Branch / Working Tree / Verified At` 메타 목록
  - 요약 테이블: `| Script | Exit | Duration | Result |` (셀 내부 `|` 문자는 `\|`로 이스케이프)
  - 상세 출력: `<details><summary>...</summary>` 내부에 `outputTail`에 포함된 최대 연속 백틱 개수보다 1개 더 긴 **동적 코드펜스**(최소 ```` ```` ````)를 사용해 출력 내 ```` ``` ````로 인한 PR 본문 깨짐을 원천 차단한다.

### 2.3 `.github/PULL_REQUEST_TEMPLATE.md` 표준 구조
```markdown
## Linked Issue
Closes #<이슈번호>

## Risk Tier
- [ ] `tier-1` (저위험 — 문서·단순 유틸·테스트 보강)
- [ ] `tier-2` (중위험 — 핵심 로직·비즈니스 규칙 — Gate 2 인간 리뷰)
- [ ] `tier-3` (고위험 — 보안·CI·보호 설정 — Gate 2 인간 리뷰 + `allow-config-change` 라벨)

## Summary & Target Files
- 변경 요약:
- 변경 파일:

## Execution Proof (Showboat-Style)
<!-- `npm run proof:run -- --strict-clean` 출력 결과를 아래에 붙여넣으세요 -->

## Gate 2 Blind Review Questions (Tier 2 · 3 — 05단계용)
<!-- Tier 2·3 PR의 경우 05단계 리뷰 전 핵심 판단 질문 3개를 기록합니다 -->
1.
2.
3.
```

### 2.4 설정 키 · 상수 · `package.json` 스크립트 매핑 · 크로스 플랫폼 규칙
- `DEFAULT_PROOF_SCRIPTS = ['typecheck', 'lint', 'test', 'verify:design-gate', 'check:cheats'] as const` *(CI `ci-gate.yml`의 5개 필수 잡과 1:1 정렬; 외부 API 비용이 발생하는 `verify:e2e`/`eval:agent`는 기본 제외)*
- `FORBIDDEN_PROOF_SCRIPTS = new Set(['proof:run', 'worktree:create', 'worktree:clean', 'tasks:sync'])` *(재귀 호출 및 파괴적·외부 쓰기 스크립트 차단; 스크립트 본문에 `proof_of_work` 또는 `proof:run`이 포함된 간접 재귀도 차단)*
- `SCRIPT_NAME_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,49}$/`
- `PROOF_MAX_OUTPUT_LINES = 20`, `PROOF_MAX_OUTPUT_CHARS = 1500`, `PROOF_MAX_BUFFER_BYTES = 10 * 1024 * 1024`
- **민감정보 마스킹 (`redactSensitiveOutput`, 자르기 전에 먼저 적용)**:
  - Google/Gemini API 키: `AIza[0-9A-Za-z_-]{20,}`
  - GitHub 토큰: `github_pat_[A-Za-z0-9_]{20,}`, `gh[pousr]_[A-Za-z0-9]{20,}`
  - 일반 키/인증 헤더: `sk-[A-Za-z0-9_-]{20,}`, `(?:Bearer|Basic)\s+[A-Za-z0-9._+/=-]{12,}`
  - URL 내 자격증명: `(https?:\/\/)[^\s/@:]+:[^\s/@]+@` → `$1[REDACTED]@`
  - PEM 개인키 블록: `-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----`
  - 환경변수/JSON 키 할당: `(GEMINI_API_KEY|GOOGLE_GENAI_API_KEY|GITHUB_TOKEN|GH_TOKEN|[A-Z0-9_]+_(?:API_KEY|SECRET|TOKEN))(\s*[:=]\s*["']?)([^\s"',}]+)` → `$1$2[REDACTED]`
- **크로스 플랫폼 `npm` 실행 규약**: `SCRIPT_NAME_PATTERN`과 `package.json` 키 존재 검증 후, `process.env.npm_execpath`가 존재하면 `spawnSync(process.execPath, [npmExecPath, 'run', '--silent', scriptName])`로 실행(`shell: false` 유지)하고, 미존재 시 Windows는 `npm.cmd`(`shell: true`), Unix는 `npm`(`shell: false`)로 폴백한다.
- **`package.json` 스크립트 매핑**:
  - `"worktree:create": "npm run build && node dist/scripts/worktree_manager.js create"`
  - `"worktree:list": "npm run build && node dist/scripts/worktree_manager.js list"`
  - `"worktree:clean": "npm run build && node dist/scripts/worktree_manager.js clean"`
  - `"proof:run": "npm run build && node dist/scripts/proof_of_work.js"` *(독립 스크립트 재사용성을 우선해 각 스크립트의 자체 `build`를 유지하며, 향후 속도 필요 시 별도 내부 타깃 분리 검토)*
- **CLI 트리거**:
  - `npm run worktree:create -- --issue <N> --slug <kebab-slug> [--base <ref>] [--skip-install]`
  - `npm run worktree:list` *(알 수 없는 플래그 전달 시 `exit 1`)*
  - `npm run worktree:clean -- --issue <N> [--delete-branch] [--force]`
  - `npm run proof:run -- [--scripts typecheck,lint,test] [--strict-clean] [--out /tmp/proof.md]`

### 2.5 워크플로 트리거 조건 (02단계 ↔ 03단계 ↔ 05단계 연결)
1. **이슈 착수**: `Nautilus Dev Board`에서 `Todo` 이슈 1건 선택 → 이슈 본문의 `Depends On` 선행 이슈 완료 여부 확인 → `worktree:create`로 격리 Worktree 및 `node_modules` 준비.
2. **구현 및 실행 증명**: 이슈의 `Out of Scope` 준수 하에 Red/Green TDD 구현 → `Verification Command` 및 `npm run proof:run -- --strict-clean` 실행.
3. **PR 생성**: 인간 확인 후 `.github/PULL_REQUEST_TEMPLATE.md`에 `Closes #<N>`과 실행 증명 Markdown을 채워 PR 생성(`allow-config-change`/`allow-test-deletion` 라벨은 에이전트 자가 부여 금지, 인간만 부여).
4. **머지 후 정리**: PR 머지 및 로컬 `git pull` 후 메인 저장소 루트에서 `npm run worktree:clean -- --issue <N> --delete-branch` 실행(GitHub Squash/Rebase 머지된 브랜치는 인간 확인 후 `--force` 사용).

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 조건
1. **Worktree 안전 차단 (`worktree_manager`)**:
   - 미지원 서브커맨드/알 수 없는 플래그, 양의 정수가 아닌 `--issue`, 정규식 불일치 `--slug`, 선행 `-` 포함 `--base`, 존재하지 않는 `--base` ref, bare 저장소 시 `exit 1`.
   - `worktree:create` 시 대상 디렉터리 존재, 대상 브랜치 존재, 또는 동일 이슈 번호의 기존 로컬 브랜치(`refs/heads/feat/issue-<N>-*`) 존재 시 `exit 1`.
   - `worktree:clean` Preflight에서 ① 메인 Worktree 삭제 시도, ② 현재 `realpath(process.cwd())`가 삭제 대상 Worktree 내부인 경우, ③ 대상 Worktree에 미커밋 변경 존재(`!force`), ④ `--delete-branch` 시 브랜치가 `refs/heads/feat/issue-<N>-*` 패턴 불일치/detached HEAD이거나(`!force`) `git merge-base --is-ancestor <branch> HEAD` 미충족 시 Worktree 삭제 전에 즉시 `exit 1`.
2. **실행 증명 안전 차단 (`proof_of_work`)**:
   - 알 수 없는 플래그, `--scripts` 빈 값·빈 토큰(`typecheck,,lint`)·중복, `SCRIPT_NAME_PATTERN` 위반, `package.json` 미등록 스크립트, `FORBIDDEN_PROOF_SCRIPTS` 또는 간접 재귀(`proof:run`/`proof_of_work` 포함 본문) 시 `exit 1`.
   - `.agents/hooks.json` 누락·파싱 실패(Fail-Closed) 또는 스크립트 본문이 `blockedCommandPatterns`에 매치 시 `exit 1`.
   - 현재 Worktree에 `node_modules`가 없으면 스크립트 실행 전 즉시 안내 메시지와 함께 `exit 1`.
   - `--strict-clean` 지정 시 실행 전(Fail-Fast) 또는 실행 후 `git status --porcelain`이 비어 있지 않으면 `exit 1`.
   - `--out <path>`: 실행 전 검증에서 대상 파일이 심볼릭 링크(`lstat`)이거나, 가장 가까운 기존 조상 디렉터리를 `realpathSync`로 해석한 최종 경로가 `mainRepoRoot`, 현재 `worktreeRoot`, `gitCommonDir`, 또는 등록된 모든 Worktree 중 어느 하나의 내부(`target === dir || target.startsWith(dir + sep)`)이면 즉시 `exit 1`. (스텝 실패 시에도 안전 경로인 `--out`에는 실패 증명 Markdown을 기록하고 `exit 1` 반환)

### 3.2 예외 및 단계별 롤백 처리
- **`worktree:create` 단계별 롤백**:
  - `git worktree add` 자체가 실패하면 `git worktree prune` 후 생성 시도된 잔여 디렉터리가 있을 때만 정리하고 `exit 1`.
  - `git worktree add` 성공 후 `npm ci --prefer-offline`가 실패하면, 방금 만든 Worktree를 `git worktree remove --force`로 제거하고 `git worktree prune` 및 방금 생성한 신규 브랜치(`branchName`)를 `git branch -D`로 원상 복구한 뒤 `exit 1`을 반환한다(반쪽 Worktree 방치 방지).
- **Squash/Rebase 머지 정리**: `worktree:clean --delete-branch`에서 `git branch -d` 선검사가 실패하면 *"로컬 `main`을 `git pull`하거나, Squash/Rebase 머지 확인 후 `--force`로 삭제하세요"*를 안내하고 Worktree를 건드리지 않는다.

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위 테스트 (`npm test`)**:
   - `src/tests/isolated_build.test.ts`에서 임시 Git 저장소(`os.tmpdir()`)를 사용해 아래 케이스 검증:
     - `worktree_manager`: `create`(`--skip-install`) 정상 생성 및 `list`(`isMain`/`isLocked`/`isPrunable`) 조회, 기존 Worktree 내부에서 `worktree:create` 실행 시 `mainRepoRoot` 기준 형제 경로 생성(중첩 방지), `issue-1` vs `issue-10` 경계 비충돌, 동일 이슈 기존 브랜치 중복 차단, 현재 CWD가 삭제 대상 Worktree 내부일 때 `worktree:clean` 차단, 미커밋 파일 존재 시 `clean` 차단 및 `--force` 정리, 미머지 브랜치 `--delete-branch` Preflight 차단(Worktree 보존 확인) vs 머지된 브랜치 정상 삭제, 잘못된 `--issue`/`--slug`/`--base`/알 수 없는 플래그 Fail-Closed
     - `proof_of_work`: 유효 스크립트 실행 및 Showboat Markdown(SHA·테이블·동적 펜스) 렌더링, 출력 내 ```` ``` ```` 포함 시 코드펜스 탈출 방어, 실패 스크립트 시 `passed: false` + 실패 출력 캡처, 존재하지 않는 스크립트·빈 토큰·재귀·위험 스크립트·손상된 `hooks.json`·`node_modules` 부재 차단, 확장 민감정보(`AIza...`, `GOOGLE_GENAI_API_KEY=...`, `github_pat_...`, `Bearer ...+=/`, `https://user:pass@...`, PEM 키) `[REDACTED]` 마스킹, `--strict-clean` 실행 전/후 dirty 차단, `--out`의 저장소 내부·조상 심볼릭 링크 탈출·다른 Worktree 교차 쓰기 차단
2. **로컬 통합 검증**:
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify:design-gate -- --strict-approved`, `npm run check:cheats`
   - 실제 저장소에서 `npm run worktree:list` 및 `npm run proof:run -- --scripts typecheck,lint` 실동작 확인
3. **GitHub CI 검증**:
   - 커밋·푸시 후 `ci-gate` 6개 잡 전원 `success` 확인
