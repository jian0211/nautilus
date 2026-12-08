import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { buildExplorationReportFromState } from '../domain/exploration_report.js';
import {
  renderExplorationReportMarkdown,
  renderExplorationReportSummary,
} from '../domain/exploration_report_renderer.js';
import {
  GOAL_EXPLORER_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from '../domain/grounding.js';
import { readGoalExplorerState, type ReadableStateBag } from '../domain/state.js';
import { defaultReportId } from './state_io.js';

const previewExplorationReportSchema = z.object({
  reportId: z
    .string()
    .optional()
    .describe('리포트 식별자 슬러그 (예: 2026-11-25-ai-agent-eval, 생략 시 자동 생성)'),
});

export type PreviewExplorationReportInput = z.infer<typeof previewExplorationReportSchema>;

export function executePreviewExplorationReport(
  input: PreviewExplorationReportInput,
  toolContext?: ReadableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const groundings =
    toolContext?.state.get<ExtractedGrounding[]>(GOAL_EXPLORER_GROUNDING_STATE_KEY) ?? [];
  try {
    const report = buildExplorationReportFromState(current, groundings, {
      reportId: input.reportId ?? defaultReportId(current.context.originalWish),
      allowDraft: true,
    });
    return {
      status: 'preview_ready' as const,
      reportStatus: report.status,
      summaryMarkdown: renderExplorationReportSummary(report),
      fullMarkdown: renderExplorationReportMarkdown(report),
    };
  } catch (err) {
    return {
      status: 'rejected' as const,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const previewExplorationReportTool = new FunctionTool({
  name: 'preview_exploration_report',
  description:
    '현재 세션 상태와 검증된 외부 출처로부터 Exploration Report 초안/미리보기를 생성합니다. 저장 전 사용자가 내용을 확인하고 수정할 수 있도록 정확한 Summary와 8개 필수 섹션 Markdown을 반환합니다.',
  parameters: previewExplorationReportSchema,
  execute: (input, toolContext) => executePreviewExplorationReport(input, toolContext),
});
