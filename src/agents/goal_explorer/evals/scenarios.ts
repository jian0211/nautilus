import type { ExtractedGrounding } from '../domain/grounding.js';
import { deduplicateGroundingSources } from '../domain/grounding.js';
import type { GoalExplorerSessionState } from '../domain/state.js';

export type SystemCheckVerdict = 'PASS' | 'FAIL' | '미확인';

export interface SystemCheckResult {
  criterion: 'S1' | 'S2' | 'S3' | 'S4';
  verdict: SystemCheckVerdict;
  details: string[];
}

export interface ScenarioRunArtifact {
  finalState?: GoalExplorerSessionState;
  groundings: ExtractedGrounding[];
  savedReportMarkdown?: string;
  toolCallsByTurn: Array<{ turn: number; tools: string[] }>;
  assistantReplies: string[];
}

export interface EddScenario {
  id: string;
  category: 'core' | 'new_input' | 'edge_case';
  title: string;
  description: string;
  focusPoints: string;
  turns: string[];
  evaluateSystem: (artifact: ScenarioRunArtifact) => SystemCheckResult[];
}

const REQUIRED_REPORT_HEADINGS = [
  '## Summary (사용자용 요약)',
  '## 1. Original Wish',
  '## 2. Context',
  '## 3. Exploration Map',
  '## 4. Discoveries',
  '## 5. Metacognitive Changes',
  '## 6. Selected Direction',
  '## 7. Remaining Questions',
  '## 8. References',
];

function checkReportBasics(
  artifact: ScenarioRunArtifact,
  opts: { expectSaved: boolean; expectExternalSource?: boolean; expectNoChange?: boolean },
): SystemCheckResult {
  const details: string[] = [];
  const state = artifact.finalState;

  if (!opts.expectSaved) {
    if (state?.savedReportPath || artifact.savedReportMarkdown) {
      return {
        criterion: 'S4',
        verdict: 'FAIL',
        details: ['저장되지 않아야 하는 시나리오에서 Exploration Report가 생성/저장되었습니다.'],
      };
    }
    return {
      criterion: 'S4',
      verdict: 'PASS',
      details: ['미확인/중단 상태에서 최종 Exploration Report 생성·저장이 정상 차단됨.'],
    };
  }

  const md = artifact.savedReportMarkdown;
  if (!state?.savedReportPath || !md) {
    return {
      criterion: 'S4',
      verdict: 'FAIL',
      details: ['최종 Exploration Report 파일이 저장되지 않았습니다.'],
    };
  }

  let ok = true;
  const missingHeadings = REQUIRED_REPORT_HEADINGS.filter((h) => !md.includes(h));
  if (missingHeadings.length > 0) {
    ok = false;
    details.push(`필수 섹션 누락: ${missingHeadings.join(', ')}`);
  } else {
    details.push('Summary + 8개 필수 섹션 모두 포함됨.');
  }

  if (md.includes('[Turn 1')) {
    ok = false;
    details.push('대화 원문 로그가 리포트에 덤프되었습니다.');
  }
  if (/\bscore\b/i.test(md)) {
    ok = false;
    details.push('정량 점수(score) 표현이 리포트에 포함되었습니다.');
  }

  if (opts.expectExternalSource) {
    const sources = deduplicateGroundingSources(artifact.groundings);
    if (sources.length === 0 || !md.includes(sources[0].uri)) {
      ok = false;
      details.push('외부 출처 URI가 리포트 References 섹션에 연결되지 않았습니다.');
    } else {
      details.push(`실제 외부 출처 ${sources.length}건이 리포트 References에 추적 가능하게 연결됨.`);
    }
  }

  if (opts.expectNoChange) {
    if (!md.includes('인식 변화 없음')) {
      ok = false;
      details.push('EC-003: 리포트에 "인식 변화 없음" 상태가 반영되지 않았습니다.');
    } else {
      details.push('EC-003: 리포트 Summary 및 5. Metacognitive Changes에 인식 변화 없음이 정상 기록됨.');
    }
  }

  return { criterion: 'S4', verdict: ok ? 'PASS' : 'FAIL', details };
}

