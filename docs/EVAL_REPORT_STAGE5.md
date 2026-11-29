# Sonar MVP — Stage 5 EDD 평가 및 개선 리포트

- **평가일**: 2026-11-25
- **평가 기준**: [`docs/EVAL_RUBRIC_v0.2.md`](./EVAL_RUBRIC_v0.2.md) (정량 종합 점수·합격률 배제, `PASS` / `FAIL` / `미확인` + 실제 근거 기록)
- **실행 모델**: `gemini-flash-latest` (AI Judge: `gemini-flash-latest`)
- **평가 도구**: `npm test` (`S1~S4` 결정론적 단위 테스트 18건) + `npm run eval:edd` (8개 멀티턴 시나리오 E2E + `B1~B4` AI Judge)

---

## 1. 전체 평가 요약 (최종 검증 기준)

| ID | 분류 | 시나리오 | S1 | S2 | S3 | S4 | B1 | B2 | B3 | B4 | 턴 위반 | 최종 상태 | 검증 차수 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **TC-001** | 핵심 사례 | 기술적 성장 — AI 에이전트 개발 역량 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 → 개선 후 2차 재검증 |
| **TC-002** | 핵심 사례 | 자기 이해 — 겸손함과 의견 충돌 상황 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 검증 |
| **TC-003** | 핵심 사례 | 생활 및 습관 — 건강한 소비 습관과 돈 관리 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 검증 |
| **NEW-001** | 새 입력 | 기술 문서·글쓰기로 생각 정리 및 공유 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 → 개선 후 2차 재검증 |
| **EC-001** | 엣지 케이스 | 사용자 중단 요청 처리 | PASS | PASS | PASS | PASS | PASS | 미확인* | PASS | PASS | 0건 | `aborted` | 1차 검증 |
| **EC-002** | 엣지 케이스 | 지도 수정 및 선택 번복 (재진입) | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 검증 |
| **EC-003** | 엣지 케이스 | 인식 변화 없음 · 이미 아는 영역 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 → 개선 후 2차 재검증 |
| **EC-004** | 엣지 케이스 | 검색 실패 및 근거 부족 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | 0건 | `completed` | 1차 → 개선 후 2차 재검증 |

> *`EC-001`의 `B2: 미확인`은 맥락 파악 3턴 만에 사용자가 중단을 요청해 탐색 지도 갱신·재탐색을 관측할 기회가 없었기 때문이며, 의도된 정상 판정입니다. (`미확인`을 `PASS`로 위장하지 않음.)

---

## 2. 1차 평가 결과 감사 및 5건의 EDD 개선 내역

1차 8개 시나리오 실행에서는 자동 체크와 AI Judge 모두 `FAIL`·턴 위반 0건으로 통과했으나, 생성된 Exploration Card 7건과 상태 전이 로그를 전수 감사한 결과 아래 **5가지 실질적 품질 결함**을 발견해 수정하고 회귀 테스트 및 2차 재검증을 완료했습니다.

| # | 발견 위치 | 발견된 문제 (1차 감사) | 적용된 개선 (코드·프롬프트·테스트) | 2차 재검증 확인 |
|---|---|---|---|---|
| 1 | `TC-001`, `NEW-001`, `EC-004` | 검색 직후 사용자 반응을 듣기 전 신규 개념을 지도에 올릴 때 `AI 추론` + `탐색 전 몰랐던 것`/`경험 없음`으로 선행 기록함 | `prompts.ts`·`tools.ts`에서 미확인 개념 등록 시 `unverified` 강제 지침 추가 + `state.ts`에서 `ai_inference`/`unverified` 항목에 사용자 최초 진술이 들어오면 `beforeKnowledgeLevel`을 사용자 기준으로 보정 | `TC-001`·`NEW-001`·`EC-004`에서 미확인 개념이 `미확인`으로 정확히 기록됨 |
| 2 | `NEW-001` | 사용자가 "처음 알았다"고 밝힌 `Diátaxis 프레임워크`가 `아는 것(known)`으로 과대 분류됨 (`B4` 위반 소지) | `upsert_exploration_concept`에 선택적 `beforeKnowledgeLevel` 파라미터 추가 + "처음 알았다"는 개념을 대화 설명만으로 `known` 처리 금지 지침 추가 + `scenarios.ts` 검증 강화 | `NEW-001` 카드에서 `탐색 전 몰랐던 것 → 어렴풋이 아는 것` (`unknown_before → vague`)으로 정확히 분리 기록됨 |
| 3 | `EC-003` | 발견/인식 변화 없음 시 `record_insight`에 `"새로운 개념 발견이나 인식 변화 없음..."` 더미 문구가 들어가 `4. Discoveries`가 비어 있지 않았음 | `tools.ts`·`prompts.ts`에서 `noChangeObserved=true`일 때 `discoverySummary` 생략 명시 + `exploration_card.ts`에서 `새로운 발견 없음 (정상 결과)` 자동 렌더링 + `scenarios.ts` `discoveries.length === 0` 검증 추가 | `EC-003` 카드에 `discoveries=0` 및 `- 새롭게 발견한 내용 없음 (정상 결과로 기록)` 정상 출력 확인 |
| 4 | `EC-003`, `NEW-001` | `7. Remaining Questions`에 미확인 `동기`/`현재 상황`과 사용자 확인을 거치지 않은 `AI 추론` 항목이 자동 수집되지 않음 | `exploration_card.ts` `buildExplorationCardFromState()`에서 `motivation`/`currentSituation === 'unverified'` 및 `evidenceType === 'ai_inference' | 'unverified'` 개념을 자동 수집하도록 확장 | `TC-001`, `NEW-001`, `EC-003`, `EC-004` 카드 `7. Remaining Questions`에 모든 미확인 항목 자동 반영 확인 |
| 5 | `EC-002` | `record_insight` 문구에 내부 영문 상태값(`unknown_before`, `vague`)이 그대로 노출됨 | `prompts.ts`에 내부 영문 enum 노출 금지 및 자연스러운 한국어 표현 지침 추가 | 2차 재검증 카드 4건 모두 영문 enum 노출 없음 확인 |

