# LLD-01: 요건·설계 게이트 (Requirements & Design Gate)

- **상태**: `Approved` *(독립 Pro 레드팀 2차 재감사 `PASS`, blocker 0건 + 인간 최종 승인: 2026-12-01)*
- **대상 단계**: 6단계 SDLC 중 `01 요건 · 설계`
- **적용 범위**: `jian0211/nautilus` 저장소 (향후 공용 템플릿 분리 가능하도록 도메인 비종속 구조 유지, 기존 제품 문서 비간섭)
- **제외 범위 (Non-Goals)**: 다중 사용자 협업 플랫폼, 개별 프로덕트의 비즈니스 로직 및 앱 전용 평가 루브릭 혼입, 초기 단계의 과도한 다중 에이전트 풀 자동화

---

## 1. 파일 경로 및 역할 (File Paths & Roles)

| 파일 경로 | 단일 책임 및 역할 |
|---|---|
| `docs/specs/_template.md` | 4대 필수 표준, `Non-Goals` 헤더, `Template` 상태 헤더를 강제하는 LLD 표준 템플릿 *(코어 필수 파일)* |
| `docs/specs/01-requirements-design-gate.md` | 본 모듈(01단계)의 상세설계 문서 *(실문서이므로 템플릿 이식성을 위해 코어 고정 목록에서는 제외하고 `docs/specs/*.md` 규칙으로 일괄 검증)* |
| `docs/adr/_template.md` | MADR 4.0 표준 기반 ADR 템플릿 (`Status: Template` 및 필수 5개 섹션) *(코어 필수 파일)* |
| `.agents/skills/design-gate/SKILL.md` | 01단계 실행 절차 정의 (YAML frontmatter 필수, 독립 서브에이전트 레드팀 감사 기본 원칙) *(코어 필수 파일)* |
| `.agents/agents/red-team-auditor.md` | Gate 1 전용 읽기 전용 AI 레드팀 감사 서브 에이전트 지침 (`Gate1AuditReport` 1:1 정렬, 6개 체크리스트) *(코어 필수 파일)* |
| `.agents/rules/design_gate_rules.md` | 전역 적용 불변 가드레일(Must/Never), Gate 1 미승인 구현 금지, 1인 개발 경량 면제 범위 정의 *(코어 필수 파일)* |
| `src/scripts/verify_design_gate.ts` | Stage 01 Fail-Closed 정적 검증기 (코드블록 인식 `##` 섹션 파서, 빈 섹션·중복 헤더·심볼릭 링크·하위 디렉터리·비허용 파일 차단, ADR Status·파일명·룰 예산 검증) |
| `src/tests/design_gate.test.ts` | `verifyDesignGate`의 정상/오류/우회/경계 케이스를 검증하는 결정론적 단위 테스트 (`node:test`) |

---

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)

### 2.1 설계 문서 상태 전이
```text
Draft  ──(독립 AI 레드팀 감사: blocker 0건)──▶  Audited  ──(인간 최종 승인: GO)──▶  Approved
  ▲                                                 │
  └──────────(blocker 발견 또는 인간 수정 요청)─────────┘
```
- `_template.md`는 상태 헤더로 `Template`을 사용한다 (`docs/specs/_template.md`는 `상태`, `docs/adr/_template.md`는 `Status`).

### 2.2 Gate 1 감사 리포트 스키마 (`Gate1AuditReport`)
```typescript
export interface Gate1Finding {
  severity: 'blocker' | 'warning' | 'note';
  location: string;
  issue: string;
  recommendation: string;
}

export interface Gate1AuditReport {
  targetDoc: string;
  standardChecks: {
    filePathsAndRoles: boolean;
    schemasConfigTriggers: boolean;
    exceptionsAndRollback: boolean;
    verificationMethods: boolean;
  };
  nonGoalsViolation: boolean;
  findings: Gate1Finding[];
  verdict: 'PASS' | 'NEEDS_REVISION'; // blocker 0건 && 4대 표준 모두 true && !nonGoalsViolation
}
```

