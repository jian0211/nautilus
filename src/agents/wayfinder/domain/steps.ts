import {
  appendUnique,
  type Goal,
  type GoalUpdate,
  NoteError,
  requireActiveGoal,
  type Step,
  type StepInput,
  type StepsInput,
} from './notes.js';

const GROUP_ORDER = { first: 0, next: 1, finish: 2 } as const;

/** 기다릴 것이 모두 끝난 미완료 태스크. */
export function nextSteps(goal: Goal): Step[] {
  const done = new Set(goal.steps.filter((s) => s.done).map((s) => s.id));
  return goal.steps.filter((s) => !s.done && s.waitsFor.every((id) => done.has(id)));
}

export function replaceSteps(goal: Goal, input: StepsInput): Goal {
  requireActiveGoal(goal);
  const ids = input.steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length) {
    throw new NoteError('INVALID_INPUT', '태스크 id가 겹칩니다.');
  }
  const current = new Map(goal.steps.map((s) => [s.id, s]));
  const steps = input.steps.map((step): Step => {
    const old = current.get(step.id);
    if (!old && step.id <= goal.lastStepId) {
      throw new NoteError(
        'INVALID_INPUT',
        `새 태스크 id는 ${goal.lastStepId + 1}부터 쓸 수 있습니다 (받은 값: ${step.id}).`,
      );
    }
    if (old?.done && !sameContent(old, step)) {
      throw new NoteError('DONE_STEP_CHANGED', `끝난 태스크는 바꿀 수 없습니다: ${step.id}`);
    }
    return { ...step, done: old?.done ?? false };
  });
  const kept = goal.steps.filter((s) => s.done && !ids.includes(s.id));
  const merged = [...kept, ...steps];
  checkOrder(merged);
  return {
    ...goal,
    sharedInfo: input.sharedInfo,
    steps: merged,
    lastStepId: Math.max(goal.lastStepId, ...ids),
    later: appendUnique(goal.later, input.later),
  };
}

export function updateGoalProgress(goal: Goal, input: GoalUpdate): Goal {
  requireActiveGoal(goal);
  for (const id of [input.completeStepId, input.reopenStepId]) {
    if (id !== undefined && !goal.steps.some((s) => s.id === id)) {
      throw new NoteError('NOT_FOUND', `태스크를 찾을 수 없습니다: ${id}`);
    }
  }
  return {
    ...goal,
    steps: goal.steps.map((s) => {
      if (s.id === input.completeStepId) return { ...s, done: true };
      if (s.id === input.reopenStepId) {
        // 끝낸 뒤 다시 나누며 없어진 태스크를 계속 기다리면 영영 시작할 수 없다.
        const waitsFor = s.waitsFor.filter((id) => goal.steps.some((other) => other.id === id));
        return { ...s, waitsFor, done: false };
      }
      return s;
    }),
    later: appendUnique(goal.later, input.addLater ? [input.addLater] : []),
  };
}

function sameContent(old: Step, step: StepInput): boolean {
  return (
    old.title === step.title &&
    old.minutes === step.minutes &&
    old.group === step.group &&
    old.doneWhen === step.doneWhen &&
    old.why === step.why &&
    old.aiFirst === step.aiFirst &&
    old.myPart === step.myPart &&
    [...old.waitsFor].sort().join() === [...step.waitsFor].sort().join()
  );
}

/** 끝난 태스크는 이미 지나간 일이라 순서를 다시 따지지 않는다. */
function checkOrder(steps: readonly Step[]): void {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const open = steps.filter((s) => !s.done);
  for (const step of open) {
    if (step.group === 'first' && step.waitsFor.length > 0) {
      throw new NoteError(
        'INVALID_ORDER',
        `먼저 할 태스크는 기다릴 것이 없어야 합니다: ${step.id}`,
      );
    }
    for (const id of step.waitsFor) {
      const before = byId.get(id);
      if (!before) {
        throw new NoteError('INVALID_ORDER', `${step.id}번이 없는 태스크를 기다립니다: ${id}`);
      }
      if (GROUP_ORDER[before.group] > GROUP_ORDER[step.group]) {
        throw new NoteError('INVALID_ORDER', `${step.id}번이 뒤 묶음의 ${id}번을 기다립니다.`);
      }
    }
  }
  const settled = new Set(steps.filter((s) => s.done).map((s) => s.id));
  let remaining = open;
  while (remaining.length > 0) {
    const ready = remaining.filter((s) => s.waitsFor.every((id) => settled.has(id)));
    if (ready.length === 0) {
      throw new NoteError('INVALID_ORDER', '태스크가 서로를 기다려 시작할 수 없습니다.');
    }
    for (const s of ready) settled.add(s.id);
    remaining = remaining.filter((s) => !settled.has(s.id));
  }
}
