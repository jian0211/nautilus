import { z } from 'zod';

export type NoteErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'NOT_ACTIVE'
  | 'ACTIVE_DIRECTION_EXISTS'
  | 'ACTIVE_GOAL_EXISTS'
  | 'DONE_STEP_CHANGED'
  | 'STARTED_STEP_CHANGED'
  | 'STARTED_STEP_MISSING'
  | 'STEP_DONE'
  | 'STEP_WAITING'
  | 'NO_FILE'
  | 'INVALID_ORDER'
  | 'ALREADY_EXISTS'
  | 'NOT_ELIGIBLE'
  | 'PENDING_EXISTS'
  | 'ALREADY_DECIDED'
  | 'ABOUT_ME_NOT_SAVED'
  | 'REQUEST_EXISTS'
  | 'STORAGE_ERROR';

/** 규칙 위반을 도구가 `{ status: 'rejected', code }`로 바꿀 수 있게 전달하는 오류. */
export class NoteError extends Error {
  constructor(
    readonly code: NoteErrorCode,
    message: string,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'NoteError';
  }
}

const text = z.string().trim().min(1).max(2000);
const shortText = z.string().trim().min(1).max(300);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const stepId = z.number().int().min(1);

export const slugSchema = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, '영문 소문자, 숫자, 하이픈만 쓸 수 있습니다.');
export const directionIdSchema = z
  .string()
  .max(80)
  .regex(/^\d{4}-[a-z0-9]+(-[a-z0-9]+)*$/);
export const goalIdSchema = z
  .string()
  .max(80)
  .regex(/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/);

const directionContent = {
  title: text,
  firstWords: text,
  reason: text.optional(),
  wantedState: text.optional(),
  blocker: text.optional(),
  triedFeeling: text.optional(),
  expectation: text.optional(),
};

export const directionSchema = z.object({
  schemaVersion: z.literal(1),
  id: directionIdSchema,
  status: z.enum(['active', 'replaced', 'dropped']),
  replacedBy: directionIdSchema.optional(),
  replaces: directionIdSchema.optional(),
  createdOn: date,
  ...directionContent,
  otherPaths: z.array(text),
  later: z.array(text),
});
export type Direction = z.infer<typeof directionSchema>;

export const directionInputSchema = z.object({
  ...directionContent,
  title: text.optional(),
  firstWords: text.optional(),
  directionId: directionIdSchema.optional(),
  slug: slugSchema.optional(),
  otherPaths: z.array(text).optional(),
  later: z.array(text).optional(),
  replacesActive: z.boolean().optional(),
  drop: z.boolean().optional(),
});
export type DirectionInput = z.infer<typeof directionInputSchema>;

const cardSchema = z.object({
  why: text.optional(),
  result: text,
  doneCriteria: text,
  notNow: z.array(z.object({ text, suggestedByAi: z.boolean() })),
  conditions: z.array(text),
  biggerGoal: text.optional(),
});

const stepPlan = {
  id: stepId,
  title: text,
  group: z.enum(['first', 'next', 'finish']),
  waitsFor: z.array(stepId),
  doneWhen: text,
  why: text.optional(),
  aiFirst: text.optional(),
  myPart: text.optional(),
  makes: text.optional(),
  checkFor: text.optional(),
  runsIn: z.enum(['here', 'elsewhere']).optional(),
};
const owner = z.enum(['me', 'ai']);
export const stepInputSchema = z.object({ ...stepPlan, owner }).superRefine((step, ctx) => {
  const [needed, foreign] =
    step.owner === 'ai'
      ? ([
          ['makes', 'checkFor', 'runsIn'],
          ['aiFirst', 'myPart'],
        ] as const)
      : ([[], ['makes', 'checkFor', 'runsIn']] as const);
  for (const key of needed) {
    if (!step[key])
      ctx.addIssue({ code: 'custom', path: [key], message: 'AI 태스크에 필요합니다.' });
  }
  for (const key of foreign) {
    if (step[key]) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `owner가 ${step.owner}이면 쓰지 않습니다.`,
      });
    }
  }
});
export type StepInput = z.infer<typeof stepInputSchema>;

const resultContent = {
  summary: z.array(shortText).min(1).max(3),
  where: shortText.optional(),
  handOff: shortText.optional(),
};
export const stepSchema = z.object({
  ...stepPlan,
  /** 1판의 태스크는 모두 사용자가 하는 일이었다. */
  owner: owner.default('me'),
  /** 1판에만 있던 예상 시간. 새로 쓰지 않고 보여 주지도 않는다. */
  minutes: z.number().int().optional(),
  startedAt: z.iso.datetime().optional(),
  stoppedAt: shortText.optional(),
  done: z.boolean(),
  finishedAt: z.iso.datetime().optional(),
  /** 1판에서 끝난 태스크에는 없다. */
  result: z.object({ ...resultContent, file: z.string().optional() }).optional(),
});
export type Step = z.infer<typeof stepSchema>;

export const resultSchema = z.enum(['done', 'partial', 'stopped']);
export type GoalResult = z.infer<typeof resultSchema>;

