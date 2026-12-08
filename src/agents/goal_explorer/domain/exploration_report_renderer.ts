import type { z } from 'zod';
import {
  type EvidenceTypeSchema,
  type ExplorationReport,
  ExplorationReportSchema,
  type KnowledgeLevelSchema,
  type PracticeExperienceSchema,
} from './exploration_report.js';

const KNOWLEDGE_LABEL: Record<z.infer<typeof KnowledgeLevelSchema>, string> = {
  known: '아는 것',
  vague: '어렴풋이 아는 것',
  unknown_before: '탐색 전 몰랐던 것',
  unverified: '미확인',
};

const PRACTICE_LABEL: Record<z.infer<typeof PracticeExperienceSchema>, string> = {
  experienced: '경험 있음',
  tried_hard: '시도했으나 어려움',
  none: '경험 없음',
  unverified: '미확인',
};

const EVIDENCE_LABEL: Record<z.infer<typeof EvidenceTypeSchema>, string> = {
  user_statement: '사용자 진술',
  ai_inference: 'AI 추론',
  user_confirmed: '사용자 확인',
  unverified: '미확인',
};

function displayField(value: string): string {
  return value === 'unverified' || value.trim() === '' ? '미확인' : value.trim();
}

/**
 * 단일 ExplorationReport에서 사용자용 요약(Summary) 블록만 렌더링한다.
 * (TS-6 교훈 반영: 채팅 출력과 저장 파일의 100% 일관성을 위해 도구 반환값에 원문 포함)
 */
export function renderExplorationReportSummary(reportInput: ExplorationReport): string {
  const report = ExplorationReportSchema.parse(reportInput);

  const summaryDiscoveries =
    report.discoveries.length > 0
      ? report.discoveries.map((d) => d.summary).join(' / ')
      : report.metacognitiveChanges.status === 'none'
        ? '새로운 발견 없음 (정상 결과)'
        : '없음 (또는 미확인)';

  const summaryMetacognition =
    report.metacognitiveChanges.status === 'observed'
      ? report.metacognitiveChanges.items
          .map((m) => `${m.topic}: ${m.beforePerception} → ${m.afterPerception}`)
          .join(' / ')
      : report.metacognitiveChanges.status === 'none'
        ? '인식 변화 없음 (정상 결과)'
        : '미확인';

  return [
    '## Summary (사용자용 요약)',
    '',
    `- **최초 소망**: ${report.originalWish}`,
    `- **핵심 발견**: ${summaryDiscoveries}`,
    `- **자기 인식 변화**: ${summaryMetacognition}`,
    `- **선택 방향**: ${report.selectedDirection.selectedTopics.join(', ')}`,
    `- **선택 이유**: ${report.selectedDirection.rationale}`,
  ].join('\n');
}

/**
 * 단일 ExplorationReport 구조화 데이터를 사용자용 요약(Summary) + 8개 필수 상세 섹션 Markdown으로 렌더링한다.
 */
