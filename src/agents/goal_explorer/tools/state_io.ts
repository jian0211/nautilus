import {
  GOAL_EXPLORER_STATE_KEY,
  type GoalExplorerSessionState,
  type ReadableStateBag,
} from '../domain/state.js';

export interface WritableStateBag extends ReadableStateBag {
  state: {
    get<T = unknown>(key: string): T | undefined;
    set(key: string, value: unknown): void;
  };
}

export function writeGoalExplorerState(
  ctx: WritableStateBag | undefined,
  next: GoalExplorerSessionState,
): void {
  if (!ctx) {
    throw new Error('ToolContext is required to update Goal Explorer session state.');
  }
  ctx.state.set(GOAL_EXPLORER_STATE_KEY, next);
}

export function defaultReportId(originalWish: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const ascii = originalWish
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return ascii ? `${date}-${ascii}` : `${date}-goal-exploration`;
}
