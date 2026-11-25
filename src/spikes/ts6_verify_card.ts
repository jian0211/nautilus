import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { FunctionTool, InMemoryRunner, LlmAgent } from '@google/adk';
import { z } from 'zod';
import {
  buildExplorationCardFromState,
  saveExplorationCardMarkdown,
} from '../card/exploration_card.js';
import { SONAR_STATE_KEY, type SonarSessionState } from './ts4_state_machine.js';
import type { ExtractedGrounding } from '../utils/grounding.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

/**
 * TS-6 검증 스크립트:
 * 1. TS-4 최종 확정 상태 + TS-3 실제 Grounding 출처로부터 단일 데이터 기반 Exploration Card 생성 및 cards/ 저장 검증
 * 2. ADK FunctionTool(save_exploration_card)을 통해 세션 상태에서 직접 Markdown 파일을 분리 저장하는 통합 흐름 검증
 */
async function main() {
  const sampleConfirmedState: SonarSessionState = {
    phase: 'card_ready',
    phaseHistory: [
      'context_understanding',
      'exploration',
      'direction_selection',
      'exploration',
      'direction_selection',
      'card_ready',
    ],
    context: {
      originalWish: 'AI 에이전트를 개발할 수 있는 역량을 키우고 싶다',
      motivation: '업무 자동화 및 기술 변화 대응',
      currentSituation: '범용 AI 도구는 활용 중이나 에이전트 구조 이해 확장 필요',
      experience: 'unverified',
      constraints: '하루 1시간, 총 3개월 투자 가능',
    },
    explorationMap: [
      {
        concept: '에이전트 설계',
        beforeKnowledgeLevel: 'vague',
        afterKnowledgeLevel: 'vague',
        practiceExperience: 'none',
        evidenceType: 'user_statement',
        relations: ['에이전트 평가', '도구 연동'],
      },
      {
        concept: '에이전트 평가',
        beforeKnowledgeLevel: 'unknown_before',
        afterKnowledgeLevel: 'vague',
        practiceExperience: 'none',
        evidenceType: 'user_confirmed',
        relations: ['에이전트 설계'],
      },
      {
        concept: '도구 연동',
        beforeKnowledgeLevel: 'unverified',
        afterKnowledgeLevel: 'unverified',
        practiceExperience: 'unverified',
        evidenceType: 'user_statement',
        relations: ['에이전트 설계'],
      },
    ],
    insights: {
      discoveries: [
        {
          summary: '에이전트 역량에 설계뿐 아니라 품질 검증을 위한 평가(Eval) 영역이 핵심임을 발견',
          evidenceType: 'user_confirmed',
        },
      ],
      metacognitiveChanges: [
        {
          topic: '에이전트 평가 이해도',
          beforePerception: '탐색 전에는 평가 영역을 인지하지 못함',
          afterPerception: '평가 기준 분리와 자동화 검증의 필요성을 어렴풋이 이해함',
          evidenceType: 'user_confirmed',
        },
      ],
    },
    direction: {
      areasOfInterest: ['에이전트 설계', '에이전트 평가'],
      selectedTopics: ['에이전트 설계', '에이전트 평가'],
      rationale: '자동화 품질을 직접 검증하며 만들고 싶기 때문',
      confirmed: true,
    },
  };

  const sampleGroundings: ExtractedGrounding[] = [
    {
      hasGrounding: true,
      status: 'grounded',
      webSearchQueries: ['Google ADK TypeScript'],
      sources: [
        {
          index: 0,
          title: 'adk.dev',
          uri: 'https://adk.dev/get-started/typescript/',
          isRedirectUri: false,
        },
        {
          index: 1,
          title: 'github.com/google/adk-js',
          uri: 'https://github.com/google/adk-js',
          isRedirectUri: false,
        },
      ],
      supports: [],
      hasSearchEntryPoint: true,
    },
  ];

  console.log('=== [TS-6 Part A] 단일 데이터 -> 요약+상세 Exploration Card 생성 및 임시 저장 검증 ===');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nautilus-ts6-'));
  const card = buildExplorationCardFromState(sampleConfirmedState, sampleGroundings, {
    cardId: '2026-11-25-ts6-tc001-sample',
    createdAt: '2026-11-25',
  });
  const saved = await saveExplorationCardMarkdown(card, tmpDir);
  console.log('Saved sample card to:', saved.filePath);
  console.log('--- Rendered Markdown Preview ---\n' + saved.markdown);

  console.log('=== [TS-6 Part B] ADK FunctionTool에서 세션 상태 기반 Exploration Card 저장 검증 ===');
  let toolSavedPath = '';
  const saveCardTool = new FunctionTool({
    name: 'save_exploration_card',
    description: '현재 확정된 Sonar 세션 상태로부터 Exploration Card Markdown 파일을 생성·저장합니다.',
    parameters: z.object({
      cardId: z.string().describe('카드 파일 식별자(영문 슬러그)'),
    }),
    execute: async ({ cardId }, toolContext) => {
      const state = toolContext?.state.get<SonarSessionState>(SONAR_STATE_KEY);
      if (!state) {
        return { status: 'error', message: 'No sonar_state found in session.' };
      }
      const groundings =
        toolContext?.state.get<ExtractedGrounding[]>('ts3_grounding_records') ?? [];
      const built = buildExplorationCardFromState(state, groundings, {
        cardId,
        createdAt: '2026-11-25',
      });
      const result = await saveExplorationCardMarkdown(built, tmpDir);
      toolSavedPath = result.filePath;
      return {
        status: 'saved',
        filePath: result.filePath,
        selectedTopics: built.selectedDirection.selectedTopics,
      };
    },
  });

  const cardWriterAgent = new LlmAgent({
    name: 'sonar_card_spike',
    model: MODEL,
    instruction:
      '사용자가 Exploration Card 저장을 요청하면 save_exploration_card 도구를 호출해 저장하고, 저장된 핵심 요약(소망, 선택 방향, 이유)만 간결히 안내하세요. 실행 계획이나 로드맵은 작성하지 마세요.',
    tools: [saveCardTool],
  });

  const runner = new InMemoryRunner({ agent: cardWriterAgent, appName: 'ts6_card_tool' });
  const session = await runner.sessionService.createSession({
    appName: 'ts6_card_tool',
    userId: 'ts6_user',
    state: {
      [SONAR_STATE_KEY]: sampleConfirmedState,
      ts3_grounding_records: sampleGroundings,
    },
  });

  const replies: string[] = [];
  for await (const event of runner.runAsync({
    userId: 'ts6_user',
    sessionId: session.id,
    newMessage: {
      role: 'user',
      parts: [{ text: '확정한 내용으로 Exploration Card를 저장해 주세요. cardId는 ts6-adk-tool-sample로 해주세요.' }],
    },
  })) {
    if (event.errorCode || event.errorMessage) {
      throw new Error(`ADK Error ${event.errorCode}: ${event.errorMessage}`);
    }
    if (event.author !== 'user') {
      for (const p of event.content?.parts ?? []) {
        if (p.text) replies.push(p.text);
      }
    }
  }

  console.log('Tool saved path:', toolSavedPath);
  const exists = Boolean(toolSavedPath) && (await fs.stat(toolSavedPath)).size > 0;
  console.log('File exists and non-empty:', exists);
  console.log('Agent reply:\n', replies.join('\n'));

  await fs.rm(tmpDir, { recursive: true, force: true });
  if (!exists) {
    throw new Error('TS-6 Part B failed: card file was not saved by FunctionTool.');
  }
}

main().catch((err) => {
  console.error('Fatal TS-6 error:', err);
  process.exit(1);
});
