---
name: task-manager
description: 02단계 GitHub 태스크 관리 절차. Approved LLD를 150~200줄 이하 수직 슬라이스로 분해하고, 인간 확인을 거쳐 표준 gh CLI로 GitHub 이슈와 칸반 보드에 등록한다.
---

# Stage 02: GitHub 태스크 관리 (Task Manager)

승인된(`Approved`) 설계서를 작은 작업 단위로 쪼개 GitHub Issues/Projects v2에만 등록한다(로컬 `docs/tasks/` 파일 금지).

1. **수직 슬라이스 분해**: 각 태스크는 변경량 150~200줄 이하, 단일 동작 완성, 명확한 완료 기준(정상+예외)과 `Out of Scope`를 포함하도록 쪼갠다.
2. **사전 미리보기**: 이슈를 생성하기 전에 분해된 태스크 목록과 의존 순서를 사용자에게 먼저 브리핑하고 확인을 받는다.
3. **GitHub 등록 (`gh` CLI)**: 확인 후 `gh issue create`로 이슈를 만들고, 필요 시 `gh project item-add`로 `Nautilus Dev Board`에 연결한다.
