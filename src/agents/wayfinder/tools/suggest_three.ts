import { z } from 'zod';
import { respond } from './notes_storage.js';
import type { Tool } from './tool.js';

const line = z.string().trim().min(1).max(300);
const PLACES = ['way', 'people', 'standard'] as const;
const inputSchema = z.object({
  vague: line,
  suggestions: z
    .array(
      z.object({
        place: z.enum(PLACES),
        action: line.regex(/기$/, '"…하기"처럼 "기"로 끝내세요.'),
        because: line.transform((text) => text.replace(/^왜냐하면\s*/, '')),
      }),
    )
    .length(3)
    .refine(
      (all) => new Set(all.map((s) => s.place)).size === PLACES.length,
      'way, people, standard에서 하나씩 찾으세요. 한 자리에서만 고르면 골라도 막힌 곳을 알 수 없습니다.',
    ),
  closest: z.number().int().min(1).max(3),
  closestWhy: line,
});

const parameters = z.object({
  vague: z
    .string()
    .describe('사용자가 쓴 흐릿한 낱말과, 무엇을 몰라 흐릿한지 한 문장. 굵은 글씨 한 곳까지'),
  suggestions: z
    .array(
      z.object({
        place: z
          .string()
          .describe(
            'way(내가 하는 방식) | people(함께하는 사람이나 상황, 그 일 바깥의 사정) | standard(기준이나 마음). 셋을 하나씩',
          ),
        action: z.string().describe('할 것. "…하기"로 끝나는 짧은 말. 마침표 없이'),
        because: z
          .string()
          .describe(
            '이유 한두 문장. "~라고 하셨으니"처럼 들은 말에서 끌어오고 "~일 수 있어서요."로 끝냄',
          ),
      }),
    )
    .describe('막힌 원인을 서로 다르게 본 제안 셋'),
  closest: z.number().int().describe('가장 가까워 보이는 제안의 번호 1~3'),
  closestWhy: z.string().describe('그렇게 본 까닭 한 문장. 사용자의 말에서 찾음'),
});

/** 결론을 먼저, 이유를 바로 이어 쓰는 모양. 매번 같아야 빨리 견줄 수 있다. */
export function executeSuggestThree(input: unknown) {
  return respond(async () => {
    const { vague, suggestions, closest, closestWhy } = inputSchema.parse(input);
    const show = [
      vague,
      ...suggestions.map((s, i) => `**${i + 1}. ${s.action}를 제안드려요.** 왜냐하면 ${s.because}`),
      `저는 **${closest}번**이 가장 가까워 보여요. ${closestWhy}`,
      '어느 쪽이 내 얘기 같으세요? 다 아니면 어디가 다른지만 말해 주세요.',
    ].join('\n\n');
    return {
      status: 'ok' as const,
      show,
      next: 'show를 글자 그대로 답으로 쓰고 다른 말을 덧붙이지 마세요. 사용자가 고르면 정리하지 말고, 그 일이 실제로 있었던 최근 장면을 하나 물으세요.',
    };
  });
}

export const suggestThreeTool: Tool = {
  name: 'suggest_three',
  description:
    '막연한 바람에서 막힌 곳을 찾으려고 서로 다른 제안 세 가지를 만듭니다. 세 가지 제안은 직접 쓰지 말고 이 도구로 만듭니다. 아무것도 저장하지 않습니다.',
  parameters,
  execute: executeSuggestThree,
};
