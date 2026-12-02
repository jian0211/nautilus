import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { loadHooksConfig, matchBlockedCommand, normalizeRepoPath } from './hooks_config.js';

export const TASK_MAX_LINES = 200;
export const TASK_SOFT_WARN_LINES = 150;
export const TASK_SOFT_WARN_FILES = 6;
export const MAX_TASKS_PER_BATCH = 20;
export const TASK_KEY_MARKER_REGEX = /<!--\s*task-key:\s*(LLD-\d{2}\/T-\d{2})\s*-->/g;

const SPEC_ID_PATTERN = /^LLD-(\d{2})$/;
const SPEC_PATH_PATTERN = /^docs\/specs\/(\d{2})-[a-z0-9-]+\.md$/;
const TASK_ID_PATTERN = /^T-\d{2}$/;
const FORBIDDEN_MARKER_PATTERN = /<!--|-->|task-key:/i;

const TaskSliceSchema = z.object({
  id: z.string().regex(TASK_ID_PATTERN, '태스크 ID는 T-01 형식이어야 합니다.'),
  title: z.string(),
  goal: z.string(),
  estimatedLines: z.number().int(),
  riskTier: z.enum(['tier-1', 'tier-2', 'tier-3']),
  targetFiles: z.array(z.string()).min(1, 'targetFiles는 최소 1개 이상이어야 합니다.'),
  acceptanceCriteria: z
    .array(z.string())
    .min(1, 'acceptanceCriteria는 최소 1개 이상이어야 합니다.'),
  verificationCommand: z.string(),
  outOfScope: z.array(z.string()).optional(),
  dependsOn: z.array(z.string()).optional(),
  labels: z.array(z.string()).optional(),
});

export const TaskBatchSchema = z.object({
  version: z.literal(1),
  specId: z.string().regex(SPEC_ID_PATTERN, 'specId는 LLD-01 형식이어야 합니다.'),
  specPath: z.string().regex(SPEC_PATH_PATTERN, 'specPath는 docs/specs/NN-kebab-case.md 형식이어야 합니다.'),
  tasks: z.array(TaskSliceSchema),
});

export type TaskSliceInput = z.infer<typeof TaskSliceSchema>;
export type TaskBatchInput = z.infer<typeof TaskBatchSchema>;

export interface RenderedTaskIssue {
  taskKey: string;
  title: string;
  body: string;
  labels: string[];
}

export interface TaskLintResult {
  passed: boolean;
  errors: string[];
  warnings: string[];
  renderedIssues: RenderedTaskIssue[];
  batch?: TaskBatchInput;
}

