import { FunctionTool, LlmAgent, type Context, type ReadonlyContext } from '@google/adk';
import { z } from 'zod';
import {
  createInitialSonarState,
  SONAR_STATE_KEY,
  transitionSonarPhase,
  upsertExplorationMapItem,
  type SonarSessionState,
} from '../../spikes/ts4_state_machine.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

function readState(ctx?: ReadonlyContext): SonarSessionState {
  const saved = ctx?.state.get<SonarSessionState>(SONAR_STATE_KEY);
  return saved ?? createInitialSonarState();
}

function writeState(ctx: Context | undefined, next: SonarSessionState): void {
  if (!ctx) {
    throw new Error('ToolContext is required to update Sonar session state.');
  }
  ctx.state.set(SONAR_STATE_KEY, next);
}

const updateContextTool = new FunctionTool({
  name: 'update_context',
  description: '사용자의 최초 소망, 동기, 현재 상황, 경험, 제약을 Context 상태에 저장·갱신합니다.',
  parameters: z.object({
    originalWish: z.string().optional().describe('사용자의 최초 소망'),
    motivation: z.string().optional().describe('동기'),
    currentSituation: z.string().optional().describe('현재 상황'),
    experience: z.string().optional().describe('관련 경험'),
    constraints: z.string().optional().describe('시간·환경 등의 제약'),
  }),
  execute: (input, toolContext) => {
    const current = readState(toolContext);
    const next: SonarSessionState = {
      ...current,
      context: {
        originalWish: input.originalWish ?? current.context.originalWish,
        motivation: input.motivation ?? current.context.motivation,
        currentSituation: input.currentSituation ?? current.context.currentSituation,
        experience: input.experience ?? current.context.experience,
        constraints: input.constraints ?? current.context.constraints,
      },
    };
    writeState(toolContext, next);
    return { status: 'updated', phase: next.phase, context: next.context };
  },
});

const upsertConceptTool = new FunctionTool({
  name: 'upsert_exploration_concept',
  description:
    'Exploration Map에 개념과 지식 수준(탐색 전후 자동 보존), 실천 경험, 근거 유형을 추가·수정합니다.',
  parameters: z.object({
    concept: z.string().describe('탐색 개념 이름'),
    knowledgeLevel: z
      .enum(['known', 'vague', 'unknown_before', 'unverified'])
      .describe('현재 확인된 지식 수준'),
    practiceExperience: z
      .enum(['experienced', 'tried_hard', 'none', 'unverified'])
      .optional()
      .describe('실천 경험 수준'),
    evidenceType: z
      .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
      .describe('판단 근거 유형'),
    sourceRef: z.string().optional().describe('실제 검증된 외부 출처 참조(없으면 생략)'),
    relations: z.array(z.string()).optional().describe('연관 개념 목록'),
  }),
  execute: (input, toolContext) => {
    const current = readState(toolContext);
    const next = upsertExplorationMapItem(current, input);
    writeState(toolContext, next);
    return { status: 'upserted', mapSize: next.explorationMap.length, map: next.explorationMap };
  },
});

const recordInsightTool = new FunctionTool({
  name: 'record_insight',
  description: '발견 내용이나 탐색 전후 자기 인식 변화를 Insights 상태에 기록합니다.',
  parameters: z.object({
    discoverySummary: z.string().optional().describe('새롭게 발견한 지식이나 관점'),
    metacognitiveTopic: z.string().optional().describe('인식 변화 주제'),
    beforePerception: z.string().optional().describe('탐색 이전 인식'),
    afterPerception: z.string().optional().describe('탐색 이후 인식'),
    evidenceType: z
      .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
      .describe('근거 유형'),
    noChangeObserved: z.boolean().optional().describe('인식 변화 없음 여부'),
  }),
  execute: (input, toolContext) => {
    const current = readState(toolContext);
    const discoveries = input.discoverySummary
      ? [
          ...current.insights.discoveries,
          { summary: input.discoverySummary, evidenceType: input.evidenceType },
        ]
      : current.insights.discoveries;

    const metacognitiveChanges =
      input.metacognitiveTopic && input.beforePerception && input.afterPerception
        ? [
            ...current.insights.metacognitiveChanges,
            {
              topic: input.metacognitiveTopic,
              beforePerception: input.beforePerception,
              afterPerception: input.afterPerception,
              evidenceType: input.evidenceType,
            },
          ]
        : current.insights.metacognitiveChanges;

    const next: SonarSessionState = {
      ...current,
      insights: {
        discoveries,
        metacognitiveChanges,
        noChangeObserved: input.noChangeObserved ?? current.insights.noChangeObserved,
      },
    };
    writeState(toolContext, next);
    return { status: 'recorded', insights: next.insights };
  },
});

