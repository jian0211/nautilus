import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { buildExplorationReportFromState } from '../domain/exploration_report.js';
import {
  GOAL_EXPLORER_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from '../domain/grounding.js';
import { readGoalExplorerState, transitionGoalExplorerPhase } from '../domain/state.js';
import { saveExplorationReportMarkdown } from './report_storage.js';
import { defaultReportId, writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const saveExplorationReportSchema = z.object({
  reportId: z
    .string()
    .optional()
    .describe('저장할 파일 영문 슬러그 (예: 2026-11-25-ai-agent-eval, 생략 시 자동 생성)'),
});

export type SaveExplorationReportInput = z.infer<typeof saveExplorationReportSchema>;

export async function executeSaveExplorationReport(
  input: SaveExplorationReportInput,
  toolContext?: WritableStateBag,
  outputDir?: string,
) {
  const current = readGoalExplorerState(toolContext);
  if (current.phase !== 'report_ready') {
    return {
      status: 'rejected' as const,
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
    const saved = await saveExplorationReportMarkdown(report, outputDir);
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
      status: 'saved' as const,
      filePath: saved.filePath,
      reportId: report.reportId,
      summaryMarkdown: saved.summaryMarkdown,
      externalSourceCount: report.references.externalSources.length,
    };
  } catch (err) {
    return {
      status: 'rejected' as const,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const saveExplorationReportTool = new FunctionTool({
  name: 'save_exploration_report',
  description:
    '사용자가 방향 선택 및 리포트 내용을 명시적으로 확인한 뒤(phase=report_ready, direction.confirmed=true), Exploration Report를 outputs/goal-explorations/ 폴더에 Markdown 파일로 저장합니다. 반환된 summaryMarkdown을 변형 없이 사용자에게 제시하세요.',
  parameters: saveExplorationReportSchema,
  execute: (input, toolContext) => executeSaveExplorationReport(input, toolContext),
});
