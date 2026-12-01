# Design Gate Rules (Stage 01)

적용 범위: 전역 (`docs/specs/**`, `docs/adr/**`, `.agents/rules/**` 및 신규 모듈 구현 시 `src/**`)

## 필수 규칙 (Must)
1. **단일 단위 설계**: 상세설계(LLD)는 한 번에 하나의 Phase 또는 하나의 모듈 단위로 `docs/specs/NN-<name>.md`에 작성한다.
2. **LLD 4대 필수 표준**: 모든 `docs/specs/*.md`는 코드블록 외부의 `##` 섹션으로 아래 4개를 비어 있지 않게 포함한다.
   - `파일 경로 및 역할`
   - `입출력 스키마`
   - `예외 · 실패`
   - `검증 방법`
3. **상태 헤더 준수**: LLD는 `- **상태**: \`Draft\` | \`Audited\` | \`Approved\``(템플릿은 `Template`), ADR은 `- **Status**: \`proposed\` | \`accepted\` | \`rejected\` | \`deprecated\` | \`superseded by ADR-YYYY\``(템플릿은 `Template`)를 명시한다.
4. **MADR 4.0 준수**: 주요 아키텍처·트레이드오프 결정은 `docs/adr/NNNN-<name>.md`에 MADR 4.0 필수 5개 섹션을 비어 있지 않게 기록한다.
5. **규칙 파일 예산 및 평면 구조**: `.agents/rules/` 파일은 `snake_case.md` 네이밍, 파일당 `24KB` 미만, 전체 합산 추정 토큰 `20,000` 이내(`Math.ceil(utf8Bytes / 2)` 보수적 근사)를 유지하며, 관리 디렉터리 내 심볼릭 링크·하위 디렉터리·비-`.md` 파일을 두지 않는다.

## 금지 규칙 (Never)
1. **Gate 1 미승인 구현 금지**: 신규 Phase/모듈은 해당 LLD가 `Approved`(독립 레드팀 감사 `PASS` + 인간 명시적 `GO`)가 되기 전에 프로덕션 코드를 작성하지 않는다.
2. **Non-Goals 침범 금지**: 개별 프로덕트의 비즈니스 로직이나 앱 전용 평가 루브릭을 범용 개발 시스템 설계·규칙에 혼입하지 않는다.
3. **기존 제품 문서 임의 수정 금지**: 승인된 스펙 범위 밖의 기존 프로덕트 문서를 무단 변경하지 않는다.

## Gate 1 면제 범위 (Lightweight Bypass)
1인 개발 마찰을 줄이기 위해 아래 소규모 변경은 별도 LLD 없이 진행할 수 있다.
- 오타·표현 다듬기, 주석 보완
- 이미 `Approved`된 스펙 범위 내의 버그 수정
- 프로덕션에 머지하지 않는 일회성 탐색적 Spike
