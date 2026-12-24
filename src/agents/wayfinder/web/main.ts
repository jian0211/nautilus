import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { checkSkills } from '../tools/skill_files.js';
import { readConfig } from './config.js';
import { Conversation } from './conversation.js';
import { acquireLock, type Lock } from './lock.js';
import { createRoutes } from './routes.js';

const VERIFIED_AGY = '1.6.3';

async function readAgyVersion() {
  try {
    const { stdout } = await promisify(execFile)('agy', ['--version'], { timeout: 5000 });
    const name = stdout.trim();
    return { name, verified: name === VERIFIED_AGY };
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  const config = readConfig(process.env);
  await checkSkills(config.skillsDir);
  const locks: Lock[] = [];
  try {
    for (const dir of new Set([config.home, config.notesDir])) locks.push(await acquireLock(dir));
    const conversation = new Conversation({ config, locks });
    const agyVersion = config.mode === 'agy' ? await readAgyVersion() : undefined;
    const token = randomBytes(32).toString('hex');
    const server = createServer(createRoutes({ config, conversation, token, agyVersion }));

    let closing = false;
    const close = async () => {
      if (closing) return;
      closing = true;
      server.close();
      server.closeAllConnections();
      await conversation.close();
      for (const lock of locks) await lock.release();
      process.exit(0);
    };
    process.on('SIGINT', close);
    process.on('SIGTERM', close);

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, '127.0.0.1', resolve);
    });
    console.log(`wayfinder (${config.mode}) http://127.0.0.1:${config.port}`);
    console.log(`기록: ${config.notesDir}`);
  } catch (err) {
    for (const lock of locks) await lock.release();
    throw err;
  }
}

main().catch((err: unknown) => {
  console.error(`시작하지 못했습니다: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
