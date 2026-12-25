import { z } from 'zod';

export type ErrorCode =
  | 'AGY_NOT_FOUND'
  | 'LOGIN_REQUIRED'
  | 'PERMISSION_MISSING'
  | 'MCP_UNAVAILABLE'
  | 'MODEL_UNKNOWN'
  | 'USAGE_LIMIT'
  | 'TIMEOUT'
  | 'AGY_EXITED'
  | 'BAD_OUTPUT'
  | 'AGY_ERROR';

export interface TurnError {
  code: ErrorCode;
  message: string;
  /** 원인을 알기 어려울 때 접어서 보여 줄 원문 */
  detail?: string;
}

/** agy의 출력 한 줄이 뜻하는 것. agy의 형식은 이 파일만 안다. */
export type AgyEvent =
  | { type: 'init'; conversationId: string }
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; args: Record<string, unknown> }
  | { type: 'result'; ok: boolean; text: string; error: string };

export const THINKING = '생각하고 있어요';
const STATUS: Record<string, string> = {
  load_skill: '어떻게 도울지 정하고 있어요',
  suggest_three: '어디서 막혔는지 짚어 보고 있어요',
  read_goal: '기록을 살펴보고 있어요',
  read_step_file: '앞에서 만든 것을 읽고 있어요',
  search_web: '자료를 찾고 있어요',
};
const SILENT = new Set(['log_clue']);

const lineSchema = z.object({
  event: z.string(),
  conversation_id: z.string().optional(),
  step_update: z
    .object({
      state: z.string().optional(),
      step_type: z.string().optional(),
      tool_name: z.string().optional(),
      text_delta: z.string().optional(),
      tool_info: z.object({ parameters: z.record(z.string(), z.unknown()).optional() }).optional(),
    })
    .optional(),
  result: z
    .object({
      status: z.string(),
      response: z.string().optional(),
      error: z.string().optional(),
    })
    .optional(),
});

/** 모르는 이벤트는 건너뛴다. JSON이 아니거나 모양이 다르면 던진다. */
export function parseAgyLine(line: string): AgyEvent[] {
  const { event, conversation_id, step_update: step, result } = lineSchema.parse(JSON.parse(line));
  if (event === 'init' && conversation_id)
    return [{ type: 'init', conversationId: conversation_id }];
  if (event === 'result' && result) {
    const text = result.response?.trim() ?? '';
    const ok = result.status === 'SUCCESS' && text !== '';
    return [{ type: 'result', ok, text, error: result.error ?? '' }];
  }
  if (event !== 'step_update' || !step) return [];
  if (step.step_type === 'agent_response' && step.text_delta) {
    return [{ type: 'delta', text: step.text_delta }];
  }
  if (step.step_type !== 'tool' || !step.tool_name) return [];
  const name = step.tool_name.replace(/^mcp_wayfinder_/, '');
  const events: AgyEvent[] = SILENT.has(name) ? [] : [{ type: 'status', text: statusText(name) }];
  if (step.state === 'DONE')
    events.push({ type: 'tool', name, args: step.tool_info?.parameters ?? {} });
  return events;
}

function statusText(tool: string): string {
  if (/^(save|update|finish|close|propose|decide|request)_/.test(tool)) return '기록하고 있어요';
  return STATUS[tool] ?? THINKING;
}

export const isMissingConversation = (error: string) => /conversation ".*" not found/.test(error);

/** 허용되지 않은 도구를 agy가 스스로 거절했다. 답에 글이 있어도 저장은 안 됐을 수 있다. */
export const isDenied = (output: string) => /auto-denied|"mcp" permission/i.test(output);

const CAUSES: Array<[RegExp, ErrorCode, string]> = [
  [
    /authentication required|not (?:logged|signed) in|unauthenticated/i,
    'LOGIN_REQUIRED',
    '로그인이 필요해요. 터미널에서 agy를 실행해 로그인한 뒤 다시 시작해 주세요.',
  ],
  [
    /invalid model selection|not recognized as a known model/i,
    'MODEL_UNKNOWN',
    '모델을 찾지 못했어요. 터미널에서 agy models로 이름을 확인해 WAYFINDER_MODEL을 고쳐 주세요.',
  ],
  [
    /quota|rate.?limit|resource.?exhausted|usage limit/i,
    'USAGE_LIMIT',
    '지금 쓸 수 있는 사용량을 다 썼어요. 한도가 풀린 뒤 다시 보내 주세요.',
  ],
];

export const PERMISSION_HELP =
  'agy가 기록 도구를 쓰도록 허용되지 않았어요. ~/.gemini/antigravity-cli/settings.json의 permissions.allow에 "mcp(wayfinder/*)"를 추가한 뒤 다시 시작해 주세요.';

export function explainFailure(output: string): TurnError {
  if (isDenied(output)) return { code: 'PERMISSION_MISSING', message: PERMISSION_HELP };
  const cause = CAUSES.find(([pattern]) => pattern.test(output));
  if (cause) return { code: cause[1], message: cause[2] };
  return {
    code: 'AGY_ERROR',
    message: '답을 받지 못했어요. 다시 보내 보고, 계속되면 다시 시작해 주세요.',
    detail: output.trim().slice(0, 1000) || undefined,
  };
}
