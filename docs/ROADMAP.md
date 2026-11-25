# Sonar — Roadmap v0.2

기준일: 2026-11-25. 목표: 2026년 12월 말까지 Sonar 초기 버전. 하루 30분~1시간의 개발 가능 시간, 작업 단위 약 30분. 실제 작업량과 기술 검증 결과에 따라 일정 재검토. 학습 소망 TC-001의 3개월/하루 1시간은 프로젝트 구현 일정과 별개다.

## 진행 순서
| 단계 | 작업 | 상태 |
|---|---|---|
| 1 | 설계 합의 및 문서화 | 완료(본 문서 세트) |
| 2 | 평가 데이터 준비: 세 사례를 검증 가능한 입력으로 구성, 상세 Rubric 확정 | 대기 |
| 3 | Technical Spike: ADK Web에서 Gemini 1개 실행, 검색, 상태, 반복 탐색, 평가 실행 검증 | 대기 |
| 4 | 최소 구현: 맥락 이해부터 탐색, 선택, Markdown 카드까지 한 세션 연결 | 대기 |
| 5 | EDD 평가 및 개선: 기존 사례와 새 입력, 실패 상황 검증 | 대기 |
| 6 | 실사용 2~3개 소망 및 회고 | 대기 |

## Technical Spike — 제안 작업 단위
1. 공식 ADK TS 문서와 현재 Node 버전, 패키지, API 키 환경변수 확인.
2. Gemini 에이전트 하나를 ADK Web에서 실행.
3. Google 검색과 출처 연결 확인.
4. 상태를 가진 다중 턴과 탐색 반복 및 재진입 확인. SequentialAgent 두 단계 실험 포함.
5. TS 평가 실행 방식과 최소 평가 한 건 확인.
6. 구조화 결과 및 Markdown 출력·저장 실험.

각 단위의 종료 조건은 실제 동작 확인 및 발견한 제한 기록이다. 필요한 경우 더 작은 작업으로 나눈다. 설치·코드 작성은 사용자의 명시적인 구현 GO 이후 진행한다.

## 리스크 및 미검증 사항
- ADK TS 평가 실행 방식: runEvals, EvalSet 및 CLI 지원 여부를 현재 공식 문서와 실제 실행으로 확인.
- Node 요구 버전과 API 키 환경변수 이름은 기존 인계 문서 간 불일치. 설치 시 확인.
- npx adk 사용 전 공식 devtools 패키지와 실행 대상을 확인.
- 비용 및 Google AI Pro/Cloud 크레딧 혜택은 현재 조건 재검증 필요. 구독과 API 과금은 별개로 확인.
- 개인 목표와 경험이 Gemini API로 전송될 수 있으므로 무료/유료 데이터 이용 조건, 저장 및 로그 정책 확인 전에는 실제 민감한 데이터를 사용하지 않는다.
- 탐색 시작 후보를 제시하는 방식의 효과, 출처의 내용 타당성, 선행 관계 품질, 자기평가의 정확성은 미검증.
- 상세 상태 스키마, 전환 및 중단 정책, Rubric, 저장 방식은 미확정.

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

## 다음 세션 인계
이 폴더의 VISION, DESIGN, EVALUATION, TEST_CASES, ROADMAP을 v0.2 설계 기준으로 사용한다. 아직 코드나 설치, 저장소 생성, 실제 에이전트 검증은 진행하지 않았다. 다음 작업은 상세 평가 준비 및 기술 검증 계획 구체화이며 구현 착수는 명시적 GO를 따른다.
