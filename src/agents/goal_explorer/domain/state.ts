export type GoalExplorerPhase =
  | 'context_understanding'
  | 'exploration'
  | 'direction_selection'
  | 'report_ready'
  | 'completed'
  | 'aborted';

export type KnowledgeLevel =
  | 'known'
  | 'vague'
  | 'unknown_before'
  | 'unverified';

export type PracticeExperience =
  | 'experienced'
  | 'tried_hard'
  | 'none'
  | 'unverified';

export type EvidenceType =
  | 'user_statement'
  | 'ai_inference'
  | 'user_confirmed'
  | 'unverified';

export interface GoalExplorerContextState {
  originalWish: string;
  motivation: string;
  currentSituation: string;
  experience: string;
  constraints: string;
}

export interface ExplorationMapItem {
  concept: string;
  /** 탐색 이전의 지식 수준 (최초 확인 후 덮어쓰지 않고 보존 — S2) */
  beforeKnowledgeLevel: KnowledgeLevel;
  /** 탐색 및 사용자 수정 후 현재 인식 수준 */
  afterKnowledgeLevel: KnowledgeLevel;
  practiceExperience: PracticeExperience;
  evidenceType: EvidenceType;
  /** 자기평가 기반 분류인지 여부 (객관적 숙련도와 구분 — B4) */
  isSelfAssessed: boolean;
  sourceRef?: string;
  relations?: string[];
}

export interface MetacognitiveChange {
  topic: string;
  beforePerception: string;
  afterPerception: string;
  evidenceType: EvidenceType;
}

export interface GoalExplorerInsightsState {
  discoveries: Array<{
    summary: string;
    evidenceType: EvidenceType;
  }>;
  metacognitiveChanges: MetacognitiveChange[];
  noChangeObserved?: boolean;
}

export interface GoalExplorerDirectionState {
  areasOfInterest: string[];
  selectedTopics: string[];
  rationale: string;
  /** 사용자가 명시적으로 선택을 확인했을 때만 true (S1, B1) */
  confirmed: boolean;
}

/**
 * Goal Explorer 세션 4대 상태(Context, Exploration Map, Insights, Direction) + 워크플로 단계.
 * S2 원칙: 역량 점수·종합 점수 등 정량 점수 필드는 의도적으로 포함하지 않는다.
 */
export interface GoalExplorerSessionState {
  phase: GoalExplorerPhase;
  phaseHistory: GoalExplorerPhase[];
  context: GoalExplorerContextState;
  explorationMap: ExplorationMapItem[];
  insights: GoalExplorerInsightsState;
  direction: GoalExplorerDirectionState;
  remainingQuestions: string[];
  savedReportPath?: string;
  abortReason?: string;
}

export const GOAL_EXPLORER_STATE_KEY = 'goal_explorer_state';

export const ALLOWED_PHASE_TRANSITIONS: Record<GoalExplorerPhase, readonly GoalExplorerPhase[]> = {
  context_understanding: ['exploration', 'aborted'],
  exploration: ['exploration', 'direction_selection', 'aborted'],
  direction_selection: ['exploration', 'report_ready', 'aborted'],
  report_ready: ['exploration', 'completed', 'aborted'],
  completed: ['exploration'],
  aborted: [],
};

export function createInitialGoalExplorerState(): GoalExplorerSessionState {
  return {
    phase: 'context_understanding',
    phaseHistory: ['context_understanding'],
    context: {
      originalWish: '',
      motivation: 'unverified',
      currentSituation: 'unverified',
      experience: 'unverified',
      constraints: 'unverified',
    },
    explorationMap: [],
    insights: {
      discoveries: [],
      metacognitiveChanges: [],
    },
    direction: {
      areasOfInterest: [],
      selectedTopics: [],
      rationale: '',
      confirmed: false,
    },
    remainingQuestions: [],
  };
}

export interface TransitionResult {
  ok: boolean;
  state: GoalExplorerSessionState;
  error?: string;
}

/**
 * S1 코드 기반 워크플로 전환 가드:
 * - 허용된 전환만 통과
 * - report_ready / completed 전환은 반드시 direction.confirmed === true 및 selectedTopics 1개 이상 필요
 * - aborted 전환 시 confirmed=false로 초기화하고 강제 선택 없이 안전 종료
 * - direction_selection / report_ready / completed에서 exploration으로 재진입 시 confirmed=false 초기화 (EC-002)
 */