function extractStatusesOutsideFences(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const statuses: string[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  for (const line of lines) {
    if (activeFenceChar === null) {
      const openMatch = line.match(/^\s{0,3}(`{3,})[^`]*$/) ?? line.match(/^\s{0,3}(~{3,})/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0] as '`' | '~';
        activeFenceLen = openMatch[1].length;
        continue;
      }
      const match = line.match(/^-\s+\*\*상태\*\*:\s+`([^`]+)`/);
      if (match?.[1] !== undefined) {
        statuses.push(match[1]);
      }
    } else {
      const closeRegex = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }
  return statuses;
}

function hasForbiddenMarkerToken(value: string): boolean {
  return FORBIDDEN_MARKER_PATTERN.test(value);
}

function validateSafeRepoRelativePath(
  rootDir: string,
  rawPath: string,
): { ok: true; normalized: string } | { ok: false; reason: string } {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: '빈 파일 경로는 허용되지 않습니다.' };
  }
  if (trimmed.includes('\\')) {
    return { ok: false, reason: `백슬래시(\\) 대신 POSIX 상대경로(/)를 사용해야 합니다: ${rawPath}` };
  }
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    return { ok: false, reason: `절대경로는 허용되지 않습니다: ${rawPath}` };
  }
  const segments = trimmed.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return { ok: false, reason: `유효하지 않은 경로 세그먼트(. / .. / 빈 세그먼트) 포함: ${rawPath}` };
  }
  if (segments[0] === '.git') {
    return { ok: false, reason: `.git 내부 경로는 허용되지 않습니다: ${rawPath}` };
  }

  const absPath = path.resolve(rootDir, trimmed);
  const canonicalRoot = resolveCanonicalPath(rootDir);
  if (fsSync.existsSync(absPath)) {
    const canonicalTarget = resolveCanonicalPath(absPath);
    if (
      canonicalTarget !== canonicalRoot &&
      !canonicalTarget.startsWith(`${canonicalRoot}${path.sep}`)
    ) {
      return { ok: false, reason: `심볼릭 링크가 저장소 루트 외부를 가리킵니다: ${rawPath}` };
    }
  }

  return { ok: true, normalized: normalizeRepoPath(trimmed) };
}

function detectDependencyCycles(tasks: TaskSliceInput[]): string[] {
  const errors: string[] = [];
  const adj = new Map<string, string[]>();
  const idSet = new Set(tasks.map((t) => t.id));

  for (const task of tasks) {
    const deps = task.dependsOn ?? [];
    const seenDeps = new Set<string>();
    const validDeps: string[] = [];
    for (const dep of deps) {
      if (dep === task.id) {
        errors.push(`[SELF_DEP] ${task.id}: 자기 자신(${dep})을 dependsOn에 포함할 수 없습니다.`);
        continue;
      }
      if (seenDeps.has(dep)) {
        errors.push(`[DUP_DEP] ${task.id}: dependsOn에 중복 ID(${dep})가 있습니다.`);
        continue;
      }
      seenDeps.add(dep);
      if (!idSet.has(dep)) {
        errors.push(`[MISSING_DEP] ${task.id}: 배치에 존재하지 않는 선행 태스크(${dep})를 참조합니다.`);
        continue;
      }
      validDeps.push(dep);
    }
    adj.set(task.id, validDeps);
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, 0 | 1 | 2>();
  const cycleReported = new Set<string>();

  function dfs(node: string, stack: string[]): void {
    state.set(node, 1);
    stack.push(node);
    for (const next of adj.get(node) ?? []) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(next);
        const cyclePath = [...stack.slice(cycleStart), next].join(' -> ');
        if (!cycleReported.has(cyclePath)) {
          cycleReported.add(cyclePath);
          errors.push(`[CYCLE_DEP] 순환 의존성이 감지되었습니다: ${cyclePath}`);
        }
      } else if (nextState === 0) {
        dfs(next, stack);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const task of tasks) {
    if ((state.get(task.id) ?? 0) === 0) {
      dfs(task.id, []);
    }
  }

  return errors;
}

export function renderTaskIssue(batch: TaskBatchInput, task: TaskSliceInput): RenderedTaskIssue {
  const taskKey = `${batch.specId}/${task.id}`;
  const title = `[${taskKey}] ${task.title.trim()}`;

  const dedupedLabels: string[] = [task.riskTier];
  const labelSeen = new Set<string>([task.riskTier.toLowerCase()]);
  for (const rawLabel of task.labels ?? []) {
    const clean = rawLabel.trim();
    if (clean.length > 0 && !labelSeen.has(clean.toLowerCase())) {
      labelSeen.add(clean.toLowerCase());
      dedupedLabels.push(clean);
    }
  }

  const lines: string[] = [
    `## Spec Reference`,
    `- **Spec**: \`${batch.specId}\` (\`${batch.specPath}\`)`,
    `- **Risk Tier**: \`${task.riskTier}\``,
    `- **Estimated Size**: ~${task.estimatedLines} lines`,
    '',
    '## Goal (Vertical Slice)',
    task.goal.trim(),
    '',
    '## Target Files',
    ...task.targetFiles.map((f) => `- \`${normalizeRepoPath(f.trim())}\``),
    '',
    '## Acceptance Criteria',
    ...task.acceptanceCriteria.map((c) => `- [ ] ${c.trim()}`),
    '',
    '## Verification Command',
    '```bash',
    task.verificationCommand.trim(),
    '```',
  ];

  const outOfScope = (task.outOfScope ?? []).map((item) => item.trim()).filter(Boolean);
  if (outOfScope.length > 0) {
    lines.push('', '## Out of Scope (Do Not Touch)', ...outOfScope.map((item) => `- ${item}`));
  }

  const dependsOn = task.dependsOn ?? [];
  if (dependsOn.length > 0) {
    lines.push('', '## Depends On', ...dependsOn.map((dep) => `- \`${batch.specId}/${dep}\``));
  }

  lines.push('', `<!-- task-key: ${taskKey} -->`);

  return {
    taskKey,
    title,
    body: lines.join('\n'),
    labels: dedupedLabels,
  };
}

