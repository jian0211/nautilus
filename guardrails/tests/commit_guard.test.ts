import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCommand,
  checkFilePaths,
  countLines,
  scanTsForBypass,
  type HooksConfig,
} from '../commit_guard.js';

const SAMPLE_CONFIG: HooksConfig = {
  version: 1,
  blockedCommandPatterns: [
    { id: 'rm_root', pattern: '\\brm\\s+-rf\\s+/', reason: '루트 강제 삭제 금지' },
    { id: 'force_push', pattern: '\\bgit\\s+push\\b.*--force', reason: '강제 푸시 금지' },
  ],
  blockedFilePatterns: [
    {
      id: 'env_secrets',
      pattern: '(?:^|/)\\.env(?:\\..+)?$',
      allowExact: ['.env.example'],
      reason: '.env 커밋 금지',
    },
    {
      id: 'outputs',
      pattern: '^outputs/.+$',
      allowExact: ['outputs/.gitkeep'],
      reason: '개인 출력물 커밋 금지',
    },
  ],
};

describe('guardrails/commit_guard', () => {
  it('위험 명령과 빈 명령은 차단하고 정상 명령은 허용한다', () => {
    assert.equal(checkCommand('npm test', SAMPLE_CONFIG).passed, true);
    assert.equal(checkCommand('', SAMPLE_CONFIG).passed, false);
    assert.equal(checkCommand('rm -rf /', SAMPLE_CONFIG).passed, false);
    assert.equal(checkCommand('git push origin main --force', SAMPLE_CONFIG).passed, false);
  });

  it('.env 및 outputs/ 파일은 차단하고 allowExact 예외 파일은 허용한다', () => {
    assert.equal(checkFilePaths(['.env.example', 'outputs/.gitkeep', 'src/index.ts'], SAMPLE_CONFIG).passed, true);
    const blocked = checkFilePaths(['.ENV', 'outputs/goal-explorations/memo.md'], SAMPLE_CONFIG);
    assert.equal(blocked.passed, false);
    assert.equal(blocked.violations.length, 2);
  });

  it('주석 내 무력화 지시어와 테스트 스킵/단독 실행은 차단하고 문자열 리터럴은 오탐하지 않는다', () => {
    const clean = [
      'const sample = "@ts-ignore biome-ignore it.skip";',
      'export const ok = 1;',
    ].join('\n');
    assert.equal(scanTsForBypass('ok.ts', clean).length, 0);

    const dirty = [
      '// @ts-expect-error bypass',
      '/* biome-ignore lint/suspicious/noExplicitAny */',
      'it.skip("skipped", () => {});',
    ].join('\n');
    const found = scanTsForBypass('dirty.ts', dirty);
    assert.equal(found.length, 3);
    assert.equal(found[0]?.ruleId, 'BYPASS_DIRECTIVE');
    assert.equal(found[1]?.ruleId, 'BYPASS_DIRECTIVE');
    assert.equal(found[2]?.ruleId, 'SKIPPED_TEST');
  });

  it('AGENTS.md 줄 수를 POSIX 끝 개행 기준으로 정확히 계산한다', () => {
    assert.equal(countLines(''), 0);
    assert.equal(countLines('a\nb\nc\n'), 3);
    assert.equal(countLines('a\r\nb\r\n'), 2);
  });
});
