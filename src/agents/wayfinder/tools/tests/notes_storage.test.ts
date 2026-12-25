import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { defaultStorage, hasCardNumber, NotesStorage, respond } from '../notes_storage.js';
import {
  breakFile,
  codeOf,
  direction,
  goal,
  GOAL_ID,
  hasCode,
  retro,
  saved,
  withStorage,
} from './test_helpers.js';

describe('기록 파일', () => {
  it('저장한 것을 그대로 읽고, 읽기용 파일을 함께 만들며 임시 파일을 남기지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await storage.saveRetro(retro(), '옷장');
      await storage.saveDirection(direction());
      assert.deepEqual((await storage.readGoals()).items, [goal()]);
      assert.deepEqual((await storage.readRetros()).items, [retro()]);
      assert.deepEqual((await storage.readDirections()).items, [direction()]);
      const files = await fs.readdir(path.join(root, 'goals', GOAL_ID));
      assert.deepEqual(files.sort(), ['goal.json', 'goal.md', 'retro.json', 'retro.md']);
    }));

  it('기록이 없으면 빈 것으로, 깨졌으면 오류로 다룬다', () =>
    withStorage(async (storage, root) => {
      assert.deepEqual(await storage.readGoals(), { items: [], issues: [] });
      assert.deepEqual((await storage.readImprovements()).clues, []);
      await assert.rejects(storage.getGoal(GOAL_ID), hasCode('NOT_FOUND'));
      await breakFile(root, `goals/${GOAL_ID}/goal.json`);
      await breakFile(root, 'improvements.json');
      assert.deepEqual((await storage.readGoals()).issues, [
        { kind: 'goal', path: `goals/${GOAL_ID}/goal.json` },
      ]);
      await assert.rejects(storage.getGoal(GOAL_ID), hasCode('STORAGE_ERROR'));
      await assert.rejects(storage.readImprovements(), hasCode('STORAGE_ERROR'));
    }));

  it('폴더 이름과 내용의 id가 다르면 읽지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await fs.rename(
        path.join(root, 'goals', GOAL_ID),
        path.join(root, 'goals', '2027-01-04-other'),
      );
      assert.equal((await storage.readGoals()).issues.length, 1);
    }));

  it('목표 폴더 옆의 메모 파일이 새 목표를 막지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await fs.writeFile(path.join(root, 'goals', 'memo.md'), '메모');
      assert.deepEqual((await storage.readGoals()).issues, []);
      assert.deepEqual(await storage.listGoalIds(), [GOAL_ID]);
    }));

  it('읽기용 파일만 실패하면 저장은 성공이고 경고를 준다', () =>
    withStorage(async (storage, root) => {
      await fs.mkdir(path.join(root, 'goals', GOAL_ID, 'goal.md'), { recursive: true });
      assert.match((await storage.saveGoal(goal())).warning ?? '', /goal\.md/);
      assert.equal((await storage.getGoal(GOAL_ID)).id, GOAL_ID);
    }));

  it('기록 폴더 밖과 심볼릭 링크를 거절한다', () =>
    withStorage(async (storage, root) => {
      await assert.rejects(storage.getGoal('../../outside'), hasCode('STORAGE_ERROR'));
      await withStorage(async (_, elsewhere) => {
        await fs.symlink(elsewhere, path.join(root, 'goals'));
        await assert.rejects(storage.saveGoal(goal()), hasCode('STORAGE_ERROR'));
        assert.deepEqual(await fs.readdir(elsewhere), []);
      });
    }));

  it('카드번호 모양은 저장하지 않되 날짜와 일반 숫자는 막지 않는다', () =>
    withStorage(async (storage, root) => {
      for (const n of [
        '4111 1111 1111 1111',
        '4111-1111-1111-1111',
        '4111111111111111',
        '3782 822463 10005',
      ]) {
        assert.equal(hasCardNumber(`번호는 ${n}이야`), true, n);
      }
      for (const n of [
        '4111 1111 1111 1112',
        '2027-01-04 2027-01-17',
        '010-1234-5678',
        '1234567890',
      ]) {
        assert.equal(hasCardNumber(n), false, n);
      }
      await assert.rejects(
        storage.saveGoal(goal({ later: ['4111111111111111'] })),
        hasCode('INVALID_INPUT'),
      );
      assert.deepEqual(await fs.readdir(root), []);
    }));
});

