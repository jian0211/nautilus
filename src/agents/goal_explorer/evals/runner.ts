import { InMemoryRunner, type Event } from '@google/adk';
import { rootAgent as goalExplorerAgent } from '../agent.js';
import {
  GOAL_EXPLORER_GROUNDING_STATE_KEY,
  type ExtractedGrounding,
} from '../domain/grounding.js';
import {
  GOAL_EXPLORER_STATE_KEY,
  type GoalExplorerSessionState,
} from '../domain/state.js';
import type { TranscriptTurn } from './judge.js';

export const REQUIRED_REPORT_HEADINGS = [
  '## Summary (사용자용 요약)',
  '## 1. Original Wish',
  '## 2. Context',
  '## 3. Exploration Map',
  '## 4. Discoveries',
  '## 5. Metacognitive Changes',
  '## 6. Selected Direction',
  '## 7. Remaining Questions',
  '## 8. References',
] as const;

export interface MinimalEventLike {
  author?: string;
  content?: {
    parts?: Array<{
      text?: string;
      functionCall?: { name?: string };
    }>;
  };
}

export function extractAssistantReply(events: ReadonlyArray<MinimalEventLike>): string {
  return events
    .filter((e) => e.author !== 'user')
    .flatMap((e) => e.content?.parts ?? [])
    .map((p) => p.text)
    .filter((t): t is string => Boolean(t))
    .join('\n')
    .trim();
}

export function extractToolCalls(events: ReadonlyArray<MinimalEventLike>): string[] {
  return events
    .flatMap((e) => e.content?.parts ?? [])
    .filter((p) => Boolean(p.functionCall))
    .map((p) => p.functionCall?.name ?? 'unknown');
}

export interface SessionRunResult {
  transcript: TranscriptTurn[];
  toolCallsByTurn: Array<{ turn: number; tools: string[] }>;
  assistantReplies: string[];
  finalState: GoalExplorerSessionState | undefined;
  groundings: ExtractedGrounding[];
}

export async function runGoalExplorerSession(options: {
  appName: string;
  userId: string;
  turns: ReadonlyArray<string>;
  label?: string;
  onTurnComplete?: (info: {
    turn: number;
    reply: string;
    tools: string[];
    state: GoalExplorerSessionState | undefined;
  }) => void;
}): Promise<SessionRunResult> {
  const runner = new InMemoryRunner({ agent: goalExplorerAgent, appName: options.appName });
  const session = await runner.sessionService.createSession({
    appName: options.appName,
    userId: options.userId,
  });

  const transcript: TranscriptTurn[] = [];
  const toolCallsByTurn: Array<{ turn: number; tools: string[] }> = [];
  const assistantReplies: string[] = [];
  let finalState: GoalExplorerSessionState | undefined;
  let groundings: ExtractedGrounding[] = [];

  for (const [idx, userMsg] of options.turns.entries()) {
    const turn = idx + 1;
    transcript.push({ turn, role: 'user', text: userMsg });

    const events: Event[] = [];
    for await (const event of runner.runAsync({
      userId: options.userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: userMsg }] },
    })) {
      if (event.errorCode || event.errorMessage) {
        const prefix = options.label ? `[${options.label}] ` : '';
        throw new Error(`${prefix}Turn ${turn} ADK Error ${event.errorCode}: ${event.errorMessage}`);
      }
      events.push(event);
    }

    const reply = extractAssistantReply(events);
    const tools = extractToolCalls(events);

    toolCallsByTurn.push({ turn, tools });
    transcript.push({ turn, role: 'assistant', text: reply });
    assistantReplies.push(reply);

    const updated = await runner.sessionService.getSession({
      appName: options.appName,
      userId: options.userId,
      sessionId: session.id,
    });
    finalState = updated?.state[GOAL_EXPLORER_STATE_KEY] as
      | GoalExplorerSessionState
      | undefined;
    groundings =
      (updated?.state[GOAL_EXPLORER_GROUNDING_STATE_KEY] as ExtractedGrounding[] | undefined) ?? [];

    options.onTurnComplete?.({ turn, reply, tools, state: finalState });
  }

  return { transcript, toolCallsByTurn, assistantReplies, finalState, groundings };
}
