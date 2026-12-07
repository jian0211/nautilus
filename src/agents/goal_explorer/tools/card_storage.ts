import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  renderExplorationCardMarkdown,
  renderExplorationCardSummary,
  sanitizeCardSlug,
  type ExplorationCard,
} from '../domain/exploration_card.js';

/**
 * Exploration Card Markdown을 대화 원문 로그와 분리된 지정 폴더(기본 outputs/goal-explorations/)에 저장한다.
 */
export async function saveExplorationCardMarkdown(
  card: ExplorationCard,
  outputDir = process.env.GOAL_EXPLORATIONS_DIR
    ? path.resolve(process.env.GOAL_EXPLORATIONS_DIR)
    : path.resolve(process.cwd(), 'outputs', 'goal-explorations'),
): Promise<{ filePath: string; markdown: string; summaryMarkdown: string }> {
  const markdown = renderExplorationCardMarkdown(card);
  const summaryMarkdown = renderExplorationCardSummary(card);
  await fs.mkdir(outputDir, { recursive: true });
  const fileName = `${sanitizeCardSlug(card.cardId)}.md`;
  const filePath = path.resolve(outputDir, fileName);

  const relative = path.relative(outputDir, filePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Invalid output path outside goal-explorations directory: ${filePath}`);
  }

  await fs.writeFile(filePath, markdown, 'utf-8');
  return { filePath, markdown, summaryMarkdown };
}
