---
name: isolated-build
description: 03단계 격리 구현 절차. Nautilus Dev Board 이슈 선택, Git Worktree 격리 브랜치 생성(의존성 부트스트랩 포함), Red/Green TDD 구현, Showboat 스타일 실행 증명(proof:run) 첨부, Closes #번호 PR 생성 및 머지 후 Worktree 정리까지 수행한다.
---

# Isolated Build Skill (Stage 03)

GitHub 보드(`Nautilus Dev Board`)의 `Todo` 이슈를 실제 코드와 PR로 구현할 때 이 절차를 따른다.

## 실행 절차

### 1단계: 이슈 선행 조건 확인 및 격리 Worktree 생성
1. `Nautilus Dev Board`에서 `Todo` 이슈 1건(`#<N>`)을 선택하고, 본문의 `## Depends On`에 적힌 선행 이슈가 모두 닫혀(`closed`) 있는지 확인한다.
2. 메인 저장소 루트에서 격리 Worktree를 생성한다(`npm ci --prefer-offline` 자동 실행 포함):
   ```bash
   npm run worktree:create -- --issue <N> --slug <kebab-slug>
   ```
3. 생성된 형제 디렉터리(`../<repo>-wt-issue-<N>`)로 이동해 작업한다.

### 2단계: 범위 준수 Red/Green TDD 구현
1. 이슈 본문의 `## Target Files`와 `## Out of Scope (Do Not Touch)` 경계를 엄수한다.
2. 실패하는 테스트를 먼저 작성(Red)하고, 최소 구현으로 통과(Green)시킨 뒤 리팩터링한다.
3. 커밋 시 `.githooks/pre-commit`이 민감 파일(`.env`, 개인 실행 출력물 `outputs/**`, 원문 로그)과 치트를 자동 차단한다. (`--no-verify` / `git commit -n` 절대 금지)

### 3단계: Showboat 스타일 실행 증명 생성
1. 커밋을 마친 깨끗한 상태에서 실행 증명기를 돌린다:
   ```bash
   npm run proof:run -- --strict-clean
   ```
   *(필요 시 이슈 본문의 `## Verification Command`도 함께 실행해 확인하고, 출력은 저장소 바깥 `/tmp/proof.md` 또는 stdout으로만 확인한다.)*
2. 모든 스텝이 `exit 0`으로 통과했는지 확인한다.

### 4단계: 인간 확인 후 PR 생성 (`Closes #<N>`)
1. PR 생성 전 사용자에게 변경 요약과 실행 증명 결과를 브리핑하고 확인을 받는다.
2. `.github/PULL_REQUEST_TEMPLATE.md` 양식에 맞춰 `Closes #<N>`, Risk Tier(`tier-1`/`tier-2`/`tier-3`), 실행 증명 Markdown을 채워 PR을 생성한다.
3. 보호 설정(`package.json`, `.github/workflows/` 등) 변경 시 에이전트가 `allow-config-change` 라벨을 직접 부여하지 않고 인간에게 라벨 부여를 요청한다.

### 5단계: PR 머지 후 Worktree 정리
1. PR이 머지되면 `Closes #<N>`에 의해 이슈 종료 및 보드 `Done` 이동이 자동 처리된다.
2. 메인 저장소 루트로 이동해 `git pull` 후 Worktree를 정리한다:
   ```bash
   npm run worktree:clean -- --issue <N> --delete-branch
   ```
   *(GitHub에서 Squash/Rebase 머지한 브랜치는 인간 확인 후 `--force` 옵션을 사용한다.)*
