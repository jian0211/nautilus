import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildReviewPrompt,
  findExistingReviewCommentId,
  formatReviewComment,
  parsePaginatedComments,
  REVIEW_COMMENT_MARKER,
  truncateDiff,
  validatePrEnv,
} from '../pr_review.js';

describe('guardrails/pr_review', () => {
  it('validatePrEnv accepts valid values and rejects malformed repo/PR/SHA', () => {
    const valid = validatePrEnv({
      REPO_SLUG: 'jian0211/nautilus',
      PR_NUMBER: '20',
      PR_BASE_SHA: 'd9cf4f1',
      PR_HEAD_SHA: 'e886e2a',
      PR_TITLE: 'ci: add review\ninjected line',
    });
    assert.equal(valid.repo, 'jian0211/nautilus');
    assert.equal(valid.prNumber, '20');
    assert.equal(valid.prTitle, 'ci: add review injected line');

    assert.throws(() =>
      validatePrEnv({ REPO_SLUG: '../evil', PR_NUMBER: '1', PR_BASE_SHA: 'd9cf4f1' }),
    );
    assert.throws(() =>
      validatePrEnv({ REPO_SLUG: 'a/b', PR_NUMBER: '1/../../x', PR_BASE_SHA: 'd9cf4f1' }),
    );
    assert.throws(() =>
      validatePrEnv({ REPO_SLUG: 'a/b', PR_NUMBER: '1', PR_BASE_SHA: '--output=/tmp/x' }),
    );
  });

  it('truncateDiff keeps short diffs intact and truncates oversized diffs with a notice', () => {
    assert.equal(truncateDiff('short diff', 100), 'short diff');
    const truncated = truncateDiff('a'.repeat(50), 20);
    assert.ok(truncated.startsWith('a'.repeat(20)));
    assert.ok(truncated.includes('30 chars omitted'));
  });

  it('buildReviewPrompt includes delimited title, stat, and diff', () => {
    const prompt = buildReviewPrompt({
      prTitle: 'feat: add review',
      diffStat: ' 1 file changed, 2 insertions(+)',
      diff: '+const x = 1;',
    });
    assert.ok(prompt.includes('<PR_TITLE>feat: add review</PR_TITLE>'));
    assert.ok(prompt.includes('1 file changed, 2 insertions(+)'));
    assert.ok(prompt.includes('<PR_DIFF>\n+const x = 1;\n</PR_DIFF>'));
  });

  it('formatReviewComment embeds marker, model attribution, and caps oversized bodies', () => {
    const comment = formatReviewComment('### 요약\n- 테스트', 'gemini-flash-latest');
    assert.ok(comment.startsWith(REVIEW_COMMENT_MARKER));
    assert.ok(comment.includes('### 요약'));
    assert.ok(comment.includes('`gemini-flash-latest`'));

    const huge = formatReviewComment('x'.repeat(70_000), 'gemini-flash-latest');
    assert.ok(huge.length < 65_536);
    assert.ok(huge.includes('일부 생략됨'));
  });

  it('parsePaginatedComments flattens gh api --paginate --slurp multi-page output', () => {
    const slurped = JSON.stringify([
      [{ id: 1, body: 'p1' }],
      [{ id: 2, body: 'p2' }],
    ]);
    assert.deepEqual(parsePaginatedComments(slurped), [
      { id: 1, body: 'p1' },
      { id: 2, body: 'p2' },
    ]);
  });

  it('findExistingReviewCommentId matches only github-actions[bot] comment with marker', () => {
    const id = findExistingReviewCommentId([
      { id: 10, body: `${REVIEW_COMMENT_MARKER}\nspoofed`, user: { login: 'some-user' } },
      { id: 25, body: `${REVIEW_COMMENT_MARKER}\n## AI PR Review`, user: { login: 'github-actions[bot]' } },
    ]);
    assert.equal(id, 25);
    assert.equal(findExistingReviewCommentId([{ id: 1, body: null }]), undefined);
  });
});
