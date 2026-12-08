import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildExplorationReportFromState } from '../../domain/exploration_report.js';
import type { GoalExplorerSessionState } from '../../domain/state.js';
import { saveExplorationReportMarkdown } from '../report_storage.js';

const CONFIRMED_STATE: GoalExplorerSessionState = {
  phase: 'report_ready',
  phaseHistory: ['context_understanding', 'exploration', 'direction_selection', 'report_ready'],
  context: {
    originalWish: 'AI 에이전트를 개발할 역량을 키우고 싶다',
    motivation: '업무 자동화',
    currentSituation: '기초 개념 탐색 중',
    experience: 'unverified',
    constraints: '하루 1시간, 3개월',
  },
  explorationMap: [
    {
      concept: '에이전트 평가',
      beforeKnowledgeLevel: 'unknown_before',
      afterKnowledgeLevel: 'vague',
      practiceExperience: 'none',
      evidenceType: 'user_confirmed',
      isSelfAssessed: true,
    },
  ],
  insights: {
    discoveries: [{ summary: '평가 영역의 중요성 발견', evidenceType: 'user_confirmed' }],
    metacognitiveChanges: [],
  },
  direction: {
    areasOfInterest: ['에이전트 평가'],
    selectedTopics: ['에이전트 평가'],
    rationale: '품질을 직접 검증하고 싶어서',
    confirmed: true,
  },
  remainingQuestions: [],
};

describe('S4: Exploration Report Markdown 분리 저장 검증 (tools/report_storage)', () => {
  it('대화 원문 로그와 분리된 Markdown 파일(.md)로 지정 디렉터리에 저장된다', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-s4-test-'));
    try {
      const report = buildExplorationReportFromState(CONFIRMED_STATE, [], {
        reportId: '2026-11-25-save-test',
        createdAt: '2026-11-25',
      });
      const { filePath, markdown, summaryMarkdown } = await saveExplorationReportMarkdown(
        report,
        tmpDir,
      );
      assert.ok(filePath.endsWith('2026-11-25-save-test.md'));
      const savedContent = await fs.readFile(filePath, 'utf-8');
      assert.equal(savedContent, markdown);
      assert.ok(savedContent.includes(summaryMarkdown));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
