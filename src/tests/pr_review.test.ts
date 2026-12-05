import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { loadHooksConfig } from '../scripts/hooks_config.js';
import {
  MAX_REVIEW_STATE_BYTES,
  PR_REVIEW_GATE_MARKER,
  type GeminiReviewer,
  type PrChangedFile,
  type PrCommentClient,
  type PrCommentRecord,
  classifyPrRiskTier,
  decodeReviewState,
  encodeReviewState,
  evaluateCircuitBreaker,
  evaluatePreLlmLoop,
  finalizePostLlmLoop,
  normalizeBlindReviewQuestions,
  parseTrustedGateComment,
} from '../scripts/pr_review_policy.js';
import {
  buildRedactedLlmDiff,
  collectChangedFiles,
  collectCircuitBreakerStatus,
  parseGitNumstatZ,
  parseReviewCliArgs,
  runPrReview,
  truncateUtf8Safe,
} from '../scripts/pr_review_runner.js';

const REPO_ROOT = process.cwd();

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

async function createTempGitRepo(options: { defaultBranch?: string } = {}): Promise<string> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-pr-review-'));
  const branch = options.defaultBranch ?? 'main';
  git(tmpDir, ['init', '-b', branch]);
  git(tmpDir, ['config', 'user.email', 'test@nautilus.local']);
  git(tmpDir, ['config', 'user.name', 'Nautilus Test']);

  // Copy real .agents/hooks.json so Fail-Closed hooks loader works identically
  const hooksSrc = path.join(REPO_ROOT, '.agents', 'hooks.json');
  await fs.mkdir(path.join(tmpDir, '.agents'), { recursive: true });
  await fs.copyFile(hooksSrc, path.join(tmpDir, '.agents', 'hooks.json'));
  await fs.writeFile(path.join(tmpDir, 'README.md'), '# Temp Repo\n', 'utf8');

  git(tmpDir, ['add', '.']);
  git(tmpDir, ['commit', '-m', 'chore: initial commit']);
  return tmpDir;
}

class InMemoryPrCommentClient implements PrCommentClient {
  public comments: PrCommentRecord[] = [];
  public createdCount = 0;
  public updatedIds: number[] = [];
  private nextId = 100;
  private readonly trustedLogins: string[];

  constructor(initial: PrCommentRecord[] = [], trustedLogins: string[] = ['github-actions[bot]']) {
    this.comments = [...initial];
    this.trustedLogins = trustedLogins;
  }

  getTrustedBotLogins(): string[] {
    return [...this.trustedLogins];
  }

  listPrComments(_repo: string, _prNumber: number): PrCommentRecord[] {
    return [...this.comments];
  }

  createPrComment(_repo: string, _prNumber: number, body: string): number {
    this.createdCount += 1;
    const id = this.nextId;
    this.nextId += 1;
    this.comments.push({ id, authorLogin: 'github-actions[bot]', body });
    return id;
  }

  updatePrComment(_repo: string, commentId: number, body: string): void {
    this.updatedIds.push(commentId);
    const idx = this.comments.findIndex((c) => c.id === commentId);
    if (idx >= 0) {
      this.comments[idx] = { ...this.comments[idx], body };
    }
  }
}