export function renderExplorationReportMarkdown(reportInput: ExplorationReport): string {
  const report = ExplorationReportSchema.parse(reportInput);

  const lines: string[] = [
    `# Exploration Report — ${report.reportId}`,
    '',
    `- 스키마 버전: v${report.schemaVersion}`,
    `- 생성일: ${report.createdAt}`,
    `- 상태: ${report.status === 'confirmed' ? '사용자 선택 확인 완료' : '초안 (수정 가능)'}`,
    '',
    renderExplorationReportSummary(report),
    '',
    '---',
    '',
    '## 1. Original Wish',
    '',
    report.originalWish,
    '',
    '## 2. Context',
    '',
    `- **동기**: ${displayField(report.context.motivation)}`,
    `- **현재 상황**: ${displayField(report.context.currentSituation)}`,
    `- **관련 경험**: ${displayField(report.context.experience)}`,
    `- **제약 조건**: ${displayField(report.context.constraints)}`,
    '',
    '## 3. Exploration Map',
    '',
  ];

  if (report.explorationMap.length === 0) {
    lines.push('- 기록된 탐색 개념 없음 (미확인)');
  } else {
    lines.push(
      '| 개념 | 탐색 전 지식 수준 | 탐색 후 인식 수준 | 실천 경험 | 근거 유형 | 구분 | 연관 개념 |',
    );
    lines.push('|---|---|---|---|---|---|---|');
    for (const item of report.explorationMap) {
      const relations = item.relations?.length ? item.relations.join(', ') : '-';
      const isUserAssessed =
        item.afterKnowledgeLevel !== 'unverified' &&
        (item.evidenceType === 'user_statement' || item.evidenceType === 'user_confirmed');
      const assessmentLabel = !isUserAssessed
        ? '미확인'
        : item.isSelfAssessed
          ? '자기평가'
          : '설명 확인';
      lines.push(
        `| ${item.concept} | ${KNOWLEDGE_LABEL[item.beforeKnowledgeLevel]} | ${KNOWLEDGE_LABEL[item.afterKnowledgeLevel]} | ${PRACTICE_LABEL[item.practiceExperience]} | ${EVIDENCE_LABEL[item.evidenceType]} | ${assessmentLabel} | ${relations} |`,
      );
    }
  }

  lines.push('', '## 4. Discoveries', '');
  if (report.discoveries.length === 0) {
    lines.push(
      report.metacognitiveChanges.status === 'none'
        ? '- 새롭게 발견한 내용 없음 (정상 결과로 기록)'
        : '- 새롭게 발견한 내용 없음 (또는 미확인)',
    );
  } else {
    for (const discovery of report.discoveries) {
      lines.push(`- ${discovery.summary} *(근거: ${EVIDENCE_LABEL[discovery.evidenceType]})*`);
    }
  }

  lines.push('', '## 5. Metacognitive Changes', '');
  if (report.metacognitiveChanges.status === 'observed' && report.metacognitiveChanges.items.length > 0) {
    for (const change of report.metacognitiveChanges.items) {
      lines.push(
        `- **${change.topic}**: ${change.beforePerception} → ${change.afterPerception} *(근거: ${EVIDENCE_LABEL[change.evidenceType]})*`,
      );
    }
  } else if (report.metacognitiveChanges.status === 'none') {
    lines.push('- 탐색 전후 뚜렷한 자기 인식 변화 없음 (정상 결과로 기록)');
  } else {
    lines.push('- 미확인');
  }

  lines.push(
    '',
    '## 6. Selected Direction',
    '',
    `- **관심 영역**: ${report.selectedDirection.areasOfInterest.length > 0 ? report.selectedDirection.areasOfInterest.join(', ') : '미확인'}`,
    `- **선택 주제**: ${report.selectedDirection.selectedTopics.join(', ')}`,
    `- **선택 이유**: ${report.selectedDirection.rationale}`,
    `- **사용자 확인 여부**: ${report.selectedDirection.confirmed ? '확인됨' : '미확인 (초안)'}`,
    '',
    '## 7. Remaining Questions',
    '',
  );

  if (report.remainingQuestions.length === 0) {
    lines.push('- 추가 미확인 사항 없음');
  } else {
    for (const q of report.remainingQuestions) {
      lines.push(`- ${q}`);
    }
  }

  lines.push('', '## 8. References', '', '### 외부 출처 (Google Search Grounding)', '');
  if (report.references.externalSources.length === 0) {
    lines.push('- 확인된 외부 출처 없음 (미확인)');
  } else {
    for (const [idx, src] of report.references.externalSources.entries()) {
      lines.push(`${idx + 1}. [${src.title}](${src.uri})`);
    }
  }

  lines.push('', '### 사용자 진술', '');
  if (report.references.userStatements.length === 0) {
    lines.push('- 기록 없음');
  } else {
    for (const stmt of report.references.userStatements) {
      lines.push(`- ${stmt}`);
    }
  }

  lines.push('', '### 판단 근거', '');
  for (const basis of report.references.judgmentBases) {
    lines.push(`- ${basis}`);
  }

  lines.push('');
  return lines.join('\n');
}

export function sanitizeReportSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'exploration-report';
}
