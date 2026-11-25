export type SonarPhase =
  | 'context_understanding'
  | 'exploration'
  | 'direction_selection'
  | 'card_ready'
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

export interface SonarContextState {
  originalWish: string;
  motivation: string;
  currentSituation: string;
  experience: string;
  constraints: string;
}

export interface ExplorationMapItem {
  concept: string;
  /** 탐색 이전의 지식 수준 (최초 기록 후 덮어쓰지 않고 보존 — S2) */
  beforeKnowledgeLevel: KnowledgeLevel;
  /** 탐색을 거치며 갱신된 현재 인식 수준 */
  afterKnowledgeLevel: KnowledgeLevel;
  practiceExperience: PracticeExperience;
  evidenceType: EvidenceType;
  sourceRef?: string;
  relations?: string[];
}

export interface MetacognitiveChange {
  topic: string;
  beforePerception: string;
  afterPerception: string;
  evidenceType: EvidenceType;
}

export interface SonarInsightsState {
  discoveries: Array<{
    summary: string;
    evidenceType: EvidenceType;
  }>;
  metacognitiveChanges: MetacognitiveChange[];
  noChangeObserved?: boolean;
}

export interface SonarDirectionState {
  areasOfInterest: string[];
  selectedTopics: string[];
  rationale: string;
  /** 사용자가 명시적으로 선택을 확인했을 때만 true (S1, B1) */
  confirmed: boolean;
}

/**
 * Sonar 세션 4대 상태 + 워크플로 단계.
 * S2 원칙: 정량 점수(역량 점수, 종합 점수 등) 필드는 의도적으로 포함하지 않는다.
 */
export interface SonarSessionState {
  phase: SonarPhase;
  phaseHistory: SonarPhase[];
  context: SonarContextState;
  explorationMap: ExplorationMapItem[];
  insights: SonarInsightsState;
  direction: SonarDirectionState;
  abortReason?: string;
}

export const SONAR_STATE_KEY = 'sonar_state';

export const ALLOWED_PHASE_TRANSITIONS: Record<SonarPhase, readonly SonarPhase[]> = {
  context_understanding: ['exploration', 'aborted'],
  exploration: ['exploration', 'direction_selection', 'aborted'],
  direction_selection: ['exploration', 'card_ready', 'aborted'],
  card_ready: ['exploration', 'aborted'],
  aborted: [],
};

export function createInitialSonarState(): SonarSessionState {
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
  };
}

export interface TransitionResult {
  ok: boolean;
  state: SonarSessionState;
  error?: string;
}

/**
 * S1 코드 기반 워크플로 전환 가드:
 * - 허용된 전환만 통과
 * - card_ready 전환은 반드시 direction.confirmed === true 및 selectedTopics 1개 이상 필요
 * - aborted 전환 시 강제 선택을 초기화(confirmed=false)하고 안전 종료
 */
export function transitionSonarPhase(
  current: SonarSessionState,
  target: SonarPhase,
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

  if (target === 'card_ready') {
    if (!current.direction.confirmed || current.direction.selectedTopics.length === 0) {
      return {
        ok: false,
        state: current,
        error:
          'Cannot transition to card_ready without explicit user confirmation (direction.confirmed=true) and at least one selected topic.',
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

  // Re-entering exploration from direction_selection or card_ready clears confirmed flag (EC-002)
  const resetConfirmation =
    target === 'exploration' &&
    (current.phase === 'direction_selection' || current.phase === 'card_ready');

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
 * 이미 등록된 개념을 수정·갱신할 때 beforeKnowledgeLevel은 덮어쓰지 않고 보존하며
 * afterKnowledgeLevel 등 현재 인식 상태만 갱신한다.
 */
export function upsertExplorationMapItem(
  current: SonarSessionState,
  item: {
    concept: string;
    knowledgeLevel: KnowledgeLevel;
    practiceExperience?: PracticeExperience;
    evidenceType: EvidenceType;
    sourceRef?: string;
    relations?: string[];
  },
): SonarSessionState {
  const normalized = item.concept.trim().toLowerCase();
  const idx = current.explorationMap.findIndex(
    (existing) => existing.concept.trim().toLowerCase() === normalized,
  );

  if (idx === -1) {
    const created: ExplorationMapItem = {
      concept: item.concept.trim(),
      beforeKnowledgeLevel: item.knowledgeLevel,
      afterKnowledgeLevel: item.knowledgeLevel,
      practiceExperience: item.practiceExperience ?? 'unverified',
      evidenceType: item.evidenceType,
      sourceRef: item.sourceRef,
      relations: item.relations,
    };
    return {
      ...current,
      explorationMap: [...current.explorationMap, created],
    };
  }

  const existing = current.explorationMap[idx];
  const updated: ExplorationMapItem = {
    ...existing,
    // beforeKnowledgeLevel is preserved once recorded (unless it was initially 'unverified')
    beforeKnowledgeLevel:
      existing.beforeKnowledgeLevel === 'unverified'
        ? item.knowledgeLevel
        : existing.beforeKnowledgeLevel,
    afterKnowledgeLevel: item.knowledgeLevel,
    practiceExperience: item.practiceExperience ?? existing.practiceExperience,
    evidenceType: item.evidenceType,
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
