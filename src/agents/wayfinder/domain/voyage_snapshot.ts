import {
  type AboutMe,
  type AboutMeRequest,
  type Clue,
  type ImprovementLog,
  knownTopics,
  pendingProposal,
} from './improvements.js';
import type { Direction, Goal, GoalResult, Retro, Step } from './notes.js';
import { howToWork, nextSteps, withoutMinutes } from './steps.js';

/** 저장해 둔 초안이 있으면 새 대화가 모르고 덮어쓰지 않게 알린다. */
export type OpenStep = Omit<Step, 'minutes'> & {
  hasDraft: boolean;
  /** AI 태스크를 어디서 어떻게 하는지. 하겠다고 말하기 전에 알아야 한다. */
  now?: string;
};

export type StageHint = 'find' | 'sharpen' | 'map' | 'work' | 'learn';

export interface VoyageSnapshot {
  today: string;
  activeGoal?: {
    goalId: string;
    title: string;
    card: Goal['card'];
    doneCount: number;
    totalCount: number;
    nextSteps: OpenStep[];
    /** 앞의 태스크를 기다리는 것. 다시 나눌 때 모르고 빠뜨리지 않게 함께 보여 준다. */
    waitingSteps: OpenStep[];
    doneSteps: Array<Pick<Step, 'id' | 'title' | 'owner' | 'result'>>;
    lastStepId: number;
    sharedInfo: string[];
    later: string[];
  };
  endedWithoutRetro?: { goalId: string; title: string };
  activeDirection?: { id: string; title: string; reason?: string; triedFeeling?: string };
  recentRetros: Array<{
    goalId: string;
    title: string;
    result: GoalResult;
    /** 왜 바꾸려는지 말할 수 있게 멈춘 이유도 함께 준다. */
    stoppedBy?: string;
    changeNext: string;
    createdOn: string;
  }>;
  recentGoals: Array<{ goalId: string; title: string; status: Goal['status'] }>;
  aboutMe: string[];
  knownTopics: Array<Pick<Clue, 'topic' | 'target'>>;
  pendingProposal?: {
    proposalId: string;
    topic: string;
    target: Clue['target'];
    change: string;
    evidence: Array<Pick<Clue, 'date' | 'what'>>;
  };
  stageHint: StageHint;
  /** 사용자가 화면에서 확인하기를 기다리는 사실 */
  aboutMeRequest?: { fact: string };
  /** 지난 확인의 결과. 모델이 한 번 알게 되면 사라진다. */
  aboutMeResult?: AboutMeResult;
  readErrors: string[];
}

export interface AboutMeResult {
  fact: string;
  outcome: 'saved' | 'declined' | 'editing';
}

export interface VoyageNotes {
  directions: Direction[];
  goals: Goal[];
  retros: Retro[];
  improvements: ImprovementLog;
  aboutMe: AboutMe;
  aboutMeRequest?: AboutMeRequest;
  /** 진행 중인 목표에서 결과물 파일이 있는 태스크의 번호 */
  drafts?: readonly number[];
}

const newestFirst = <T>(items: readonly T[], key: (item: T) => string) =>
  [...items].sort((a, b) => key(b).localeCompare(key(a)));

/** 진행 중인 목표. 둘 이상이면 가장 최근 것. */
export const activeGoal = (goals: readonly Goal[]) =>
  newestFirst(goals, (g) => g.id).find((g) => g.status === 'active');

export function buildSnapshot(
  notes: VoyageNotes,
  readErrors: string[],
  today: string,
): VoyageSnapshot {
  const { goals, retros, improvements } = notes;
  const goalsByDate = newestFirst(goals, (g) => g.id);
  const active = activeGoal(goals);
  const direction = newestFirst(notes.directions, (d) => d.id).find((d) => d.status === 'active');
  const lastClosed = newestFirst(
    goals.filter((g) => g.closedAt && g.status !== 'active'),
    (g) => g.closedAt ?? '',
  )[0];
  const pending = pendingProposal(improvements);
  const open = (step: Step): OpenStep => ({
    ...withoutMinutes(step),
    hasDraft: notes.drafts?.includes(step.id) ?? false,
    now: step.owner === 'ai' ? howToWork(step) : undefined,
  });

  return {
    today,
    activeGoal: active && {
      goalId: active.id,
      title: active.title,
      card: active.card,
      doneCount: active.steps.filter((s) => s.done).length,
      totalCount: active.steps.length,
      nextSteps: nextSteps(active).map(open),
      waitingSteps: active.steps.filter((s) => !s.done && !nextSteps(active).includes(s)).map(open),
      doneSteps: active.steps
        .filter((s) => s.done)
        .map(({ id, title, owner, result }) => ({ id, title, owner, result })),
      lastStepId: active.lastStepId,
      sharedInfo: active.sharedInfo,
      later: active.later,
    },
    endedWithoutRetro:
      lastClosed && !retros.some((r) => r.goalId === lastClosed.id)
        ? { goalId: lastClosed.id, title: lastClosed.title }
        : undefined,
    activeDirection: direction && {
      id: direction.id,
      title: direction.title,
      reason: direction.reason,
      triedFeeling: direction.triedFeeling,
    },
    recentRetros: newestFirst(retros, (r) => `${r.createdOn} ${r.goalId}`)
      .slice(0, 3)
      .map((r) => ({
        goalId: r.goalId,
        title: goals.find((g) => g.id === r.goalId)?.title ?? r.goalId,
        result: r.result,
        stoppedBy: r.stoppedBy?.text,
        changeNext: r.changeNext.text,
        createdOn: r.createdOn,
      })),
    recentGoals: goalsByDate
      .slice(0, 5)
      .map((g) => ({ goalId: g.id, title: g.title, status: g.status })),
    aboutMe: notes.aboutMe.facts.map((f) => f.text),
    knownTopics: knownTopics(improvements),
    pendingProposal: pending && {
      proposalId: pending.id,
      topic: pending.topic,
      target: pending.target,
      change: pending.change,
      evidence: improvements.clues
        .filter((c) => pending.evidenceClueIds.includes(c.id))
        .map(({ date, what }) => ({ date, what })),
    },
    stageHint: stageHint(active, direction, goals),
    aboutMeRequest: notes.aboutMeRequest && { fact: notes.aboutMeRequest.fact },
    readErrors,
  };
}

function stageHint(
  active: Goal | undefined,
  direction: Direction | undefined,
  goals: readonly Goal[],
): StageHint {
  if (active) {
    if (active.steps.length === 0) return 'map';
    return active.steps.every((s) => s.done) ? 'learn' : 'work';
  }
  return direction && !goals.some((g) => g.directionId === direction.id) ? 'sharpen' : 'find';
}
