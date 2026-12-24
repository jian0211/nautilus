import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const SKILL_NAMES = [
  'find-what-i-want',
  'sharpen-my-goal',
  'map-my-steps',
  'learn-from-my-goal',
] as const;
export type SkillName = (typeof SKILL_NAMES)[number];

/** 이름이 맞고 내용이 있는 스킬만 돌려준다. 빈 지침으로 대화가 시작되지 않게 한다. */
export async function readSkill(dir: string, name: SkillName): Promise<string> {
  const content = await fs.readFile(path.join(dir, name, 'SKILL.md'), 'utf-8');
  const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(content) ?? [];
  if (!frontmatter.split('\n').includes(`name: ${name}`) || !body.trim()) {
    throw new Error(`스킬 파일이 올바르지 않습니다: ${name}`);
  }
  return body.trim();
}

export async function checkSkills(dir: string): Promise<void> {
  for (const name of SKILL_NAMES) await readSkill(dir, name);
}

export function skillsDirFromEnv(): string {
  const dir = process.env.WAYFINDER_SKILLS_DIR;
  if (!dir || !path.isAbsolute(dir)) {
    throw new Error('WAYFINDER_SKILLS_DIR은 절대 경로여야 합니다.');
  }
  return dir;
}
