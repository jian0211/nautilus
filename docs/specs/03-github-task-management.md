# LLD-03: GitHub 태스크 관리 (Task Lint + `gh issue` + Projects v2 칸반 연동)

- **상태**: `Approved` *(Gate 1 독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건 + 딥서치 반영 및 인간 최종 승인 GO: 2026-12-01)*
- **대상 단계**: `6단계 SDLC 중 02 GitHub 태스크 관리`
- **상위 요구사항 요약**: 승인된 상세설계(`Approved` LLD)를 150~200줄 이하의 수직 슬라이스 작업으로 분해하고, 내장 `Task Lint`로 품질·크기·확산도·의존성을 검증한 뒤, 초기 `--dry-run` 확인을 거쳐 GitHub 이슈(`gh issue`)와 GitHub Projects v2 칸반 보드(`Nautilus Dev Board`)에 멱등하게 등록한다. 작업 상태의 단일 진실 소스(SSOT)는 GitHub 이슈·칸반 보드이며 리포지토리에 태스크 목록 파일을 커밋하지 않는다.
- **적용 범위**: `jian0211/nautilus` 저장소 및 연결된 GitHub Projects v2 칸반 보드 (저장소·보드 정보는 CLI 인자/환경변수로 주입해 향후 범용 템플릿 이식 가능)
- **제외 범위 (Non-Goals)**: 리포지토리 내 `docs/tasks/` 파일 영구 저장 및 CI 동기화, 이슈 상태의 양방향 자동 동기화(이슈 완료 → 로컬 파일 수정), Git Worktree 자동 생성(03단계), PR 교차 리뷰·Auto-Merge(05단계), 다중 사용자 권한 관리

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `docs/specs/03-github-task-management.md` | 본 모듈(02단계 GitHub 태스크 관리)의 상세설계 문서 |
| `docs/adr/0002-github-issues-as-task-ssot.md` | 태스크 목록을 리포지토리에 저장하지 않고 GitHub Issues/Projects v2를 SSOT로 삼는 결정 기록(MADR 4.0, 인간 GO 시 `accepted`로 동시 전환) |
| `.agents/skills/task-manager/SKILL.md` | 02단계 실행 매뉴얼 (YAML frontmatter `name`, `description` 필수; 좋은 작은 태스크 6대 분해 원칙 + `--dry-run` 자체 점검 브리핑 + 사후 관찰 지표 4개 수록) |
| `src/scripts/task_lint.ts` | Zod 기반 태스크 배치 스키마 검증, `specId`↔`specPath` 번호 일치 및 대상 LLD `Approved` 상태(`lstat` 심볼릭 링크 차단 + 단일 헤더) 검증, 크기(`<=200줄`)·파일 확산도(`>6개` 경고)·수직 슬라이스·의존성 순환·`verificationCommand` 안전성(`hooks_config` 연동) 검사, 멱등 마커 및 `outOfScope` 포함 Markdown 렌더러 및 단독 CLI(`npm run tasks:lint`) |
| `src/scripts/github_task_sync.ts` | `task_lint.ts`를 강제 선행한 뒤 기본 `--dry-run`(미리보기 출력, GitHub 쓰기 0건) 또는 명시적 `--apply`(Preflight 프로젝트/라벨 점검 → `--paginate --slurp` 중복 `task-key` 조회 → 신규 이슈 생성 → `gh project item-add --format json` 멱등 보드 연결)를 수행하는 CLI(`npm run tasks:sync`) |
| `src/tests/task_management.test.ts` | `task_lint` 및 `github_task_sync`(주입된 Mock `GitHubClient` 사용 — 네트워크 호출 없음)의 정상·실패·우회·순환·중복 방지·`not_planned` 롤백 재실행·부분 실패 재개·Fail-Closed CLI 케이스를 검증하는 결정론적 단위 테스트 (`node:test`) |
| `package.json` | `tasks:lint`, `tasks:sync` npm 스크립트 추가 *(보호 경로이므로 PR 머지 시 인간이 `allow-config-change` 라벨 부여)* |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 태스크 분해 입력 스키마 (`TaskBatchInput`, Zod 검증, 임시 파일 또는 `stdin`)
```typescript
export interface TaskSliceInput {
  id: string;                   // /^T-\d{2}$/ (예: "T-01"), 배치 내 유일
  title: string;                // trim 후 5~120자, 개행(\r/\n) 및 마커 토큰 금지
  goal: string;                 // trim 후 10자 이상, 이 슬라이스가 완성하는 동작/가치
  estimatedLines: number;       // 정수 1..200 (151..200은 warning, >200은 lint FAIL)
  riskTier: 'tier-1' | 'tier-2' | 'tier-3';
  targetFiles: string[];        // 최소 1개(>6개는 확산도 warning), POSIX 상대경로(`\`·절대경로·`.`/`..`·`.git/` 금지, 존재 시 realpath 루트 이탈 금지)
  acceptanceCriteria: string[]; // 최소 1개, 각 항목 trim 후 비어 있지 않음 (정상+예외 케이스 권장)
  verificationCommand: string;  // trim 후 비어 있지 않음, 개행 금지, hooks.json blockedCommandPatterns 불허
  outOfScope?: string[];        // 선택 권장: 이 태스크에서 건드리지 말아야 할 범위 (Do-Not constraints)
  dependsOn?: string[];         // 선행 태스크 ID 목록 (자기 참조·중복·미존재 ID·순환 금지)
  labels?: string[];            // 선택 추가 라벨 (각 항목 trim 후 1~50자, 선행 `-` 금지; 최종 라벨은 [riskTier, ...labels] 중복 제거)
}

export interface TaskBatchInput {
  version: 1;
  specId: string;               // /^LLD-(\d{2})$/ (예: "LLD-03")
  specPath: string;             // /^docs\/specs\/(\d{2})-[a-z0-9-]+\.md$/ (번호 NN은 specId의 NN과 반드시 일치)
  tasks: TaskSliceInput[];      // 1..20개 (배치 과다 생성 방지)
}
```
- **마커 오염 방지**: `title`, `goal`, `acceptanceCriteria[]`, `outOfScope[]`, `verificationCommand` 문자열에는 `<!--`, `-->`, `task-key:` 포함을 금지한다.