describe('Stage 05 — Risk Tier Classification (Fail-Safe + Tier 1 Whitelist)', () => {
  it('classifies protected configs, .coderabbit.yaml, .github/, .agents/rules/, and case-insensitive security paths as tier-3', async () => {
    const loaded = await loadHooksConfig(REPO_ROOT);
    assert.equal(loaded.ok, true, loaded.ok ? '' : loaded.error);
    if (!loaded.ok) return;

    const tier3Samples: PrChangedFile[][] = [
      [{ path: '.coderabbit.yaml', status: 'M', additions: 2, deletions: 1 }],
      [{ path: 'src/scripts/pr_review_policy.ts', status: 'M', additions: 5, deletions: 2 }],
      [{ path: '.github/workflows/pr-review.yml', status: 'A', additions: 30, deletions: 0 }],
      [{ path: '.agents/rules/design_gate_rules.md', status: 'M', additions: 1, deletions: 1 }],
      [{ path: '.ENV', status: 'A', additions: 1, deletions: 0 }],
      [{ path: 'src/AuthMiddleware.ts', status: 'A', additions: 10, deletions: 0 }],
      [
        {
          path: 'docs/renamed.md',
          oldPath: 'src/SecretHelper.ts',
          status: 'R100',
          additions: 0,
          deletions: 0,
        },
      ],
    ];

    for (const sample of tier3Samples) {
      const res = classifyPrRiskTier(sample, loaded.config);
      assert.equal(res.tier, 'tier-3', `Expected tier-3 for ${JSON.stringify(sample)}`);
    }
  });

  it('classifies src logic, >150 lines, empty diff, binary files, test delete/move, and unwhitelisted root files as tier-2', async () => {
    const loaded = await loadHooksConfig(REPO_ROOT);
    assert.equal(loaded.ok, true);
    if (!loaded.ok) return;

    const tier2Samples: PrChangedFile[][] = [
      [], // empty diff Fail-Closed
      [{ path: 'src/domain/helper.ts', status: 'M', additions: 5, deletions: 2 }],
      [{ path: 'docs/long-guide.md', status: 'M', additions: 151, deletions: 0 }],
      [{ path: 'docs/diagram.png', status: 'A', additions: 0, deletions: 0, isBinary: true }],
      [{ path: 'src/tests/sample.test.ts', status: 'D', additions: 0, deletions: 20 }],
      [
        {
          path: 'docs/moved.txt',
          oldPath: 'src/tests/sample.test.ts',
          status: 'R100',
          additions: 0,
          deletions: 0,
        },
      ],
      [{ path: 'package-lock.json', status: 'M', additions: 5, deletions: 5 }],
      [{ path: '.gitignore', status: 'M', additions: 1, deletions: 0 }],
    ];

    for (const sample of tier2Samples) {
      const res = classifyPrRiskTier(sample, loaded.config);
      assert.equal(res.tier, 'tier-2', `Expected tier-2 for ${JSON.stringify(sample)}`);
    }
  });

  it('classifies whitelisted docs, skills, and added/modified unit tests <= 150 lines as tier-1', async () => {
    const loaded = await loadHooksConfig(REPO_ROOT);
    assert.equal(loaded.ok, true);
    if (!loaded.ok) return;

    const res = classifyPrRiskTier(
      [
        { path: 'docs/specs/example.md', status: 'M', additions: 40, deletions: 10 },
        { path: 'README.md', status: 'M', additions: 5, deletions: 2 },
        { path: '.agents/skills/pr-review-gate/SKILL.md', status: 'A', additions: 40, deletions: 0 },
        { path: 'src/tests/pr_review.test.ts', status: 'A', additions: 50, deletions: 0 },
      ],
      loaded.config,
    );

    assert.equal(res.tier, 'tier-1');
  });

  it('parses git diff --numstat -z including binary (-) and rename formats', () => {
    const raw =
      '12\t3\tdocs/guide.md\x00-\t-\tassets/logo.png\x004\t1\t\x00src/tests/old.test.ts\x00docs/moved.md\x00';
    const parsed = parseGitNumstatZ(raw);
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0], {
      path: 'docs/guide.md',
      additions: 12,
      deletions: 3,
      isBinary: false,
    });
    assert.deepEqual(parsed[1], {
      path: 'assets/logo.png',
      additions: 0,
      deletions: 0,
      isBinary: true,
    });
    assert.deepEqual(parsed[2], {
      path: 'docs/moved.md',
      oldPath: 'src/tests/old.test.ts',
      additions: 4,
      deletions: 1,
      isBinary: false,
    });
  });
});

