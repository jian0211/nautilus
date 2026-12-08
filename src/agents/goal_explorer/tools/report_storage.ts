import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { ExplorationReport } from '../domain/exploration_report.js';
import {
  renderExplorationReportMarkdown,
  renderExplorationReportSummary,
  sanitizeReportSlug,
} from '../domain/exploration_report_renderer.js';

/**
 * Exploration Report Markdown을 대화 원문 로그와 분리된 지정 폴더(기본 outputs/goal-explorations/)에 저장한다.
 */
export async function saveExplorationReportMarkdown(
  report: ExplorationReport,
  outputDir = process.env.GOAL_EXPLORATIONS_DIR
    ? path.resolve(process.env.GOAL_EXPLORATIONS_DIR)
    : path.resolve(process.cwd(), 'outputs', 'goal-explorations'),
): Promise<{ filePath: string; markdown: string; summaryMarkdown: string }> {
  const markdown = renderExplorationReportMarkdown(report);
  const summaryMarkdown = renderExplorationReportSummary(report);
  await fs.mkdir(outputDir, { recursive: true });
  const fileName = `${sanitizeReportSlug(report.reportId)}.md`;
  const filePath = path.resolve(outputDir, fileName);

  const relative = path.relative(outputDir, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid output path outside goal-explorations directory: ${filePath}`);
  }

  await fs.writeFile(filePath, markdown, 'utf-8');
  return { filePath, markdown, summaryMarkdown };
}
