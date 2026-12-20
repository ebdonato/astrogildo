import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

export const SecretsStatusSchema = z
  .object({
    openai: z.boolean(),
    gemini: z.boolean(),
    exa: z.boolean(),
    brave: z.boolean()
  })
  .strict();

export type SecretsStatus = z.infer<typeof SecretsStatusSchema>;

export type SecretKeyName =
  | 'OPENAI_API_KEY'
  | 'GEMINI_API_KEY'
  | 'EXA_API_KEY'
  | 'BRAVE_API_KEY'
  | 'OPENAI_REALTIME_MODEL'
  | 'OPENAI_IMAGE_MODEL'
  | 'GEMINI_LIVE_MODEL'
  | 'GEMINI_IMAGE_MODEL';

function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    const normalized = value.trim();
    if (normalized.length > 0) {
      result[key] = normalized;
    }
  }

  return result;
}

/**
 * Main-process-only manager for `.env.local` API keys and model overrides.
 * Never exposes raw secret values to the Renderer; only boolean status flags are returned.
 */
export class SecretsManager {
  private readonly envFilePath: string;
  private secrets: Record<string, string> = {};

  constructor(envFilePath: string) {
    this.envFilePath = path.resolve(envFilePath);
  }

  async reload(): Promise<SecretsStatus> {
    try {
      const content = await fs.readFile(this.envFilePath, 'utf8');
      this.secrets = parseDotEnv(content);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.secrets = {};
      } else {
        throw error;
      }
    }
    return this.getStatus();
  }

  getStatus(): SecretsStatus {
    return {
      openai: Boolean(this.secrets.OPENAI_API_KEY),
      gemini: Boolean(this.secrets.GEMINI_API_KEY),
      exa: Boolean(this.secrets.EXA_API_KEY),
      brave: Boolean(this.secrets.BRAVE_API_KEY)
    };
  }

  /**
   * Main-process-only accessor for a specific secret or env override.
   */
  getSecret(key: SecretKeyName): string | undefined {
    return this.secrets[key];
  }

  /**
   * Returns model overrides defined in `.env.local`, if any.
   */
  getModelOverrides(): Partial<Record<'openaiRealtime' | 'openaiImage' | 'geminiLive' | 'geminiImage', string>> {
    return {
      ...(this.secrets.OPENAI_REALTIME_MODEL ? { openaiRealtime: this.secrets.OPENAI_REALTIME_MODEL } : {}),
      ...(this.secrets.OPENAI_IMAGE_MODEL ? { openaiImage: this.secrets.OPENAI_IMAGE_MODEL } : {}),
      ...(this.secrets.GEMINI_LIVE_MODEL ? { geminiLive: this.secrets.GEMINI_LIVE_MODEL } : {}),
      ...(this.secrets.GEMINI_IMAGE_MODEL ? { geminiImage: this.secrets.GEMINI_IMAGE_MODEL } : {})
    };
  }
}