describe('Stage 05 — 3-Round Convergence Cap & Repeated Error Halt', () => {
  it('allows rounds 1..3, keeps same-commit rerun idempotent, halts at round 4, and ignores empty [] fingerprints', () => {
    // Round 1
    const pre1 = evaluatePreLlmLoop({ found: false }, 'sha1');
    assert.equal(pre1.status, 'CONTINUE');
    assert.equal(pre1.currentRound, 1);
    const post1 = finalizePostLlmLoop(pre1, 'sha1', []);
    assert.equal(post1.loop.status, 'CONTINUE');
    assert.equal(post1.nextState?.rounds.length, 1);

    // Same-commit rerun on sha1 must NOT increment round count
    const comment1Body = `${PR_REVIEW_GATE_MARKER}\n${encodeReviewState(post1.nextState!)}`;
    const parsed1 = parseTrustedGateComment(
      [{ id: 1, authorLogin: 'github-actions[bot]', body: comment1Body }],
      ['github-actions[bot]'],
    );
    const pre1Rerun = evaluatePreLlmLoop(parsed1, 'sha1');
    assert.equal(pre1Rerun.isSameCommitRerun, true);
    assert.equal(pre1Rerun.currentRound, 1);
    const post1Rerun = finalizePostLlmLoop(pre1Rerun, 'sha1', []);
    assert.equal(post1Rerun.nextState?.rounds.length, 1);

    // Round 2 (new commit, still empty [] fingerprints -> no false positive)
    const pre2 = evaluatePreLlmLoop(
      {
        found: true,
        commentId: 1,
        decoded: { ok: true, state: post1Rerun.nextState! },
      },
      'sha2',
    );
    assert.equal(pre2.currentRound, 2);
    assert.equal(pre2.status, 'CONTINUE');
    const post2 = finalizePostLlmLoop(pre2, 'sha2', ['null-check-missing']);
    assert.equal(post2.loop.status, 'CONTINUE');

    // Round 3
    const pre3 = evaluatePreLlmLoop(
      { found: true, commentId: 1, decoded: { ok: true, state: post2.nextState! } },
      'sha3',
    );
    assert.equal(pre3.currentRound, 3);
    assert.equal(pre3.status, 'CONTINUE');
    const post3 = finalizePostLlmLoop(pre3, 'sha3', ['different-error']);
    assert.equal(post3.loop.status, 'CONTINUE');

    // Round 4 -> HALT_MAX_ROUNDS (shouldRunLlm: false)
    const pre4 = evaluatePreLlmLoop(
      { found: true, commentId: 1, decoded: { ok: true, state: post3.nextState! } },
      'sha4',
    );
    assert.equal(pre4.currentRound, 4);
    assert.equal(pre4.status, 'HALT_MAX_ROUNDS');
    assert.equal(pre4.shouldRunLlm, false);
  });

  it('halts immediately (post-LLM and subsequent pre-LLM) when the same fingerprint repeats twice', () => {
    const stateAfterR1 = {
      version: 1 as const,
      rounds: [{ round: 1, commitSha: 'sha1', errorFingerprints: ['sql-injection-risk'] }],
    };

    const pre2 = evaluatePreLlmLoop(
      { found: true, commentId: 10, decoded: { ok: true, state: stateAfterR1 } },
      'sha2',
    );
    assert.equal(pre2.status, 'CONTINUE');
    assert.equal(pre2.shouldRunLlm, true);

    // Post-LLM detects same fingerprint (different case/whitespace)
    const post2 = finalizePostLlmLoop(pre2, 'sha2', ['  SQL-INJECTION-RISK  ']);
    assert.equal(post2.loop.status, 'HALT_REPEATED_ERROR');
    assert.deepEqual(post2.loop.repeatedFingerprints, ['sql-injection-risk']);

    // Next push (Round 3) must be blocked BEFORE calling LLM
    const pre3 = evaluatePreLlmLoop(
      { found: true, commentId: 10, decoded: { ok: true, state: post2.nextState! } },
      'sha3',
    );
    assert.equal(pre3.status, 'HALT_REPEATED_ERROR');
    assert.equal(pre3.shouldRunLlm, false);
  });
});