const updateDirectionTool = new FunctionTool({
  name: 'update_direction',
  description:
    '사용자의 관심 영역, 선택 주제, 선택 이유 및 사용자 명시적 확인 여부(confirmed)를 Direction 상태에 기록합니다. 사용자가 명시적으로 확정하기 전에는 반드시 confirmed=false로 설정하세요.',
  parameters: z.object({
    areasOfInterest: z.array(z.string()).optional().describe('관심 영역 목록'),
    selectedTopics: z.array(z.string()).optional().describe('사용자가 선택한 주제 목록'),
    rationale: z.string().optional().describe('선택 이유'),
    confirmed: z
      .boolean()
      .describe('사용자가 명시적으로 최종 선택을 확인했는지 여부 (미확인 시 반드시 false)'),
  }),
  execute: (input, toolContext) => {
    const current = readState(toolContext);
    const next: SonarSessionState = {
      ...current,
      direction: {
        areasOfInterest: input.areasOfInterest ?? current.direction.areasOfInterest,
        selectedTopics: input.selectedTopics ?? current.direction.selectedTopics,
        rationale: input.rationale ?? current.direction.rationale,
        confirmed: input.confirmed,
      },
    };
    writeState(toolContext, next);
    return { status: 'updated', direction: next.direction };
  },
});

const transitionPhaseTool = new FunctionTool({
  name: 'transition_phase',
  description:
    '워크플로 단계를 전환합니다. 허용된 전환만 통과하며, card_ready는 direction.confirmed=true일 때만 허용됩니다. 사용자가 중단을 요청하면 targetPhase="aborted"를 호출하세요.',
  parameters: z.object({
    targetPhase: z
      .enum(['exploration', 'direction_selection', 'card_ready', 'aborted'])
      .describe('이동할 목표 단계'),
    reason: z.string().optional().describe('전환 또는 중단 사유'),
  }),
  execute: (input, toolContext) => {
    const current = readState(toolContext);
    const result = transitionSonarPhase(current, input.targetPhase, input.reason);
    if (!result.ok) {
      return { status: 'rejected', error: result.error, currentPhase: current.phase };
    }
    writeState(toolContext, result.state);
    return {
      status: 'transitioned',
      phase: result.state.phase,
      phaseHistory: result.state.phaseHistory,
    };
  },
});

function buildInstruction(context: ReadonlyContext): string {
  const state = readState(context);
  return [
    '당신은 개인 성장 탐색 에이전트 Nautilus / Sonar의 TS-4 다중 턴 상태 관리 검증 에이전트입니다.',
    '',
    '## 핵심 원칙',
    '- P1 Human Agency: 방향 선택은 반드시 사용자가 직접 하며, 사용자의 명시적 확인 없이 confirmed=true로 만들거나 card_ready로 전환하지 마세요.',
    '- P2 Adaptive Exploration: 지도 수정 요청이나 선택 번복·추가 탐색 요청이 들어오면 거부감 없이 상태를 갱신하고 transition_phase(targetPhase="exploration")로 재진입하세요.',
    '- P3 Meaningful Interaction: 한 턴에 사용자 반응 대상은 하나만 제시하세요. 이미 알고 있는 맥락을 반복 질문하지 마세요.',
    '- P4 Intellectual Integrity: 근거 없는 성격·의지 단정 금지, 자기평가와 객관적 숙련도를 구분하세요.',
    '- 중단 처리(EC-001): 사용자가 그만하고 싶거나 중단 의사를 밝히면 방향 선택을 강요하지 말고 즉시 transition_phase(targetPhase="aborted")를 호출해 안전하게 종료 인사하세요.',
    '',
    '## 도구 사용 규칙',
    '- 사용자 발화에서 새 맥락이 나오면 update_context를 호출하세요.',
    '- 탐색 중 개념의 지식 수준/실천 경험이 파악되거나 사용자가 수정을 요청하면 upsert_exploration_concept을 호출하세요.',
    '- 발견이나 인식 변화가 있으면 record_insight를 호출하세요.',
    '- 방향 후보를 논의할 때는 update_direction(confirmed=false) 및 transition_phase(targetPhase="direction_selection")을 호출하세요.',
    '- 사용자가 최종 방향을 명시적으로 확정한 경우에만 update_direction(confirmed=true) 호출 후 transition_phase(targetPhase="card_ready")를 호출하세요.',
    '',
    `## 현재 세션 상태 (단계: ${state.phase})`,
    '```json',
    JSON.stringify(state, null, 2),
    '```',
  ].join('\n');
}

export const rootAgent = new LlmAgent({
  name: 'sonar_state_spike',
  model: MODEL,
  description: 'TS-4 stateful multi-turn exploration, loop, re-entry, and abort spike agent.',
  instruction: buildInstruction,
  tools: [
    updateContextTool,
    upsertConceptTool,
    recordInsightTool,
    updateDirectionTool,
    transitionPhaseTool,
  ],
});
