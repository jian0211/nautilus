# Nautilus / Sonar

**Nautilus**는 개인 한 명의 목표 설정, 실행, 회고를 통해 지속적인 성장을 지원하는 AI 에이전트 프로젝트입니다. (단일 사용자 전용 프로젝트이며, 다중 사용자 서비스는 범위 밖입니다.)

현재 Nautilus의 첫 번째 핵심 모듈인 **Sonar MVP**의 1~6단계(설계·평가 기준·Technical Spike·최소 구현·EDD 평가 및 개선·실사용 및 회고)를 모두 완료했습니다.

## Sonar란?

**Sonar**는 사용자가 막연한 소망을 탐색하면서 자신과 관련 영역에 대한 이해를 높이고, 스스로 성장할 방향을 발견·선택하도록 돕는 탐색 에이전트입니다.

- **담당 범위**: 맥락 이해 → 지식·자기·문제 탐색(Google Search 근거 추적 포함) → 성장 방향 선택 → Exploration Card(Markdown) 확인·저장
- **범위 밖**: 목표 문장 확정, 성공 조건 정의, 실행 계획·학습 로드맵 생성 (후속 모듈 **Helm** 영역)

### Core Values
- **Discovery**: 기존에 몰랐던 지식, 관점, 문제 해결 가능성을 발견합니다.
- **Metacognition**: 자신의 지식 수준, 사고방식, 판단과 행동에 대한 이해를 높입니다.
- **Direction**: 발견한 내용과 자기 이해를 바탕으로 성장 방향을 스스로 선택합니다.

> 발견이나 인식 변화가 매번 발생해야 하는 것은 아닙니다.

## 프로젝트 모듈 로드맵

| 모듈 | 역할 | 상태 |
|---|---|---|
| **Sonar** | 소망 탐색 및 성장 방향 선택, Exploration Card 제공 | **MVP 완료 (1~6단계 완주, v0.3 개선 백로그 정리)** |
| **Helm** *(이름 후보)* | 선택한 방향을 목표 및 성공 조건으로 명확화 | 2027년 1월 이후 검토 |
| **Chamber** *(이름 후보)* | 목표 설정·실행·회고의 성장 사이클 기록 | 장기 구상 |

## MVP 기술 스택 및 아키텍처

- **언어/런타임**: TypeScript, Node.js (`v24.13.0+`)
- **에이전트 프레임워크**: Google ADK (`@google/adk`, `@google/adk-devtools`), `zod`
- **모델 및 도구**: Gemini API (`gemini-flash-latest`), `AgentTool` 기반 `GOOGLE_SEARCH` Grounding, ADK Web
- **도메인 분리**: 상태 머신(`S1/S2`), 출처 추출(`S3`), Exploration Card 렌더러(`S4`)를 ADK와 무관한 순수 TypeScript(`src/domain/`)로 분리해 `node:test`로 결정론적 검증
- **출력 및 개발 방법론**: Markdown (`cards/`), Eval-Driven Development (EDD)

## 디렉터리 구조

```text
.
├── docs/                       # v0.2 설계·평가·로드맵 문서, Stage 5 리포트 및 Stage 6 실사용 로그
│   ├── VISION.md
│   ├── DESIGN.md
│   ├── EVALUATION.md
│   ├── EVAL_RUBRIC_v0.2.md
│   ├── TEST_CASES.md
│   ├── ROADMAP.md
│   ├── EVAL_REPORT_STAGE5.md   # Stage 5 8개 시나리오 EDD 평가 및 5건 개선·재검증 리포트
│   └── STAGE6_REAL_USE_LOG.md  # Stage 6 실사용 V1~V4 평가 및 최종 회고 기록
├── src/
│   ├── domain/                 # ADK 비종속 핵심 도메인 로직 (S1~S4)
│   │   ├── state.ts            # 4가지 상태 모델 및 워크플로 전환 가드 (S1, S2)
│   │   ├── grounding.ts        # Google Search 출처 추출·중복 제거 (S3)
│   │   └── exploration_card.ts # 단일 Zod 스키마, 요약+8섹션 렌더러, cards/ 저장 (S4)
│   ├── agents/sonar/           # Sonar MVP ADK 에이전트
│   │   ├── agent.ts            # rootAgent (단일 Stateful 오케스트레이터)
│   │   ├── prompts.ts          # 동적 InstructionProvider (P1~P4, 범위 잠금)
│   │   ├── tools.ts            # 상태 머신 및 카드 미리보기·저장 FunctionTools
│   │   └── web_researcher.ts   # GOOGLE_SEARCH 전용 서브 에이전트 (출처 자동 전파)
│   ├── eval/
│   │   ├── behavior_judge.ts   # B1~B4 Zod 구조화 AI Judge
│   │   └── scenarios.ts        # Stage 5 EDD 8개 시나리오(TC-001~003, NEW-001, EC-001~004)
│   ├── scripts/
│   │   ├── verify_mvp_e2e.ts   # 단일 세션 E2E 통합 검증 스크립트
│   │   └── run_edd_eval.ts     # 8개 시나리오 병렬 EDD 평가 러너 (S1~S4 + B1~B4)
│   └── tests/
│       └── system_behavior.test.ts # S1~S4 결정론적 자동 테스트 (node:test, 18건)
├── cards/                      # 생성된 Exploration Card(.md) 저장 위치
├── SPIKE_LOG.md                # 3단계 Technical Spike(TS-1~TS-6) 검증 기록
├── .env.example                # 환경변수 템플릿 (실제 키는 로컬 .env에 설정)
├── package.json
└── tsconfig.json
```

## 실행 명령어

```bash
# 1) 타입체크 및 S1~S4 시스템 동작 자동 테스트 (API 호출 없음)
npm run typecheck
npm test

# 2) ADK Web 개발 UI 실행 (sonar 에이전트 대화 테스트)
npm run adk:web

# 3) ADK CLI 대화 실행
npm run adk:run

# 4) Sonar MVP 단일 세션 E2E 통합 검증 (임시 폴더 저장 + B1~B4 AI Judge)
npm run verify:e2e

# 5) Stage 5 전체 EDD 평가 스위트 실행 (8개 시나리오 병렬 검증, 특정 ID 필터 가능)
npm run eval:edd
# 예: npm run eval:edd -- TC-001 EC-004 --out report.md
```

## 로컬 환경 설정 및 보안 주의사항

1. `.env.example`을 복사해 `.env` 파일을 생성하고 로컬에서 직접 `GEMINI_API_KEY`를 입력하세요. `.env`는 `.gitignore`에 포함되어 Git에 커밋되지 않습니다.
2. **개인 데이터 보호**: 유료 티어(Cloud Billing 연결) + AI Studio Generate Content API 로깅 비활성화 + `Contributor Tier` 미활성화 상태를 확인한 뒤 실사용하세요. `web_researcher` 검색 쿼리에는 민감한 개인정보를 넣지 않습니다. (상세 내용은 [`SPIKE_LOG.md`](./SPIKE_LOG.md) 참조)
