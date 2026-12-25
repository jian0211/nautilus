import { randomUUID } from 'node:crypto';
import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import {
  type AboutMe,
  type AboutMeRequest,
  aboutMeRequestSchema,
  aboutMeSchema,
  EMPTY_LOG,
  type ImprovementLog,
  improvementLogSchema,
} from '../domain/improvements.js';
import {
  type Direction,
  directionSchema,
  type Goal,
  goalSchema,
  NoteError,
  type Retro,
  retroSchema,
} from '../domain/notes.js';
import { renderDirection, renderGoal, renderRetro } from '../domain/notes_renderer.js';

const IMPROVEMENTS = 'improvements.json';
const ABOUT_ME = 'about_me.json';
const ABOUT_ME_REQUEST = 'about_me_request.json';
const MARKDOWN_PATH =
  /^(?:directions\/[a-z0-9-]+|goals\/[a-z0-9-]+\/(?:goal|retro|steps\/[1-9]\d*))\.md$/;
export const stepFile = (goalId: string, stepId: number) => `goals/${goalId}/steps/${stepId}.md`;

export type NoteKind = 'direction' | 'goal' | 'retro' | 'improvements' | 'about-me';
export interface ReadIssue {
  kind: NoteKind;
  /** 기록 루트 기준 상대 경로 */
  path: string;
}
export interface Saved {
  markdown: string;
  warning?: string;
}

const isMissing = (err: unknown) => err instanceof Error && 'code' in err && err.code === 'ENOENT';

/** 이어 쓰거나 4자리씩 끊은 카드번호. 날짜나 id는 이 모양이 아니라 걸리지 않는다. */
const CARD_SHAPE =
  /(?<!\d)(?:\d{13,19}|\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}|\d{4}([ -])\d{6}\2\d{4,5})(?!\d)/g;

export function hasCardNumber(content: string): boolean {
  return [...content.matchAll(CARD_SHAPE)].some(([match]) => {
    const digits = [...match.replace(/\D/g, '')].reverse().map(Number);
    const sum = digits.reduce((total, digit, i) => {
      const value = i % 2 === 1 ? digit * 2 : digit;
      return total + (value > 9 ? value - 9 : value);
    }, 0);
    return sum % 10 === 0;
  });
}

function refuseCardNumber(content: string): void {
  if (hasCardNumber(content)) {
    throw new NoteError('INVALID_INPUT', '카드번호로 보이는 숫자가 있어 저장하지 않았습니다.');
  }
}

/** 성장 기록의 유일한 파일 창구. JSON이 원본이고 Markdown은 읽기용이다. */
export class NotesStorage {
  constructor(readonly root: string) {}

  async readDirections() {
    const names = (await this.list('directions')).filter((n) => n.endsWith('.json'));
    return this.readMany('direction', names, (name) =>
      this.readJson(`directions/${name}`, directionSchema, (d) => `${d.id}.json` === name),
    );
  }

  async readGoals() {
    return this.readMany('goal', await this.listGoalIds(), (id) =>
      this.readJson(`goals/${id}/goal.json`, goalSchema, (g) => g.id === id),
    );
  }

  async readRetros() {
    return this.readMany('retro', await this.listGoalIds(), (id) => this.readRetro(id));
  }

  readRetro(goalId: string): Promise<Retro | undefined> {
    return this.readJson(`goals/${goalId}/retro.json`, retroSchema, (r) => r.goalId === goalId);
  }

  async readImprovements(): Promise<ImprovementLog> {
    return (await this.readJson(IMPROVEMENTS, improvementLogSchema)) ?? EMPTY_LOG;
  }

  async readAboutMe(): Promise<AboutMe> {
    return (await this.readJson(ABOUT_ME, aboutMeSchema)) ?? { schemaVersion: 1, facts: [] };
  }

  /** 기록이 없는 것과 읽지 못한 것을 구분해, 깨진 기록을 새것으로 덮지 않게 한다. */
  async getGoal(id: string): Promise<Goal> {
    const goal = await this.readJson(`goals/${id}/goal.json`, goalSchema, (g) => g.id === id);
    if (!goal) throw new NoteError('NOT_FOUND', `목표를 찾을 수 없습니다: ${id}`);
    return goal;
  }

  /** 목표 폴더만 센다. 심볼릭 링크는 남겨 두어 읽을 때 오류로 알린다. */
  async listGoalIds(): Promise<string[]> {
    return this.list('goals', (entry) => entry.isDirectory() || entry.isSymbolicLink());
  }

  saveDirection(direction: Direction): Promise<Saved> {
    return this.saveNote(`directions/${direction.id}`, direction, renderDirection(direction));
  }

