import { addRemainingQuestionTool } from './add_remaining_question.js';
import { previewExplorationReportTool } from './preview_exploration_report.js';
import { recordInsightTool } from './record_insight.js';
import { removeExplorationConceptTool } from './remove_exploration_concept.js';
import { saveExplorationReportTool } from './save_exploration_report.js';
import { transitionPhaseTool } from './transition_phase.js';
import { updateContextTool } from './update_context.js';
import { updateDirectionTool } from './update_direction.js';
import { upsertExplorationConceptTool } from './upsert_exploration_concept.js';

export {
  addRemainingQuestionTool,
  previewExplorationReportTool,
  recordInsightTool,
  removeExplorationConceptTool,
  saveExplorationReportTool,
  transitionPhaseTool,
  updateContextTool,
  updateDirectionTool,
  upsertExplorationConceptTool,
};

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
