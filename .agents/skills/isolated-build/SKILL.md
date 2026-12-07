---
name: isolated-build
description: 03단계 격리 구현 절차. 별도 브랜치 또는 Git Worktree에서 Red/Green TDD로 구현하고, typecheck·lint·test·guard:docs 통과 확인 후 PR을 생성한다.
---

# Stage 03: 격리 구현 (Isolated Build)

1. **격리 브랜치/Worktree 준비**: `main`을 최신화한 뒤 작업 브랜치(`git checkout -b ...` 또는 `git worktree add ...`)에서 시작한다.
2. **TDD 구현**: 이슈 범위(`Out of Scope` 준수) 안에서 테스트를 먼저 작성하고 구현한다.
3. **로컬 전체 검증**: 커밋 전 아래 4가지를 모두 통과시킨다.
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run guard:docs
   ```
4. **PR 생성**: `.github/PULL_REQUEST_TEMPLATE.md` 양식에 맞춰 `gh pr create`로 PR을 올린다.
5. **정리**: PR 머지 후 `main`을 `git pull`하고 사용한 로컬 브랜치/Worktree를 정리한다.