### 2.2 `Task Lint`, `GitHubClient` 및 동기화 결과 스키마
```typescript
export interface RenderedTaskIssue {
  taskKey: string;              // "${specId}/${task.id}" (예: "LLD-03/T-01")
  title: string;                // "[${specId}/${task.id}] ${task.title}"
  body: string;                 // Markdown 본문 + 끝줄 `<!-- task-key: ${taskKey} -->`
  labels: string[];             // [riskTier, ...dedupedLabels]
}

export interface TaskLintResult {
  passed: boolean;
  errors: string[];             // 1건 이상이면 즉시 차단 (Fail-Closed)
  warnings: string[];           // 예: estimatedLines 151~200 또는 targetFiles > 6일 때 분할 검토 경고
  renderedIssues: RenderedTaskIssue[];
}

export interface ExistingGitHubIssue {
  number: number;
  url: string;
  body: string;
  state: 'open' | 'closed';
  stateReason: string | null;   // 예: "completed" | "not_planned" | null
}

export interface GitHubClient {
  getRepoNameWithOwner(): string;
  verifyProjectAccess(owner: string, projectNumber: number): void;
  listIssues(repo: string): ExistingGitHubIssue[];
  listLabels(repo: string): string[];
  createLabel(repo: string, name: string, color: string, description: string): void;
  createIssue(repo: string, input: { title: string; body: string; labels: string[] }): {
    number: number;
    url: string;
  };
  addProjectItem(owner: string, projectNumber: number, issueUrl: string): void;
}

export interface TaskSyncResult {
  mode: 'dry-run' | 'apply';
  passed: boolean;
  lint: TaskLintResult;
  created: Array<{
    taskKey: string;
    issueNumber: number;
    url: string;
    addedToProject: boolean;    // --project 지정 및 addProjectItem 성공 시 true, 미지정 시 false
  }>;
  skippedExisting: Array<{
    taskKey: string;
    issueNumber: number;
    url: string;
    addedToProject: boolean;    // --project 지정 시 멱등 addProjectItem 재호출 성공 시 true (부분 실패 복구)
  }>;
  failed?: {
    taskKey?: string;
    stage: 'preflight' | 'label_ensure' | 'issue_create' | 'project_add';
    error: string;
  };
}
```

### 2.3 설정 키 · 상수 · CLI 인자 · `gh` JSON 계약
- `TASK_MAX_LINES = 200` (하드 차단), `TASK_SOFT_WARN_LINES = 150` (151~200줄 경고), `TASK_SOFT_WARN_FILES = 6` (`targetFiles > 6` 확산도 경고), `MAX_TASKS_PER_BATCH = 20`
- `TASK_KEY_MARKER_REGEX = /<!--\s*task-key:\s*(LLD-\d{2}\/T-\d{2})\s*-->/g`
- **기본 라벨 색상·설명 맵** (기존 저장소 라벨을 덮어쓰지 않고 누락된 라벨만 생성, `gh label create --color` 규격에 맞춰 `#` 제외 6자리 hex):
  - `tier-1`: `0e8a16` (`Low-risk vertical slice`)
  - `tier-2`: `fbca04` (`Medium-risk slice — Gate 2 human review`)
  - `tier-3`: `d93f0b` (`High-risk / security / core slice — Gate 2 human review`)
  - 기타 사용자 지정 누락 라벨: `ededed` (`Task label`)
