# AGENTS.md — Nautilus AI-Native Dev System Guide

이 파일은 저장소 루트 진입 가이드다. **항상 100줄 이내**로 유지하며, 세부 절차와 규칙은 `.agents/` 아래 단일 소스(SSOT)를 참조한다.

## 1. 디렉터리 목차
- `.agents/rules/` — 전역 불변 규칙 (`snake_case.md`, 파일당 `<24KB`, 합산 `<=20K` 추정 토큰)
- `.agents/skills/` — 단계별 실행 매뉴얼 (`SKILL.md`)
- `.agents/agents/` — 역할 분리 서브에이전트 지침 (예: `red-team-auditor.md`)
- `.agents/hooks.json` — 로컬 1차 차단 규칙 (위험 명령, 민감 파일, 보호 설정 경로)
- `docs/README.md` — 문서 전체 인덱스, 수명주기(불변 vs Living) 및 독립성 원칙 (Hub)
- `docs/specs/` — 모듈별 상세설계(LLD, 4대 필수 표준, 승인 스냅샷)
- `docs/adr/` — 아키텍처 결정 기록(MADR 4.0)
- `docs/product/` — 프로덕트(Nautilus) 비전·모듈 설계·평가 문서
- `examples/` — 공개용 에이전트 실행 결과 샘플
- `outputs/` — 로컬 개인 에이전트 실행 결과물 (커밋 차단)
- `src/` — 제품 코드(`agents/`, `domain/`, `eval/`) 및 검증 스크립트(`scripts/`, `tests/`)

## 2. 초기 설정 및 핵심 명령어
```bash
npm ci                                            # 의존성 설치
npm run hooks:install                             # 로컬 Git pre-commit 훅 활성화 (최초 1회)
npm run typecheck                                 # TypeScript 타입체크
npm run lint                                      # Biome 린트 (src/**)
npm test                                          # 전체 결정론적 단위 테스트
npm run verify:design-gate                        # Stage 01 설계 게이트 정적 검증
npm run verify:design-gate -- --strict-approved   # Approved 필수 엄격 검증
npm run check:cheats                              # 치트·AGENTS.md·hooks.json 정적 검증
```

## 3. 하드 금지 규칙 (Never)
1. **Gate 1 미승인 구현 금지**: 신규 Phase/모듈은 `docs/specs/NN-*.md`가 독립 레드팀 감사 `PASS` 및 인간 최종 승인(`Approved`)을 받기 전 구현하지 않는다. (면제 범위는 `.agents/rules/design_gate_rules.md` 참조)
2. **치트 및 검증 무력화 금지**: `as any`, `: any`, `<any>`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `biome-ignore`, 테스트 스킵/`.only`, 테스트 무단 삭제, 보호 설정 무단 수정 금지.
3. **민감 데이터 커밋 금지**: `.env`, 개인 실행 출력물(`outputs/**`), `*.pem`/`*.key`, 원문 대화 로그(`logs/`, `conversations/`, `raw-logs/`, `transcripts/`, `.adk/`)는 절대 커밋하지 않는다.
4. **로컬·CI 가드 우회 금지**: `--no-verify`, `git commit -n`, `core.hooksPath` 우회, `ALLOW_*` 임의 주입, `git push --force` (`main`) 금지.
5. **Non-Goals 침범 금지**: 개별 프로덕트 비즈니스 로직과 범용 개발 시스템 규칙을 혼입하지 않는다.
