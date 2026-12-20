import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { LocalStore } from './LocalStore';
import { VoiceProviderSchema } from './settingsSchema';

export const SessionMessageSchema = z
  .object({
    id: z.string().min(1),
    role: z.enum(['user', 'assistant', 'system']),
    modality: z.enum(['voice', 'text']),
    text: z.string(),
    createdAt: z.string().min(1)
  })
  .strict();

export const SessionRecordSchema = z
  .object({
    id: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
    provider: VoiceProviderSchema,
    model: z.string().min(1),
    startedAt: z.string().min(1),
    endedAt: z.string().min(1).optional(),
    messages: z.array(SessionMessageSchema),
    artifactIds: z.array(z.string())
  })
  .strict();

export type SessionMessage = z.infer<typeof SessionMessageSchema>;
export type SessionRecord = z.infer<typeof SessionRecordSchema>;

const SESSIONS_DIR = 'sessions';
const ARTIFACTS_DIR = 'artifacts';
const DEFAULT_RETENTION_COUNT = 50;

/**
 * Persists Session history atomically under `data/sessions/<sessionId>.json`
 * and enforces the configurable retention policy without touching notes, records,
 * thumbnails, or personalities.
 */
export class SessionStore {
  private readonly localStore: LocalStore;

  constructor(localStore: LocalStore) {
    this.localStore = localStore;
  }

  private getSessionRelativePath(sessionId: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
      throw new Error(`Invalid sessionId: ${sessionId}`);
    }
    return path.posix.join(SESSIONS_DIR, `${sessionId}.json`);
  }

  async saveSession(
    session: SessionRecord,
    retentionCount: number = DEFAULT_RETENTION_COUNT
  ): Promise<SessionRecord> {
    const validated = SessionRecordSchema.parse(session);
    const relativePath = this.getSessionRelativePath(validated.id);
    await this.localStore.writeJsonAtomic(relativePath, validated);
    await this.applyRetention(retentionCount);
    return validated;
  }

  async getSession(sessionId: string): Promise<SessionRecord | null> {
    const relativePath = this.getSessionRelativePath(sessionId);
    return this.localStore.readJson(relativePath, SessionRecordSchema);
  }

  async listSessions(): Promise<SessionRecord[]> {
    const sessionsDir = this.localStore.resolveSafePath(SESSIONS_DIR);
    let entries: string[];
    try {
      entries = await fs.readdir(sessionsDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const sessions: SessionRecord[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      const relativePath = path.posix.join(SESSIONS_DIR, entry);
      const parsed = await this.localStore.readJson(relativePath, SessionRecordSchema).catch(() => null);
      if (parsed) {
        sessions.push(parsed);
      }
    }

    sessions.sort((a, b) => {
      const timeDiff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return b.id.localeCompare(a.id);
    });

    return sessions;
  }

  async applyRetention(retentionCount: number = DEFAULT_RETENTION_COUNT): Promise<string[]> {
    const limit = Math.max(1, Math.floor(retentionCount));
    const sessions = await this.listSessions();
    if (sessions.length <= limit) {
      return [];
    }

    const toPrune = sessions.slice(limit);
    const prunedIds: string[] = [];

    for (const oldSession of toPrune) {
      const sessionPath = this.localStore.resolveSafePath(
        this.getSessionRelativePath(oldSession.id)
      );
      await fs.rm(sessionPath, { force: true });

      const artifactDir = this.localStore.resolveSafePath(
        path.posix.join(ARTIFACTS_DIR, oldSession.id)
      );
      await fs.rm(artifactDir, { recursive: true, force: true });

      prunedIds.push(oldSession.id);
    }

    return prunedIds;
  }
}
