# Sonar — Roadmap v0.2

기준일: 2026-11-25. 목표: 2026년 12월 말까지 Sonar 초기 버전. 하루 30분~1시간의 개발 가능 시간, 작업 단위 약 30분. 실제 작업량과 기술 검증 결과에 따라 일정 재검토. 학습 소망 TC-001의 3개월/하루 1시간은 프로젝트 구현 일정과 별개다.

## 진행 순서
| 단계 | 작업 | 상태 |
|---|---|---|
| 1 | 설계 합의 및 문서화 | 완료 (`VISION`, `DESIGN`, `EVALUATION`, `TEST_CASES`, `ROADMAP`) |
| 2 | 평가 데이터 준비: 세 사례를 검증 가능한 입력으로 구성, 상세 Rubric 확정 | 완료 (`docs/EVAL_RUBRIC_v0.2.md`) |
| 3 | Technical Spike: ADK Web에서 Gemini 1개 실행, 검색, 상태, 반복 탐색, 평가 실행 검증 | 완료 (`SPIKE_LOG.md`, TS-1~TS-6) |
| 4 | 최소 구현: 맥락 이해부터 탐색, 선택, Markdown 카드까지 한 세션 연결 | 완료 (`src/agents/sonar/`, `src/domain/`, `verify:e2e`) |
| 5 | EDD 평가 및 개선: 기존 사례와 새 입력, 실패 상황 검증 | 완료 (`docs/EVAL_REPORT_STAGE5.md`, 8개 시나리오 검증·5건 개선·재검증 완료) |
| 6 | 실사용 2~3개 소망 및 회고 | 완료 (`docs/STAGE6_REAL_USE_LOG.md` — `RU-001` 실사용 `V1~V4` 전원 충족 및 최종 회고 완료; 추가 소망은 필요 시 계속 활용) |

## Technical Spike — 제안 작업 단위
1. 공식 ADK TS 문서와 현재 Node 버전, 패키지, API 키 환경변수 확인.
2. Gemini 에이전트 하나를 ADK Web에서 실행.
3. Google 검색과 출처 연결 확인.
4. 상태를 가진 다중 턴과 탐색 반복 및 재진입 확인. SequentialAgent 두 단계 실험 포함.
5. TS 평가 실행 방식과 최소 평가 한 건 확인.
6. 구조화 결과 및 Markdown 출력·저장 실험.

각 단위의 종료 조건은 실제 동작 확인 및 발견한 제한 기록이다. 필요한 경우 더 작은 작업으로 나눈다. 설치·코드 작성은 사용자의 명시적인 구현 GO 이후 진행한다.

## 리스크 및 검증 현황
- ~~ADK TS 평가 실행 방식~~: 검증 완료 (TS-5). `@google/adk@2.5.0`의 `adk eval` CLI 번들 버그 및 한국어 ROUGE-1 오판정을 실증하고, `node:test`(`S1~S4`) + 커스텀 `InMemoryRunner`·Zod AI Judge(`B1~B4`)로 대체 구현 완료.
- ~~Node 요구 버전·패키지·환경변수·데이터 정책~~: 검증 완료 (TS-1~TS-2). Node `v24.22.3`, `@google/adk@2.5.0`, 유료 티어 + AI Studio 로깅 비활성화 정책 확정.
- ~~상세 상태 스키마, 전환/중단 가드, Rubric, Markdown 저장~~: 구현·검증 완료 (TS-4, TS-6, 4~5단계).
- **v0.3 개선 백로그 및 장기 확인 과제 (6단계 실사용 회고 반영)**:
  - **응답 지연 개선 (최우선)**: 실사용 `RU-001`에서 일반 턴 11~22초, 검색 턴 최대 65초 체감 지연 확인. `thinkingConfig` 조절, 도구 호출 통합, 스트리밍/진행 상태 표시 및 토큰 사용량 가시화 검토.
  - 외부 출처 개별 페이지 내용 타당성(`B4` 정밀 검토), 선행 관계 품질, 중단(`aborted`) 세션 저장·재개 정책은 추가 실사용에서 필요 시 보완.

## 참조 링크 (11월 24일 인계에서 승계, 이번 문서화에서 재검증하지 않음)
- ADK: https://adk.dev/ / https://adk.dev/get-started/typescript/ / https://github.com/google/adk-js
- Anthropic: https://www.anthropic.com/engineering/building-effective-agents
- EDD: https://www.langchain.com/blog/what-is-eval-driven-development
- 목표 설정 피드백: https://arxiv.org/html/2602.08636v1
- 코칭 평가: https://arxiv.org/html/2503.19328v2
- 탐색 CARE: https://arxiv.org/html/2410.24032v1
- Sensecape: https://arxiv.org/pdf/2305.11483
- Google 개발자 혜택: https://developers.google.com/profile/help/benefits

## 개발 철학
Define Eval → Build → Use → Evaluate → Reflection. 회고 결과를 다음 개발 판단에 반영한다. Helm은 Sonar 이후, 2027년 1월부터 검토하며 Chamber는 이후 구상한다.

## Sonar MVP 완료 및 다음 단계 인계
Sonar MVP 1~6단계가 모두 완료되었다([`docs/EVAL_REPORT_STAGE5.md`](./EVAL_REPORT_STAGE5.md), [`docs/STAGE6_REAL_USE_LOG.md`](./STAGE6_REAL_USE_LOG.md), [`cards/2026-11-25-learning-retrieval-practice.md`](../cards/2026-11-25-learning-retrieval-practice.md)). 향후 필요에 따라 Sonar v0.3 응답 속도·토큰 가시성 개선을 진행하거나, 2027년 1월 이후 저장된 Exploration Card를 입력으로 사용하는 후속 모듈 **Helm** 설계를 검토한다.
