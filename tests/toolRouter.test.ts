import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { ToolRouter, type ArtifactEvent } from '../electron/tools/ToolRouter';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-tool-router-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('ToolRouter', () => {
  it('routes create_artifact and update_progress, persisting artifacts and emitting artifact:event', async () => {
    const dir = await createTempDataDir();
    const localStore = new LocalStore(dir);
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);

    const events: ArtifactEvent[] = [];
    const workingStates: boolean[] = [];

    const router = new ToolRouter({
      artifactStore,
      notesRecordsStore,
      onWorkingStateChange: (working) => workingStates.push(working)
    });
    router.onArtifactEvent((event) => events.push(event));

    const mdResult = await router.executeTool({
      name: 'create_artifact',
      sessionId: 'sess-1',
      arguments: {
        id: 'art-md',
        type: 'markdown',
        title: 'Checklist',
        content: '- Item 1\n- Item 2'
      }
    });
    expect(mdResult.ok).toBe(true);

    const progResult = await router.executeTool({
      name: 'create_artifact',
      sessionId: 'sess-1',
      arguments: {
        id: 'prog-1',
        type: 'progress',
        title: 'Processando',
        percentage: 10,
        status: 'running',
        message: 'Iniciando'
      }
    });
    expect(progResult.ok).toBe(true);

    const updateResult = await router.executeTool({
      name: 'update_progress',
      sessionId: 'sess-1',
      arguments: {
        artifactId: 'prog-1',
        percentage: 100,
        status: 'completed',
        message: 'Finalizado'
      }
    });
    expect(updateResult.ok).toBe(true);

    expect(events).toHaveLength(3);
    expect(events[0]?.type).toBe('artifact_created');
    expect(events[1]?.type).toBe('artifact_created');
    expect(events[2]?.type).toBe('artifact_updated');
    if (events[2]?.type === 'artifact_updated' && events[2].artifact.type === 'progress') {
      expect(events[2].artifact.percentage).toBe(100);
      expect(events[2].artifact.status).toBe('completed');
    }

    expect(workingStates).toEqual([true, false, true, false, true, false]);
  });

  it('routes save_note, delete_note, upsert_record, and delete_record', async () => {
    const dir = await createTempDataDir();
    const localStore = new LocalStore(dir);
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);

    const events: ArtifactEvent[] = [];
    const router = new ToolRouter({ artifactStore, notesRecordsStore });
    router.onArtifactEvent((event) => events.push(event));

    const noteRes = await router.executeTool({
      name: 'save_note',
      arguments: { id: 'n-1', title: 'Nota', content: 'Texto' }
    });
    expect(noteRes.ok).toBe(true);

    const recRes = await router.executeTool({
      name: 'upsert_record',
      arguments: {
        id: 'r-1',
        title: 'Métricas',
        kind: 'kv',
        entries: [{ key: 'Views', value: '1200' }]
      }
    });
    expect(recRes.ok).toBe(true);

    expect(await notesRecordsStore.listNotes()).toHaveLength(1);
    expect(await notesRecordsStore.listRecords()).toHaveLength(1);

    const delNoteRes = await router.executeTool({
      name: 'delete_note',
      arguments: { id: 'n-1' }
    });
    const delRecRes = await router.executeTool({
      name: 'delete_record',
      arguments: { id: 'r-1' }
    });
    expect(delNoteRes.ok).toBe(true);
    expect(delRecRes.ok).toBe(true);
    expect(await notesRecordsStore.listNotes()).toHaveLength(0);
    expect(await notesRecordsStore.listRecords()).toHaveLength(0);

    expect(events.map((e) => e.type)).toEqual([
      'note_saved',
      'record_saved',
      'note_deleted',
      'record_deleted'
    ]);
  });

  it('restores working state even on invalid arguments or unknown tools', async () => {
    const dir = await createTempDataDir();
    const localStore = new LocalStore(dir);
    const router = new ToolRouter({
      artifactStore: new ArtifactStore(localStore),
      notesRecordsStore: new NotesRecordsStore(localStore),
      onWorkingStateChange: (working) => states.push(working)
    });
    const states: boolean[] = [];

    const unknown = await router.executeTool({
      name: 'non_existent_tool',
      arguments: {}
    });
    expect(unknown.ok).toBe(false);

    const invalid = await router.executeTool({
      name: 'create_artifact',
      sessionId: 'sess-1',
      arguments: { type: 'markdown' } // missing title and content
    });
    expect(invalid.ok).toBe(false);

    expect(states).toEqual([true, false, true, false]);
  });
});
