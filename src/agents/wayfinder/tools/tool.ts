import type { z } from 'zod';

export interface Tool {
  name: string;
  description: string;
  /** 모델에 보내는 입력 모양. 길이와 형식의 최종 검사는 실행 함수가 한다. */
  parameters: z.ZodObject;
  execute: (input: unknown) => Promise<object | string>;
}