describe('Stage 05 — Circuit Breaker (origin/main Revert & CIRCUIT_RESET_SHA)', () => {
  it('opens circuit on Revert commit in main, closes on valid ancestor CIRCUIT_RESET_SHA, and fails closed on invalid reset SHA or missing main', async () => {
    const tmpDir = await createTempGitRepo();
    try {
      // Normal main -> CLOSED
      const initialStatus = collectCircuitBreakerStatus(tmpDir);
      assert.equal(initialStatus.state, 'CLOSED');
      assert.equal(initialStatus.checkedRef, 'main');

      // Add a Revert commit -> OPEN
      await fs.writeFile(path.join(tmpDir, 'README.md'), '# Reverted\n', 'utf8');
      git(tmpDir, ['add', 'README.md']);
      git(tmpDir, ['commit', '-m', 'Revert "feat: broken change"']);

      const opened = collectCircuitBreakerStatus(tmpDir);
      assert.equal(opened.state, 'OPEN');
      assert.ok(opened.triggerCommit?.subject.startsWith('Revert "'));

      // Add a recovery commit after Revert and set CIRCUIT_RESET_SHA to it -> CLOSED
      await fs.writeFile(path.join(tmpDir, 'README.md'), '# Fixed\n', 'utf8');
      git(tmpDir, ['add', 'README.md']);
      git(tmpDir, ['commit', '-m', 'fix: root cause resolved']);
      const fixSha = git(tmpDir, ['rev-parse', 'HEAD']);

      const recovered = collectCircuitBreakerStatus(tmpDir, fixSha);
      assert.equal(recovered.state, 'CLOSED');

      // Invalid format CIRCUIT_RESET_SHA -> Fail-Closed OPEN
      const badFormat = collectCircuitBreakerStatus(tmpDir, 'not-a-sha!!');
      assert.equal(badFormat.state, 'OPEN');
      assert.equal(badFormat.invalidResetSha, 'not-a-sha!!');

      // Non-ancestor SHA (from an unmerged branch) -> Fail-Closed OPEN
      git(tmpDir, ['checkout', '-b', 'side-branch']);
      await fs.writeFile(path.join(tmpDir, 'side.txt'), 'side\n', 'utf8');
      git(tmpDir, ['add', 'side.txt']);
      git(tmpDir, ['commit', '-m', 'chore: side commit']);
      const sideSha = git(tmpDir, ['rev-parse', 'HEAD']);
      git(tmpDir, ['checkout', 'main']);

      const nonAncestor = collectCircuitBreakerStatus(tmpDir, sideSha);
      assert.equal(nonAncestor.state, 'OPEN');
      assert.equal(nonAncestor.invalidResetSha, sideSha);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }

    // Repo without origin/main or main -> Fail-Closed OPEN
    const noMainDir = await createTempGitRepo({ defaultBranch: 'trunk' });
    try {
      const missingMain = collectCircuitBreakerStatus(noMainDir);
      assert.equal(missingMain.state, 'OPEN');
    } finally {
      await fs.rm(noMainDir, { recursive: true, force: true });
    }

    // Pure helper fetchFailed -> OPEN
    assert.equal(evaluateCircuitBreaker([], 'origin/main', { fetchFailed: true }).state, 'OPEN');
  });
});

