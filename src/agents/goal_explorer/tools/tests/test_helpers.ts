import { GOAL_EXPLORER_STATE_KEY, type GoalExplorerSessionState } from '../../domain/state.js';
import type { WritableStateBag } from '../state_io.js';

export function createMemoryStateBag(initialState?: GoalExplorerSessionState): WritableStateBag {
  const store = new Map<string, unknown>();
  if (initialState) {
    store.set(GOAL_EXPLORER_STATE_KEY, initialState);
  }
  return {
    state: {
      get<T = unknown>(key: string): T | undefined {
        return store.get(key) as T | undefined;
      },
      set(key: string, value: unknown): void {
        store.set(key, value);
      },
    },
  };
}