export async function lintTaskBatch(rootDir: string, rawInput: unknown): Promise<TaskLintResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsed = TaskBatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`[SCHEMA] ${issue.path.join('.') || '<root>'}: ${issue.message}`);
    }
    return { passed: false, errors, warnings, renderedIssues: [] };
  }

  const batch = parsed.data;

  // 1. Batch count guardrail
  if (batch.tasks.length < 1 || batch.tasks.length > MAX_TASKS_PER_BATCH) {
    errors.push(
      `[BATCH_SIZE] 태스크 수는 1..${MAX_TASKS_PER_BATCH}개 범위여야 합니다 (현재: ${batch.tasks.length}개).`,
    );
  }

  // 2. specId <-> specPath number match & Approved LLD check (Fail-Closed)
  const specIdNum = batch.specId.match(SPEC_ID_PATTERN)?.[1];
  const specPathNum = batch.specPath.match(SPEC_PATH_PATTERN)?.[1];
  if (!specIdNum || !specPathNum || specIdNum !== specPathNum) {
    errors.push(
      `[SPEC_MISMATCH] specId(${batch.specId}) 번호와 specPath(${batch.specPath}) 번호가 일치하지 않습니다.`,
    );
  } else {
    const absSpecPath = path.join(rootDir, batch.specPath);
    try {
      const stat = await fs.lstat(absSpecPath);
      if (stat.isSymbolicLink()) {
        errors.push(`[SPEC_SYMLINK] ${batch.specPath}: 심볼릭 링크는 허용되지 않습니다.`);
      } else if (!stat.isFile()) {
        errors.push(`[SPEC_NOT_FILE] ${batch.specPath}: 일반 파일이어야 합니다.`);
      } else {
        const specContent = await fs.readFile(absSpecPath, 'utf8');
        const statuses = extractStatusesOutsideFences(specContent);
        if (statuses.length !== 1) {
          errors.push(
            `[SPEC_STATUS] ${batch.specPath}: 상태 헤더가 정확히 1회 선언되어야 합니다 (현재: ${statuses.length}회).`,
          );
        } else if (statuses[0] !== 'Approved') {
          errors.push(
            `[SPEC_NOT_APPROVED] ${batch.specPath}: Gate 1 Approved 상태의 LLD만 태스크로 분해할 수 있습니다 (현재: ${statuses[0]}).`,
          );
        }
      }
    } catch {
      errors.push(`[SPEC_MISSING] ${batch.specPath}: 대상 LLD 파일이 존재하지 않습니다.`);
    }
  }

  // 3. Load hooks.json if present for verificationCommand safety check
  const hooksLoaded = await loadHooksConfig(rootDir);

  // 4. Per-task validations
  const seenIds = new Set<string>();
  for (const task of batch.tasks) {
    if (seenIds.has(task.id)) {
      errors.push(`[DUP_TASK_ID] 중복 태스크 ID가 존재합니다: ${task.id}`);
    }
    seenIds.add(task.id);

    const trimmedTitle = task.title.trim();
    if (/[\r\n]/.test(task.title)) {
      errors.push(`[TITLE_NEWLINE] ${task.id}: title에 개행 문자를 포함할 수 없습니다.`);
    }
    if (trimmedTitle.length < 5 || trimmedTitle.length > 120) {
      errors.push(`[TITLE_LENGTH] ${task.id}: title은 공백 제거 후 5~120자여야 합니다.`);
    }
    if (hasForbiddenMarkerToken(task.title)) {
      errors.push(`[MARKER_POLLUTION] ${task.id}: title에 금지된 마커 토큰(<!-- / --> / task-key:)이 포함되었습니다.`);
    }

    const trimmedGoal = task.goal.trim();
    if (trimmedGoal.length < 10) {
      errors.push(`[GOAL_TOO_SHORT] ${task.id}: goal은 공백 제거 후 10자 이상이어야 합니다.`);
    }
    if (hasForbiddenMarkerToken(task.goal)) {
      errors.push(`[MARKER_POLLUTION] ${task.id}: goal에 금지된 마커 토큰이 포함되었습니다.`);
    }

    if (task.estimatedLines < 1 || task.estimatedLines > TASK_MAX_LINES) {
      errors.push(
        `[SIZE_LIMIT] ${task.id}: estimatedLines(${task.estimatedLines})는 1..${TASK_MAX_LINES} 범위여야 합니다.`,
      );
    } else if (task.estimatedLines > TASK_SOFT_WARN_LINES) {
      warnings.push(
        `[SIZE_WARN] ${task.id}: estimatedLines(${task.estimatedLines}줄)가 권장 기준(${TASK_SOFT_WARN_LINES}줄)을 초과했습니다. 더 작은 슬라이스로 분할을 검토하세요.`,
      );
    }

    if (task.targetFiles.length > TASK_SOFT_WARN_FILES) {
      warnings.push(
        `[FILE_SPREAD_WARN] ${task.id}: targetFiles(${task.targetFiles.length}개)가 권장 확산도(${TASK_SOFT_WARN_FILES}개 이하)를 초과했습니다. 파일 범위를 줄이거나 분할을 검토하세요.`,
      );
    }
    for (const filePath of task.targetFiles) {
      const checked = validateSafeRepoRelativePath(rootDir, filePath);
      if (!checked.ok) {
        errors.push(`[TARGET_FILE] ${task.id}: ${checked.reason}`);
      }
    }

    for (const criterion of task.acceptanceCriteria) {
      if (criterion.trim().length === 0) {
        errors.push(`[ACCEPTANCE_EMPTY] ${task.id}: 비어 있는 완료 조건 항목이 있습니다.`);
      }
      if (hasForbiddenMarkerToken(criterion)) {
        errors.push(`[MARKER_POLLUTION] ${task.id}: acceptanceCriteria에 금지된 마커 토큰이 포함되었습니다.`);
      }
    }

    for (const oos of task.outOfScope ?? []) {
      if (oos.trim().length === 0) {
        errors.push(`[OUT_OF_SCOPE_EMPTY] ${task.id}: 비어 있는 outOfScope 항목이 있습니다.`);
      }
      if (hasForbiddenMarkerToken(oos)) {
        errors.push(`[MARKER_POLLUTION] ${task.id}: outOfScope에 금지된 마커 토큰이 포함되었습니다.`);
      }
    }

    const trimmedCmd = task.verificationCommand.trim();
    if (trimmedCmd.length === 0) {
      errors.push(`[VERIFY_CMD_EMPTY] ${task.id}: verificationCommand가 비어 있습니다.`);
    } else if (/[\r\n]/.test(task.verificationCommand)) {
      errors.push(`[VERIFY_CMD_NEWLINE] ${task.id}: verificationCommand는 단일 행이어야 합니다.`);
    } else if (hasForbiddenMarkerToken(task.verificationCommand)) {
      errors.push(`[MARKER_POLLUTION] ${task.id}: verificationCommand에 금지된 마커 토큰이 포함되었습니다.`);
    } else if (hooksLoaded.ok) {
      const blocked = matchBlockedCommand(hooksLoaded.config, trimmedCmd);
      if (blocked) {
        errors.push(
          `[VERIFY_CMD_BLOCKED] ${task.id}: verificationCommand가 hooks.json 차단 규칙(${blocked.id})에 위배됩니다: ${blocked.reason}`,
        );
      }
    }

    const seenLabelLower = new Set<string>();
    for (const rawLabel of task.labels ?? []) {
      const clean = rawLabel.trim();
      if (clean.length === 0 || clean.length > 50) {
        errors.push(`[LABEL_INVALID] ${task.id}: 라벨은 공백 제거 후 1~50자여야 합니다 ("${rawLabel}").`);
        continue;
      }
      if (clean.startsWith('-')) {
        errors.push(`[LABEL_INVALID] ${task.id}: 라벨은 '-'로 시작할 수 없습니다 ("${clean}").`);
        continue;
      }
      if (seenLabelLower.has(clean.toLowerCase())) {
        errors.push(`[LABEL_DUP] ${task.id}: 중복 라벨이 지정되었습니다 ("${clean}").`);
      }
      seenLabelLower.add(clean.toLowerCase());
    }
  }

  // 5. Dependency graph checks
  errors.push(...detectDependencyCycles(batch.tasks));

  if (errors.length > 0) {
    return { passed: false, errors, warnings, renderedIssues: [] };
  }

  const renderedIssues = batch.tasks.map((task) => renderTaskIssue(batch, task));
  return {
    passed: true,
    errors: [],
    warnings,
    renderedIssues,
    batch,
  };
}

