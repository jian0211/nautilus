import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import {
  RULES_MAX_BYTES,
  verifyDesignGate,
} from '../scripts/verify_design_gate.js';

const VALID_SPEC_TEMPLATE = `# LLD-XX: <모듈명>

- **상태**: \`Template\`

## 1. 파일 경로 및 역할 (File Paths & Roles)
- 파일 목록

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)
- 스키마 정의

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)
- 차단 조건

## 4. 검증 방법 (Verification Methods)
- 자동 검증
`;

const VALID_REAL_SPEC = (status: string) => `# LLD-01: Sample

- **상태**: \`${status}\`

## 1. 파일 경로 및 역할 (File Paths & Roles)
- \`src/example.ts\`

## 2. 입출력 스키마 · 설정 키 · 트리거 조건 (Schemas, Config Keys & Triggers)
\`\`\`typescript
export interface Sample { ok: boolean; }
\`\`\`

## 3. 예외 · 실패 · 중단 및 롤백 / 차단 조건 (Exceptions, Failures & Rollback)
- 실패 시 exit 1

## 4. 검증 방법 (Verification Methods)
- \`npm test\`
`;

const VALID_ADR_TEMPLATE = `# ADR-XXXX: <Title>

- **Status**: \`Template\`
- **Date**: \`YYYY-MM-DD\`
- **Deciders**: \`Tech Lead\`

## Context and Problem Statement
배경 설명

## Decision Drivers
* 제약

## Considered Options
* Option 1

## Decision Outcome
Option 1 선택

## Consequences
* Good
`;

const VALID_SKILL = `---
name: design-gate
description: Stage 01 design gate procedure
---

# Design Gate Skill
`;

const VALID_AUDITOR = `# Red-Team Auditor
Read-only audit checklist.
`;

const VALID_RULE = `# Design Gate Rules
- Must follow 4 standards.
`;

async function createValidFixture(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-design-gate-'));
  await fs.mkdir(path.join(dir, 'docs/specs'), { recursive: true });
  await fs.mkdir(path.join(dir, 'docs/adr'), { recursive: true });
  await fs.mkdir(path.join(dir, '.agents/skills/design-gate'), { recursive: true });
  await fs.mkdir(path.join(dir, '.agents/agents'), { recursive: true });
  await fs.mkdir(path.join(dir, '.agents/rules'), { recursive: true });

  await fs.writeFile(path.join(dir, 'docs/specs/_template.md'), VALID_SPEC_TEMPLATE);
  await fs.writeFile(path.join(dir, 'docs/specs/01-sample.md'), VALID_REAL_SPEC('Approved'));
  await fs.writeFile(path.join(dir, 'docs/adr/_template.md'), VALID_ADR_TEMPLATE);
  await fs.writeFile(path.join(dir, '.agents/skills/design-gate/SKILL.md'), VALID_SKILL);
  await fs.writeFile(path.join(dir, '.agents/agents/red-team-auditor.md'), VALID_AUDITOR);
  await fs.writeFile(path.join(dir, '.agents/rules/design_gate_rules.md'), VALID_RULE);
  return dir;
}