  saveGoal(goal: Goal): Promise<Saved> {
    return this.saveNote(`goals/${goal.id}/goal`, goal, renderGoal(goal));
  }

  saveRetro(retro: Retro, goalTitle: string): Promise<Saved> {
    return this.saveNote(`goals/${retro.goalId}/retro`, retro, renderRetro(retro, goalTitle));
  }

  saveImprovements(log: ImprovementLog): Promise<void> {
    return this.writeJson(IMPROVEMENTS, log);
  }

  saveAboutMe(aboutMe: AboutMe): Promise<void> {
    return this.writeJson(ABOUT_ME, aboutMe);
  }

  readAboutMeRequest(): Promise<AboutMeRequest | undefined> {
    return this.readJson(ABOUT_ME_REQUEST, aboutMeRequestSchema);
  }

  saveAboutMeRequest(request: AboutMeRequest): Promise<void> {
    return this.writeJson(ABOUT_ME_REQUEST, request);
  }

  async deleteAboutMeRequest(): Promise<void> {
    await fs.rm(await this.safePath(ABOUT_ME_REQUEST), { force: true });
  }

  /** 결과물이 있는 태스크의 번호 */
  async listStepFiles(goalId: string): Promise<number[]> {
    const names = await this.list(`goals/${goalId}/steps`, (entry) => entry.isFile());
    return names
      .flatMap((name) => /^([1-9]\d*)\.md$/.exec(name)?.[1] ?? [])
      .map(Number)
      .sort((a, b) => a - b);
  }

  readStepFile(goalId: string, stepId: number): Promise<string> {
    return this.readMarkdown(stepFile(goalId, stepId));
  }

  /** 결과물을 마지막으로 저장한 때. 없으면 undefined. */
  async stepFileSavedAt(goalId: string, stepId: number): Promise<number | undefined> {
    const relative = stepFile(goalId, stepId);
    if (!(await this.exists(relative))) return undefined;
    return (await fs.stat(await this.safePath(relative))).mtimeMs;
  }

  /** 저장한 위치를 목표 폴더 기준으로 돌려준다. */
  async saveStepFile(goalId: string, stepId: number, markdown: string): Promise<string> {
    refuseCardNumber(markdown);
    await this.write(stepFile(goalId, stepId), `${markdown}\n`);
    return `steps/${stepId}.md`;
  }

  /** 화면에서 읽을 수 있는 기록. 최근 것부터. */
  async listMarkdown(): Promise<string[]> {
    const directions = (await this.list('directions')).map((n) => `directions/${n}`);
    const goals = (
      await Promise.all(
        (
          await this.listGoalIds()
        ).map(async (id) => {
          const files = await this.listStepFiles(id).catch(() => []);
          const steps = files.reverse().map((n) => stepFile(id, n));
          return [...steps, `goals/${id}/goal.md`, `goals/${id}/retro.md`];
        }),
      )
    ).flat();
    const found = await Promise.all(
      [...goals.reverse(), ...directions.reverse()].map(async (file) =>
        MARKDOWN_PATH.test(file) && (await this.exists(file)) ? [file] : [],
      ),
    );
    return found.flat();
  }

  async readMarkdown(relative: string): Promise<string> {
    if (!MARKDOWN_PATH.test(relative) || !(await this.exists(relative))) {
      throw new NoteError('NOT_FOUND', '기록을 찾을 수 없습니다.');
    }
    return fs.readFile(await this.safePath(relative), 'utf-8');
  }

  private async exists(relative: string): Promise<boolean> {
    try {
      return (await fs.lstat(await this.safePath(relative))).isFile();
    } catch {
      return false;
    }
  }

  private async readMany<T>(
    kind: NoteKind,
    names: readonly string[],
    read: (name: string) => Promise<T | undefined>,
  ): Promise<{ items: T[]; issues: ReadIssue[] }> {
    const items: T[] = [];
    const issues: ReadIssue[] = [];
    for (const name of names) {
      try {
        const item = await read(name);
        if (item !== undefined) items.push(item);
      } catch {
        const file = kind === 'direction' ? `directions/${name}` : `goals/${name}/${kind}.json`;
        issues.push({ kind, path: file });
      }
    }
    return { items, issues };
  }

  private async list(
    dir: string,
    accepts: (entry: Dirent) => boolean = () => true,
  ): Promise<string[]> {
    try {
      const entries = await fs.readdir(await this.safePath(dir), { withFileTypes: true });
      return entries
        .filter((e) => !e.name.startsWith('.') && accepts(e))
        .map((e) => e.name)
        .sort();
    } catch (err) {
      if (isMissing(err)) return [];
      throw err;
    }
  }

