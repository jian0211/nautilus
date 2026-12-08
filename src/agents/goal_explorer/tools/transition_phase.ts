import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, transitionGoalExplorerPhase } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const transitionPhaseSchema = z.object({
  targetPhase: z
    .enum(['exploration', 'direction_selection', 'report_ready', 'aborted'])
    .describe('이동할 목표 워크플로 단계'),
  reason: z.string().optional().describe('전환 또는 중단 사유'),
});

export type TransitionPhaseInput = z.infer<typeof transitionPhaseSchema>;

export function executeTransitionPhase(
  input: TransitionPhaseInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const result = transitionGoalExplorerPhase(current, input.targetPhase, input.reason);
  if (!result.ok) {
    return {
      status: 'rejected' as const,
      error: result.error,
      currentPhase: current.phase,
    };
  }
  writeGoalExplorerState(toolContext, result.state);
  return {
    status: 'transitioned' as const,
    phase: result.state.phase,
    phaseHistory: result.state.phaseHistory,
  };
}

export const transitionPhaseTool = new FunctionTool({
  name: 'transition_phase',
  description:
    'Goal Explorer 워크플로 단계를 전환합니다. 허용된 전환만 통과하며, report_ready는 direction.confirmed=true일 때만 허용됩니다. 사용자가 중단을 원하면 targetPhase="aborted"를 호출하세요.',
  parameters: transitionPhaseSchema,
  execute: (input, toolContext) => executeTransitionPhase(input, toolContext),
});
