import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../electron/store/LocalStore';
import { SessionStore, type SessionRecord } from '../electron/store/SessionStore';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-session-store-'));
  tempDirs.push(dir);
  return dir;
}

function makeSession(id: string, startedAt: string): SessionRecord {
  return {
    id,
    provider: 'openai',
    model: 'gpt-4o-realtime-preview',
    startedAt,
    messages: [
      {
        id: `msg-${id}-1`,
        role: 'user',
        modality: 'text',
        text: `Hello from ${id}`,
        createdAt: startedAt
      }
    ],
    artifactIds: []
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('SessionStore', () => {
  it('saves and loads a Session atomically under data/sessions/<sessionId>.json', async () => {
    const dir = await createTempDataDir();
    const store = new SessionStore(new LocalStore(dir));
    const session = makeSession('sess-001', '2026-01-01T10:00:00.000Z');

    await store.saveSession(session, 50);

    const loaded = await store.getSession('sess-001');
    expect(loaded).toEqual(session);

    const rawPath = path.join(dir, 'sessions', 'sess-001.json');
    const stat = await fs.stat(rawPath);
    expect(stat.isFile()).toBe(true);
  });

  it('enforces configurable retention policy (default 50) keeping the most recent sessions', async () => {
    const dir = await createTempDataDir();
    const store = new SessionStore(new LocalStore(dir));

    for (let i = 1; i <= 55; i += 1) {
      const padded = String(i).padStart(3, '0');
      const timestamp = new Date(Date.UTC(2026, 0, 1, 0, i, 0)).toISOString();
      await store.saveSession(makeSession(`sess-${padded}`, timestamp), 50);
    }

    const remaining = await store.listSessions();
    expect(remaining).toHaveLength(50);
    expect(remaining[0].id).toBe('sess-055');
    expect(remaining[49].id).toBe('sess-006');

    expect(await store.getSession('sess-001')).toBeNull();
    expect(await store.getSession('sess-005')).toBeNull();
    expect(await store.getSession('sess-006')).not.toBeNull();
  }, 15000);

  it('removes artifacts of pruned sessions but never touches notes, records, thumbnails, or personalities', async () => {
    const dir = await createTempDataDir();
    const store = new SessionStore(new LocalStore(dir));

    const protectedDirs = ['notes', 'records', 'thumbnails', 'personalities'];
    for (const sub of protectedDirs) {
      await fs.mkdir(path.join(dir, sub), { recursive: true });
      await fs.writeFile(path.join(dir, sub, 'keep.txt'), 'important', 'utf8');
    }

    // Create artifact folder for old session
    await fs.mkdir(path.join(dir, 'artifacts', 'sess-old'), { recursive: true });
    await fs.writeFile(path.join(dir, 'artifacts', 'sess-old', 'art-1.json'), '{}', 'utf8');

    await store.saveSession(makeSession('sess-old', '2026-01-01T00:01:00.000Z'), 2);
    await store.saveSession(makeSession('sess-mid', '2026-01-01T00:02:00.000Z'), 2);
    await store.saveSession(makeSession('sess-new', '2026-01-01T00:03:00.000Z'), 2);

    expect(await store.getSession('sess-old')).toBeNull();
    await expect(fs.stat(path.join(dir, 'artifacts', 'sess-old'))).rejects.toThrow();

    for (const sub of protectedDirs) {
      const content = await fs.readFile(path.join(dir, sub, 'keep.txt'), 'utf8');
      expect(content).toBe('important');
    }
  });
});