- **`gh` CLI 호출 계약** (모두 `execFileSync('gh', args)` 배열 전달, 셸 문자열 금지):
  - 저장소 확인: `gh repo view --json nameWithOwner --jq .nameWithOwner`
  - 프로젝트 Preflight: `gh project view <N> --owner <owner> --format json`
  - 전체 이슈 조회(100건 초과 대응): `gh api --paginate --slurp "repos/<owner>/<repo>/issues?state=all&per_page=100"` → `pages.flat()` 후 `!('pull_request' in item)`만 추출 (`number`, `html_url`, `body ?? ''`, `state`, `state_reason`)
  - 기존 라벨 조회: `gh label list --repo <repo> --limit 1000 --json name` → 누락 라벨만 `gh label create --repo <repo> --color <hex> --description <desc> -- <name>` (`--force` 금지!)
  - 이슈 생성: `gh issue create --repo <repo> --title <title> --body-file - [--label <l> ...]` (본문은 `stdin` 전달, 출력 URL에서 `#number` 파싱)
  - 칸반 보드 등록(멱등): `gh project item-add <N> --owner <owner> --url <issueUrl> --format json`
- **CLI 플래그 (`npm run tasks:sync -- ...`)**:
  - `--input <path|->` *(필수)*: 임시 JSON 파일 또는 `-`(stdin)
  - `--dry-run` *(기본값)* | `--apply` *(동시 지정 시 `exit 1`)*
  - `--repo <owner/repo>` *(정규식 `/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/`, 기본값 `GITHUB_REPO` → `gh repo view`)*
  - `--project <number>` *(양의 정수, 기본값 `GITHUB_PROJECT_NUMBER`)*
  - `--owner <owner>` *(정규식 `/^[A-Za-z0-9][A-Za-z0-9-]*$/`, 기본값 `GITHUB_PROJECT_OWNER` → `--repo`의 `<owner>`)*
  - `--require-project`: 프로젝트 번호 없이 `--apply` 실행 시 Fail-Closed 차단
- **GitHub 칸반 보드 (1회 초기 생성 및 연결)**:
  - 보드명: `Nautilus Dev Board` (`gh project create --owner jian0211 --title "Nautilus Dev Board"` + `gh project link <number> --owner jian0211 --repo jian0211/nautilus`)

