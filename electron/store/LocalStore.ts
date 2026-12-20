import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AppSettings,
  AppSettingsPatch,
  AppSettingsPatchSchema,
  AppSettingsSchema,
  DEFAULT_SETTINGS
} from './settingsSchema';

export { DEFAULT_SETTINGS, AppSettingsSchema, AppSettingsPatchSchema };
export type { AppSettings, AppSettingsPatch };

const SETTINGS_FILE = 'settings.json';

/**
 * Atomic local JSON persistence under the configured data directory.
 */
export class LocalStore {
  private readonly rootDir: string;

  constructor(dataDir: string) {
    this.rootDir = path.resolve(dataDir);
  }

  /**
   * Resolves a relative path inside dataDir and rejects path traversal attempts.
   */
  resolveSafePath(relativePath: string): string {
    const target = path.resolve(this.rootDir, relativePath);
    const relative = path.relative(this.rootDir, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Path traversal blocked: ${relativePath}`);
    }
    return target;
  }

  /**
   * Writes JSON atomically using a temporary file in the same directory followed by rename.
   */
  async writeJsonAtomic(relativePath: string, data: unknown): Promise<void> {
    const targetPath = this.resolveSafePath(relativePath);
    const dir = path.dirname(targetPath);
    await fs.mkdir(dir, { recursive: true });

    const suffix = `${process.pid}-${crypto.randomUUID()}.tmp`;
    const tmpPath = `${targetPath}.${suffix}`;
    const serialized = JSON.stringify(data, null, 2) + '\n';

    await fs.writeFile(tmpPath, serialized, 'utf8');
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (error) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Reads and validates JSON against a Zod schema. Returns null if the file does not exist.
   */
  async readJson<T>(relativePath: string, schema: z.ZodType<T>): Promise<T | null> {
    const targetPath = this.resolveSafePath(relativePath);
    try {
      const raw = await fs.readFile(targetPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      return schema.parse(parsed);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Loads persisted settings or returns defaults when settings.json is absent.
   */
  async getSettings(): Promise<AppSettings> {
    const existing = await this.readJson(SETTINGS_FILE, AppSettingsSchema);
    if (existing) {
      return existing;
    }
    return structuredClone(DEFAULT_SETTINGS);
  }

  /**
   * Validates and merges a partial settings update, then persists atomically.
   */
  async updateSettings(patch: AppSettingsPatch): Promise<AppSettings> {
    const validPatch = AppSettingsPatchSchema.parse(patch);
    const current = await this.getSettings();

    const merged: AppSettings = {
      ...current,
      ...validPatch,
      providers: {
        ...current.providers,
        ...(validPatch.providers ?? {})
      },
      models: {
        ...current.models,
        ...(validPatch.models ?? {})
      },
      hotkeys: {
        ...current.hotkeys,
        ...(validPatch.hotkeys ?? {})
      }
    };

    const validated = AppSettingsSchema.parse(merged);
    await this.writeJsonAtomic(SETTINGS_FILE, validated);
    return validated;
  }
}
