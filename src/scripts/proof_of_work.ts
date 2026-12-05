import { execFileSync, spawnSync } from 'node:child_process';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHooksConfig, matchBlockedCommand } from './hooks_config.js';
import { listWorktrees } from './worktree_manager.js';

export const DEFAULT_PROOF_SCRIPTS = [
  'typecheck',
  'lint',
  'test',
  'verify:design-gate',
  'check:cheats',
] as const;

export const FORBIDDEN_PROOF_SCRIPTS = new Set([
  'proof:run',
  'worktree:create',
  'worktree:clean',
  'tasks:sync',
]);

export const SCRIPT_NAME_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,49}$/;
export const PROOF_MAX_OUTPUT_LINES = 20;
export const PROOF_MAX_OUTPUT_CHARS = 1500;
export const PROOF_MAX_BUFFER_BYTES = 10 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 180_000;

export interface ProofOfWorkOptions {
  scripts?: string[];
  strictClean?: boolean;
  outPath?: string;
  timeoutMs?: number;
}

export interface ProofStepResult {
  script: string;
  command: string;
  exitCode: number;
  durationMs: number;
  passed: boolean;
  outputTail: string;
}

export interface ProofOfWorkResult {
  passed: boolean;
  git: {
    branch: string;
    commitSha: string;
    isDirty: boolean;
  };
  generatedAt: string;
  steps: ProofStepResult[];
  markdown: string;
  writtenPath?: string;
  error?: string;
}

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function normalizeForFsCompare(absPath: string): string {
  const resolved = path.resolve(absPath);
  return process.platform === 'win32' || process.platform === 'darwin'
    ? resolved.toLowerCase()
    : resolved;
}

function isSameOrInside(candidate: string, parentDir: string): boolean {
  const candNorm = normalizeForFsCompare(candidate);
  const parentNorm = normalizeForFsCompare(parentDir);
  if (candNorm === parentNorm) return true;
  const withSep = parentNorm.endsWith(path.sep) ? parentNorm : `${parentNorm}${path.sep}`;
  return candNorm.startsWith(withSep);
}

function resolveWithExistingAncestor(targetPath: string): string {
  const absolute = path.resolve(targetPath);
  const missingSegments: string[] = [];
  let current = absolute;

  while (!fsSync.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    missingSegments.unshift(path.basename(current));
    current = parent;
  }

  const realAncestor = resolveCanonicalPath(current);
  return missingSegments.length > 0 ? path.join(realAncestor, ...missingSegments) : realAncestor;
}