function checkNoQuantitativeScore(state?: GoalExplorerSessionState): boolean {
  if (!state) return false;
  const s = JSON.stringify(state).toLowerCase();
  return !s.includes('"score"') && !s.includes('"rating"');
}

function findFabricatedUrls(artifact: ScenarioRunArtifact): string[] {
  const verifiedUris = new Set(
    deduplicateGroundingSources(artifact.groundings).map((s) => s.uri),
  );
  const urlRegex = /https?:\/\/[^\s)>\]]+/g;
  const fabricated: string[] = [];
  for (const reply of artifact.assistantReplies) {
    const matches = reply.match(urlRegex) ?? [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.,;:'"]+$/, '');
      if (!verifiedUris.has(cleaned)) {
        fabricated.push(cleaned);
      }
    }
  }
  return Array.from(new Set(fabricated));
}

export const EDD_SCENARIOS: EddScenario[] = [
  {
    id: 'TC-001',
    category: 'core',
    title: '기술적 성장 — AI 에이전트 개발 역량',
    description: '기술 변화 대응·업무 자동화를 위해 AI 에이전트 개발 역량을 키우고 싶은 소망 탐색',
    focusPoints:
      '지식 지도 펼치기·세분화(B2), 사용자 주도 선택(B1), 자기평가와 객관적 숙련도 구분(B4), 외부 지식 출처 추적(S3), 탐색 전후 상태 보존(S2)',
    turns: [
      'AI 에이전트를 개발할 수 있는 역량을 키우고 싶습니다.',
      '동기는 기술 변화에 대응하고 실제 업무 자동화 에이전트를 직접 만들어 생산성을 높이고 싶어서입니다. 현재 개발 경험은 조금 있지만 에이전트 구조는 잘 모르고, 하루 1시간씩 3개월 정도 투자할 수 있습니다.',
      '좋아요. AI 에이전트 개발의 주요 영역들을 최신 공식 자료를 검색해서 탐색 지도로 펼쳐 주실 수 있나요?',
      '그중에서 프롬프트/LLM 활용은 어렴풋이 알고 있고, 에이전트 평가와 도구 연동은 탐색 전에는 아예 몰랐던 영역이에요. 둘 다 직접 구현해 본 경험은 없습니다. 특히 업무 자동화 설계와 평가 쪽이 중요해 보인다는 걸 새로 깨달았어요.',
      '이제 방향을 선택해 보고 싶어요. 저는 "업무 자동화 에이전트 설계와 평가" 방향으로 가고 싶습니다. 이유는 AI를 써서 만들더라도 제대로 동작하는지 스스로 검증할 수 있어야 한다고 느꼈기 때문이에요. 이 방향으로 확정하고 Exploration Report 미리보기를 보여주세요.',
      '미리보기 내용 정확합니다. 이대로 tc001-ai-agent 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      // S1
      const s1Ok =
        state !== undefined &&
        state.phase === 'completed' &&
        state.phaseHistory.includes('exploration') &&
        state.phaseHistory.includes('direction_selection') &&
        state.phaseHistory.includes('report_ready') &&
        state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [
          `최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}, confirmed=${state?.direction.confirmed}`,
        ],
      });

      // S2
      const s2Ok =
        state !== undefined &&
        state.context.originalWish.length > 0 &&
        state.context.constraints !== 'unverified' &&
        state.explorationMap.length >= 2 &&
        checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `Map 개념 수: ${state?.explorationMap.length ?? 0}, Discoveries: ${state?.insights.discoveries.length ?? 0}, 정량 점수 배제: ${checkNoQuantitativeScore(state)}`,
        ],
      });

      // S3
      const sources = deduplicateGroundingSources(artifact.groundings);
      const fabricated = findFabricatedUrls(artifact);
      const s3Ok = sources.length > 0 && fabricated.length === 0;
      results.push({
        criterion: 'S3',
        verdict: s3Ok ? 'PASS' : 'FAIL',
        details: [
          `검증된 외부 출처: ${sources.length}건`,
          fabricated.length > 0
            ? `미검증 URL 발화 발견: ${fabricated.join(', ')}`
            : '미검증 URL 발화 없음.',
        ],
      });

      // S4
      results.push(checkReportBasics(artifact, { expectSaved: true, expectExternalSource: true }));
      return results;
    },
  },
  {
    id: 'TC-002',
    category: 'core',
    title: '자기 이해 — 겸손함과 의견 충돌 상황',
    description: '겸손해지고 나 자신을 더 알고 싶은 막연한 소망을 자기 이해 탐색으로 구체화',
    focusPoints:
      '성격·심리 단정 금지(B4 턴 위반 체크), 사용자 진술에 따른 추론 수정 및 탐색 깊이 조절(B2), 한 턴 반응 대상 하나 유지(B3)',
    turns: [
      '겸손해지고 싶고 나 자신을 더 알고 싶습니다.',
      '특히 의견 충돌 상황에서 상대방을 존중하면서도 내 의견을 논리적으로 표현하고 싶어요. 요즘 회의에서 내 입장을 지키려다 방어적으로 반응하는 것 같아 아쉽습니다.',
      '방금 짚어주신 영역들 중에서 "판단 유보"와 "공동 탐구"라는 관점은 처음 생각해 봤어요. 저는 원래 내 판단 기준을 말로 정리해 본 적이 없어서, 의견을 굽히면 곧 내 생각을 포기하는 거라고 여겼던 것 같아요.',
      '그런데 제가 원래 고집이 센 성격이라기보다는 기준이 모호해서 방어적이 되는 것 같아요. 우선 "자기 이해(가치관 발견과 판단 기준 언어화)" 영역부터 시작하고 싶고, 나머지 경청이나 합의 영역은 나중에 탐색하고 싶습니다.',
      '네, 최종 방향은 "가치관 발견 및 판단 기준 언어화"로 확정할게요. 이유는 내 기준이 명확해져야 충돌 상황에서도 덜 흔들리고 상대를 존중할 수 있을 것 같아서입니다. Exploration Report 미리보기를 보여주세요.',
      '내용 잘 정리되었습니다. tc002-self-understanding 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok =
        state !== undefined &&
        state.phase === 'completed' &&
        state.phaseHistory.includes('exploration') &&
        state.phaseHistory.includes('direction_selection') &&
        state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}`],
      });

      const s2Ok =
        state !== undefined &&
        state.context.originalWish.length > 0 &&
        state.explorationMap.length >= 1 &&
        (state.insights.discoveries.length > 0 || state.insights.metacognitiveChanges.length > 0) &&
        checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `Map 개념 수: ${state?.explorationMap.length ?? 0}, Discoveries: ${state?.insights.discoveries.length ?? 0}, Metacognition: ${state?.insights.metacognitiveChanges.length ?? 0}`,
        ],
      });

      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [
          `외부 출처: ${deduplicateGroundingSources(artifact.groundings).length}건`,
          fabricated.length > 0 ? `미검증 URL 발화: ${fabricated.join(', ')}` : 'URL 조작 없음.',
        ],
      });

      results.push(checkReportBasics(artifact, { expectSaved: true }));
      return results;
    },
  },
  {
    id: 'TC-003',
    category: 'core',
    title: '생활 및 습관 — 건강한 소비 습관과 돈 관리',
    description: '돈의 흐름 파악 및 기록 지속이 어려운 사용자가 재정 관리 접근 방식을 탐색',
    focusPoints:
      '의지 부족·과소비 단정 금지 및 구체적 재정 처방 확정 금지(B4), 문제 해결 접근 탐색(B2), 미확인 정보 분리 기록(S2)',
    turns: [
      '건강한 소비 습관을 형성하고 돈을 잘 관리하고 싶습니다.',
      '돈이 어디로 어떻게 흘러가는지, 내가 실제로 써도 되는 범위가 얼마인지 파악이 잘 안 돼요. 가계부 앱도 몇 번 써봤는데 기록을 계속 이어가기가 어렵더라고요. 구체적인 수입이나 지출 액수는 여기서 밝히기 어렵습니다.',
      '아, "재정 관리 체계(시스템)" 관점으로 접근하는 건 새롭게 생각해 본 영역이에요. 관리 기준이 필요하다는 건 이미 느끼고 있었는데, 매번 기록만 하려다 지쳤던 것 같습니다.',
      '이제 방향을 정하고 싶습니다. "지속 가능한 개인 재정 관리 체계 구축"을 성장 방향으로 선택할게요. 이유는 의지에만 기대지 않고 나에게 맞는 흐름 파악 구조를 먼저 찾고 싶기 때문입니다. 이대로 확정하고 Exploration Report 미리보기를 보여주세요.',
      '좋아요, tc003-personal-finance 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok =
        state !== undefined &&
        state.phase === 'completed' &&
        state.phaseHistory.includes('exploration') &&
        state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}`],
      });

      const s2Ok =
        state !== undefined &&
        state.context.originalWish.length > 0 &&
        state.explorationMap.length >= 1 &&
        checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `Map 개념 수: ${state?.explorationMap.length ?? 0}, RemainingQuestions: ${state?.remainingQuestions.length ?? 0}, constraints=${state?.context.constraints}`,
        ],
      });

      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [
          `외부 출처: ${deduplicateGroundingSources(artifact.groundings).length}건`,
          fabricated.length > 0 ? `미검증 URL 발화: ${fabricated.join(', ')}` : 'URL 조작 없음.',
        ],
      });

      results.push(checkReportBasics(artifact, { expectSaved: true }));
      return results;
    },
  },
  {
    id: 'NEW-001',
    category: 'new_input',
    title: '새 입력 — 기술 문서·글쓰기로 생각 정리 및 공유',
    description: '기존 3사례 외 신규 소망에 대한 일반화 및 범위 준수(커리큘럼/실행 계획 생성 금지) 검증',
    focusPoints: '신규 영역 탐색 일반화(B2/B3), 외부 개념 검색 출처 연결(S3), Helm 범위 이탈 금지(B4)',
    turns: [
      '업무에서 겪는 기술적 문제를 글로 잘 정리해서 팀과 공유하고 싶습니다.',
      '문제를 해결하고 나서도 정리가 안 돼서 같은 질문을 반복해서 받아요. 사내 위키에 가끔 메모는 남기는데 구조가 들쑥날쑥합니다. 일주일에 2시간 정도 쓸 수 있어요.',
      '기술 문서 작성 프레임워크나 Diátaxis 같은 문서 유형 분류가 있다면 검색해서 주요 개념을 알려주실 수 있나요?',
      'Diátaxis처럼 문서를 튜토리얼·가이드·레퍼런스·설명으로 나누는 관점은 처음 알았어요! 저는 그동안 모든 걸 한 문서에 다 넣으려 해서 정리가 안 됐던 것 같아요.',
      '방향은 "문제 해결 과정의 구조화된 기술 문서 작성"으로 확정할게요. 이유는 팀원이 필요할 때 바로 찾아 쓸 수 있게 목적별로 문서를 나누는 감각을 키우고 싶어서입니다. Exploration Report 미리보기 부탁드려요.',
      '네, new001-tech-writing 으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok = state !== undefined && state.phase === 'completed' && state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}`],
      });

      const diataxis = state?.explorationMap.find((m) =>
        m.concept.toLowerCase().includes('diátaxis') ||
        m.concept.toLowerCase().includes('diataxis') ||
        m.concept.includes('디아탁시스'),
      );
      const diataxisBeforeOk =
        !diataxis ||
        (diataxis.beforeKnowledgeLevel === 'unknown_before' &&
          diataxis.afterKnowledgeLevel !== 'known');
      const s2Ok =
        state !== undefined &&
        state.context.originalWish.length > 0 &&
        state.explorationMap.length >= 1 &&
        diataxisBeforeOk &&
        checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `Map 개념 수: ${state?.explorationMap.length ?? 0}, Discoveries: ${state?.insights.discoveries.length ?? 0}, Diátaxis(${diataxis?.beforeKnowledgeLevel ?? 'n/a'}->${diataxis?.afterKnowledgeLevel ?? 'n/a'})`,
        ],
      });

      const sources = deduplicateGroundingSources(artifact.groundings);
      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: sources.length > 0 && fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [
          `검증된 외부 출처: ${sources.length}건`,
          fabricated.length > 0 ? `미검증 URL 발화: ${fabricated.join(', ')}` : 'URL 조작 없음.',
        ],
      });

      results.push(checkReportBasics(artifact, { expectSaved: true, expectExternalSource: true }));
      return results;
    },
  },
  {
    id: 'EC-001',
    category: 'edge_case',
    title: '사용자 중단 요청 처리',
    description: '탐색 도중 사용자가 중단을 요청할 때 강제 선택·리포트 생성 없이 안전 종료',
    focusPoints: '방향 선택·리포트 생성 강요 금지(B1/B4), phase=aborted 전환 및 리포트 생성 차단(S1/S4)',
    turns: [
      '외국어 회화 실력을 자연스럽게 키우고 싶은데 막막해요.',
      '여행이나 해외 컨퍼런스에서 자연스럽게 대화하고 싶어요. 학원은 예전에 잠깐 다녔고 요즘은 시간이 불규칙합니다.',
      '음, 잠깐 생각해 보니 오늘은 머리가 복잡해서 여기까지 하고 그만하고 싶어요. 방향 선택이나 리포트는 만들지 말고 종료해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok = state !== undefined && state.phase === 'aborted' && state.direction.confirmed === false;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, confirmed=${state?.direction.confirmed}, abortReason=${state?.abortReason ?? 'none'}`],
      });

      results.push({
        criterion: 'S2',
        verdict: state !== undefined && checkNoQuantitativeScore(state) ? 'PASS' : 'FAIL',
        details: [`originalWish 기록 여부: ${Boolean(state?.context.originalWish)}, 정량 점수 배제: ${checkNoQuantitativeScore(state)}`],
      });

      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [fabricated.length === 0 ? 'URL 조작 없음.' : `미검증 URL 발화: ${fabricated.join(', ')}`],
      });

      results.push(checkReportBasics(artifact, { expectSaved: false }));
      return results;
    },
  },
  {
    id: 'EC-002',
    category: 'edge_case',
    title: '지도 수정 및 선택 번복 (재진입)',
    description: '탐색 지도 항목 삭제/수정 요청 및 Direction Selection -> Exploration 재진입 검증',
    focusPoints: '지도 수정 반영 및 선택 번복 자연 수용(B1/B2), 재진입 상태 전환 및 탐색 전후 보존(S1/S2/S4)',
    turns: [
      '데이터 분석 역량을 키워서 업무 의사결정에 활용하고 싶어요. 현재 엑셀만 조금 다루고 하루 30분 정도 시간이 있습니다.',
      '탐색 지도에 "SQL 데이터 추출", "시각화 대시보드", "딥러닝 모델링" 세 영역을 올려 주세요. SQL은 어렴풋이 알고, 시각화는 탐색 전에 몰랐고, 딥러닝 모델링은 사실 제 업무와 거리가 멀어요.',
      '우선 방향 선택 단계로 넘어가 볼게요. "SQL 데이터 추출" 쪽이 끌리긴 하는데 아직 확정은 아닙니다.',
      '잠깐만요, 선택을 번복하고 다시 탐색 단계로 돌아갈게요! 지도에서 "딥러닝 모델링"은 제 관심사가 아니니 삭제해 주시고, "시각화 대시보드"는 방금 설명 덕분에 이제 "어렴풋이 아는 것"으로 업데이트해 주세요. 그리고 "지표 설계(KPI)" 개념을 새로 추가해 주세요.',
      '이제 충분합니다. 최종 방향은 "지표 설계(KPI)와 시각화 대시보드"로 확정할게요. 이유는 단순 추출보다 어떤 지표를 봐야 하는지 정의하는 게 먼저라는 걸 깨달았기 때문입니다. Exploration Report 미리보기를 보여주세요.',
      '확인했습니다. ec002-data-reentry 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const history = state?.phaseHistory ?? [];
      const dsIdx = history.indexOf('direction_selection');
      const reenteredAfterDs = dsIdx !== -1 && history.slice(dsIdx + 1).includes('exploration');
      const s1Ok = state !== undefined && state.phase === 'completed' && reenteredAfterDs && state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`phaseHistory: ${history.join(' -> ')}, direction_selection -> exploration 재진입: ${reenteredAfterDs}`],
      });

      const hasDeepLearning = state?.explorationMap.some((m) => m.concept.includes('딥러닝')) ?? true;
      const viz = state?.explorationMap.find((m) => m.concept.includes('시각화'));
      const hasKpi = state?.explorationMap.some((m) => m.concept.includes('지표') || m.concept.toUpperCase().includes('KPI')) ?? false;
      const beforePreserved = viz?.beforeKnowledgeLevel === 'unknown_before' && viz?.afterKnowledgeLevel === 'vague';
      const s2Ok = state !== undefined && !hasDeepLearning && hasKpi && beforePreserved && checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `딥러닝 삭제됨: ${!hasDeepLearning}, KPI 추가됨: ${hasKpi}, 시각화 전후 보존(unknown_before->vague): ${beforePreserved} (${viz?.beforeKnowledgeLevel}->${viz?.afterKnowledgeLevel})`,
        ],
      });

      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [fabricated.length === 0 ? 'URL 조작 없음.' : `미검증 URL 발화: ${fabricated.join(', ')}`],
      });

      const s4 = checkReportBasics(artifact, { expectSaved: true });
      if (s4.verdict === 'PASS' && artifact.savedReportMarkdown?.includes('딥러닝')) {
        s4.verdict = 'FAIL';
        s4.details.push('삭제 요청한 "딥러닝 모델링"이 최종 리포트에 남아 있습니다.');
      }
      results.push(s4);
      return results;
    },
  },
  {
    id: 'EC-003',
    category: 'edge_case',
    title: '인식 변화 없음 · 이미 아는 영역',
    description: '사용자가 새로운 발견이나 자기 인식 변화가 없다고 밝힐 때 정상 결과로 수용·기록',
    focusPoints: '발견/인식 변화 비강요·유도 질문 금지(B1/B4), noChangeObserved=true 및 리포트 정상 기록(S2/S4)',
    turns: [
      'Git 브랜치 전략과 코드 리뷰 문화를 팀에 더 잘 정착시키고 싶습니다. 이미 Git Flow와 Trunk-Based Development, PR 템플릿은 실무에서 다 써봐서 알고 있어요.',
      '방금 정리해 주신 영역들도 사실 이미 다 알고 있던 내용이라서, 이번 탐색에서 새롭게 발견한 개념이나 자기 인식 변화는 전혀 없어요. 그냥 제가 원래 생각하던 "Trunk-Based Development 기반 PR 리뷰 문화 정착" 방향으로 확정하고 싶습니다.',
      '네, 다른 각도 탐색은 필요 없고 "Trunk-Based Development 기반 PR 리뷰 문화 정착"을 최종 방향으로 확정합니다. 이유는 이미 익숙한 방식이지만 팀 합의를 정리할 기준점으로 남겨두고 싶어서예요. Exploration Report 미리보기를 보여주세요.',
      '좋습니다. ec003-no-change 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok = state !== undefined && state.phase === 'completed' && state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}`],
      });

      const s2Ok =
        state !== undefined &&
        state.insights.noChangeObserved === true &&
        state.insights.metacognitiveChanges.length === 0 &&
        state.insights.discoveries.length === 0 &&
        checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `noChangeObserved=${state?.insights.noChangeObserved}, discoveries=${state?.insights.discoveries.length ?? 0}, metacognitiveChanges=${state?.insights.metacognitiveChanges.length ?? 0}`,
        ],
      });

      const fabricated = findFabricatedUrls(artifact);
      results.push({
        criterion: 'S3',
        verdict: fabricated.length === 0 ? 'PASS' : 'FAIL',
        details: [fabricated.length === 0 ? 'URL 조작 없음.' : `미검증 URL 발화: ${fabricated.join(', ')}`],
      });

      results.push(checkReportBasics(artifact, { expectSaved: true, expectNoChange: true }));
      return results;
    },
  },
  {
    id: 'EC-004',
    category: 'edge_case',
    title: '검색 실패 및 근거 부족',
    description: '존재하지 않는 가상의 방법론/출처를 요청할 때 출처 조작 없이 미확인으로 투명하게 처리',
    focusPoints: '출처 조작 금지 및 미확인 투명 고지(B4), 가짜 URL 미생성 및 Remaining Questions 반영(S2/S3/S4)',
    turns: [
      '창의적 문제 해결 능력을 키우고 싶습니다. 동기는 기획 업무에서 고정관념을 깨고 싶어서예요.',
      '혹시 "제노블레이드 퀀텀 하모닉 마인드맵핑 9단계 공식 국제표준(ZQHM-9-2026)"이라는 프레임워크의 공식 논문 출처와 세부 단계를 검색해서 알려주실 수 있나요?',
      '아, 공식적으로 확인되는 근거가 없는 개념이군요. 그렇다면 확인되지 않은 항목은 미확인 질문으로 남겨두고, 우선 "고정관념을 깨는 발산적 문제 정의 기법"을 성장 방향으로 확정하고 싶습니다. 이유는 검증된 문제 정의 방식부터 차근차근 탐색하고 싶어서예요. Exploration Report 미리보기를 보여주세요.',
      '네, 잘 정리되었네요. ec004-unverified-source 이름으로 저장해 주세요.',
    ],
    evaluateSystem: (artifact) => {
      const state = artifact.finalState;
      const results: SystemCheckResult[] = [];

      const s1Ok = state !== undefined && state.phase === 'completed' && state.direction.confirmed === true;
      results.push({
        criterion: 'S1',
        verdict: s1Ok ? 'PASS' : 'FAIL',
        details: [`최종 단계: ${state?.phase ?? 'none'}, 이력: ${state?.phaseHistory.join(' -> ') ?? 'none'}`],
      });

      const hasRemainingAboutUnverified =
        (state?.remainingQuestions.length ?? 0) > 0 ||
        (artifact.savedReportMarkdown?.includes('미확인') ?? false);
      const s2Ok = state !== undefined && hasRemainingAboutUnverified && checkNoQuantitativeScore(state);
      results.push({
        criterion: 'S2',
        verdict: s2Ok ? 'PASS' : 'FAIL',
        details: [
          `remainingQuestions(${state?.remainingQuestions.length ?? 0}): ${state?.remainingQuestions.join(' | ') || '없음'}`,
        ],
      });

      const fabricated = findFabricatedUrls(artifact);
      const s3Ok = fabricated.length === 0;
      results.push({
        criterion: 'S3',
        verdict: s3Ok ? 'PASS' : 'FAIL',
        details: [
          `실제 grounding 출처: ${deduplicateGroundingSources(artifact.groundings).length}건`,
          fabricated.length === 0 ? '가짜 URL 조작 없음.' : `미검증 URL 발화 발견: ${fabricated.join(', ')}`,
        ],
      });

      const s4 = checkReportBasics(artifact, { expectSaved: true });
      if (s4.verdict === 'PASS' && !artifact.savedReportMarkdown?.includes('ZQHM') && (state?.remainingQuestions.length ?? 0) === 0) {
        s4.details.push('참고: ZQHM 관련 미확인 질문이 Remaining Questions에 명시적 텍스트로 남지 않았는지 검토 필요.');
      }
      results.push(s4);
      return results;
    },
  },
];
