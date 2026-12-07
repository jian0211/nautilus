import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runArchGuard } from '../arch_guard.js';

const REPO_ROOT = process.cwd();

describe('guardrails/arch_guard', () => {
  it('현재 실제 저장소의 src/agents/ 아키텍처 경계를 위반 0건으로 통과한다', async () => {
    const report = await runArchGuard(REPO_ROOT);
    assert.equal(
      report.passed,
      true,
      report.violations.map((v) => `${v.ruleId}:${v.file}->${v.specifier}`).join('\n'),
    );
    assert.ok(report.checkedFiles > 0);
  });

  it('domain/의 ADK·FS·tools 의존, instruction->tools 역의존, 에이전트 간 직접 참조를 차단한다', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-arch-guard-'));
    try {
      await fs.mkdir(path.join(tmp, 'src', 'agents', 'alpha', 'domain'), { recursive: true });
      await fs.mkdir(path.join(tmp, 'src', 'agents', 'alpha', 'tools'), { recursive: true });
      await fs.mkdir(path.join(tmp, 'src', 'agents', 'beta', 'domain'), { recursive: true });

      await fs.writeFile(
        path.join(tmp, 'src', 'agents', 'alpha', 'domain', 'bad.ts'),
        "import * as fs from 'node:fs/promises';\nimport { x } from '../tools/index.js';\nexport const a = [fs, x];\n",
        'utf8',
      );
      await fs.writeFile(
        path.join(tmp, 'src', 'agents', 'alpha', 'instruction.ts'),
        "import { t } from './tools/index.js';\nexport const p = t;\n",
        'utf8',
      );
      await fs.writeFile(
        path.join(tmp, 'src', 'agents', 'beta', 'domain', 'cross.ts'),
        "import { a } from '../../alpha/domain/bad.js';\nexport const b = a;\n",
        'utf8',
      );

      const report = await runArchGuard(tmp);
      assert.equal(report.passed, false);
      const rules = report.violations.map((v) => v.ruleId);
      assert.ok(rules.includes('DOMAIN_IMPURE_IMPORT'), rules.join(', '));
      assert.ok(rules.includes('INSTRUCTION_TOOLS_IMPORT'), rules.join(', '));
      assert.ok(rules.includes('CROSS_AGENT_IMPORT'), rules.join(', '));
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
