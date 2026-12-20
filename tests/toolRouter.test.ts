import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageProviderService } from '../electron/providers/ImageProvider';
import { WebSearchProvider } from '../electron/providers/WebSearchProvider';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import { ThumbnailBoardStore } from '../electron/store/ThumbnailBoardStore';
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

  it('routes Level 1 ComputerUseMode tools when enabled and blocks them when disabled', async () => {
    const { EventEmitter } = await import('node:events');
    const { PassThrough } = await import('node:stream');
    const { ComputerUseBridge } = await import('../electron/windows/ComputerUseBridge');

    const dir = await createTempDataDir();
    const localStore = new LocalStore(dir);

    const bridge = new ComputerUseBridge({
      captureScreen: async () => ({
        imageBase64: 'ZmFrZQ==',
        mimeType: 'image/png',
        metadata: {
          displayId: 1,
          bounds: { x: 0, y: 0, width: 1920, height: 1080 },
          scaleFactor: 1,
          imageWidth: 1280,
          imageHeight: 720,
          physicalBounds: { x: 0, y: 0, width: 1920, height: 1080 }
        },
        virtualScreen: { x: 0, y: 0, width: 1920, height: 1080 }
      }),
      spawnWorker: () => {
        const proc = Object.assign(new EventEmitter(), {
          stdin: new PassThrough(),
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          kill: () => {
            proc.emit('exit', 0, null);
            return true;
          }
        });
        proc.stdin.on('data', (chunk: Buffer) => {
          const line = chunk.toString('utf8').trim();
          if (!line) return;
          const cmd = JSON.parse(line) as { id: string; action: string; params?: unknown };
          proc.stdout.write(
            `${JSON.stringify({ id: cmd.id, ok: true, data: { action: cmd.action, params: cmd.params } })}\n`
          );
        });
        return proc;
      }
    });

    const router = new ToolRouter({
      artifactStore: new ArtifactStore(localStore),
      notesRecordsStore: new NotesRecordsStore(localStore),
      computerUseBridge: bridge
    });

    const toolNames = router.getToolDefinitions().map((t) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'screenshot',
        'inspect_ui',
        'click',
        'double_click',
        'type_text',
        'press_enter',
        'scroll'
      ])
    );

    const blocked = await router.executeTool({ name: 'type_text', arguments: { text: 'oi' } });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/ComputerUseMode/i);

    await bridge.setEnabled(true);

    expect((await router.executeTool({ name: 'screenshot', arguments: {} })).ok).toBe(true);
    expect((await router.executeTool({ name: 'inspect_ui', arguments: { maxDepth: 2 } })).ok).toBe(true);
    expect((await router.executeTool({ name: 'click', arguments: { x: 640, y: 360 } })).ok).toBe(true);
    expect((await router.executeTool({ name: 'double_click', arguments: { x: 100, y: 200 } })).ok).toBe(true);
    expect((await router.executeTool({ name: 'type_text', arguments: { text: 'ola' } })).ok).toBe(true);
    expect((await router.executeTool({ name: 'press_enter', arguments: {} })).ok).toBe(true);
    expect((await router.executeTool({ name: 'scroll', arguments: { deltaY: -120 } })).ok).toBe(true);

    await bridge.dispose();
  });

  it('routes generate_image, edit_image, create_thumbnail, edit_thumbnail, and revert_thumbnail_version', async () => {
    const dir = await createTempDataDir();
    const envPath = path.join(dir, '.env.local');
    await fs.writeFile(envPath, 'OPENAI_API_KEY=sk-test\n', 'utf8');
    const localStore = new LocalStore(path.join(dir, 'data'));
    const secretsManager = new SecretsManager(envPath);
    await secretsManager.reload();
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const thumbnailBoardStore = new ThumbnailBoardStore(localStore);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ b64_json: Buffer.from('img-gen').toString('base64') }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ b64_json: Buffer.from('img-edit').toString('base64') }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ b64_json: Buffer.from('thumb-v1').toString('base64') }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ b64_json: Buffer.from('thumb-v2').toString('base64') }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const imageProvider = new ImageProviderService({
      localStore,
      secretsManager,
      fetchFn: fetchMock
    });

    const events: ArtifactEvent[] = [];
    const router = new ToolRouter({
      artifactStore,
      notesRecordsStore,
      localStore,
      imageProvider,
      thumbnailBoardStore
    });
    router.onArtifactEvent((event) => events.push(event));

    const genImgRes = await router.executeTool({
      name: 'generate_image',
      sessionId: 'sess-img',
      arguments: { title: 'Astro Cat', prompt: 'Cat in space' }
    });
    expect(genImgRes.ok).toBe(true);
    const genArtifact = genImgRes.data as { id: string; type: string; assetPath: string };
    expect(genArtifact.type).toBe('image');

    const editImgRes = await router.executeTool({
      name: 'edit_image',
      sessionId: 'sess-img',
      arguments: { artifactId: genArtifact.id, prompt: 'Add helmet' }
    });
    expect(editImgRes.ok).toBe(true);

    const createThumbRes = await router.executeTool({
      name: 'create_thumbnail',
      sessionId: 'sess-img',
      arguments: { title: 'Video #1', prompt: 'Shocked dev' }
    });
    expect(createThumbRes.ok).toBe(true);

    const editThumbRes = await router.executeTool({
      name: 'edit_thumbnail',
      sessionId: 'sess-img',
      arguments: { number: '#1', prompt: 'Bigger text' }
    });
    expect(editThumbRes.ok).toBe(true);

    const revertThumbRes = await router.executeTool({
      name: 'revert_thumbnail_version',
      sessionId: 'sess-img',
      arguments: { number: 1, versionId: 'v1' }
    });
    expect(revertThumbRes.ok).toBe(true);

    const board = await thumbnailBoardStore.getBoard();
    expect(board.cards).toHaveLength(1);
    expect(board.cards[0]?.currentVersionId).toBe('v1');
    expect(board.cards[0]?.versions).toHaveLength(2);
    expect(events.filter((e) => e.type === 'thumbnail_board_updated')).toHaveLength(3);
  });

  it('exposes web_search tool definition and routes execution to WebSearchProvider', async () => {
    const dir = await createTempDataDir();
    await fs.writeFile(path.join(dir, '.env.local'), 'EXA_API_KEY=exa-key\n', 'utf8');

    const localStore = new LocalStore(dir);
    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [{ title: 'Astrogildo Docs', url: 'https://example.com', text: 'Local assistant' }]
        }),
        { status: 200 }
      )
    );

    const webSearchProvider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const router = new ToolRouter({
      artifactStore: new ArtifactStore(localStore),
      notesRecordsStore: new NotesRecordsStore(localStore),
      webSearchProvider
    });

    const webSearchDef = router.getToolDefinitions().find((def) => def.name === 'web_search');
    expect(webSearchDef).toBeDefined();
    expect(webSearchDef?.parameters).toMatchObject({
      type: 'object',
      required: ['query']
    });

    // Disabled by default -> graceful structured response
    const disabledRes = await router.executeTool({
      name: 'web_search',
      arguments: { query: 'astrogildo', maxResults: 2 }
    });
    expect(disabledRes.ok).toBe(false);
    expect(disabledRes.error).toMatch(/Configura/i);
    expect(disabledRes.data).toMatchObject({
      ok: false,
      status: 'disabled',
      provider: 'disabled',
      results: []
    });

    // Enable Exa at runtime without recreating router or session
    await localStore.updateSettings({ providers: { search: 'exa' } });
    const okRes = await router.executeTool({
      name: 'web_search',
      arguments: { query: 'astrogildo', maxResults: 2 }
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.data).toMatchObject({
      ok: true,
      status: 'ok',
      provider: 'exa',
      results: [
        {
          title: 'Astrogildo Docs',
          url: 'https://example.com',
          snippet: 'Local assistant'
        }
      ]
    });
  });
});