export async function readJsonInput(inputArg: string): Promise<unknown> {
  let rawText: string;
  if (inputArg === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    rawText = Buffer.concat(chunks).toString('utf8');
  } else {
    rawText = await fs.readFile(inputArg, 'utf8');
  }
  return JSON.parse(rawText);
}

function resolveCanonicalPath(targetPath: string): string {
  try {
    return fsSync.realpathSync(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let inputPath: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--input') {
      inputPath = args[i + 1];
      i += 1;
    } else {
      console.error(`[TASK_LINT] 알 수 없는 플래그 (Fail-Closed): ${args[i]}`);
      process.exitCode = 1;
      return;
    }
  }

  if (!inputPath || inputPath.trim().length === 0) {
    console.error('[TASK_LINT] 사용법: npm run tasks:lint -- --input <path.json|->');
    process.exitCode = 1;
    return;
  }

  let parsedJson: unknown;
  try {
    parsedJson = await readJsonInput(inputPath);
  } catch (err: unknown) {
    console.error(
      `[TASK_LINT] JSON 입력을 읽거나 파싱하지 못했습니다: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exitCode = 1;
    return;
  }

  const result = await lintTaskBatch(process.cwd(), parsedJson);

  console.log('=== Stage 02 Task Lint ===');
  if (result.warnings.length > 0) {
    console.log(`Warnings (${result.warnings.length}건):`);
    for (const w of result.warnings) {
      console.log(`  - ${w}`);
    }
  }

  if (!result.passed) {
    console.error(`\nFAIL (${result.errors.length}건):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `\nPASS: ${result.renderedIssues.length}개 수직 슬라이스 태스크가 Task Lint를 통과했습니다.`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolveCanonicalPath(process.argv[1]) === resolveCanonicalPath(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('[FATAL] task_lint 실행 중 예외 발생:', err);
    process.exitCode = 1;
  });
}