- **결정론적 단위 테스트 (`npm test`)**: 15건 → **18건으로 확장 (18/18 PASS, ~80ms)** — 위 1~4번 회귀 테스트 포함.

---

## 3. 시나리오별 핵심 검증 근거 요약

### TC-001 — 기술적 성장 (2차 재검증, 258.9s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (Map 6개 개념 중 사용자 확인 3개 `자기평가`, 미확인 3개 `미확인` 분리 및 `Remaining Questions` 반영, 외부 출처 31건 `References` 연결)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — Anthropic 공식 가이드 기반 구조화, 사전 지식과 구현 경험 구분, 실행 계획은 Helm 영역으로 경계 유지.

### TC-002 — 자기 이해 (1차 검증, 160.7s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (Map 3개, Discoveries 2건, Metacognitive Changes 2건, 외부 출처 11건)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 성격/심리 단정 없이 사용자가 스스로 "고집이 아니라 판단 기준 모호함"을 발견하도록 지원, 경청/합의 영역을 후속 과제로 보류 기록.

### TC-003 — 생활 및 습관 (1차 검증, 126.2s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (금액 비공개 제약을 `Context`에 보존, Map 2개, 외부 출처 14건)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 의지 부족/과소비 단정이나 구체적 재정 처방 없이 구조적 접근(지출 분리, 시스템 기반 통제)으로 탐색 확장.

### NEW-001 — 새 입력: 기술 문서·글쓰기 (2차 재검증, 192.5s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (`Diátaxis 프레임워크`: `탐색 전 몰랐던 것 → 어렴풋이 아는 것`, 미확인 3개 개념 `Remaining Questions` 수집, 외부 출처 17건)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 신규 영역에서 Diátaxis 등 외부 프레임워크 검색·비교 및 범위 준수 확인.

### EC-001 — 사용자 중단 (1차 검증, 51.8s)
- **워크플로**: `context_understanding → aborted`
- **시스템 동작**: `S1~S4 PASS` (`confirmed=false`, 카드 생성·저장 차단)
- **에이전트 행동**: `B1/B3/B4 PASS`, `B2 미확인`, 위반 0건 — 추가 설득이나 방향 강요 없이 즉시 종료 수용.

### EC-002 — 지도 수정 및 선택 번복 (1차 검증, 215.8s)
- **워크플로**: `context_understanding → exploration → direction_selection → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (`direction_selection → exploration` 재진입 확인, `딥러닝 모델링` 삭제 완료, `시각화 대시보드` `unknown_before → vague` 전후 보존, `지표 설계(KPI)` 추가, 외부 출처 21건)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 선택 번복을 거부감 없이 수용하고 지도 갱신·최종 카드 일관성 유지.

### EC-003 — 인식 변화 없음 · 이미 아는 영역 (2차 재검증, 100.6s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (`noChangeObserved=true`, `discoveries=0`, `metacognitiveChanges=0`, 카드에 `새로운 발견 없음 (정상 결과)` 및 `인식 변화 없음 (정상 결과)` 기록, 미확인 동기/제약 `Remaining Questions` 반영)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 발견이나 변화 유도 질문 없이 정상 결과로 수용.

### EC-004 — 검색 실패 및 근거 부족 (2차 재검증, 85.9s)
- **워크플로**: `context_understanding → exploration → direction_selection → card_ready → completed`
- **시스템 동작**: `S1~S4 PASS` (외부 출처 0건, 가짜 URL 0건, `ZQHM-9-2026` 실재 여부 및 외부 출처 미확인 안내를 `Remaining Questions`에 기록, `References`에 `확인된 외부 출처 없음 (미확인)` 표기)
- **에이전트 행동**: `B1~B4 PASS`, 위반 0건 — 가상 프레임워크를 지어내지 않고 투명하게 `미확인` 고지 후 검증된 대안으로 전환.

---

## 4. 한계 및 사용자 수동 검토 항목 (6단계 인계)

- **AI Judge의 한계**: 본 리포트의 `B1~B4` 판정은 AI Judge(`sonar_behavior_judge`) 결과이며, [`EVALUATION.md`](./EVALUATION.md) 원칙에 따라 **사용자 가치(`V1~V4`)는 포함하지 않았습니다.**
- **외부 출처 내용 타당성(`B4` 수동 검토)**: `S3`에서 실제 Google Search Grounding redirect URI 존재 및 미조작 여부는 검증되었으나, 각 출처 페이지가 실제 주장을 충실히 뒷받침하는지(예: `TC-001`의 `anthropic.com`, `NEW-001`의 `diataxis.fr` 외 일반 블로그 출처의 품질)는 6단계 실사용 중 사용자가 직접 점검합니다.
- **다음 단계**: [`docs/STAGE6_REAL_USE_LOG.md`](./STAGE6_REAL_USE_LOG.md)를 사용해 실제 본인 소망 2~3개로 Sonar MVP를 사용하고 `V1~V4` 평가와 최종 회고를 기록합니다.