  private async readJson<T>(
    relative: string,
    schema: z.ZodType<T>,
    matches: (value: T) => boolean = () => true,
  ): Promise<T | undefined> {
    let raw: string;
    try {
      raw = await fs.readFile(await this.safePath(relative), 'utf-8');
    } catch (err) {
      if (isMissing(err)) return undefined;
      throw unreadable(relative);
    }
    try {
      const value = schema.parse(JSON.parse(raw));
      if (matches(value)) return value;
    } catch {
      // 아래에서 파일 위치만 알린다. 내용은 개인 기록이라 오류에 싣지 않는다.
    }
    throw unreadable(relative);
  }

  private async saveNote(base: string, note: object, markdown: string): Promise<Saved> {
    await this.writeJson(`${base}.json`, note);
    try {
      await this.write(`${base}.md`, markdown);
      return { markdown };
    } catch {
      return { markdown, warning: `기록은 저장했지만 읽기용 파일은 만들지 못했습니다: ${base}.md` };
    }
  }

  private async writeJson(relative: string, value: object): Promise<void> {
    const content = `${JSON.stringify(value, null, 2)}\n`;
    refuseCardNumber(content);
    await this.write(relative, content);
  }

  /** 쓰다가 멈춰도 이전 파일이 남도록 임시 파일에 쓰고 바꿔치기한다. */
  private async write(relative: string, content: string): Promise<void> {
    const target = await this.safePath(relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temporary = path.join(path.dirname(target), `.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, content, { encoding: 'utf-8', flag: 'wx' });
      await fs.rename(temporary, target);
    } catch (err) {
      await fs.rm(temporary, { force: true });
      throw err;
    }
  }

  /** 루트 밖으로 나가거나 심볼릭 링크를 지나는 경로를 막는다. */
  private async safePath(relative: string): Promise<string> {
    const root = path.resolve(this.root);
    const target = path.resolve(root, relative);
    if (!target.startsWith(root + path.sep)) {
      throw new NoteError('STORAGE_ERROR', '기록 폴더 밖에는 접근할 수 없습니다.');
    }
    let current = root;
    for (const part of path.relative(root, target).split(path.sep)) {
      current = path.join(current, part);
      const stat = await fs.lstat(current).catch((err: unknown) => {
        if (isMissing(err)) return undefined;
        throw err;
      });
      if (!stat) break;
      if (stat.isSymbolicLink()) {
        throw new NoteError('STORAGE_ERROR', `심볼릭 링크는 쓸 수 없습니다: ${relative}`);
      }
    }
    return target;
  }
}

function unreadable(relative: string): NoteError {
  return new NoteError('STORAGE_ERROR', `기록을 읽지 못했습니다: ${relative}`);
}

/** 읽지 못한 기록이 있으면 "하나만 진행" 규칙을 확신할 수 없으므로 새 기록을 막는다. */
export function requireReadable(issues: readonly ReadIssue[]): void {
  if (issues.length > 0) {
    throw new NoteError(
      'STORAGE_ERROR',
      `읽지 못한 기록이 있어 저장하지 않았습니다: ${issues.map((i) => i.path).join(', ')}`,
    );
  }
}

/** MCP 서버의 기록 창구. 자기 실행 위치를 믿지 않으므로 절대 경로만 받는다. */
export function defaultStorage(): NotesStorage {
  const dir = process.env.WAYFINDER_NOTES_DIR;
  if (!dir || !path.isAbsolute(dir)) {
    throw new Error('WAYFINDER_NOTES_DIR은 절대 경로여야 합니다.');
  }
  return new NotesStorage(dir);
}

export type Rejected = { status: 'rejected'; code: string; error: string } & Record<string, string>;

/** 모든 도구의 실패를 모델이 읽을 수 있는 같은 모양으로 바꾼다. */
export async function respond<T extends object>(run: () => Promise<T>): Promise<T | Rejected> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof NoteError) {
      return { ...err.details, status: 'rejected', code: err.code, error: err.message };
    }
    if (err instanceof z.ZodError) {
      const error = err.issues.map((i) => `${i.path.join('.') || '입력'}: ${i.message}`).join('; ');
      return { status: 'rejected', code: 'INVALID_INPUT', error };
    }
    // 시스템 오류 문구에는 로컬 절대 경로가 들어 있어 그대로 내보내지 않는다.
    return { status: 'rejected', code: 'STORAGE_ERROR', error: '기록 파일을 다루지 못했습니다.' };
  }
}
