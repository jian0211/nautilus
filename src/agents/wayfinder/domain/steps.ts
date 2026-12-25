import {
  appendUnique,
  type FinishInput,
  type Goal,
  type GoalUpdate,
  NoteError,
  requireActiveGoal,
  type Step,
  type StepInput,
  type StepsInput,
} from './notes.js';

const GROUP_ORDER = { first: 0, next: 1, finish: 2 } as const;
const NONE: ReadonlySet<number> = new Set();

/** 기다릴 것이 모두 끝난 미완료 태스크. */
export function nextSteps(goal: Goal): Step[] {
  return goal.steps.filter((s) => !s.done && isReady(goal, s));
}

/** 모델에는 맞지 않는 옛 예상 시간을 보여 주지 않는다. */
export function withoutMinutes({ minutes: _, ...step }: Step): Omit<Step, 'minutes'> {
  return step;
}

export function findStep(goal: Goal, id: number): Step {
  const step = goal.steps.find((s) => s.id === id);
  if (!step) throw new NoteError('NOT_FOUND', `태스크를 찾을 수 없습니다: ${id}`);
  return step;
}

/** drafts는 결과물 파일이 있는 태스크의 번호다. */
export function replaceSteps(goal: Goal, input: StepsInput, drafts = NONE): Goal {
  requireActiveGoal(goal);
  const ids = input.steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length) {
    throw new NoteError('INVALID_INPUT', '태스크 id가 겹칩니다.');
  }
  const current = new Map(goal.steps.map((s) => [s.id, s]));
  const touched = (s: Step) => !s.done && Boolean(s.startedAt || s.result || drafts.has(s.id));
  const steps = input.steps.map((step): Step => {
    const old = current.get(step.id);
    if (!old) {
      if (step.id > goal.lastStepId) return { ...step, owner: 'me', done: false };
      throw new NoteError(
        'INVALID_INPUT',
        `새 태스크 id는 ${goal.lastStepId + 1}부터 쓸 수 있습니다 (받은 값: ${step.id}).`,
      );
    }
    if (old.done) {
      if (sameContent(old, step)) return old;
      throw new NoteError('DONE_STEP_CHANGED', `끝난 태스크는 바꿀 수 없습니다: ${step.id}`);
    }
    // 다른 일이 옛 시작 시각과 초안을 물려받지 않게 한다.
    if (touched(old) && (old.title !== step.title || old.doneWhen !== step.doneWhen)) {
      throw new NoteError(
        'STARTED_STEP_CHANGED',
        `${step.id}번은 이미 시작했거나 결과가 있어 제목과 완료 목표를 바꿀 수 없습니다. 다른 일이면 새 번호를 쓰고 ${step.id}번은 dropStepIds에 넣으세요.`,
      );
    }
    const { owner, makes, checkFor, runsIn, startedAt, stoppedAt, result } = old;
    return { ...step, owner, makes, checkFor, runsIn, startedAt, stoppedAt, result, done: false };
  });
  const dropped = new Set(input.dropStepIds);
  const missing = goal.steps.filter((s) => touched(s) && !ids.includes(s.id) && !dropped.has(s.id));
  if (missing.length > 0) {
    const list = missing.map((s) => `${s.id}번 ${s.title}`).join(', ');
    throw new NoteError(
      'STARTED_STEP_MISSING',
      `이미 시작했거나 결과가 있는 태스크가 빠졌습니다: ${list}. 남기려면 다시 보내고, 정말 빼려면 dropStepIds에 넣으세요.`,
    );
  }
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

export function updateGoalProgress(goal: Goal, input: GoalUpdate, now: Date): Goal {
  requireActiveGoal(goal);
  const { startStepId, stoppedAt, reopenStepId, addLater } = input;
  let next: Goal = { ...goal, later: appendUnique(goal.later, addLater ? [addLater] : []) };
  if (startStepId) next = startStep(next, startStepId, now);
  if (stoppedAt) next = stopStep(next, stoppedAt.stepId, stoppedAt.text);
  if (reopenStepId) next = reopenStep(next, reopenStepId, now);
  return next;
}

/** 결과물을 만들었으면 시작한 것이다. 시작을 따로 말하지 않았어도 시각을 남긴다. */
export function markStarted(goal: Goal, id: number, now: Date): Goal {
  const step = findStep(goal, id);
  return step.startedAt ? goal : replaceStep(goal, { ...step, startedAt: now.toISOString() });
}

/** 다시 시작해도 처음 시작한 시각을 지킨다. */
function startStep(goal: Goal, id: number, now: Date): Goal {
  const step = requireOpen(goal, id);
  if (!step.startedAt && !isReady(goal, step)) {
    throw new NoteError('STEP_WAITING', `먼저 끝나야 할 태스크가 있습니다: ${id}`);
  }
  return markStarted(goal, id, now);
}

function stopStep(goal: Goal, id: number, text: string): Goal {
  const step = requireOpen(goal, id);
  if (!step.startedAt) {
    throw new NoteError('INVALID_INPUT', `아직 시작하지 않은 태스크입니다: ${id}`);
  }
  return replaceStep(goal, { ...step, stoppedAt: text });
}

function reopenStep(goal: Goal, id: number, now: Date): Goal {
  const step = findStep(goal, id);
  if (!step.done) return goal;
  const { finishedAt: _, ...rest } = step;
  return replaceStep(goal, {
    ...rest,
    // 끝낸 뒤 다시 나누며 없어진 태스크를 계속 기다리면 영영 시작할 수 없다.
    waitsFor: step.waitsFor.filter((w) => goal.steps.some((other) => other.id === w)),
    startedAt: step.startedAt ?? now.toISOString(),
    done: false,
  });
}

/** 끝난 태스크면 결과만 고치고 끝난 시각은 그대로 둔다. file은 저장된 결과물의 위치다. */
export function finishStep(
  goal: Goal,
  input: FinishInput,
  file: string | undefined,
  now: Date,
): Goal {
  requireActiveGoal(goal);
  const step = findStep(goal, input.stepId);
  const { summary, where, handOff } = input;
  if (step.owner === 'ai' && step.runsIn === 'here' && !file && !where) {
    throw new NoteError(
      'NO_FILE',
      '만든 결과물이 없습니다. save_step_file로 저장하거나 where에 위치를 적으세요.',
    );
  }
  const result = { summary, where, handOff, file };
  if (step.done) return replaceStep(goal, { ...step, result });
  const { stoppedAt: _, ...rest } = step;
  return replaceStep(goal, { ...rest, result, done: true, finishedAt: now.toISOString() });
}

export function requireOpen(goal: Goal, id: number): Step {
  const step = findStep(goal, id);
  if (step.done) throw new NoteError('STEP_DONE', `이미 끝난 태스크입니다: ${id}`);
  return step;
}

function isReady(goal: Goal, step: Step): boolean {
  return step.waitsFor.every((id) => goal.steps.some((s) => s.id === id && s.done));
}

const replaceStep = (goal: Goal, step: Step): Goal => ({
  ...goal,
  steps: goal.steps.map((s) => (s.id === step.id ? step : s)),
});

function sameContent(old: Step, step: StepInput): boolean {
  return (
    old.title === step.title &&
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
