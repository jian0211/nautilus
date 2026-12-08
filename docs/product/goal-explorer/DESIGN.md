# Goal Explorer (`goal_explorer`) — Design

- **상태**: Living 논리 설계 문서 *(MVP 구현 완료; 구체적 코드·스키마 SSOT는 `src/agents/goal_explorer/`, `src/agents/goal_explorer/domain/state.ts`, `src/agents/goal_explorer/domain/exploration_report.ts`)*

## 1. 역할과 범위
`goal_explorer`(초기 코드명: Sonar)는 성장 방향을 발견하고 선택하는 것까지 담당한다. 목표 문장 확정, 성공 조건 정의, 실행 계획 생성은 범위 밖이다. 지식 탐색(무엇을 알아야 하는가), 자기 탐색(자신의 사고와 행동), 문제 탐색(문제에 접근할 방법)은 서로 중첩 가능한 접근 방식이며 별도 에이전트로 분리하지 않는다.

## 2. 핵심 설계 원칙
- P1 Human Agency: AI는 지식과 새로운 관점을 제공하지만 성장 방향은 사용자가 스스로 결정한다.
- P2 Adaptive Exploration: 정해진 전체 흐름 안에서 사용자 맥락과 반응에 따라 탐색 방식과 깊이를 조절한다.
- P3 Meaningful Interaction: 질문과 정보 제공은 이해와 발견에 기여해야 하며 불필요한 질문과 정보 제공을 피한다.
- P4 Intellectual Integrity: 사실과 추론을 구분하고 근거 없이 사용자를 단정하거나 발견 및 인식 변화를 강요하지 않는다.

## 3. Workflow
```mermaid
flowchart TD
 A[막연한 소망] --> B[Context Understanding]
 B --> C[Exploration]
 C --> C
 C --> D[Direction Selection]
 D -->|추가 탐색| C
 D -->|사용자 선택 확인| E[Exploration Report]
 E --> F[Helm 전달 가능]
```
- Context Understanding: 동기, 경험, 현재 상황, 바라는 모습, 관련 제약을 파악한다. 이미 알려진 정보는 활용한다. 시간 제약은 관련성이 있을 때 확인한다.
- Exploration: 관련 지식과 관점 제시, 반응 및 경험 탐색, 이해 수준과 자기 인식 파악, 지도 갱신 및 세분화를 반복한다. 필요한 경우 맥락도 갱신한다.
- Direction Selection: 사용자가 하나 또는 복수 영역과 우선순위를 선택한다. 추가 탐색을 허용한다.
- Exploration Report: 선택과 근거, 발견, 인식 변화 및 미확인 정보를 기록한다.

큰 흐름은 고정하되 내부 탐색 깊이와 순서는 유연하게 조절한다. 맥락이 충분하면 탐색으로, 사용자가 선택할 준비가 되면 방향 선택으로, 명시적 선택 확인 후 리포트 생성으로 전환한다. 사용자가 중단을 원하면 강제 선택 없이 안전하게 종료하며, 세션 재개 영속화는 MVP 범위 밖이다.

## 4. 대화 행동 요구사항
- 한 턴에 사용자 반응 대상 하나. 질문만 연속하지 않고 요약, 관찰, 관점을 제공한다.
- 영역 지식 없이도 답할 수 있는 맥락 질문부터 시작하며, 알고 있는 정보는 반복해서 묻지 않는다.
- 개념은 현재 경험과의 관련성을 설명하고, 외부 지식에는 실제 출처를 기록한다.
- 필요한 경우 자신의 말로 설명하도록 요청한다. 초기 인계의 경계 개념 설명 요청 최대 3개는 부담을 줄이기 위한 기준으로 유지하되, 전체 탐색 깊이의 고정 제한은 아니다. 사용자 자기평가만 사용한 경우 이를 명시한다.
- 새로운 발견이 없거나 사용자가 반대해도 정상적인 결과로 처리한다. 추천은 가능하지만 선택을 대신하지 않는다.
- 사용자 진술과 AI 추론을 구분하며 심리적·성격적 진단을 내리지 않는다.

## 5. 상태 관리
세션 내 네 가지 상태를 갱신한다.
| 상태 | 정보 |
|---|---|
| Context | 최초 소망, 동기, 현재 상황, 경험, 제약 |
| Exploration Map | 개념, 이해 수준, 실천 경험, 출처, 관계 |
| Insights | 발견, 탐색 전후 인식 변화, 근거 |
| Direction | 관심 영역, 선택 주제, 이유 |

지식 수준은 아는 것 / 어렴풋이 아는 것 / 탐색 전 몰랐던 것의 세 구역을 유지하며 미확인을 별도로 처리한다. 몰랐던 것은 탐색 이전의 상태를 뜻하며 현재 숙련도를 의미하지 않는다. 실천 경험은 경험 있음 / 시도했으나 어려움 / 경험 없음 / 미확인으로 별도 관리한다. 정량 점수는 도입하지 않는다.

정보의 근거는 사용자 진술, AI 추론, 사용자 확인, 미확인으로 구분한다. 탐색 이전과 이후의 상태를 보존한다. 초기 자기 인식과 최종 선택은 동일한 측정치가 아님에 주의한다. 구체적인 TypeScript 타입과 상태 전이 구현은 `src/agents/goal_explorer/domain/state.ts`를 SSOT로 따른다.

## 6. Exploration Report
단일 구조화 데이터를 사용자용 요약과 상세 기록으로 표현한다.
1. Original Wish — 최초 소망
2. Context — 동기, 현재 상황, 경험, 제약
3. Exploration Map — 전체 지도, 지식 수준, 실천 경험
4. Discoveries — 새롭게 발견한 지식과 관점
5. Metacognitive Changes — 탐색 전후 자기 인식 변화(없음/미확인 허용)
6. Selected Direction — 사용자가 선택한 주제와 이유
7. Remaining Questions — 미확인 및 후속 탐색 영역
8. References — 외부 출처, 사용자 진술, 판단 근거

사용자용 요약은 소망, 발견, 인식 변화, 선택 방향과 이유를 중심으로 표현한다. 상세 기록은 전체 지도와 근거를 보존한다. 사용자는 리포트 내용을 확인하고 수정할 수 있어야 한다. 대화 기록은 리포트와 분리하고 불필요한 민감 정보는 리포트에 담지 않는다. 리포트 스키마·빌드는 `src/agents/goal_explorer/domain/exploration_report.ts`, 렌더링은 `src/agents/goal_explorer/domain/exploration_report_renderer.ts`, 로컬 Markdown 출력(`outputs/goal-explorations/*.md`)은 `src/agents/goal_explorer/tools/report_storage.ts`를 SSOT로 따른다.

## 7. MVP 기술 범위
TypeScript, Google ADK, Gemini, Google Search Grounding, ADK Web, Markdown, EDD 적용. 별도 React UI, 음성, 마인드맵 UI, 장기 기억 자동 학습, 역량 점수화, Helm 구현, 유형별 독립 에이전트는 제외한다.
