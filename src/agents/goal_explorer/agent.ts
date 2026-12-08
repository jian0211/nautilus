import { AgentTool, LlmAgent } from '@google/adk';
import { buildGoalExplorerInstruction } from './instruction.js';
import { goalExplorerTools } from './tools/index.js';
import { webResearcherAgent } from './web_researcher.subagent.js';

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-flash-latest';

/**
 * Nautilus 목표 탐색 에이전트 (goal_explorer).
 *
 * 아키텍처 (TS-1~TS-6 검증 확정안):
 * - 단일 Stateful 오케스트레이터 LlmAgent
 * - 동적 InstructionProvider (현재 단계 + 4가지 세션 상태 주입)
 * - 코드 가드 기반 상태 머신 & Exploration Report FunctionTools (S1, S2, S4)
 * - GOOGLE_SEARCH 전용 서브 에이전트를 AgentTool로 연결 + afterModelCallback 자동 출처 전파 (S3)
 */
export const rootAgent = new LlmAgent({
  name: 'goal_explorer',
  model: MODEL,
  description:
    'Nautilus Goal Explorer — 개인의 막연한 소망을 탐색하고 자기 이해를 바탕으로 성장 방향을 선택해 구조화된 탐색 결과 요약을 생성하는 에이전트',
  instruction: buildGoalExplorerInstruction,
  tools: [
    new AgentTool({ agent: webResearcherAgent }),
    ...goalExplorerTools,
  ],
});
