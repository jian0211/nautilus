import { FunctionTool, type Context } from '@google/adk';
import { z } from 'zod';
import {
  buildExplorationReportFromState,
  renderExplorationReportMarkdown,
  renderExplorationReportSummary,
} from '../domain/exploration_report.js';
import {
  GOAL_EXPLORER_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from '../domain/grounding.js';
import {
  GOAL_EXPLORER_STATE_KEY,
  readGoalExplorerState,
  removeExplorationMapItem,
  transitionGoalExplorerPhase,
  upsertExplorationMapItem,
  type GoalExplorerSessionState,
} from '../domain/state.js';
import { saveExplorationReportMarkdown } from './report_storage.js';

function writeGoalExplorerState(
  ctx: Context | undefined,
  next: GoalExplorerSessionState,
): void {
  if (!ctx) {
    throw new Error('ToolContext is required to update Goal Explorer session state.');
  }
  ctx.state.set(GOAL_EXPLORER_STATE_KEY, next);
}

function defaultReportId(originalWish: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const ascii = originalWish
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return ascii ? `${date}-${ascii}` : `${date}-goal-exploration`;
}

export const updateContextTool = new FunctionTool({
  name: 'update_context',
  description:
    '사용자의 최초 소망, 동기, 현재 상황, 관련 경험, 제약 조건을 Context 상태에 저장·갱신합니다. 확인되지 않은 필드는 생략하거나 "unverified"로 유지하세요.',
  parameters: z.object({
    originalWish: z.string().optional().describe('사용자의 최초 소망 원문 요약'),
    motivation: z.string().optional().describe('동기'),
    currentSituation: z.string().optional().describe('현재 상황'),
    experience: z.string().optional().describe('관련 경험'),
    constraints: z.string().optional().describe('시간·환경 등 관련 제약 조건'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const next: GoalExplorerSessionState = {
      ...current,
      context: {
        originalWish: input.originalWish ?? current.context.originalWish,
        motivation: input.motivation ?? current.context.motivation,
        currentSituation: input.currentSituation ?? current.context.currentSituation,
        experience: input.experience ?? current.context.experience,
        constraints: input.constraints ?? current.context.constraints,
      },
    };
    writeGoalExplorerState(toolContext, next);
    return { status: 'updated', phase: next.phase, context: next.context };
  },
});

export const upsertExplorationConceptTool = new FunctionTool({
  name: 'upsert_exploration_concept',
  description:
    'Exploration Map에 개념의 지식 수준(탐색 전후 자동 보존), 실천 경험, 근거 유형, 자기평가 여부를 추가·수정합니다. 사용자 확인 전 새로 제안하는 개념은 반드시 knowledgeLevel="unverified", practiceExperience="unverified", evidenceType="unverified"로 등록하세요. 사용자가 "처음 알았다"고 한 개념은 beforeKnowledgeLevel="unknown_before"로 지정하고 대화 설명만으로 known으로 과대 분류하지 마세요.',
  parameters: z.object({
    concept: z.string().describe('탐색 개념 이름'),
    knowledgeLevel: z
      .enum(['known', 'vague', 'unknown_before', 'unverified'])
      .describe('현재 확인된 지식 수준 (known=아는 것, vague=어렴풋이 아는 것, unknown_before=탐색 전 몰랐던 것, unverified=미확인). 사용자 반응 전에는 반드시 unverified 사용'),
    beforeKnowledgeLevel: z
      .enum(['known', 'vague', 'unknown_before', 'unverified'])
      .optional()
      .describe('탐색 이전의 최초 지식 수준을 명시할 때 사용 (예: "처음 알았다"면 unknown_before, 설명 후 현재 수준은 knowledgeLevel="vague" 또는 "unknown_before")'),
    practiceExperience: z
      .enum(['experienced', 'tried_hard', 'none', 'unverified'])
      .optional()
      .describe('실천 경험 (experienced=경험 있음, tried_hard=시도했으나 어려움, none=경험 없음, unverified=미확인). 사용자 진술 전에는 반드시 unverified'),
    evidenceType: z
      .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
      .describe('판단 근거 유형 (사용자 확인 전 신규 제안 개념은 unverified)'),
    isSelfAssessed: z
      .boolean()
      .optional()
      .describe('사용자 자기평가 기반이면 true, 자신의 말로 설명 확인을 거쳤으면 false'),
    sourceRef: z.string().optional().describe('관련 외부 출처 도메인/제목 참조 (URL 지어내기 금지)'),
    relations: z.array(z.string()).optional().describe('연관 개념 목록'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const next = upsertExplorationMapItem(current, input);
    writeGoalExplorerState(toolContext, next);
    return {
      status: 'upserted',
      mapSize: next.explorationMap.length,
      item: next.explorationMap.find(
        (m) => m.concept.toLowerCase() === input.concept.trim().toLowerCase(),
      ),
    };
  },
});

export const removeExplorationConceptTool = new FunctionTool({
  name: 'remove_exploration_concept',
  description: '사용자가 탐색 지도에서 특정 개념을 빼거나 수정하고자 할 때(EC-002) 해당 개념을 제거합니다.',
  parameters: z.object({
    concept: z.string().describe('제거할 개념 이름'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const { state, removed } = removeExplorationMapItem(current, input.concept);
    writeGoalExplorerState(toolContext, state);
    return { status: removed ? 'removed' : 'not_found', mapSize: state.explorationMap.length };
  },
});

export const recordInsightTool = new FunctionTool({
  name: 'record_insight',
  description:
    '새롭게 발견한 지식/관점이나 탐색 전후 자기 인식 변화를 Insights 상태에 기록합니다. 새로운 발견이나 인식 변화가 없는 경우(EC-003)에는 discoverySummary를 빈 문구로 채우지 말고 생략한 채 noChangeObserved=true만 기록하세요.',
  parameters: z.object({
    discoverySummary: z.string().optional().describe('새롭게 발견한 지식이나 관점 (발견이 없으면 생략)'),
    metacognitiveTopic: z.string().optional().describe('자기 인식 변화 주제'),
    beforePerception: z.string().optional().describe('탐색 이전 인식'),
    afterPerception: z.string().optional().describe('탐색 이후 인식'),
    evidenceType: z
      .enum(['user_statement', 'ai_inference', 'user_confirmed', 'unverified'])
      .describe('근거 유형'),
    noChangeObserved: z
      .boolean()
      .optional()
      .describe('사용자가 새로운 발견이나 인식 변화가 없다고 밝힌 경우 true'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const discoveries = input.discoverySummary
      ? [
          ...current.insights.discoveries,
          { summary: input.discoverySummary.trim(), evidenceType: input.evidenceType },
        ]
      : current.insights.discoveries;

    const metacognitiveChanges =
      input.metacognitiveTopic && input.beforePerception && input.afterPerception
        ? [
            ...current.insights.metacognitiveChanges,
            {
              topic: input.metacognitiveTopic.trim(),
              beforePerception: input.beforePerception.trim(),
              afterPerception: input.afterPerception.trim(),
              evidenceType: input.evidenceType,
            },
          ]
        : current.insights.metacognitiveChanges;

    const next: GoalExplorerSessionState = {
      ...current,
      insights: {
        discoveries,
        metacognitiveChanges,
        noChangeObserved: input.noChangeObserved ?? current.insights.noChangeObserved,
      },
    };
    writeGoalExplorerState(toolContext, next);
    return { status: 'recorded', insights: next.insights };
  },
});

export const addRemainingQuestionTool = new FunctionTool({
  name: 'add_remaining_question',
  description: '아직 확인되지 않았거나 추후 후속 탐색이 필요한 질문을 Remaining Questions에 추가합니다.',
  parameters: z.object({
    question: z.string().min(1).describe('미확인 항목 또는 후속 탐색 질문'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const trimmed = input.question.trim();
    const nextQuestions = Array.from(new Set([...current.remainingQuestions, trimmed]));
    const next: GoalExplorerSessionState = { ...current, remainingQuestions: nextQuestions };
    writeGoalExplorerState(toolContext, next);
    return { status: 'added', remainingQuestions: nextQuestions };
  },
});

export const updateDirectionTool = new FunctionTool({
  name: 'update_direction',
  description:
    '사용자의 관심 영역, 선택 주제, 선택 이유, 그리고 사용자 명시적 확인 여부(confirmed)를 Direction 상태에 기록합니다. 사용자가 최종 확정 의사를 명시하기 전에는 반드시 confirmed=false로 설정하세요.',
  parameters: z.object({
    areasOfInterest: z.array(z.string()).optional().describe('관심 영역 목록'),
    selectedTopics: z.array(z.string()).optional().describe('사용자가 선택한 주제 목록 (우선순위 순)'),
    rationale: z.string().optional().describe('사용자가 밝힌 선택 이유'),
    confirmed: z
      .boolean()
      .describe('사용자가 명시적으로 방향 선택을 확정했는지 여부 (미확인 시 반드시 false)'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const next: GoalExplorerSessionState = {
      ...current,
      direction: {
        areasOfInterest: input.areasOfInterest ?? current.direction.areasOfInterest,
        selectedTopics: input.selectedTopics ?? current.direction.selectedTopics,
        rationale: input.rationale ?? current.direction.rationale,
        confirmed: input.confirmed,
      },
    };
    writeGoalExplorerState(toolContext, next);
    return { status: 'updated', direction: next.direction };
  },
});

export const transitionPhaseTool = new FunctionTool({
  name: 'transition_phase',
  description:
    'Goal Explorer 워크플로 단계를 전환합니다. 허용된 전환만 통과하며, report_ready는 direction.confirmed=true일 때만 허용됩니다. 사용자가 중단을 원하면 targetPhase="aborted"를 호출하세요.',
  parameters: z.object({
    targetPhase: z
      .enum(['exploration', 'direction_selection', 'report_ready', 'aborted'])
      .describe('이동할 목표 워크플로 단계'),
    reason: z.string().optional().describe('전환 또는 중단 사유'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const result = transitionGoalExplorerPhase(current, input.targetPhase, input.reason);
    if (!result.ok) {
      return { status: 'rejected', error: result.error, currentPhase: current.phase };
    }
    writeGoalExplorerState(toolContext, result.state);
    return {
      status: 'transitioned',
      phase: result.state.phase,
      phaseHistory: result.state.phaseHistory,
    };
  },
});

export const previewExplorationReportTool = new FunctionTool({
  name: 'preview_exploration_report',
  description:
    '현재 세션 상태와 검증된 외부 출처로부터 Exploration Report 초안/미리보기를 생성합니다. 저장 전 사용자가 내용을 확인하고 수정할 수 있도록 정확한 Summary와 8개 필수 섹션 Markdown을 반환합니다.',
  parameters: z.object({
    reportId: z
      .string()
      .optional()
      .describe('리포트 식별자 슬러그 (예: 2026-11-25-ai-agent-eval, 생략 시 자동 생성)'),
  }),
  execute: (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    const groundings =
      toolContext?.state.get<ExtractedGrounding[]>(GOAL_EXPLORER_GROUNDING_STATE_KEY) ?? [];
    try {
      const report = buildExplorationReportFromState(current, groundings, {
        reportId: input.reportId ?? defaultReportId(current.context.originalWish),
        allowDraft: true,
      });
      return {
        status: 'preview_ready',
        reportStatus: report.status,
        summaryMarkdown: renderExplorationReportSummary(report),
        fullMarkdown: renderExplorationReportMarkdown(report),
      };
    } catch (err) {
      return {
        status: 'rejected',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
});

export const saveExplorationReportTool = new FunctionTool({
  name: 'save_exploration_report',
  description:
    '사용자가 방향 선택 및 리포트 내용을 명시적으로 확인한 뒤(phase=report_ready, direction.confirmed=true), Exploration Report를 outputs/goal-explorations/ 폴더에 Markdown 파일로 저장합니다. 반환된 summaryMarkdown을 변형 없이 사용자에게 제시하세요.',
  parameters: z.object({
    reportId: z
      .string()
      .optional()
      .describe('저장할 파일 영문 슬러그 (예: 2026-11-25-ai-agent-eval, 생략 시 자동 생성)'),
  }),
  execute: async (input, toolContext) => {
    const current = readGoalExplorerState(toolContext);
    if (current.phase !== 'report_ready') {
      return {
        status: 'rejected',
        error: `save_exploration_report requires phase='report_ready' (current phase: '${current.phase}'). Confirm direction and transition to report_ready first.`,
      };
    }

    const groundings =
      toolContext?.state.get<ExtractedGrounding[]>(GOAL_EXPLORER_GROUNDING_STATE_KEY) ?? [];
    try {
      const report = buildExplorationReportFromState(current, groundings, {
        reportId: input.reportId ?? defaultReportId(current.context.originalWish),
        allowDraft: false,
      });
      const saved = await saveExplorationReportMarkdown(report);
      const transitioned = transitionGoalExplorerPhase(
        current,
        'completed',
        'Exploration Report saved',
      );
      if (transitioned.ok) {
        writeGoalExplorerState(toolContext, {
          ...transitioned.state,
          savedReportPath: saved.filePath,
        });
      }
      return {
        status: 'saved',
        filePath: saved.filePath,
        reportId: report.reportId,
        summaryMarkdown: saved.summaryMarkdown,
        externalSourceCount: report.references.externalSources.length,
      };
    } catch (err) {
      return {
        status: 'rejected',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
});

export const goalExplorerTools = [
  updateContextTool,
  upsertExplorationConceptTool,
  removeExplorationConceptTool,
  recordInsightTool,
  addRemainingQuestionTool,
  updateDirectionTool,
  transitionPhaseTool,
  previewExplorationReportTool,
  saveExplorationReportTool,
];
