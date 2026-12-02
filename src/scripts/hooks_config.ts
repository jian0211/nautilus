import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';

export const HOOKS_CONFIG_REL_PATH = '.agents/hooks.json';

const BlockedCommandPatternSchema = z.object({
  id: z.string().min(1),
  pattern: z.string().min(1),
  reason: z.string().min(1),
});

const BlockedFilePatternSchema = z.object({
  id: z.string().min(1),
  pattern: z.string().min(1),
  allowExact: z.array(z.string().min(1)).optional(),
  reason: z.string().min(1),
});

export const HooksConfigSchema = z.object({
  version: z.literal(1),
  blockedCommandPatterns: z.array(BlockedCommandPatternSchema),
  blockedFilePatterns: z.array(BlockedFilePatternSchema),
  protectedConfigPaths: z.array(z.string().min(1)),
});

export type HooksConfig = z.infer<typeof HooksConfigSchema>;

export interface CompiledCommandRule {
  id: string;
  regex: RegExp;
  reason: string;
}

export interface CompiledFileRule {
  id: string;
  regex: RegExp;
  allowExactLower: Set<string>;
  reason: string;
}

export interface CompiledHooksConfig {
  version: 1;
  blockedCommandPatterns: CompiledCommandRule[];
  blockedFilePatterns: CompiledFileRule[];
  protectedConfigPaths: string[];
}

export type LoadHooksConfigResult =
  | { ok: true; config: CompiledHooksConfig }
  | { ok: false; error: string };

export interface RuleMatch {
  id: string;
  reason: string;
}

export function normalizeRepoPath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
}

export async function loadHooksConfig(rootDir: string): Promise<LoadHooksConfigResult> {
  const absPath = path.join(rootDir, HOOKS_CONFIG_REL_PATH);
  let rawText: string;
  try {
    rawText = await fs.readFile(absPath, 'utf8');
  } catch {
    return { ok: false, error: `${HOOKS_CONFIG_REL_PATH} 파일을 읽을 수 없습니다.` };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err: unknown) {
    return {
      ok: false,
      error: `${HOOKS_CONFIG_REL_PATH} JSON 파싱 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const zodResult = HooksConfigSchema.safeParse(parsedJson);
  if (!zodResult.success) {
    return {
      ok: false,
      error: `${HOOKS_CONFIG_REL_PATH} 스키마 위반: ${zodResult.error.issues
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ')}`,
    };
  }

  const data = zodResult.data;
  const blockedCommandPatterns: CompiledCommandRule[] = [];
  for (const rule of data.blockedCommandPatterns) {
    try {
      blockedCommandPatterns.push({
        id: rule.id,
        regex: new RegExp(rule.pattern, 'i'),
        reason: rule.reason,
      });
    } catch (err: unknown) {
      return {
        ok: false,
        error: `blockedCommandPatterns[${rule.id}] 잘못된 정규식: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const blockedFilePatterns: CompiledFileRule[] = [];
  for (const rule of data.blockedFilePatterns) {
    try {
      blockedFilePatterns.push({
        id: rule.id,
        regex: new RegExp(rule.pattern, 'i'),
        allowExactLower: new Set(
          (rule.allowExact ?? []).map((item) => normalizeRepoPath(item).toLowerCase()),
        ),
        reason: rule.reason,
      });
    } catch (err: unknown) {
      return {
        ok: false,
        error: `blockedFilePatterns[${rule.id}] 잘못된 정규식: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  const protectedConfigPaths = data.protectedConfigPaths.map((entry) => normalizeRepoPath(entry));

  return {
    ok: true,
    config: {
      version: data.version,
      blockedCommandPatterns,
      blockedFilePatterns,
      protectedConfigPaths,
    },
  };
}

export function matchBlockedCommand(
  config: CompiledHooksConfig,
  command: string,
): RuleMatch | null {
  for (const rule of config.blockedCommandPatterns) {
    if (rule.regex.test(command)) {
      return { id: rule.id, reason: rule.reason };
    }
  }
  return null;
}

export function matchBlockedFile(
  config: CompiledHooksConfig,
  relPath: string,
): RuleMatch | null {
  const normalized = normalizeRepoPath(relPath);
  const normalizedLower = normalized.toLowerCase();

  for (const rule of config.blockedFilePatterns) {
    if (rule.allowExactLower.has(normalizedLower)) {
      continue;
    }
    if (rule.regex.test(normalized)) {
      return { id: rule.id, reason: rule.reason };
    }
  }
  return null;
}

export function isProtectedConfigPath(config: CompiledHooksConfig, relPath: string): boolean {
  const normalized = normalizeRepoPath(relPath);
  for (const entry of config.protectedConfigPaths) {
    if (entry.endsWith('/')) {
      if (normalized.startsWith(entry)) {
        return true;
      }
    } else if (normalized === entry) {
      return true;
    }
  }
  return false;
}
