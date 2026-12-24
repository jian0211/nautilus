import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as path from 'node:path';
import { readConfig } from '../config.js';

describe('설정', () => {
  it('기본은 agy이고 모든 경로가 절대 경로다', () => {
    const c = readConfig({ WAYFINDER_NOTES_DIR: 'my-notes', WAYFINDER_HOME: 'home' }, '/repo');
    assert.deepEqual([c.mode, c.command, c.port], ['agy', ['agy'], 47613]);
    assert.deepEqual([c.notesDir, c.home], ['/repo/my-notes', '/repo/home']);
    for (const p of [c.skillsDir, c.instructionFile, c.publicDir, c.mcpServer])
      assert.ok(path.isAbsolute(p));
    assert.equal(readConfig({}, '/repo').notesDir, '/repo/outputs/voyages');
  });

  it('mock은 실제 기록 폴더를 지정해도 쓰지 않는다', () => {
    const c = readConfig(
      { AGY_MODE: 'mock', WAYFINDER_HOME: '/h', WAYFINDER_NOTES_DIR: '/real' },
      '/repo',
    );
    assert.deepEqual([c.home, c.notesDir], ['/h/mock', '/h/mock/voyages']);
    assert.notEqual(c.command[0], 'agy');
  });

  it('잘못된 값이면 다른 것으로 바꾸지 않고 멈춘다', () => {
    assert.throws(() => readConfig({ AGY_MODE: 'mok' }), /AGY_MODE/);
    for (const WAYFINDER_PORT of ['80', 'abc', '70000'])
      assert.throws(() => readConfig({ WAYFINDER_PORT }), /PORT/);
  });
});
