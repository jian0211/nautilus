# Nautilus / Sonar

**Nautilus**는 개인 한 명의 목표 설정, 실행, 회고를 통해 지속적인 성장을 지원하는 AI 에이전트 프로젝트입니다. (단일 사용자 전용 프로젝트이며, 다중 사용자 서비스는 범위 밖입니다.)

현재는 Nautilus의 첫 번째 핵심 모듈인 **Sonar MVP**를 개발 중입니다.

## Sonar란?

**Sonar**는 사용자가 막연한 소망을 탐색하면서 자신과 관련 영역에 대한 이해를 높이고, 스스로 성장할 방향을 발견·선택하도록 돕는 탐색 에이전트입니다.

- **담당 범위**: 맥락 이해 → 지식·자기·문제 탐색 → 성장 방향 선택 → Exploration Card(Markdown) 생성
- **범위 밖**: 목표 문장 확정, 성공 조건 정의, 실행 계획 생성 (후속 모듈 **Helm** 영역)

### Core Values
- **Discovery**: 기존에 몰랐던 지식, 관점, 문제 해결 가능성을 발견합니다.
- **Metacognition**: 자신의 지식 수준, 사고방식, 판단과 행동에 대한 이해를 높입니다.
- **Direction**: 발견한 내용과 자기 이해를 바탕으로 성장 방향을 스스로 선택합니다.

> 발견이나 인식 변화가 매번 발생해야 하는 것은 아닙니다.

## 프로젝트 모듈 로드맵

| 모듈 | 역할 | 상태 |
|---|---|---|
| **Sonar** | 소망 탐색 및 성장 방향 선택, Exploration Card 제공 | **MVP 개발 중 (현재)** |
| **Helm** *(이름 후보)* | 선택한 방향을 목표 및 성공 조건으로 명확화 | 2027년 1월 이후 검토 |
| **Chamber** *(이름 후보)* | 목표 설정·실행·회고의 성장 사이클 기록 | 장기 구상 |

## MVP 기술 스택

- **언어/런타임**: TypeScript, Node.js
- **에이전트 프레임워크**: Google ADK (`@google/adk`, `@google/adk-devtools`), `zod`
- **모델 및 도구**: Gemini API, Google Search Grounding, ADK Web
- **출력 및 개발 방법론**: Markdown (`cards/`), Eval-Driven Development (EDD)

## 디렉터리 구조

```text
.
├── docs/                   # v0.2 설계·평가·로드맵 문서 및 상세 Rubric
│   ├── VISION.md
│   ├── DESIGN.md
│   ├── EVALUATION.md
│   ├── EVAL_RUBRIC_v0.2.md
│   ├── TEST_CASES.md
│   └── ROADMAP.md
├── cards/                  # 생성된 Exploration Card(.md) 저장 위치
├── SPIKE_LOG.md            # Technical Spike(TS-1~) 검증 기록
├── .env.example            # 환경변수 템플릿 (실제 키는 로컬 .env에 설정)
├── package.json
└── tsconfig.json
```

## 로컬 환경 설정 주의사항

1. `.env.example`을 복사해 `.env` 파일을 생성하고 로컬에서 직접 API 키를 입력하세요. `.env`는 `.gitignore`에 포함되어 Git에 커밋되지 않습니다.
2. **개인 데이터 보호**: Gemini API 무료/유료 티어의 데이터 이용·저장·로그 정책을 확인하고 설정하기 전에는 실제 민감한 개인 데이터를 입력하지 마세요. (상세 내용은 [`SPIKE_LOG.md`](./SPIKE_LOG.md) 참조)
