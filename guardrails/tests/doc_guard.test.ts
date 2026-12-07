import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runDocGuard } from '../doc_guard.js';

const REPO_ROOT = process.cwd();

describe('guardrails/doc_guard', () => {
  it('현재 실제 저장소에서 오류·경고 0건으로 통과한다', async () => {
    const report = await runDocGuard(REPO_ROOT, { strict: true });
    assert.equal(
      report.passed,
      true,
      report.findings.map((f) => `${f.ruleId}:${f.file}:${f.detail}`).join('\n'),
    );
    assert.equal(report.errorCount, 0);
    assert.equal(report.warningCount, 0);
  });

  it('깨진 링크, archive/ 역참조(error), 목차 누락(warning)을 탐지하고 archive/ 내부는 스캔 제외한다', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-doc-guard-'));
    try {
      await fs.mkdir(path.join(tmp, 'docs', 'product', 'mod', 'archive'), { recursive: true });
      await fs.writeFile(
        path.join(tmp, 'docs', 'product', 'mod', 'archive', 'OLD.md'),
        '# Old\n[BrokenInArchive](./missing.md)\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmp, 'docs', 'product', 'VISION.md'),
        '# Vision\n[Backref](./mod/archive/OLD.md)\n[Broken](./nope.md)\n',
        'utf8',
      );
      await fs.writeFile(path.join(tmp, 'docs', 'product', 'UNLISTED.md'), '# Unlisted\n', 'utf8');
      await fs.writeFile(
        path.join(tmp, 'docs', 'README.md'),
        '# Hub\n- [Vision](./product/VISION.md)\n',
        'utf8',
      );

      const report = await runDocGuard(tmp, { strict: true });
      assert.equal(report.passed, false);
      const ids = report.findings.map((f) => `${f.ruleId}:${f.file}`);
      assert.ok(ids.includes('ARCHIVE_BACKREF:docs/product/VISION.md'), ids.join(', '));
      assert.ok(ids.includes('BROKEN_LOCAL_LINK:docs/product/VISION.md'), ids.join(', '));
      assert.ok(ids.includes('UNINDEXED_DOC:docs/README.md'), ids.join(', '));
      assert.equal(report.findings.some((f) => f.file.includes('/archive/')), false);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