describe('Stage 05 — Comment Spoofing, State Marker Corruption & Runner Integration', () => {
  it('rejects corrupt Base64URL, >16KB payloads, and duplicate review-state markers', () => {
    const badChars = decodeReviewState(`${PR_REVIEW_GATE_MARKER}\n<!-- review-state: invalid+chars= -->`);
    assert.equal(badChars.ok, false);

    const oversizedPayload = 'A'.repeat(MAX_REVIEW_STATE_BYTES + 10);
    const oversized = decodeReviewState(
      `${PR_REVIEW_GATE_MARKER}\n<!-- review-state: ${oversizedPayload} -->`,
    );
    assert.equal(oversized.ok, false);

    const validMarker = encodeReviewState({ version: 1, rounds: [] });
    const duplicated = decodeReviewState(`${PR_REVIEW_GATE_MARKER}\n${validMarker}\n${validMarker}`);
    assert.equal(duplicated.ok, false);
  });

  it('ignores spoofed user comments, halts without resetting on corrupt bot marker, and skips Gemini', async () => {
    const tmpDir = await createTempGitRepo();
    try {
      const baseSha = git(tmpDir, ['rev-parse', 'HEAD']);
      git(tmpDir, ['checkout', '-b', 'feat/spoof-test']);
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(path.join(tmpDir, 'src', 'app.ts'), 'export const v = 1;\n', 'utf8');
      git(tmpDir, ['add', '.']);
      git(tmpDir, ['commit', '-m', 'feat: add app']);

      // 1. Spoofed comment from untrusted user -> must be ignored, new bot comment created at round 1
      const spoofState = encodeReviewState({
        version: 1,
        rounds: [
          { round: 1, commitSha: 'a1', errorFingerprints: [] },
          { round: 2, commitSha: 'a2', errorFingerprints: [] },
          { round: 3, commitSha: 'a3', errorFingerprints: [] },
        ],
      });
      const commentClient = new InMemoryPrCommentClient([
        {
          id: 50,
          authorLogin: 'untrusted-user',
          body: `${PR_REVIEW_GATE_MARKER}\n${spoofState}`,
        },
      ]);

      const run1 = await runPrReview(
        tmpDir,
        {
          baseRef: baseSha,
          prNumber: 7,
          repo: 'jian0211/nautilus',
          postComment: true,
          withGemini: false,
          failOnHalt: false,
        },
        { commentClient },
      );

      assert.equal(run1.ok, true, run1.error ?? '');
      assert.equal(run1.evaluation?.loop.currentRound, 1);
      assert.equal(run1.evaluation?.loop.status, 'CONTINUE');
      assert.equal(commentClient.createdCount, 1);
      assert.equal(commentClient.updatedIds.length, 0);

      // 2. Corrupt bot comment -> HALT_CORRUPT_STATE, Gemini NOT called, and NO valid review-state marker emitted
      let geminiCalls = 0;
      const mockGemini: GeminiReviewer = {
        async review() {
          geminiCalls += 1;
          return {
            summary: 'should not run',
            blindReviewQuestions: [],
            findings: [],
            errorFingerprints: [],
          };
        },
      };

      const corruptClient = new InMemoryPrCommentClient([
        {
          id: 77,
          authorLogin: 'github-actions[bot]',
          body: `${PR_REVIEW_GATE_MARKER}\n<!-- review-state: !!!corrupt!!! -->`,
        },
      ]);

      const runCorrupt = await runPrReview(
        tmpDir,
        {
          baseRef: baseSha,
          prNumber: 7,
          repo: 'jian0211/nautilus',
          postComment: true,
          withGemini: true,
          failOnHalt: true,
        },
        { commentClient: corruptClient, geminiReviewer: mockGemini },
      );

      assert.equal(geminiCalls, 0);
      assert.equal(runCorrupt.evaluation?.loop.status, 'HALT_CORRUPT_STATE');
      assert.equal(runCorrupt.exitCode, 1); // --fail-on-halt triggers exit 1
      assert.equal(corruptClient.updatedIds[0], 77);
      // Verify Fail-Closed persistence: updated comment MUST NOT contain a fresh valid review-state marker
      assert.equal(corruptClient.comments[0]?.body.includes('<!-- review-state:'), false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles incremental diff, force-push fallback, lockfile exclusion, 40KB UTF-8 truncation, secret redaction, 3-question normalization, Gemini error fallback, and tier-1 blocker', async () => {
    const tmpDir = await createTempGitRepo();
    try {
      const baseSha = git(tmpDir, ['rev-parse', 'HEAD']);
      git(tmpDir, ['checkout', '-b', 'feat/diff-test']);
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'src', 'service.ts'),
        'export const key = "AIzaSyFakeSecretKeyValue1234567890abcd";\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'package-lock.json'),
        '{"name":"lock","lockfileVersion":3,"secret":"should-not-enter-llm-diff"}\n',
        'utf8',
      );
      git(tmpDir, ['add', '.']);
      git(tmpDir, ['commit', '-m', 'feat: round 1 commit']);
      const r1Sha = git(tmpDir, ['rev-parse', 'HEAD']);

      // Verify lockfile excluded and secret redacted in LLM diff
      const files = collectChangedFiles(tmpDir, baseSha);
      const { redactedDiff } = buildRedactedLlmDiff(tmpDir, `${baseSha}...HEAD`, files);
      assert.equal(redactedDiff.includes('AIzaSyFakeSecretKeyValue'), false);
      assert.equal(redactedDiff.includes('[REDACTED]'), true);
      assert.equal(redactedDiff.includes('should-not-enter-llm-diff'), false);

      // Verify UTF-8 safe truncation with Korean multi-byte characters (no U+FFFD replacement char)
      const hangulLarge = '가나다라마바사아자차카타파하'.repeat(4000);
      const trunc = truncateUtf8Safe(hangulLarge, 40_000);
      assert.equal(trunc.truncated, true);
      assert.ok(Buffer.byteLength(trunc.text, 'utf8') <= 40_000);
      assert.equal(trunc.text.endsWith('[DIFF TRUNCATED]'), true);
      assert.equal(trunc.text.includes('\uFFFD'), false);

      // Round 2 commit -> incremental diff should be used when r1Sha is an ancestor
      await fs.writeFile(path.join(tmpDir, 'src', 'service.ts'), 'export const safe = 2;\n', 'utf8');
      git(tmpDir, ['add', 'src/service.ts']);
      git(tmpDir, ['commit', '-m', 'fix: round 2 incremental']);

      const r1CommentBody = `${PR_REVIEW_GATE_MARKER}\n${encodeReviewState({
        version: 1,
        rounds: [{ round: 1, commitSha: r1Sha, errorFingerprints: [] }],
      })}`;
      const commentClient = new InMemoryPrCommentClient([
        { id: 200, authorLogin: 'github-actions[bot]', body: r1CommentBody },
      ]);

      let receivedIncremental = false;
      const twoQuestionGemini: GeminiReviewer = {
        async review(input) {
          receivedIncremental = input.isIncrementalDiff;
          return {
            summary: '핵심 로직 변경 요약',
            blindReviewQuestions: ['질문 1?', '질문 2?'], // only 2 -> must pad to 3
            findings: [],
            errorFingerprints: [],
          };
        },
      };

      const r2Run = await runPrReview(
        tmpDir,
        {
          baseRef: baseSha,
          prNumber: 12,
          repo: 'jian0211/nautilus',
          postComment: true,
          withGemini: true,
          failOnHalt: false,
        },
        { commentClient, geminiReviewer: twoQuestionGemini },
      );

      assert.equal(r2Run.ok, true, r2Run.error ?? '');
      assert.equal(receivedIncremental, true);
      assert.equal(r2Run.blindReviewQuestions.length, 3);
      // Gate 2 Blind Review section must appear BEFORE Paid Gemini summary
      const gate2Pos = r2Run.markdown.indexOf('### Gate 2: Blind Review 질문');
      const geminiPos = r2Run.markdown.indexOf('### Paid Gemini 도메인 리뷰');
      assert.ok(gate2Pos > 0 && geminiPos > gate2Pos);

      // Verify 4 questions get truncated to exactly 3
      assert.equal(
        normalizeBlindReviewQuestions('tier-2', ['Q1', 'Q2', 'Q3', 'Q4']).length,
        3,
      );

      // Force-push missing prevRoundSha -> fallback to full PR diff (isIncrementalDiff: false) + Gemini error fallback
      const missingShaComment = `${PR_REVIEW_GATE_MARKER}\n${encodeReviewState({
        version: 1,
        rounds: [
          {
            round: 1,
            commitSha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
            errorFingerprints: [],
          },
        ],
      })}`;
      const forcePushClient = new InMemoryPrCommentClient([
        { id: 201, authorLogin: 'github-actions[bot]', body: missingShaComment },
      ]);

      let forcePushSawIncremental = true;
      const failingGemini: GeminiReviewer = {
        async review(input) {
          forcePushSawIncremental = input.isIncrementalDiff;
          throw new Error('HTTP 503 with key AIzaSySecretLeakTest1234567890abcd');
        },
      };

      const fallbackRun = await runPrReview(
        tmpDir,
        {
          baseRef: baseSha,
          prNumber: 13,
          repo: 'jian0211/nautilus',
          postComment: true,
          withGemini: true,
          failOnHalt: false,
        },
        { commentClient: forcePushClient, geminiReviewer: failingGemini },
      );

      assert.equal(forcePushSawIncremental, false);
      assert.equal(fallbackRun.exitCode, 0);
      assert.equal(fallbackRun.geminiSucceeded, false);
      assert.equal(fallbackRun.blindReviewQuestions.length, 3);
      assert.equal(fallbackRun.markdown.includes('[GEMINI REVIEW UNAVAILABLE]'), true);
      assert.equal(fallbackRun.markdown.includes('AIzaSySecretLeakTest'), false);

      // Tier-1 PR with Gemini blocker -> autoMergeEligible must be false
      git(tmpDir, ['checkout', 'main']);
      git(tmpDir, ['checkout', '-b', 'docs/tier1-blocker']);
      await fs.writeFile(path.join(tmpDir, 'README.md'), '# Updated Doc\n', 'utf8');
      git(tmpDir, ['add', 'README.md']);
      git(tmpDir, ['commit', '-m', 'docs: minor update']);

      const blockerGemini: GeminiReviewer = {
        async review() {
          return {
            summary: '문서 내 심각한 명령 오류 발견',
            blindReviewQuestions: [],
            findings: [
              {
                severity: 'blocker',
                file: 'README.md',
                issue: '위험한 명령 예시 포함',
                suggestion: '안전한 예시로 교체',
                errorFingerprint: 'unsafe-doc-command',
              },
            ],
            errorFingerprints: [],
          };
        },
      };

      const tier1Run = await runPrReview(
        tmpDir,
        {
          baseRef: baseSha,
          postComment: false,
          withGemini: true,
          failOnHalt: false,
        },
        { geminiReviewer: blockerGemini },
      );

      assert.equal(tier1Run.evaluation?.tier, 'tier-1');
      assert.equal(tier1Run.evaluation?.autoMergeEligible, false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Stage 05 — .coderabbit.yaml Static Contract & CLI Fail-Closed', () => {
  it('validates .coderabbit.yaml v2 schema comment, ko-KR language, and negated path_filters', async () => {
    const content = await fs.readFile(path.join(REPO_ROOT, '.coderabbit.yaml'), 'utf8');
    assert.equal(
      content.includes('https://coderabbit.ai/integrations/schema.v2.json'),
      true,
    );
    assert.equal(/^\s*language:\s*ko-KR\s*$/m.test(content), true);
    assert.equal(content.includes('"!dist/**"'), true);
    assert.equal(content.includes('"!package-lock.json"'), true);
    assert.equal(content.includes('"!outputs/**"'), true);
    assert.equal(content.includes('"!.adk/**"'), true);
  });

  it('rejects invalid CLI flags, missing --pr with --post-comment, and in-repo --out path (Fail-Closed)', async () => {
    assert.equal(parseReviewCliArgs([]).ok, false);
    assert.equal(parseReviewCliArgs(['--base', 'HEAD~1', '--unknown-flag']).ok, false);
    assert.equal(parseReviewCliArgs(['--base', 'HEAD~1', '--post-comment']).ok, false);

    const valid = parseReviewCliArgs([
      '--base',
      'HEAD~1',
      '--pr',
      '5',
      '--post-comment',
      '--with-gemini',
      '--fail-on-halt',
    ]);
    assert.equal(valid.ok, true);

    // --out inside repo must fail closed before executing anything
    const inRepoOut = await runPrReview(REPO_ROOT, {
      baseRef: 'HEAD~1',
      postComment: false,
      withGemini: false,
      failOnHalt: false,
      outPath: path.join(REPO_ROOT, 'review-report.md'),
    });
    assert.equal(inRepoOut.ok, false);
    assert.equal(inRepoOut.exitCode, 1);
  });
});