describe('화면에서 읽는 기록', () => {
  it('읽기용 파일만 최근 것부터 보여 주고, 다른 경로는 읽지 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      await storage.saveDirection(direction());
      await fs.writeFile(path.join(root, 'secret.md'), '비밀');
      const files = await storage.listMarkdown();
      assert.deepEqual(files, [`goals/${GOAL_ID}/goal.md`, 'directions/0001-light-home.md']);
      assert.match(await storage.readMarkdown(files[0] ?? ''), /옷장/);
      for (const bad of [
        'secret.md',
        '../x.md',
        'goals/../secret.md',
        'about_me.json',
        `goals/${GOAL_ID}/goal.json`,
      ]) {
        await assert.rejects(storage.readMarkdown(bad), hasCode('NOT_FOUND'), bad);
      }
    }));

  it('1판 목표를 내용 그대로 읽고, 저장할 때만 2판으로 바꾼다', () =>
    withStorage(async (storage, root) => {
      const { owner: _, ...step } = saved(1, { done: true, minutes: 40 });
      const old = { ...goal({ lastStepId: 1 }), schemaVersion: 1, steps: [step] };
      const file = path.join(root, 'goals', GOAL_ID, 'goal.json');
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(old));
      const read = await storage.getGoal(GOAL_ID);
      assert.deepEqual(read, { ...old, schemaVersion: 2, steps: [{ ...step, owner: 'me' }] });
      assert.equal(await fs.readFile(file, 'utf-8'), JSON.stringify(old));
      await storage.saveGoal(read);
      assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf-8')), read);
    }));

  it('태스크의 결과물을 목록에 넣고, 심볼릭 링크는 읽지도 쓰지도 않는다', () =>
    withStorage(async (storage, root) => {
      await storage.saveGoal(goal());
      for (const n of [10, 2]) await storage.saveStepFile(GOAL_ID, n, `# ${n}번`);
      const steps = `goals/${GOAL_ID}/steps`;
      assert.deepEqual(await storage.listMarkdown(), [
        `goals/${GOAL_ID}/goal.md`,
        `${steps}/2.md`,
        `${steps}/10.md`,
      ]);
      await fs.writeFile(path.join(root, 'outside.md'), '밖');
      await fs.symlink(path.join(root, 'outside.md'), path.join(root, steps, '3.md'));
      assert.deepEqual(await storage.listStepFiles(GOAL_ID), [2, 10]);
      await assert.rejects(storage.readStepFile(GOAL_ID, 3), hasCode('NOT_FOUND'));
      await assert.rejects(storage.saveStepFile(GOAL_ID, 3, 'x'), hasCode('STORAGE_ERROR'));
      for (const bad of [`${steps}/0.md`, `${steps}/a.md`, `${steps}/../../x.md`]) {
        await assert.rejects(storage.readMarkdown(bad), hasCode('NOT_FOUND'), bad);
      }
    }));

  it('MCP 서버는 절대 경로가 아니면 시작하지 않는다', () => {
    const before = process.env.WAYFINDER_NOTES_DIR;
    try {
      process.env.WAYFINDER_NOTES_DIR = 'outputs/voyages';
      assert.throws(defaultStorage, /절대 경로/);
    } finally {
      if (before === undefined) delete process.env.WAYFINDER_NOTES_DIR;
      else process.env.WAYFINDER_NOTES_DIR = before;
    }
  });
});

describe('실패 응답', () => {
  it('시스템 오류에 로컬 경로를 싣지 않는다', async () => {
    const result = await respond(async () => {
      throw new Error('EACCES: /Users/someone/secret');
    });
    assert.equal(codeOf(result), 'STORAGE_ERROR');
    assert.doesNotMatch(JSON.stringify(result), /someone/);
  });

  it('기록 폴더 자리에 파일이 있어도 예외 대신 거절로 답한다', () =>
    withStorage(async (_, root) => {
      const file = path.join(root, 'file');
      await fs.writeFile(file, '');
      const result = await respond(async () => ({
        ...(await new NotesStorage(file).saveGoal(goal())),
      }));
      assert.equal(codeOf(result), 'STORAGE_ERROR');
    }));
});
