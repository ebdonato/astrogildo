import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { SessionStore } from '../electron/store/SessionStore';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-notes-records-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('NotesRecordsStore', () => {
  it('creates, updates, lists, and deletes Notes atomically under data/notes/<noteId>.json', async () => {
    const dir = await createTempDataDir();
    const store = new NotesRecordsStore(new LocalStore(dir));

    const created = await store.upsertNote({
      id: 'note-1',
      title: 'Ideias de Vídeo',
      content: '# Roteiro\n- Intro\n- Demo'
    });

    expect(created.id).toBe('note-1');
    expect(created.title).toBe('Ideias de Vídeo');
    expect(created.content).toBe('# Roteiro\n- Intro\n- Demo');
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();

    const fileExists = await fs
      .stat(path.join(dir, 'notes', 'note-1.json'))
      .then(() => true)
      .catch(() => false);
    expect(fileExists).toBe(true);

    const updated = await store.upsertNote({
      id: 'note-1',
      title: 'Ideias de Vídeo v2',
      content: '# Roteiro Atualizado'
    });
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.title).toBe('Ideias de Vídeo v2');

    const listed = await store.listNotes();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.title).toBe('Ideias de Vídeo v2');

    const deleted = await store.deleteNote('note-1');
    expect(deleted).toBe(true);
    expect(await store.listNotes()).toHaveLength(0);
    expect(await store.deleteNote('note-1')).toBe(false);
  });

  it('creates, updates, lists, and deletes Records (kv and table) under data/records/<recordId>.json', async () => {
    const dir = await createTempDataDir();
    const store = new NotesRecordsStore(new LocalStore(dir));

    const kvRecord = await store.upsertRecord({
      id: 'rec-kv',
      title: 'Configurações do Canal',
      kind: 'kv',
      entries: [
        { key: 'Nome', value: 'Astrogildo Tech' },
        { key: 'Frequência', value: '2x por semana' }
      ]
    });

    const tableRecord = await store.upsertRecord({
      id: 'rec-table',
      title: 'Pauta de Episódios',
      kind: 'table',
      columns: ['Episódio', 'Status'],
      rows: [{ Episódio: 'EP01', Status: 'Publicado' }]
    });

    expect(kvRecord.entries).toHaveLength(2);
    expect(tableRecord.columns).toEqual(['Episódio', 'Status']);
    expect(tableRecord.rows).toHaveLength(1);

    const listed = await store.listRecords();
    expect(listed).toHaveLength(2);

    expect(await store.deleteRecord('rec-kv')).toBe(true);
    expect(await store.listRecords()).toHaveLength(1);
  });

  it('rejects path traversal in noteId and recordId', async () => {
    const dir = await createTempDataDir();
    const store = new NotesRecordsStore(new LocalStore(dir));

    await expect(
      store.upsertNote({ id: '../escape', title: 'Bad', content: 'Bad' })
    ).rejects.toThrow();
    await expect(store.deleteRecord('..\\escape')).rejects.toThrow();
  });

  it('never deletes notes or records when SessionStore applies retention', async () => {
    const dir = await createTempDataDir();
    const localStore = new LocalStore(dir);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const sessionStore = new SessionStore(localStore);

    await notesRecordsStore.upsertNote({
      id: 'keep-note',
      title: 'Persistente',
      content: 'Conteúdo'
    });
    await notesRecordsStore.upsertRecord({
      id: 'keep-record',
      title: 'Tabela Persistente',
      kind: 'kv',
      entries: [{ key: 'k', value: 'v' }]
    });

    for (let i = 1; i <= 3; i += 1) {
      await sessionStore.saveSession(
        {
          id: `sess-${i}`,
          provider: 'openai',
          model: 'gpt-4o-realtime-preview',
          startedAt: new Date(2026, 0, i).toISOString(),
          messages: [],
          artifactIds: []
        },
        1
      );
    }

    expect(await notesRecordsStore.listNotes()).toHaveLength(1);
    expect(await notesRecordsStore.listRecords()).toHaveLength(1);
  });
});