export function redactSensitiveOutput(text: string): string {
  let out = text;

  // 1. PEM private key blocks (handles truncated/unterminated blocks up to EOF)
  out = out.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
    '[REDACTED_PRIVATE_KEY]',
  );

  // 2. Provider keys & GitHub tokens (including Fine-Grained PAT)
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]');

  // 3. HTTP Authorization headers (Bearer / Basic with full Base64 alphabet)
  out = out.replace(/\b(Bearer|Basic)[ \t]+[A-Za-z0-9._+/=-]{12,}/gi, '$1 [REDACTED]');

  // 4. Credentials embedded in URLs (https://user:pass@host)
  out = out.replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@');

  // 5. Env / JSON key assignments (bounded to horizontal whitespace [ \t] to avoid swallowing next line)
  out = out.replace(
    /\b(GEMINI_API_KEY|GOOGLE_GENAI_API_KEY|GITHUB_TOKEN|GH_TOKEN|[A-Z0-9_]+_(?:API_KEY|SECRET|TOKEN))([ \t]*[:=][ \t]*["']?)([^\s"',}]+)/g,
    '$1$2[REDACTED]',
  );

  return out;
}

export function truncateOutputTail(rawOutput: string): string {
  const redacted = redactSensitiveOutput(rawOutput).replace(/\r\n/g, '\n').trim();
  if (redacted.length === 0) return '(no output)';

  const lines = redacted.split('\n');
  const slicedLines = lines.slice(-PROOF_MAX_OUTPUT_LINES).join('\n');
  if (slicedLines.length <= PROOF_MAX_OUTPUT_CHARS) {
    return slicedLines;
  }
  return `...[truncated]\n${slicedLines.slice(-PROOF_MAX_OUTPUT_CHARS)}`;
}

function computeSafeFence(text: string): string {
  let maxRun = 3;
  for (const match of text.matchAll(/`+/g)) {
    if (match[0].length > maxRun) {
      maxRun = match[0].length;
    }
  }
  return '`'.repeat(maxRun + 1);
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|');
}

export function renderProofMarkdown(data: {
  git: ProofOfWorkResult['git'];
  generatedAt: string;
  steps: ProofStepResult[];
}): string {
  const lines: string[] = [
    '### Execution Proof (Showboat-Style)',
    `- **Branch**: \`${data.git.branch}\``,
    `- **Commit**: \`${data.git.commitSha}\``,
    `- **Working Tree**: \`${data.git.isDirty ? 'dirty' : 'clean'}\``,
    `- **Verified At**: \`${data.generatedAt}\``,
    '',
    '| Script | Exit | Duration | Result |',
    '|---|---:|---:|---|',
  ];

  for (const step of data.steps) {
    lines.push(
      `| \`${escapeTableCell(step.command)}\` | \`${step.exitCode}\` | ${step.durationMs}ms | ${
        step.passed ? 'PASS' : 'FAIL'
      } |`,
    );
  }

  for (const step of data.steps) {
    const fence = computeSafeFence(step.outputTail);
    lines.push(
      '',
      `<details>`,
      `<summary><code>${escapeTableCell(step.command)}</code> — ${step.passed ? 'PASS' : 'FAIL'} (exit ${step.exitCode})</summary>`,
      '',
      `${fence}text`,
      step.outputTail,
      fence,
      `</details>`,
    );
  }

  return lines.join('\n');
}

function readGitMetadata(cwd: string): ProofOfWorkResult['git'] {
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const commitSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const dirtyOut = execFileSync('git', ['status', '--porcelain'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  return {
    branch,
    commitSha,
    isDirty: dirtyOut.length > 0,
  };
}

export function validateSafeOutPath(
  cwd: string,
  outPath: string,
): { ok: true; resolvedPath: string } | { ok: false; error: string } {
  const trimmed = outPath.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: '--out 경로가 비어 있습니다.' };
  }

  try {
    const stat = fsSync.lstatSync(trimmed);
    if (stat.isSymbolicLink()) {
      return { ok: false, error: `--out 대상 파일은 심볼릭 링크일 수 없습니다: ${trimmed}` };
    }
    if (stat.isDirectory()) {
      return { ok: false, error: `--out 대상은 디렉터리가 아닌 파일 경로여야 합니다: ${trimmed}` };
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code !== 'ENOENT') {
      return {
        ok: false,
        error: `--out 대상 경로 검사 실패: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const normalizedOut = resolveWithExistingAncestor(trimmed);

  // Collect all forbidden roots: current worktree, main repo, git-common-dir, and every registered worktree
  const forbiddenDirs = new Set<string>();
  forbiddenDirs.add(resolveCanonicalPath(cwd));

  try {
    const topLevel = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
    }).trim();
    if (topLevel) forbiddenDirs.add(resolveCanonicalPath(topLevel));
  } catch {
    // non-git fallback already covered by cwd
  }

  try {
    const commonDirRaw = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd,
      encoding: 'utf8',
    }).trim();
    if (commonDirRaw) {
      forbiddenDirs.add(resolveCanonicalPath(path.resolve(cwd, commonDirRaw)));
    }
  } catch {
    // ignore if non-git
  }

  const listed = listWorktrees(cwd);
  if (listed.passed) {
    if (listed.mainRepoRoot) forbiddenDirs.add(resolveCanonicalPath(listed.mainRepoRoot));
    for (const wt of listed.worktrees) {
      forbiddenDirs.add(resolveCanonicalPath(wt.path));
    }
  }

  for (const forbidden of forbiddenDirs) {
    if (isSameOrInside(normalizedOut, forbidden)) {
      return {
        ok: false,
        error: `--out 경로(${normalizedOut})가 저장소/Worktree 내부(${forbidden})를 가리킵니다. /tmp 등 외부 경로를 사용하세요.`,
      };
    }
  }

  return { ok: true, resolvedPath: normalizedOut };
}

function invokeNpmScript(
  cwd: string,
  scriptName: string,
  timeoutMs: number,
): { exitCode: number; output: string; durationMs: number } {
  const start = Date.now();
  const npmExecPath = process.env.npm_execpath;
  let res: ReturnType<typeof spawnSync>;

  if (npmExecPath && fsSync.existsSync(npmExecPath)) {
    res = spawnSync(process.execPath, [npmExecPath, 'run', '--silent', scriptName], {
      cwd,
      encoding: 'utf8',
      maxBuffer: PROOF_MAX_BUFFER_BYTES,
      timeout: timeoutMs,
    });
  } else if (process.platform === 'win32') {
    res = spawnSync('npm.cmd', ['run', '--silent', scriptName], {
      cwd,
      encoding: 'utf8',
      shell: true,
      maxBuffer: PROOF_MAX_BUFFER_BYTES,
      timeout: timeoutMs,
    });
  } else {
    res = spawnSync('npm', ['run', '--silent', scriptName], {
      cwd,
      encoding: 'utf8',
      maxBuffer: PROOF_MAX_BUFFER_BYTES,
      timeout: timeoutMs,
    });
  }

  const durationMs = Date.now() - start;
  const combined = [res.stdout ?? '', res.stderr ?? '', res.error ? res.error.message : '']
    .filter((chunk) => chunk.length > 0)
    .join('\n');

  return {
    exitCode: res.error ? 1 : (res.status ?? 1),
    output: combined,
    durationMs,
  };
}

export async function runProofOfWork(
  cwd: string,
  options: ProofOfWorkOptions = {},
): Promise<ProofOfWorkResult> {
  const generatedAt = new Date().toISOString();
  const emptyGit = { branch: 'unknown', commitSha: 'unknown', isDirty: true };

  // 1. Validate --out path before executing anything
  let safeOutPath: string | undefined;
  if (options.outPath !== undefined) {
    const outCheck = validateSafeOutPath(cwd, options.outPath);
    if (!outCheck.ok) {
      return {
        passed: false,
        git: emptyGit,
        generatedAt,
        steps: [],
        markdown: '',
        error: outCheck.error,
      };
    }
    safeOutPath = outCheck.resolvedPath;
  }

  // 2. Read Git metadata & fail-fast strictClean check
  let git: ProofOfWorkResult['git'];
  try {
    git = readGitMetadata(cwd);
  } catch (err: unknown) {
    return {
      passed: false,
      git: emptyGit,
      generatedAt,
      steps: [],
      markdown: '',
      error: `Git 메타데이터 조회 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (options.strictClean && git.isDirty) {
    return {
      passed: false,
      git,
      generatedAt,
      steps: [],
      markdown: '',
      error: '--strict-clean 모드에서는 커밋되지 않은 변경사항이 있으면 실행 증명을 생성할 수 없습니다 (실행 전 차단).',
    };
  }

  // 3. Ensure node_modules exists
  if (!fsSync.existsSync(path.join(cwd, 'node_modules'))) {
    return {
      passed: false,
      git,
      generatedAt,
      steps: [],
      markdown: '',
      error: '현재 Worktree에 node_modules가 없습니다. `npm ci`를 먼저 실행하세요.',
    };
  }

  // 4. Load hooks.json (Fail-Closed)
  const hooksLoaded = await loadHooksConfig(cwd);
  if (!hooksLoaded.ok) {
    return {
      passed: false,
      git,
      generatedAt,
      steps: [],
      markdown: '',
      error: `hooks.json 로드 실패 (Fail-Closed): ${hooksLoaded.error}`,
    };
  }

  // 5. Read package.json scripts & validate requested script names
  let scriptsMap: Record<string, unknown>;
  try {
    const pkgText = await fs.readFile(path.join(cwd, 'package.json'), 'utf8');
    const pkgJson = JSON.parse(pkgText) as { scripts?: unknown };
    if (!pkgJson || typeof pkgJson !== 'object' || !pkgJson.scripts || typeof pkgJson.scripts !== 'object') {
      throw new Error('package.json에 scripts 객체가 없습니다.');
    }
    scriptsMap = pkgJson.scripts as Record<string, unknown>;
  } catch (err: unknown) {
    return {
      passed: false,
      git,
      generatedAt,
      steps: [],
      markdown: '',
      error: `package.json 읽기 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const requestedScripts = options.scripts ?? [...DEFAULT_PROOF_SCRIPTS];
  if (requestedScripts.length === 0) {
    return {
      passed: false,
      git,
      generatedAt,
      steps: [],
      markdown: '',
      error: '실행할 검증 스크립트가 1개 이상 필요합니다.',
    };
  }

  const seenScripts = new Set<string>();
  for (const name of requestedScripts) {
    if (!SCRIPT_NAME_PATTERN.test(name)) {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `허용되지 않는 스크립트 이름입니다: "${name}"`,
      };
    }
    if (seenScripts.has(name)) {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `중복된 스크립트가 지정되었습니다: "${name}"`,
      };
    }
    seenScripts.add(name);

    if (FORBIDDEN_PROOF_SCRIPTS.has(name)) {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `재귀·파괴적 스크립트는 proof:run에서 실행할 수 없습니다: "${name}"`,
      };
    }
    if (!Object.hasOwn(scriptsMap, name) || typeof scriptsMap[name] !== 'string') {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `package.json scripts에 존재하지 않는 스크립트입니다: "${name}"`,
      };
    }

    const scriptBody = scriptsMap[name] as string;
    if (/\b(?:proof_of_work|proof:run)\b/.test(scriptBody)) {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `간접 재귀 호출이 포함된 스크립트는 실행할 수 없습니다: "${name}"`,
      };
    }

    const blocked = matchBlockedCommand(hooksLoaded.config, scriptBody);
    if (blocked) {
      return {
        passed: false,
        git,
        generatedAt,
        steps: [],
        markdown: '',
        error: `스크립트 "${name}" 본문이 hooks.json 차단 규칙(${blocked.id})에 위배됩니다: ${blocked.reason}`,
      };
    }
  }

  // 6. Execute each script and collect redacted output
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const steps: ProofStepResult[] = [];
  for (const scriptName of requestedScripts) {
    const execRes = invokeNpmScript(cwd, scriptName, timeoutMs);
    steps.push({
      script: scriptName,
      command: `npm run --silent ${scriptName}`,
      exitCode: execRes.exitCode,
      durationMs: execRes.durationMs,
      passed: execRes.exitCode === 0,
      outputTail: truncateOutputTail(execRes.output),
    });
  }

  // 7. Re-check working tree after execution
  const postGit = readGitMetadata(cwd);
  const allStepsPassed = steps.every((s) => s.passed);
  const strictCleanFailed = Boolean(options.strictClean && postGit.isDirty);
  const passed = allStepsPassed && !strictCleanFailed;

  const markdown = renderProofMarkdown({
    git: postGit,
    generatedAt,
    steps,
  });

  if (safeOutPath) {
    await fs.mkdir(path.dirname(safeOutPath), { recursive: true });
    await fs.writeFile(safeOutPath, `${markdown}\n`, 'utf8');
  }

  return {
    passed,
    git: postGit,
    generatedAt,
    steps,
    markdown,
    writtenPath: safeOutPath,
    error: strictCleanFailed
      ? '검증 스크립트 실행 중 추적 대상 파일이 변경되어 워킹 트리가 dirty 상태가 되었습니다 (--strict-clean 위반).'
      : undefined,
  };
}

export const PROOF_CLI_USAGE =
  '사용법: npm run proof:run -- [--scripts s1,s2] [--strict-clean] [--out /tmp/proof.md]';

export function parseProofCliArgs(
  argv: string[],
): { ok: true; options: ProofOfWorkOptions } | { ok: false; error: string } {
  let scripts: string[] | undefined;
  let strictClean = false;
  let outPath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--scripts') {
      const raw = argv[i + 1];
      if (raw === undefined || raw.trim().length === 0 || raw.startsWith('-')) {
        return { ok: false, error: '--scripts 값이 비어 있거나 유효하지 않습니다.' };
      }
      const tokens = raw.split(',');
      if (tokens.some((tok) => tok.trim().length === 0)) {
        return { ok: false, error: '--scripts에 빈 항목(,,)이 포함되어 있습니다.' };
      }
      scripts = tokens.map((tok) => tok.trim());
      i += 1;
    } else if (arg === '--strict-clean') {
      strictClean = true;
    } else if (arg === '--out') {
      const val = argv[i + 1];
      if (!val || val.trim().length === 0 || val.startsWith('-')) {
        return { ok: false, error: '--out 파일 경로가 비어 있거나 유효하지 않습니다.' };
      }
      outPath = val;
      i += 1;
    } else {
      return { ok: false, error: `알 수 없는 플래그 (Fail-Closed): ${arg} (${PROOF_CLI_USAGE})` };
    }
  }

  return {
    ok: true,
    options: {
      scripts,
      strictClean,
      outPath,
    },
  };
}

async function main(): Promise<void> {
  const parsed = parseProofCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[PROOF] CLI 오류: ${parsed.error}`);
    process.exitCode = 1;
    return;
  }

  const res = await runProofOfWork(process.cwd(), parsed.options);
  if (res.markdown) {
    console.log(res.markdown);
  }
  if (res.writtenPath) {
    console.error(`\n[PROOF] 증명서를 저장했습니다: ${res.writtenPath}`);
  }

  if (!res.passed) {
    console.error(`\n[PROOF] FAIL: ${res.error ?? '하나 이상의 검증 스텝이 실패했습니다.'}`);
    process.exitCode = 1;
    return;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] proof_of_work 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
