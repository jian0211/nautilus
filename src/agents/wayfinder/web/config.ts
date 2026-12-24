import * as os from 'node:os';
import * as path from 'node:path';

export interface WebConfig {
  mode: 'agy' | 'mock';
  model: string;
  port: number;
  home: string;
  notesDir: string;
  skillsDir: string;
  instructionFile: string;
  publicDir: string;
  mcpServer: string;
  /** 실행할 명령. mock이면 가짜 agy를 Node로 띄운다. */
  command: string[];
}

const SOURCE = path.join('src', 'agents', 'wayfinder');
const BUILT = path.join('dist', 'agents', 'wayfinder');

/** 빌드는 .md와 화면 파일을 옮기지 않으므로 저장소 루트를 기준으로 원본을 쓴다. */
export function readConfig(
  env: Record<string, string | undefined>,
  root = process.cwd(),
): WebConfig {
  const mode = env.AGY_MODE?.trim() || 'agy';
  if (mode !== 'agy' && mode !== 'mock') {
    throw new Error(`AGY_MODE는 agy 또는 mock이어야 합니다: ${mode}`);
  }
  const port = Number(env.WAYFINDER_PORT?.trim() || 47613);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('WAYFINDER_PORT는 1024~65535의 정수여야 합니다.');
  }
  const base = path.resolve(
    root,
    env.WAYFINDER_HOME?.trim() || path.join(os.homedir(), '.nautilus', 'wayfinder'),
  );
  // 연습이 실제 기록과 대화를 건드리지 않도록 폴더를 통째로 나눈다.
  const mock = mode === 'mock';
  const home = mock ? path.join(base, 'mock') : base;
  return {
    mode,
    port,
    home,
    model: env.WAYFINDER_MODEL?.trim() || 'gemini-4-hydrogen-low',
    notesDir: mock
      ? path.join(home, 'voyages')
      : path.resolve(root, env.WAYFINDER_NOTES_DIR?.trim() || path.join('outputs', 'voyages')),
    skillsDir: path.resolve(root, SOURCE, 'skills'),
    instructionFile: path.resolve(root, SOURCE, 'instruction.md'),
    publicDir: path.resolve(root, SOURCE, 'web', 'public'),
    mcpServer: path.resolve(root, BUILT, 'mcp', 'server.js'),
    command: mock ? [process.execPath, path.resolve(root, BUILT, 'web', 'mock_agy.js')] : ['agy'],
  };
}
