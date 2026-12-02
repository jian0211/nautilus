---
name: task-manager
description: 02단계 GitHub 태스크 관리 절차. Approved LLD를 좋은 작은 태스크(6대 수직 슬라이스 원칙)로 분해하고, 내장 Task Lint 검증 및 --dry-run 미리보기 확인을 거쳐 GitHub 이슈와 Projects v2 칸반 보드에만 멱등하게 등록한다.
---

# Task Manager Skill (Stage 02)

승인(`Approved`)된 상세설계서(`docs/specs/NN-*.md`)를 GitHub 이슈와 Projects v2 칸반 보드로 분해·등록할 때 이 절차를 따른다.
태스크 목록은 리포지토리에 커밋하지 않으며 **GitHub Issues & Projects v2를 단일 진실 소스(SSOT)**로 유지한다(`docs/adr/0002-github-issues-as-task-ssot.md`).

---

## 좋은 작은 태스크 6대 분해 원칙 (딥서치 근거 기반)

1. **자족성과 간결함 (Self-Contained & Concise)**: 다른 스레드를 뒤지지 않고 이슈 본문만 읽어도 바로 착수할 수 있게 쓰되, 장황하게 늘리지 않는다.
2. **수직 슬라이스 + 테스트 동봉 (Vertical Slice)**: 한 태스크 안에 *"구현 + 그 동작을 증명하는 테스트/검증"*을 함께 묶는다. 테스트만 마지막 태스크로 분리하거나, 호출처 없는 죽은 API(Dead API)만 머지하지 않는다.
3. **정상 + 예외/엣지 동작 명시**: 완료 조건(`acceptanceCriteria`)에 해피 패스뿐 아니라 주요 실패·경계 케이스를 최소 1개 이상 포함한다.
4. **크기 & 파일 확산도 통제**: 예상 변경량은 `<= 150줄`(최대 `200줄`), 대상 파일(`targetFiles`)은 가급적 `6개 이하`로 묶어 인간이 10분 이내에 리뷰할 수 있게 한다.
5. **명시적 금지 범위 (`outOfScope`)**: AI가 범위를 넘지 않도록 *"이 이슈에서 건드리지 말 것"*을 1~2줄 적는다.
6. **위험·리팩터링·외부 설정 분리**: 리팩터링과 기능 추가를 분리하고, 고위험(`tier-3`: 보안·CI·핵심 규칙)이나 외부 환경·API 세팅 작업을 일반 구현과 섞지 않는다.

---

## 실행 절차

### 1단계: 승인된 LLD 확인 및 수직 슬라이스 분해
1. 대상 설계서(`docs/specs/NN-*.md`)의 상태가 `Approved`인지 확인한다. (`Draft`/`Audited`는 분해 금지)
2. 위 **6대 분해 원칙**에 따라 임시 JSON(`/tmp/<spec-id>-tasks.json` 또는 `stdin`)을 작성한다. *(리포지토리에 저장·커밋하지 않는다.)*

### 2단계: 내장 `Task Lint` + `--dry-run` 미리보기 (기본값)
1. 아래 명령으로 검증 및 미리보기를 실행한다(GitHub 쓰기 0건):
   ```bash
   npm run tasks:sync -- --input /tmp/<spec-id>-tasks.json
   ```
2. `errors`가 1건이라도 있으면 원인을 수정해 통과할 때까지 보완한다.
3. `warnings`(151~200줄 또는 `targetFiles > 6`)가 나오면 더 작게 쪼갤 수 있는지 검토한다.

### 3단계: 인간 브리핑 및 승인 요청
사용자에게 아래 항목을 간결하게 브리핑한다.
- 분해된 태스크 목록(ID, 제목, 예상 줄 수, 대상 파일 수, `riskTier`, 의존성)
- **6대 원칙 자체 점검 결과** (수평 쪼개기/혼합 티어/테스트 분리 없음 확인)
- 반영될 GitHub 저장소 및 Projects v2 칸반 보드 번호

### 4단계: 명시적 승인 후 `--apply` 반영
1. 사용자가 승인하면 `--apply`로 이슈를 생성하고 칸반 보드에 등록한다:
   ```bash
   npm run tasks:sync -- --input /tmp/<spec-id>-tasks.json --apply --project <NUMBER>
   ```
2. 생성된 이슈 URL 목록과 보드 등록 결과를 보고한다.
3. 부분 실패 시 동일 `--apply` 명령을 재실행하면 `<!-- task-key: ... -->` 마커로 이미 생성된 이슈는 자동 건너뛰고 실패 지점부터 이어서 진행한다.
4. 잘못 생성된 이슈 롤백은 `gh issue close <num> --reason "not planned"`로 닫은 뒤 수정된 배치로 재실행한다.

---

## 사후 품질 관찰 지표 (06단계 회고·메타 평가용)
PR을 3~5개 머지할 때마다 아래 4가지를 가볍게 점검해 분해 품질을 개선한다.
1. **1차 통과율**: 이슈를 보고 1~2라운드 안에 CI·리뷰를 통과해 머지되었는가?
2. **범위 이탈 (Scope Creep)**: `targetFiles`와 `outOfScope` 경계를 지켰는가?
3. **모호성 신호**: 구현 중 되물음이나 이슈 본문 사후 수정이 발생했는가?
4. **리뷰 체감 부담**: 인간이 PR Diff를 10분 이내에 완전히 이해하고 승인할 수 있었는가?
