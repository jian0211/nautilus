import { FunctionTool } from '@google/adk';
import { z } from 'zod';
import { readGoalExplorerState, removeExplorationMapItem } from '../domain/state.js';
import { writeGoalExplorerState, type WritableStateBag } from './state_io.js';

const removeExplorationConceptSchema = z.object({
  concept: z.string().describe('제거할 개념 이름'),
});

export type RemoveExplorationConceptInput = z.infer<typeof removeExplorationConceptSchema>;

export function executeRemoveExplorationConcept(
  input: RemoveExplorationConceptInput,
  toolContext?: WritableStateBag,
) {
  const current = readGoalExplorerState(toolContext);
  const { state, removed } = removeExplorationMapItem(current, input.concept);
  writeGoalExplorerState(toolContext, state);
  return {
    status: removed ? ('removed' as const) : ('not_found' as const),
    mapSize: state.explorationMap.length,
  };
}

export const removeExplorationConceptTool = new FunctionTool({
  name: 'remove_exploration_concept',
  description:
    '사용자가 탐색 지도에서 특정 개념을 빼거나 수정하고자 할 때(EC-002) 해당 개념을 제거합니다.',
  parameters: removeExplorationConceptSchema,
  execute: (input, toolContext) => executeRemoveExplorationConcept(input, toolContext),
});