describe('Stage 01 Design Gate static verifier', () => {
  it('유효한 Stage 01 픽스처를 통과하고 상태 요약을 정확히 반환한다', async () => {
    const dir = await createValidFixture();
    try {
      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, true, `Unexpected errors: ${res.errors.join(', ')}`);
      assert.equal(res.checkedFiles.specs, 2);
      assert.equal(res.checkedFiles.adrs, 1);
      assert.equal(res.checkedFiles.rules, 1);
      assert.deepEqual(res.specStatuses, {
        template: 1,
        draft: 0,
        audited: 0,
        approved: 1,
        invalid: 0,
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('펜스드 코드블록 내부의 가짜 헤딩과 가짜 상태 헤더를 무시하고 차단한다', async () => {
    const dir = await createValidFixture();
    try {
      const fakeSpec = `# LLD-02: Fake
\`\`\`markdown
- **상태**: \`Approved\`
## 1. 파일 경로 및 역할
- fake
## 2. 입출력 스키마
- fake
## 3. 예외 · 실패
- fake
## 4. 검증 방법
- fake
\`\`\`
`;
      await fs.writeFile(path.join(dir, 'docs/specs/02-fake.md'), fakeSpec);
      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, false);
      assert.ok(res.errors.some((e) => e.includes('[SPEC_STATUS]')));
      assert.ok(res.errors.some((e) => e.includes('[SPEC_SECTION]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('필수 섹션 헤딩만 있고 본문이 비어 있거나 구분선/주석뿐이면 차단한다', async () => {
    const dir = await createValidFixture();
    try {
      const emptySectionSpec = `# LLD-02: Empty Section
- **상태**: \`Draft\`

## 1. 파일 경로 및 역할
---
<!-- placeholder comment only -->
### 1.1 하위 제목만 존재

## 2. 입출력 스키마
- 유효 본문

## 3. 예외 · 실패
- 유효 본문

## 4. 검증 방법
- 유효 본문
`;
      await fs.writeFile(path.join(dir, 'docs/specs/02-empty.md'), emptySectionSpec);
      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, false);
      assert.ok(res.errors.some((e) => e.includes('[SPEC_EMPTY_SECTION]') && e.includes('파일 경로 및 역할')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('LLD 상태 헤더가 중복 선언되었거나 --strict-approved 모드에서 Draft면 차단한다', async () => {
    const dir = await createValidFixture();
    try {
      await fs.writeFile(
        path.join(dir, 'docs/specs/02-dup.md'),
        `${VALID_REAL_SPEC('Draft')}\n- **상태**: \`Approved\`\n`,
      );
      const resDup = await verifyDesignGate(dir);
      assert.equal(resDup.passed, false);
      assert.ok(resDup.errors.some((e) => e.includes('[SPEC_STATUS]') && e.includes('중복')));

      await fs.writeFile(path.join(dir, 'docs/specs/02-dup.md'), VALID_REAL_SPEC('Draft'));
      const resNormal = await verifyDesignGate(dir);
      assert.equal(resNormal.passed, true);

      const resStrict = await verifyDesignGate(dir, { strictApproved: true });
      assert.equal(resStrict.passed, false);
      assert.ok(resStrict.errors.some((e) => e.includes('[SPEC_NOT_APPROVED]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('ADR 파일명 규약, Status 헤더, 필수 섹션을 검증한다', async () => {
    const dir = await createValidFixture();
    try {
      await fs.writeFile(
        path.join(dir, 'docs/adr/0001-bad-status.md'),
        VALID_ADR_TEMPLATE.replace('`Template`', '`invalid-status`'),
      );
      await fs.writeFile(path.join(dir, 'docs/adr/wrong-name.md'), VALID_ADR_TEMPLATE);
      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, false);
      assert.ok(res.errors.some((e) => e.includes('[ADR_STATUS]')));
      assert.ok(res.errors.some((e) => e.includes('[ADR_NAME]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('.agents/rules 네이밍, 24KB 경계(24575 통과 / 24576 차단), 20K 토큰 예산 초과를 검증한다', async () => {
    const dir = await createValidFixture();
    try {
      // Exactly 24575 bytes -> should pass single-file size check
      await fs.writeFile(
        path.join(dir, '.agents/rules/boundary_ok.md'),
        'a'.repeat(RULES_MAX_BYTES - 1),
      );
      const resOk = await verifyDesignGate(dir);
      assert.equal(resOk.passed, true, `Expected 24575 bytes to pass: ${resOk.errors.join(', ')}`);

      // Exactly 24576 bytes -> should fail single-file size check
      await fs.writeFile(
        path.join(dir, '.agents/rules/boundary_ok.md'),
        'a'.repeat(RULES_MAX_BYTES),
      );
      // Add another large rule to push total estimated tokens over 20000 (>40000 bytes total)
      await fs.writeFile(path.join(dir, '.agents/rules/second_large.md'), 'b'.repeat(20000));
      await fs.writeFile(path.join(dir, '.agents/rules/BadName.md'), '# bad');

      const resFail = await verifyDesignGate(dir);
      assert.equal(resFail.passed, false);
      assert.ok(resFail.errors.some((e) => e.includes('[RULE_SIZE]')));
      assert.ok(resFail.errors.some((e) => e.includes('[RULE_BUDGET]')));
      assert.ok(resFail.errors.some((e) => e.includes('[RULE_NAME]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('심볼릭 링크, 하위 디렉터리, 비-.md 파일, 디렉터리 자리에 일반 파일이 있는 경우 Fail-Closed로 차단한다', async () => {
    const dir = await createValidFixture();
    try {
      await fs.mkdir(path.join(dir, 'docs/specs/nested'));
      await fs.writeFile(path.join(dir, 'docs/specs/notes.txt'), 'not markdown');
      await fs.symlink(
        path.join(dir, '.agents/rules/design_gate_rules.md'),
        path.join(dir, '.agents/rules/linked_rule.md'),
      );

      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, false);
      assert.ok(res.errors.some((e) => e.includes('[UNEXPECTED_DIR]')));
      assert.ok(res.errors.some((e) => e.includes('[SPEC_NAME]')));
      assert.ok(res.errors.some((e) => e.includes('[SYMLINK]')));
      assert.equal(res.specStatuses.invalid, 1);

      // Replace docs/adr directory with a regular file -> structured error, no crash
      await fs.rm(path.join(dir, 'docs/adr'), { recursive: true, force: true });
      await fs.writeFile(path.join(dir, 'docs/adr'), 'not a dir');
      const resNotDir = await verifyDesignGate(dir);
      assert.equal(resNotDir.passed, false);
      assert.ok(resNotDir.errors.some((e) => e.includes('[NOT_DIR]')));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('한 줄 인라인 트리플 백틱 표현이 코드블록 시작으로 오인되지 않는다', async () => {
    const dir = await createValidFixture();
    try {
      const inlineTicksSpec = VALID_REAL_SPEC('Draft').replace(
        '- `src/example.ts`',
        '```inline``` 예시 문장',
      );
      await fs.writeFile(path.join(dir, 'docs/specs/02-inline-ticks.md'), inlineTicksSpec);
      const res = await verifyDesignGate(dir);
      assert.equal(res.passed, true, `Unexpected errors: ${res.errors.join(', ')}`);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('현재 실제 저장소 루트에 대해 verifyDesignGate가 통과한다', async () => {
    const res = await verifyDesignGate(process.cwd());
    assert.equal(res.passed, true, `Repository design gate failed:\n${res.errors.join('\n')}`);
  });
});
