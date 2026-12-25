import { closeGoalTool } from './close_goal.js';
import { decideImprovementTool } from './decide_improvement.js';
import { finishStepTool } from './finish_step.js';
import { loadSkillTool } from './load_skill.js';
import { logClueTool } from './log_clue.js';
import { proposeImprovementTool } from './propose_improvement.js';
import { readGoalTool } from './read_goal.js';
import { readStepFileTool } from './read_step_file.js';
import { requestAboutMeTool } from './request_about_me.js';
import { saveDirectionTool } from './save_direction.js';
import { saveGoalTool } from './save_goal.js';
import { saveRetroTool } from './save_retro.js';
import { saveStepFileTool } from './save_step_file.js';
import { saveStepsTool } from './save_steps.js';
import { suggestThreeTool } from './suggest_three.js';
import { updateGoalTool } from './update_goal.js';
import type { Tool } from './tool.js';

export const wayfinderTools: readonly Tool[] = [
  loadSkillTool,
  suggestThreeTool,
  saveDirectionTool,
  saveGoalTool,
  saveStepsTool,
  updateGoalTool,
  saveStepFileTool,
  readStepFileTool,
  finishStepTool,
  closeGoalTool,
  readGoalTool,
  saveRetroTool,
  logClueTool,
  proposeImprovementTool,
  decideImprovementTool,
  requestAboutMeTool,
];
