import { markReplaced } from '../domain/directions.js';
import { EMPTY_LOG } from '../domain/improvements.js';
import { closeGoal, type Direction, type Goal, localDate, type Retro } from '../domain/notes.js';
import { activeGoal, buildSnapshot, type VoyageSnapshot } from '../domain/voyage_snapshot.js';
import type { NotesStorage } from './notes_storage.js';

/** 기록을 모두 읽고, 두 파일을 쓰다 멈춘 흔적을 맞춘 뒤 요약한다. */
export async function loadSnapshot(
  storage: NotesStorage,
  now = new Date(),
): Promise<VoyageSnapshot> {
  const errors: string[] = [];
  const orElse = async <T>(read: Promise<T>, file: string, fallback: T): Promise<T> => {
    try {
      return await read;
    } catch {
      errors.push(file);
      return fallback;
    }
  };
  const nothing = { items: [], issues: [] };
  const directions = await orElse(storage.readDirections(), 'directions', nothing);
  const goals = await orElse(storage.readGoals(), 'goals', nothing);
  const retros = await orElse(storage.readRetros(), 'goals', nothing);
  errors.push(...[...directions.issues, ...goals.issues, ...retros.issues].map((i) => i.path));

  const closedGoals = await finishClosing(goals.items, retros.items, storage, now, errors);
  // 요약과 같은 목표를 골라야 초안의 번호가 맞는다.
  const active = activeGoal(closedGoals);
  const notes = {
    directions: await finishReplacing(directions.items, storage, errors),
    goals: closedGoals,
    drafts:
      active && (await orElse(storage.listStepFiles(active.id), `goals/${active.id}/steps`, [])),
    retros: retros.items,
    improvements: await orElse(storage.readImprovements(), 'improvements.json', EMPTY_LOG),
    aboutMe: await orElse(storage.readAboutMe(), 'about_me.json', { schemaVersion: 1, facts: [] }),
    aboutMeRequest: await orElse(storage.readAboutMeRequest(), 'about_me_request.json', undefined),
  };
  return buildSnapshot(notes, [...new Set(errors)], localDate(now));
}

async function finishReplacing(
  directions: readonly Direction[],
  storage: NotesStorage,
  errors: string[],
): Promise<Direction[]> {
  return Promise.all(
    directions.map(async (old) => {
      const next = directions.find((d) => d.replaces === old.id);
      if (old.status !== 'active' || !next) return old;
      const fixed = markReplaced(old, next.id);
      await storage.saveDirection(fixed).catch(() => errors.push(`directions/${old.id}.json`));
      return fixed;
    }),
  );
}

async function finishClosing(
  goals: readonly Goal[],
  retros: readonly Retro[],
  storage: NotesStorage,
  now: Date,
  errors: string[],
): Promise<Goal[]> {
  return Promise.all(
    goals.map(async (goal) => {
      const retro = retros.find((r) => r.goalId === goal.id);
      if (!retro || retro.result === goal.status) return goal;
      const fixed = closeGoal(goal, retro.result, now);
      await storage.saveGoal(fixed).catch(() => errors.push(`goals/${goal.id}/goal.json`));
      return fixed;
    }),
  );
}