### 2.3 설정 키 및 검증 상수
- `RULES_MAX_BYTES = 24576` (`.agents/rules/*.md` 파일당 `24KB` 미만)
- `RULES_MAX_TOTAL_TOKENS = 20000` (`.agents/rules/*.md` 전체 합산 추정 토큰 예산 `20K` 이내; 한글 UTF-8 과소 추정을 막기 위해 보수적 근사치 `Math.ceil(utf8Bytes / 2)` 적용)
- `RULES_FILENAME_PATTERN = /^[a-z0-9_]+\.md$/`
- `SPEC_FILENAME_PATTERN = /^\d{2}-[a-z0-9-]+\.md$/` (`_template.md` 제외)
- `ADR_FILENAME_PATTERN = /^\d{4}-[a-z0-9-]+\.md$/` (`_template.md` 제외)
- `LLD_REQUIRED_HEADINGS`: 코드블록 외부 `##` 섹션 키워드 4종 (`파일 경로 및 역할`, `입출력 스키마`, `예외 · 실패`, `검증 방법`) — 각 섹션은 공백·구분선·주석·하위 헤딩만 있는 빈 본문을 불허한다.
- `ADR_REQUIRED_HEADINGS`: 코드블록 외부 `##` 섹션 5종 (`Context and Problem Statement`, `Decision Drivers`, `Considered Options`, `Decision Outcome`, `Consequences`) — 각 섹션 비어 있지 않아야 하며 `Status`, `Date`, `Deciders` 헤더를 포함한다.
- `VerifyDesignGateOptions`: `{ strictApproved?: boolean }` — CLI `--strict-approved` 옵션 시 실문서 LLD 중 `Approved`가 아닌 항목이 있으면 실패 처리(향후 Stage 04 CI 게이트 연동용).

### 2.4 트리거 조건
- **수동/대화형 트리거**: 신규 Phase/모듈 설계 착수 시 `design-gate` 스킬 실행
- **정적 검증 트리거**: `npm run verify:design-gate` (선택 옵션: `npm run verify:design-gate -- --strict-approved`)
- **단위 테스트 트리거**: `npm test` 실행 시 `src/tests/design_gate.test.ts` 자동 포함

---

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)

### 3.1 Fail-Closed 차단 조건
1. **코어 파일 누락·손상**: 5대 코어 파일이 없거나 심볼릭 링크·비정규 파일·빈 파일이거나, `SKILL.md`에 YAML frontmatter(`name`, `description`)가 없으면 `exit code 1`.
2. **구조적 우회 차단**: `docs/specs`, `docs/adr`, `.agents/rules`가 디렉터리가 아니거나, 내부에 심볼릭 링크·하위 디렉터리·비규격 파일명이 존재하면 즉시 오류 수집 및 `exit code 1`.
3. **LLD / ADR 스키마 위반**: 코드블록 외부 `##` 필수 섹션 누락, 빈 섹션, 상태 헤더 누락·중복·오타 시 `exit code 1`. (`--strict-approved` 모드에서는 `Draft`/`Audited` 실문서도 차단)
4. **규칙 파일 예산 초과**: `.agents/rules/` 파일명 위반, 단일 파일 `>= 24576` 바이트, 또는 전체 추정 토큰 `> 20000` 시 `exit code 1`.
5. **Gate 1 미승인 구현 차단**: 면제 범위(오타·기존 승인 스펙 내 버그 수정·일회성 Spike) 외 신규 모듈 구현 시 `Approved` LLD가 없으면 구현 중단.

### 3.2 예외 및 롤백 처리
- **I/O 예외 수집**: 디렉터리 접근·타입 불일치·읽기 오류는 미처리 예외로 크래시하지 않고 `VerificationResult.errors`에 구조화해 Fail-Closed(`passed: false`)로 반환한다.
- **크로스 플랫폼 CLI 실행**: `fileURLToPath(import.meta.url)`과 `realpathSync`를 사용해 Windows/공백/유니코드/심볼릭 링크 경로에서도 CLI 진입점이 조용히 누락(Fail-Open)되지 않도록 보장한다.
- **감사 반려 시 롤백**: 인간이 `GO` 대신 수정을 지시하거나 레드팀에서 `blocker`가 발견되면 상태를 `Draft`로 되돌리고 재감사를 수행한다.

---

## 4. 검증 방법 (Verification Methods)

1. **결정론적 단위 테스트 (`npm test`)**:
   - `src/tests/design_gate.test.ts`로 정상 통과, 코어 파일 누락/빈 파일, 코드블록 내 가짜 헤딩, 빈 섹션, 중복 상태 헤더, ADR Status 누락, 24KB/20K 경계, 심볼릭 링크·하위 디렉터리·비-`.md` 차단, `--strict-approved` 모드, 기존 테스트 회귀 없음을 검증한다.
2. **정적 구조 검증 (`npm run verify:design-gate`) 및 타입체크 (`npm run typecheck`)**:
   - 실제 저장소 전체에 대해 오류 0건 및 규칙 토큰 예산 준수를 확인한다.
3. **Gate 1 독립 레드팀 감사**:
   - 작성 컨텍스트와 분리된 읽기 전용 서브에이전트(`red-team-auditor.md` 기준)가 본 LLD 및 구현 산출물 전체에 `verdict: PASS`(`blocker: 0`)를 반환한 뒤 최종 `Approved`를 확정한다.