export const goalSchema = z.object({
  /** 옛 코드가 모르는 칸을 버린 채 덮어쓰지 못하게 2판으로 쓴다. 1판은 읽으면서 올린다. */
  schemaVersion: z.union([z.literal(1), z.literal(2)]).transform(() => 2 as const),
  id: goalIdSchema,
  title: text,
  status: z.enum(['active', 'done', 'partial', 'stopped']),
  directionId: directionIdSchema.optional(),
  createdOn: date,
  card: cardSchema,
  sharedInfo: z.array(text),
  steps: z.array(stepSchema),
  lastStepId: z.number().int().min(0),
  later: z.array(text),
  closedAt: z.iso.datetime().optional(),
});
export type Goal = z.infer<typeof goalSchema>;

export const goalInputSchema = z.object({
  goalId: goalIdSchema.optional(),
  slug: slugSchema.optional(),
  title: text,
  card: cardSchema,
  directionId: directionIdSchema.optional(),
});
export type GoalInput = z.infer<typeof goalInputSchema>;

export const stepsInputSchema = z.object({
  goalId: goalIdSchema,
  sharedInfo: z.array(text),
  steps: z.array(stepInputSchema).min(1),
  later: z.array(text),
  dropStepIds: z.array(stepId).optional(),
});
export type StepsInput = z.infer<typeof stepsInputSchema>;

/** 모르는 칸을 조용히 버리면, 옛 스킬을 기억하는 대화가 끝내지 못한 것을 끝냈다고 말할 수 있다. */
export const goalUpdateSchema = z
  .strictObject({
    goalId: goalIdSchema,
    startStepId: stepId.optional(),
    stoppedAt: z.strictObject({ stepId, text: shortText }).optional(),
    reopenStepId: stepId.optional(),
    addLater: text.optional(),
    completeStepId: z.never({ error: '태스크는 finish_step으로 끝냅니다.' }).optional(),
  })
  .refine(
    (v) => v.startStepId || v.stoppedAt || v.reopenStepId || v.addLater,
    '바꿀 내용이 없습니다.',
  )
  .refine(
    (v) => [v.startStepId, v.stoppedAt, v.reopenStepId].filter(Boolean).length <= 1,
    '시작, 멈춘 곳, 완료 취소는 한 번에 하나만 할 수 있습니다.',
  );
export type GoalUpdate = z.infer<typeof goalUpdateSchema>;

export const finishInputSchema = z.object({ goalId: goalIdSchema, stepId, ...resultContent });
export type FinishInput = z.infer<typeof finishInputSchema>;
export const stepRefSchema = z.object({ goalId: goalIdSchema, stepId });
export const stepFileInputSchema = stepRefSchema.extend({
  markdown: z.string().trim().min(1).max(10_000),
});

const guessed = z.object({ text, guess: z.boolean() });
const retroContent = {
  goalId: goalIdSchema,
  result: resultSchema,
  remained: text,
  movedBy: guessed.optional(),
  stoppedBy: guessed.optional(),
  changeNext: z.object({ text, suggestedByAi: z.boolean() }),
  quotes: z.array(shortText).max(3),
};
export const retroInputSchema = z.object(retroContent);
export type RetroInput = z.infer<typeof retroInputSchema>;
export const retroSchema = z.object({
  schemaVersion: z.literal(1),
  createdOn: date,
  ...retroContent,
});
export type Retro = z.infer<typeof retroSchema>;

/** 사용자가 있는 곳의 날짜. UTC를 쓰면 아침에 하루 전 날짜가 된다. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function appendUnique(current: readonly string[], added: readonly string[] = []): string[] {
  return [...new Set([...current, ...added])];
}

export function requireActiveGoal(goal: Goal): void {
  if (goal.status !== 'active') {
    throw new NoteError('NOT_ACTIVE', `이미 닫힌 목표입니다: ${goal.id}`);
  }
}

export function saveGoalCard(
  input: GoalInput,
  goals: readonly Goal[],
  takenIds: ReadonlySet<string>,
  today: string,
): Goal {
  const { goalId, slug, title, card, directionId } = input;
  if (goalId) {
    const goal = goals.find((g) => g.id === goalId);
    if (!goal) throw new NoteError('NOT_FOUND', `목표를 찾을 수 없습니다: ${goalId}`);
    requireActiveGoal(goal);
    // 말하지 않은 칸을 지운 것으로 보지 않는다.
    const why = card.why ?? goal.card.why;
    const biggerGoal = card.biggerGoal ?? goal.card.biggerGoal;
    return {
      ...goal,
      title,
      card: { ...card, why, biggerGoal },
      directionId: directionId ?? goal.directionId,
    };
  }
  const active = goals.find((g) => g.status === 'active');
  if (active) {
    throw new NoteError('ACTIVE_GOAL_EXISTS', '진행 중인 목표가 이미 있습니다.', {
      goalId: active.id,
      title: active.title,
    });
  }
  if (!slug) throw new NoteError('INVALID_INPUT', '새 목표에는 slug가 필요합니다.');
  let id = `${today}-${slug}`;
  for (let n = 2; takenIds.has(id); n += 1) id = `${today}-${slug}-${n}`;
  return {
    schemaVersion: 2,
    id,
    title,
    status: 'active',
    directionId,
    createdOn: today,
    card,
    sharedInfo: [],
    steps: [],
    lastStepId: 0,
    later: [],
  };
}

export function closeGoal(goal: Goal, result: GoalResult, now: Date): Goal {
  return { ...goal, status: result, closedAt: goal.closedAt ?? now.toISOString() };
}

export function createRetro(input: RetroInput, today: string): Retro {
  return { schemaVersion: 1, createdOn: today, ...input };
}
