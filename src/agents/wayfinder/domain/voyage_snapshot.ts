import {
  type AboutMe,
  type AboutMeRequest,
  type Clue,
  type ImprovementLog,
  knownTopics,
  pendingProposal,
} from './improvements.js';
import type { Direction, Goal, GoalResult, Retro, Step } from './notes.js';
import { nextSteps } from './steps.js';

export type StageHint = 'find' | 'sharpen' | 'map' | 'work' | 'learn';

export interface VoyageSnapshot {
  today: string;
  activeGoal?: {
    goalId: string;
    title: string;
    card: Goal['card'];
    doneCount: number;
    totalCount: number;
    nextSteps: Step[];
    /** 앞의 태스크를 기다리는 것. 다시 나눌 때 모르고 빠뜨리지 않게 함께 보여 준다. */
    waitingSteps: Step[];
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
}

const newestFirst = <T>(items: readonly T[], key: (item: T) => string) =>
  [...items].sort((a, b) => key(b).localeCompare(key(a)));

export function buildSnapshot(
  notes: VoyageNotes,
  readErrors: string[],
  today: string,
): VoyageSnapshot {
  const { goals, retros, improvements } = notes;
  const goalsByDate = newestFirst(goals, (g) => g.id);
  const active = goalsByDate.find((g) => g.status === 'active');
  const direction = newestFirst(notes.directions, (d) => d.id).find((d) => d.status === 'active');
  const lastClosed = newestFirst(
    goals.filter((g) => g.closedAt && g.status !== 'active'),
    (g) => g.closedAt ?? '',
  )[0];
  const pending = pendingProposal(improvements);

  return {
    today,
    activeGoal: active && {
      goalId: active.id,
      title: active.title,
      card: active.card,
      doneCount: active.steps.filter((s) => s.done).length,
      totalCount: active.steps.length,
      nextSteps: nextSteps(active),
      waitingSteps: active.steps.filter((s) => !s.done && !nextSteps(active).includes(s)),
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
