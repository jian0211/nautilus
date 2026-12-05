import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  extractLocalMarkdownLinks,
  extractNpmRunScripts,
  parseDocGardenCliArgs,
  runDocGardening,
} from '../scripts/doc_gardening.js';
import {
  type LearningEnricher,
  type WeeklyDigestIssueClient,
  type WeeklyIssueRecord,
  checkSte100Compliance,
  formatIsoUtcWeek,
  parseLearningCliArgs,
  runOneMinuteCard,
  runPostWeeklyDigest,
  runWeeklyQuiz,
} from '../scripts/learning_digest.js';
import {
  matchSkillFromFrontmatter,
  parseMetaEvalCliArgs,
  parseSkillFrontmatter,
  runMetaEval,
  tokenizeForTrigger,
} from '../scripts/meta_eval.js';
import { validateSafeOutPath } from '../scripts/proof_of_work.js';

const REPO_ROOT = process.cwd();

function git(cwd: string, args: string[], envExtra: Record<string, string> = {}): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...envExtra },
  }).trim();
}

async function createTempStage06Repo(): Promise<string> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-stage06-'));
  git(tmpDir, ['init', '-b', 'main']);
  git(tmpDir, ['config', 'user.email', 'test@nautilus.local']);
  git(tmpDir, ['config', 'user.name', 'Nautilus Test']);

  await fs.mkdir(path.join(tmpDir, '.agents', 'rules'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.agents', 'skills', 'demo-skill'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'docs', 'specs'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'docs', 'adr'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'cards'), { recursive: true });

  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify(
      {
        name: 'temp-stage06',
        version: '0.1.0',
        scripts: {
          test: 'echo ok',
          lint: 'echo ok',
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  await fs.writeFile(
    path.join(tmpDir, '.agents', 'hooks.json'),
    JSON.stringify(
      {
        version: 1,
        blockedCommandPatterns: [],
        blockedFilePatterns: [
          {
            id: 'cards_block',
            pattern: '^cards/.+$',
            allowExact: ['cards/.gitkeep'],
            reason: 'cards blocked',
          },
        ],
        protectedConfigPaths: ['.agents/hooks.json', 'package.json'],
      },
      null,
      2,
    ),
    'utf8',
  );

  await fs.writeFile(
    path.join(tmpDir, 'AGENTS.md'),
    '# Temp Guide\n\n```bash\nnpm run test\n```\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, 'README.md'),
    '# Temp Repo\n\nSee [Guide](./AGENTS.md) and [Cards](./cards).\nRun `npm run --silent lint`.\n',
    'utf8',
  );
  await fs.writeFile(path.join(tmpDir, 'cards', '.gitkeep'), '', 'utf8');
  await fs.writeFile(
    path.join(tmpDir, '.agents', 'rules', 'sample_rule.md'),
    '# Sample Rule\nKeep rules concise.\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.agents', 'skills', 'demo-skill', 'SKILL.md'),
    [
      '---',
      'name: demo-skill',
      'description: 데모 검증 절차와 샘플 테스트 실행을 담당하는 검증 스킬이다.',
      '---',
      '# Demo Skill',
      '',
      '이 스킬은 임시 저장소에서 메타 평가 정적 검사를 검증하기 위한 충분한 길이의 본문과 명령을 포함한다.',
      '',
      '```bash',
      'npm run test',
      '```',
    ].join('\n'),
    'utf8',
  );

  git(tmpDir, ['add', '.']);
  git(tmpDir, ['commit', '-m', 'chore: init temp repo']);
  return tmpDir;
}

class InMemoryWeeklyIssueClient implements WeeklyDigestIssueClient {
  public issues: WeeklyIssueRecord[] = [];
  public createdCount = 0;
  public updatedNumbers: number[] = [];
  private nextNum = 10;
  private readonly trusted: string[];

  constructor(initial: WeeklyIssueRecord[] = [], trusted: string[] = ['github-actions[bot]']) {
    this.issues = [...initial];
    this.trusted = trusted;
  }

  getTrustedAuthors(): string[] {
    return [...this.trusted];
  }

  listOpenIssues(_repo: string): WeeklyIssueRecord[] {
    return this.issues.filter((i) => !i.isPullRequest);
  }

  createIssue(_repo: string, title: string, body: string): number {
    this.createdCount += 1;
    const num = this.nextNum;
    this.nextNum += 1;
    this.issues.push({
      number: num,
      title,
      authorLogin: 'github-actions[bot]',
      body,
      isPullRequest: false,
    });
    return num;
  }

  updateIssue(_repo: string, issueNumber: number, title: string, body: string): void {
    this.updatedNumbers.push(issueNumber);
    const idx = this.issues.findIndex((i) => i.number === issueNumber);
    if (idx >= 0) {
      this.issues[idx] = { ...this.issues[idx], title, body };
    }
  }
}

describe('Stage 06 — 1-Minute Understanding Card & ASD-STE100', () => {
  it('checks ASD-STE100 compliance protecting dotted filenames and rejecting hedging or >20 words', () => {
    const clean = checkSte100Compliance([
      'learning_digest.ts 파일의 0.80 기준을 검증한다.',
      'npm test로 회귀를 확인한다.',
    ]);
    assert.equal(clean.passed, true);
    assert.equal(clean.totalSentences, 2);
    assert.equal(clean.ratio, 1);

    const noisy = checkSte100Compliance([
      '이 변경은 아마도 문제를 해결한다.',
      '하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열 열하나 열둘 열셋 열넷 열다섯 열여섯 열일곱 열여덟 열아홉 스물 스물하나.',
    ]);
    assert.equal(noisy.passed, false);
    assert.equal(noisy.ratio, 0);
    assert.equal(noisy.violations.length, 2);
  });

  it('generates 1-min cards, excludes blocked/lock files from LLM diff, handles empty diff, STE-100 fallback, and API error redaction', async () => {
    const tmpDir = await createTempStage06Repo();
    try {
      const baseSha = git(tmpDir, ['rev-parse', 'HEAD']);

      // Empty diff -> valid 0-change card
      const emptyRes = await runOneMinuteCard(tmpDir, { baseRef: baseSha });
      assert.equal(emptyRes.ok, true, emptyRes.error ?? '');
      assert.equal(emptyRes.data?.keyFiles.length, 0);
      assert.equal(emptyRes.data?.ste100.passed, true);

      // Add normal file + blocked cards file + lockfile
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.writeFile(path.join(tmpDir, 'src', 'feature.ts'), 'export const ok = true;\n', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'cards', 'private-diary.md'), 'SUPER_PRIVATE_CARD\n', 'utf8');
      await fs.writeFile(path.join(tmpDir, 'package-lock.json'), '{"secret":"LOCKFILE_BODY"}\n', 'utf8');
      git(tmpDir, ['add', '.']);
      git(tmpDir, ['commit', '-m', 'feat: add feature']);

      let seenDiff = '';
      const validEnricher: LearningEnricher = {
        async enrichCard(input) {
          seenDiff = input.redactedDiff;
          return {
            headline: 'feature.ts에 새 상수를 추가한다.',
            whyChanged: '단위 기능 검증을 단순화한다.',
            verificationSummary: 'npm test로 통과를 확인한다.',
            rollbackHint: 'git revert로 즉시 되돌린다.',
          };
        },
        async enrichQuiz() {
          return [];
        },
      };

      const enrichedRes = await runOneMinuteCard(
        tmpDir,
        { baseRef: baseSha, withGemini: true },
        { enricher: validEnricher },
      );
      assert.equal(enrichedRes.ok, true, enrichedRes.error ?? '');
      assert.equal(enrichedRes.data?.usedGemini, true);
      assert.equal(seenDiff.includes('SUPER_PRIVATE_CARD'), false);
      assert.equal(seenDiff.includes('LOCKFILE_BODY'), false);
      assert.equal(seenDiff.includes('export const ok = true'), true);

      // STE-100 < 80% from Gemini -> falls back to deterministic 0-cost card
      const verboseEnricher: LearningEnricher = {
        async enrichCard() {
          return {
            headline: '아마도 일반적으로 이 변경은 어느 정도 괜찮을지도 모른다.',
            whyChanged: '아마도 보통은 이렇게 작업한다.',
            verificationSummary: '일반적으로 테스트한다.',
            rollbackHint: '대체로 되돌린다.',
          };
        },
        async enrichQuiz() {
          return [];
        },
      };
      const steFallback = await runOneMinuteCard(
        tmpDir,
        { baseRef: baseSha, withGemini: true },
        { enricher: verboseEnricher },
      );
      assert.equal(steFallback.ok, true);
      assert.equal(steFallback.data?.usedGemini, false);
      assert.ok(steFallback.data?.fallbackNotice?.includes('ASD-STE100'));

      // Gemini API error -> falls back safely and redacts key
      const failingEnricher: LearningEnricher = {
        async enrichCard() {
          throw new Error('503 key=AIzaSyFakeSecretLeak1234567890abcdef');
        },
        async enrichQuiz() {
          return [];
        },
      };
      const errFallback = await runOneMinuteCard(
        tmpDir,
        { baseRef: baseSha, withGemini: true },
        { enricher: failingEnricher },
      );
      assert.equal(errFallback.ok, true);
      assert.equal(errFallback.data?.usedGemini, false);
      assert.equal(errFallback.markdown.includes('AIzaSyFakeSecretLeak'), false);
      assert.equal(errFallback.markdown.includes('[REDACTED]'), true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Stage 06 — Weekly 30-Min Quiz & Post-Digest Idempotency', () => {
  it('generates weekly quiz from commits, handles zero-commit fallback, and falls back on Gemini error', async () => {
    const tmpDir = await createTempStage06Repo();
    try {
      const quizRes = await runWeeklyQuiz(tmpDir, { days: 7 });
      assert.equal(quizRes.ok, true, quizRes.error ?? '');
      assert.equal(quizRes.data?.questions.length, 3);
      assert.ok(quizRes.markdown.includes('<details>'));

      // Invalid days Fail-Closed
      const badDays = await runWeeklyQuiz(tmpDir, { days: 0 });
      assert.equal(badDays.ok, false);
      assert.equal(badDays.exitCode, 1);

      // Mock Gemini failure fallback
      const failing: LearningEnricher = {
        async enrichCard() {
          throw new Error('unused');
        },
        async enrichQuiz() {
          throw new Error('timeout AIzaSySecretQuiz1234567890abcdef');
        },
      };
      const fallback = await runWeeklyQuiz(
        tmpDir,
        { days: 7, withGemini: true },
        { enricher: failing },
      );
      assert.equal(fallback.ok, true);
      assert.equal(fallback.data?.usedGemini, false);
      assert.equal(fallback.markdown.includes('AIzaSySecretQuiz'), false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('computes ISO 8601 UTC week-year boundaries accurately and enforces post-digest idempotency, PR filtering, and marker sanitization', async () => {
    // 2024-12-30 is Monday of ISO week 2025-W01!
    assert.equal(formatIsoUtcWeek(new Date('2024-12-30T00:00:00Z')), '2025-W01');
    assert.equal(formatIsoUtcWeek(new Date('2026-12-03T00:00:00Z')), '2026-W49');

    const tmpOutDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-digest-'));
    try {
      const gardenPath = path.join(tmpOutDir, 'garden.md');
      await fs.writeFile(
        gardenPath,
        'Injected: <!-- nautilus-weekly-digest: 2026-W49 --> key AIzaSySecretInReport1234567890abcd\n',
        'utf8',
      );

      // 1. --dry-run performs 0 writes and strips injected marker + redacts secret
      const dryClient = new InMemoryWeeklyIssueClient();
      const dryRes = await runPostWeeklyDigest(
        REPO_ROOT,
        {
          gardenFile: gardenPath,
          week: '2026-W49',
          repo: 'jian0211/nautilus',
          apply: false,
        },
        { issueClient: dryClient },
      );
      assert.equal(dryRes.ok, true, dryRes.error ?? '');
      assert.equal(dryRes.action, 'dry-run');
      assert.equal(dryClient.createdCount, 0);
      assert.equal(dryRes.markdown.includes('[STRIPPED_DIGEST_MARKER]'), true);
      assert.equal(dryRes.markdown.includes('AIzaSySecretInReport'), false);

      // 2. Ignores PR and untrusted spoofed issue -> creates fresh bot issue
      const spoofClient = new InMemoryWeeklyIssueClient([
        {
          number: 1,
          title: '[Weekly Digest] 2026-W49 spoof',
          authorLogin: 'evil-user',
          body: '<!-- nautilus-weekly-digest: 2026-W49 -->',
          isPullRequest: false,
        },
        {
          number: 2,
          title: '[Weekly Digest] 2026-W49 PR',
          authorLogin: 'github-actions[bot]',
          body: '<!-- nautilus-weekly-digest: 2026-W49 -->',
          isPullRequest: true,
        },
      ]);
      const created = await runPostWeeklyDigest(
        REPO_ROOT,
        {
          gardenFile: gardenPath,
          week: '2026-W49',
          repo: 'jian0211/nautilus',
          apply: true,
        },
        { issueClient: spoofClient },
      );
      assert.equal(created.ok, true, created.error ?? '');
      assert.equal(created.action, 'created');
      assert.equal(spoofClient.createdCount, 1);

      // 3. Running again updates the existing trusted bot issue in place
      const updated = await runPostWeeklyDigest(
        REPO_ROOT,
        {
          gardenFile: gardenPath,
          week: '2026-W49',
          repo: 'jian0211/nautilus',
          apply: true,
        },
        { issueClient: spoofClient },
      );
      assert.equal(updated.ok, true, updated.error ?? '');
      assert.equal(updated.action, 'updated');
      assert.equal(spoofClient.updatedNumbers.length, 1);

      // 4. Duplicate markers in existing trusted issue -> Fail-Closed exit 1
      const dupMarkerClient = new InMemoryWeeklyIssueClient([
        {
          number: 5,
          title: '[Weekly Digest] 2026-W49 dup',
          authorLogin: 'github-actions[bot]',
          body: '<!-- nautilus-weekly-digest: 2026-W49 -->\n<!-- nautilus-weekly-digest: 2026-W49 -->',
          isPullRequest: false,
        },
      ]);
      const dupFail = await runPostWeeklyDigest(
        REPO_ROOT,
        {
          week: '2026-W49',
          repo: 'jian0211/nautilus',
          apply: true,
        },
        { issueClient: dupMarkerClient },
      );
      assert.equal(dupFail.ok, false);
      assert.equal(dupFail.exitCode, 1);
    } finally {
      await fs.rm(tmpOutDir, { recursive: true, force: true });
    }
  });
});

describe('Stage 06 — Doc Gardening & Rule Pruning (doc:garden)', () => {
  it('passes cleanly on the real Nautilus repository with zero false positives', async () => {
    const res = await runDocGardening(REPO_ROOT);
    assert.equal(
      res.ok,
      true,
      res.report?.findings.map((f) => `${f.ruleId}:${f.file}:${f.detail}`).join('\n') ?? res.error ?? '',
    );
    assert.equal(res.report?.errorCount, 0);
  });

  it('detects broken links, missing npm scripts, external/dangling symlinks, warnings (--strict), and writes --out before failing', async () => {
    const tmpDir = await createTempStage06Repo();
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-garden-out-'));
    const outFile = path.join(outDir, 'report.md');
    try {
      // Clean temp repo passes (directory link ./cards allowed, fenced links ignored)
      const clean = await runDocGardening(tmpDir);
      assert.equal(clean.ok, true, clean.error ?? '');

      // Verify code fence ignored in extractLocalMarkdownLinks and flags skipped in extractNpmRunScripts
      const links = extractLocalMarkdownLinks('```md\n[ignored](./nope.md)\n```\n[real](./AGENTS.md)\n');
      assert.equal(links.length, 1);
      assert.equal(links[0]?.target, './AGENTS.md');
      const scripts = extractNpmRunScripts('```bash\nnpm run --silent test\nnpm run <placeholder>\n```');
      assert.equal(scripts.length, 1);
      assert.equal(scripts[0]?.scriptName, 'test');

      // Inject broken link + ghost npm script + dangling symlink escape + stale draft spec + 85-line AGENTS.md
      await fs.symlink('/etc/nonexistent-escape-target', path.join(tmpDir, 'docs', 'specs', 'escape.md'));
      await fs.writeFile(
        path.join(tmpDir, 'README.md'),
        '# Broken\nSee [Missing](./does-not-exist.md).\nRun `npm run nonexistent-cmd`.\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'AGENTS.md'),
        `${Array.from({ length: 86 }, (_, i) => `Line ${i + 1}`).join('\n')}\n`,
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'docs', 'specs', '99-stale.md'),
        '# LLD-99\n\n- **상태**: `Draft`\n',
        'utf8',
      );
      git(tmpDir, ['add', 'docs/specs/99-stale.md']);
      const oldDate = '2025-01-01T00:00:00Z';
      git(tmpDir, ['commit', '-m', 'docs: add stale draft'], {
        GIT_AUTHOR_DATE: oldDate,
        GIT_COMMITTER_DATE: oldDate,
      });

      const broken = await runDocGardening(tmpDir, { strict: true, json: false, outPath: outFile });
      assert.equal(broken.ok, false);
      assert.equal(broken.exitCode, 1);
      // Pre-exit --out write guarantee!
      const written = await fs.readFile(outFile, 'utf8');
      assert.ok(written.includes('BROKEN_LOCAL_LINK'));
      assert.ok(written.includes('MISSING_NPM_SCRIPT'));
      assert.ok(written.includes('SYMLINK_ESCAPE'));
      assert.ok(written.includes('AGENTS_MD_NEAR_LIMIT'));
      assert.ok(written.includes('STALE_UNAPPROVED_SPEC'));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
      await fs.rm(outDir, { recursive: true, force: true });
    }
  });

  it('scans docs/README.md and docs/product/ (excluding archive/), blocks ARCHIVE_BACKREF, and warns on UNINDEXED_DOC', async () => {
    const tmpDir = await createTempStage06Repo();
    try {
      await fs.mkdir(path.join(tmpDir, 'docs', 'product', 'mod', 'archive'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'docs', 'product', 'mod', 'archive', 'OLD.md'),
        '# Old\nSee [BrokenInArchive](./gone.md).\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'docs', 'product', 'VISION.md'),
        '# Vision\nSee [Archive](./mod/archive/OLD.md).\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'docs', 'product', 'UNLISTED.md'),
        '# Unlisted Active Doc\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, 'docs', 'README.md'),
        '# Docs Hub\n- [Vision](./product/VISION.md)\n',
        'utf8',
      );

      const res = await runDocGardening(tmpDir, { strict: true, json: false });
      assert.equal(res.ok, false);
      const rules = res.report?.findings.map((f) => `${f.ruleId}:${f.file}`) ?? [];
      assert.ok(rules.includes('ARCHIVE_BACKREF:docs/product/VISION.md'), rules.join(', '));
      assert.ok(rules.includes('UNINDEXED_DOC:docs/README.md'), rules.join(', '));
      // Broken link inside archive/ must NOT be scanned as an active doc error
      assert.ok(
        !res.report?.findings.some((f) => f.file.includes('/archive/')),
        `archive/ should be excluded from active doc scan: ${rules.join(', ')}`,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Stage 06 — Meta Evaluation (meta:eval) & Security Guards', () => {
  it('passes all 5 real repo skills, all 13 dynamic frontmatter trigger regression cases, and Revert rate on real repo', async () => {
    const res = await runMetaEval(REPO_ROOT);
    assert.equal(
      res.ok,
      true,
      res.report?.markdown ?? res.error ?? '',
    );
    assert.equal(res.report?.skills.length, 5);
    assert.equal(res.report?.triggerRegressions.length, 13);
    assert.equal(
      res.report?.triggerRegressions.every((t) => t.passed),
      true,
    );
  });

  it('parses multiline YAML frontmatter, fails closed on tied trigger scores, symlinked skills, name mismatch, and >20% revert rate', async () => {
    const multilineFm = parseSkillFrontmatter(
      '---\nname: multi-skill\ndescription: >\n  첫 번째 설명: 콜론 포함\n  두 번째 설명 문장\n---\nBody content here',
    );
    assert.equal(multilineFm.ok, true);
    if (multilineFm.ok) {
      assert.equal(multilineFm.name, 'multi-skill');
      assert.ok(multilineFm.description.includes('콜론 포함'));
    }

    // Tie -> null (Fail-Closed)
    const tie = matchSkillFromFrontmatter('알파 베타', [
      { dirName: 'a', skillName: 'a', description: '알파 베타', body: '', tokens: tokenizeForTrigger('알파 베타') },
      { dirName: 'b', skillName: 'b', description: '알파 베타', body: '', tokens: tokenizeForTrigger('알파 베타') },
    ]);
    assert.equal(tie.matchedSkill, null);

    // Temp repo with >20% revert rate + name mismatch + symlink
    const tmpDir = await createTempStage06Repo();
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-meta-out-'));
    const outFile = path.join(outDir, 'meta.md');
    try {
      await fs.writeFile(path.join(tmpDir, 'README.md'), '# Reverted\n', 'utf8');
      git(tmpDir, ['add', 'README.md']);
      git(tmpDir, ['commit', '-m', 'Revert "chore: init temp repo"']);

      await fs.symlink(path.join(tmpDir, 'README.md'), path.join(tmpDir, '.agents', 'skills', 'bad-link'));
      await fs.mkdir(path.join(tmpDir, '.agents', 'skills', 'mismatch-dir'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, '.agents', 'skills', 'mismatch-dir', 'SKILL.md'),
        '---\nname: wrong-name\ndescription: 폴더 이름과 불일치하는 잘못된 스킬 설명입니다.\n---\n' + 'x'.repeat(120),
        'utf8',
      );

      const failRes = await runMetaEval(tmpDir, { json: false, outPath: outFile }, { triggerCases: [] });
      assert.equal(failRes.ok, false);
      assert.equal(failRes.exitCode, 1);
      // Pre-exit --out write guarantee!
      const written = await fs.readFile(outFile, 'utf8');
      assert.ok(written.includes('FAIL'));
      assert.ok((failRes.report?.revertMetrics.revertRate ?? 0) > 0.2);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
      await fs.rm(outDir, { recursive: true, force: true });
    }
  });

  it('blocks dangling symlinks pointing into repo in validateSafeOutPath and rejects invalid CLI arguments (Fail-Closed)', async () => {
    const tmpDir = await createTempStage06Repo();
    const extDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-dangling-'));
    try {
      const danglingOut = path.join(extDir, 'sneaky-dangling.md');
      // Target does NOT exist yet inside repo -> dangling symlink!
      await fs.symlink(path.join(tmpDir, 'cards', 'uncreated-leak.md'), danglingOut);
      const check = validateSafeOutPath(tmpDir, danglingOut);
      assert.equal(check.ok, false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
      await fs.rm(extDir, { recursive: true, force: true });
    }

    assert.equal(parseLearningCliArgs([]).ok, false);
    assert.equal(parseLearningCliArgs(['card']).ok, false);
    assert.equal(parseLearningCliArgs(['quiz', '--days', '91']).ok, false);
    assert.equal(parseLearningCliArgs(['post-digest', '--dry-run', '--apply']).ok, false);
    assert.equal(parseDocGardenCliArgs(['--unknown']).ok, false);
    assert.equal(parseMetaEvalCliArgs(['--unknown']).ok, false);
  });
});