### 2.4 트리거 조건
1. **대화형/스킬 트리거**: LLD가 `Approved`로 확정된 직후 `.agents/skills/task-manager/SKILL.md` 절차 실행
2. **단독 린트 검증**: `npm run tasks:lint -- --input /tmp/tasks.json`
3. **Dry-Run 미리보기 (기본)**: `npm run tasks:sync -- --input /tmp/tasks.json`
4. **실제 GitHub 반영 (인간 확인 후)**: `npm run tasks:sync -- --input /tmp/tasks.json --apply --project <N>`

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 조건
1. **Gate 1 미승인·번호 불일치·심볼릭 링크 차단**: `specPath`의 `NN`이 `specId`(`LLD-NN`)와 불일치하거나, 파일이 존재하지 않거나 심볼릭 링크(`lstat`)이거나, 코드블록 외부 `- **상태**: \`...\`` 헤더가 정확히 1회가 아니거나 값이 `Approved`가 아니면 `Task Lint` 즉시 실패(`exit 1`, GitHub API 호출 0건).
2. **크기·구조·순환·보안 위반 차단**: `estimatedLines > 200`, `tasks.length`가 `1..20` 범위 밖, `id` 중복, `dependsOn` 자기 참조(`dep === task.id`)·중복·미존재·순환, `targetFiles` 경로 이탈(`\`·절대경로·`.`/`..`·`.git/`·심볼릭 링크 루트 탈출), 마커 토큰 오염(`<!--`/`-->`/`task-key:`), 공백-only 문자열, `title`/`verificationCommand` 개행, `verificationCommand`가 `.agents/hooks.json` `blockedCommandPatterns`에 매치 시 즉시 `exit 1`.
3. **CLI·권한·마커 충돌 차단**: 알 수 없는 플래그, `--input` 누락, `--dry-run`과 `--apply` 동시 지정, 선행 `-` 포함 인자/라벨, 잘못된 `--repo`/`--owner`/`--project`, Preflight 프로젝트 접근 실패, 기존 활성 이슈 내 `task-key` 다중 매치 또는 중복 충돌 발견 시 즉시 `exit 1`.

### 3.2 예외 · 부분 실패 · 재개(Idempotency) 및 롤백 처리
- **Preflight 선실행**: `--apply` 시 단 하나의 이슈도 만들기 전에 ① `--project` 접근 확인(`gh project view`), ② 전체 이슈 목록 조회(`--paginate --slurp`) 및 `task-key` 충돌 검사, ③ 누락 라벨만 생성(`--force` 미사용)을 먼저 완료해 고아 이슈 생성을 방지한다.
- **`not_planned` 롤백과 중복 검사의 일관성**:
  - 기존 이슈에서 `task-key`를 수집할 때 **`state === 'closed' && stateReason === 'not_planned'`인 이슈는 중복 대상과 보드 보완 대상에서 명시적으로 제외**한다.
  - 따라서 잘못 생성된 이슈를 `gh issue close <num> --reason "not planned"`로 롤백한 뒤 배치를 수정해 `--apply`를 재실행하면 새 이슈가 막힘없이 정상 생성된다.
  - 반면 정상 완료(`completed`)되었거나 열려 있는(`open`) 이슈의 `task-key`는 `skippedExisting`으로 보존해 중복 생성을 막는다.
- **부분 실패 후 안전 재개**: N번째 이슈 생성 또는 보드 등록 중 실패하면 즉시 중단(`exit 1`)하고 `created`/`skippedExisting`/`failed` 요약을 출력한다. 동일 `--apply` 재실행 시 이미 생성된 이슈는 `skippedExisting`으로 건너뛰고(`--project` 지정 시 멱등 `gh project item-add --format json`으로 보드 누락분만 복구), 실패 지점부터 안전하게 이어서 진행한다.
- **`package.json` 보호 경로 연동**: 본 모듈 구현 시 `package.json` 수정이 포함되므로 PR 기반 머지 시 인간이 직접 `allow-config-change` PR 라벨을 부여해 `ci-gate`를 통과시킨다.

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위 테스트 (`npm test`)**:
   - `src/tests/task_management.test.ts`에서 Mock `GitHubClient` 주입(네트워크 호출 0건)으로 아래 케이스 검증:
     - `Task Lint`: 유효 배치 통과, `151~200줄` 경고 + 통과, `>200줄` 차단, `specId`↔`specPath` 번호 불일치 차단, 심볼릭 링크·`Draft`/`Audited`·중복 상태 헤더 LLD 차단, 자기 참조·순환 의존성 차단, `targetFiles` 경로 이탈(`../`, `\`, `.git/`, 외부 심볼릭 링크) 차단, 마커 토큰 오염(`<!--`) 차단, `verificationCommand` 위험 명령(`rm -rf /` 등) 차단, `>20` 배치 초과 차단
     - `github_task_sync`: `--dry-run` 시 GitHub 쓰기 0건 + Markdown/`task-key` 렌더링 검증, `--apply` Preflight(프로젝트 접근 실패 시 이슈 생성 0건, 기존 라벨 유지 + 누락 라벨만 생성), 중복 `task-key` 스킵 + 보드 멱등 복구, `closed + not_planned` 롤백 이슈 제외 후 정상 재생성, 기존 이슈 마커 충돌 Fail-Closed, 부분 실패 중단 및 `failed.stage` 검증, 잘못된 CLI 플래그/선행 `-` 인자 Fail-Closed
2. **로컬 통합 검증**:
   - `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify:design-gate -- --strict-approved`, `npm run check:cheats` 전원 통과
3. **실제 GitHub + Projects v2 실전 검증 (GO 후 수행)**:
   - `Nautilus Dev Board` Projects v2 보드 1회 생성 및 `jian0211/nautilus` 연결 확인(`gh project list --owner jian0211`)
   - 임시 JSON 입력으로 `npm run tasks:sync -- --input /tmp/...` **Dry-Run** 확인 후, 테스트 1건 `--apply --project <N>` 실행 → 실제 이슈·보드 등록 확인 → `gh issue close <num> --reason "not planned"`로 깔끔히 정리(롤백) 확인
   - `package.json` 포함 변경을 PR로 올릴 경우 인간이 `allow-config-change` 라벨을 부여해 `ci-gate` 통과 확인