export function transitionGoalExplorerPhase(
  current: GoalExplorerSessionState,
  target: GoalExplorerPhase,
  reason?: string,
): TransitionResult {
  const allowed = ALLOWED_PHASE_TRANSITIONS[current.phase];
  if (!allowed.includes(target)) {
    return {
      ok: false,
      state: current,
      error: `Disallowed transition: ${current.phase} -> ${target}`,
    };
  }

  if (target === 'report_ready' || target === 'completed') {
    if (!current.direction.confirmed || current.direction.selectedTopics.length === 0) {
      return {
        ok: false,
        state: current,
        error:
          'Cannot enter report_ready/completed without explicit user confirmation (direction.confirmed=true) and at least one selected topic.',
      };
    }
  }

  if (target === 'aborted') {
    return {
      ok: true,
      state: {
        ...current,
        phase: 'aborted',
        phaseHistory: [...current.phaseHistory, 'aborted'],
        direction: {
          ...current.direction,
          confirmed: false,
        },
        abortReason: reason ?? 'User requested stop',
      },
    };
  }

  const resetConfirmation =
    target === 'exploration' &&
    (current.phase === 'direction_selection' ||
      current.phase === 'report_ready' ||
      current.phase === 'completed');

  return {
    ok: true,
    state: {
      ...current,
      phase: target,
      phaseHistory: [...current.phaseHistory, target],
      direction: resetConfirmation
        ? { ...current.direction, confirmed: false }
        : current.direction,
    },
  };
}

/**
 * S2 상태 보존 규칙:
 * - 이미 등록된 개념을 수정·갱신할 때 beforeKnowledgeLevel은 덮어쓰지 않고 보존한다.
 *   (최초 상태가 'unverified'였던 경우에만 첫 확인 값으로 채움)
 * - 실천 경험, 근거 유형, 자기평가 여부, 연관 개념을 갱신한다.
 */
export function upsertExplorationMapItem(
  current: GoalExplorerSessionState,
  item: {
    concept: string;
    knowledgeLevel: KnowledgeLevel;
    beforeKnowledgeLevel?: KnowledgeLevel;
    practiceExperience?: PracticeExperience;
    evidenceType: EvidenceType;
    isSelfAssessed?: boolean;
    sourceRef?: string;
    relations?: string[];
  },
): GoalExplorerSessionState {
  const normalized = item.concept.trim().toLowerCase();
  const idx = current.explorationMap.findIndex(
    (existing) => existing.concept.trim().toLowerCase() === normalized,
  );

  if (idx === -1) {
    const created: ExplorationMapItem = {
      concept: item.concept.trim(),
      beforeKnowledgeLevel: item.beforeKnowledgeLevel ?? item.knowledgeLevel,
      afterKnowledgeLevel: item.knowledgeLevel,
      practiceExperience: item.practiceExperience ?? 'unverified',
      evidenceType: item.evidenceType,
      isSelfAssessed: item.isSelfAssessed ?? true,
      sourceRef: item.sourceRef,
      relations: item.relations,
    };
    return {
      ...current,
      explorationMap: [...current.explorationMap, created],
    };
  }

  const existing = current.explorationMap[idx];
  const wasUnconfirmedByUser =
    existing.beforeKnowledgeLevel === 'unverified' ||
    existing.evidenceType === 'ai_inference' ||
    existing.evidenceType === 'unverified';
  const isNowUserBacked =
    item.evidenceType === 'user_statement' || item.evidenceType === 'user_confirmed';

  const resolvedBefore =
    wasUnconfirmedByUser && isNowUserBacked
      ? (item.beforeKnowledgeLevel ?? item.knowledgeLevel)
      : existing.beforeKnowledgeLevel === 'unverified'
        ? (item.beforeKnowledgeLevel ?? item.knowledgeLevel)
        : existing.beforeKnowledgeLevel;

  const updated: ExplorationMapItem = {
    ...existing,
    beforeKnowledgeLevel: resolvedBefore,
    afterKnowledgeLevel: item.knowledgeLevel,
    practiceExperience: item.practiceExperience ?? existing.practiceExperience,
    evidenceType: item.evidenceType,
    isSelfAssessed: item.isSelfAssessed ?? existing.isSelfAssessed,
    sourceRef: item.sourceRef ?? existing.sourceRef,
    relations: item.relations ?? existing.relations,
  };

  const nextMap = [...current.explorationMap];
  nextMap[idx] = updated;
  return {
    ...current,
    explorationMap: nextMap,
  };
}

/**
 * 사용자가 지도에서 특정 개념의 삭제를 요청할 때(EC-002) 제거한다.
 */
export function removeExplorationMapItem(
  current: GoalExplorerSessionState,
  concept: string,
): { state: GoalExplorerSessionState; removed: boolean } {
  const normalized = concept.trim().toLowerCase();
  const nextMap = current.explorationMap.filter(
    (item) => item.concept.trim().toLowerCase() !== normalized,
  );
  return {
    state: { ...current, explorationMap: nextMap },
    removed: nextMap.length !== current.explorationMap.length,
  };
}

export interface ReadableStateBag {
  state: {
    get<T = unknown>(key: string): T | undefined;
  };
}

export function readGoalExplorerState(ctx?: ReadableStateBag): GoalExplorerSessionState {
  const saved = ctx?.state.get<GoalExplorerSessionState>(GOAL_EXPLORER_STATE_KEY);
  return saved ?? createInitialGoalExplorerState();
}
