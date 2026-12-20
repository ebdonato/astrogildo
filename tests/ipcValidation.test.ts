import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DiagnosticsService } from '../electron/diagnostics/DiagnosticsService';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import { SessionStore } from '../electron/store/SessionStore';
import { ThumbnailBoardStore } from '../electron/store/ThumbnailBoardStore';
import { RealtimeOrchestrator } from '../electron/realtime/RealtimeOrchestrator';
import { OpenAIRealtimeAdapter } from '../electron/realtime/OpenAIRealtimeAdapter';
import {
  IPC_CHANNELS,
  IpcMainLike,
  registerIpcHandlers
} from '../electron/ipc/registerIpcHandlers';
import { AvatarRmsSchema } from '../electron/ipc/schemas';

class FakeIpcMain implements IpcMainLike {
  private readonly handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown>();

  handle(
    channel: string,
    listener: (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown
  ): void {
    this.handlers.set(channel, listener);
  }

  async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const handler = this.handlers.get(channel);
    if (!handler) {
      throw new Error(`No handler registered for channel: ${channel}`);
    }
    return handler({}, ...args);
  }

  registeredChannels(): string[] {
    return Array.from(this.handlers.keys());
  }
}

describe('IPC Zod validation & handlers', () => {
  let tempDir: string;
  let localStore: LocalStore;
  let artifactStore: ArtifactStore;
  let notesRecordsStore: NotesRecordsStore;
  let secretsManager: SecretsManager;
  let sessionStore: SessionStore;
  let thumbnailBoardStore: ThumbnailBoardStore;
  let orchestrator: RealtimeOrchestrator;
  let diagnosticsService: DiagnosticsService;
  let openExternalSpy: ReturnType<typeof vi.fn<(uri: string) => Promise<void>>>;
  let ipcMain: FakeIpcMain;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-ipc-'));
    localStore = new LocalStore(tempDir);
    artifactStore = new ArtifactStore(localStore);
    notesRecordsStore = new NotesRecordsStore(localStore);
    secretsManager = new SecretsManager(path.join(tempDir, '.env.local'));
    await secretsManager.reload();
    sessionStore = new SessionStore(localStore);
    thumbnailBoardStore = new ThumbnailBoardStore(localStore);
    orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter: new OpenAIRealtimeAdapter()
    });
    openExternalSpy = vi.fn(async () => {});
    diagnosticsService = new DiagnosticsService({
      secretsManager,
      detectUac: async () => ({
        level: 'standard',
        label: 'Usuário Padrão',
        uipiImpact: 'ElevatedWindowBlock'
      }),
      getMicAccessStatus: () => 'granted',
      openExternal: openExternalSpy
    });
    ipcMain = new FakeIpcMain();
    registerIpcHandlers({
      ipcMain,
      localStore,
      secretsManager,
      diagnosticsService,
      orchestrator,
      artifactStore,
      notesRecordsStore,
      thumbnailBoardStore,
      copyPngToClipboard: async () => {},
      exportPngWithDialog: async (buffer, defaultName) => {
        const dest = path.join(tempDir, defaultName);
        await fs.writeFile(dest, buffer);
        return dest;
      }
    });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('registers all expected settings, secrets, and diagnostics IPC channels', () => {
    expect(ipcMain.registeredChannels()).toEqual(
      expect.arrayContaining([
        IPC_CHANNELS.SETTINGS_GET,
        IPC_CHANNELS.SETTINGS_UPDATE,
        IPC_CHANNELS.SECRETS_STATUS,
        IPC_CHANNELS.SECRETS_RELOAD,
        IPC_CHANNELS.DIAGNOSTICS_RUN,
        IPC_CHANNELS.DIAGNOSTICS_OPEN_MIC_SETTINGS
      ])
    );
  });

  it('returns settings via settings:get and rejects unexpected arguments', async () => {
    const settings = await ipcMain.invoke(IPC_CHANNELS.SETTINGS_GET);
    expect(settings).toMatchObject({
      providers: { voice: 'openai', image: 'openai', search: 'disabled' },
      autoOpenOnArtifact: true
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_GET, { unexpected: true })
    ).rejects.toThrow();
  });

  it('validates settings:update strictly and rejects invalid or unknown fields', async () => {
    const updated = await ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
      providers: { search: 'brave' },
      autoOpenOnArtifact: false
    });

    expect(updated).toMatchObject({
      providers: { voice: 'openai', image: 'openai', search: 'brave' },
      autoOpenOnArtifact: false
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, 'not-an-object')
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
        providers: { voice: 'invalid-provider' }
      })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
        extraMaliciousKey: 123
      })
    ).rejects.toThrow();
  });

  it('returns only boolean secrets status on secrets:status and secrets:reload', async () => {
    expect(await ipcMain.invoke(IPC_CHANNELS.SECRETS_STATUS)).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: false
    });

    await fs.writeFile(
      path.join(tempDir, '.env.local'),
      'OPENAI_API_KEY=sk-live-secret\nEXA_API_KEY=exa-key\n',
      'utf8'
    );

    const reloaded = await ipcMain.invoke(IPC_CHANNELS.SECRETS_RELOAD);
    expect(reloaded).toEqual({
      openai: true,
      gemini: false,
      exa: true,
      brave: false
    });
    expect(JSON.stringify(reloaded)).not.toContain('sk-live-secret');

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SECRETS_RELOAD, { force: 'invalid-arg' })
    ).rejects.toThrow();
  });

  it('registers session and voice channels and rejects invalid Zod payloads', async () => {
    expect(ipcMain.registeredChannels()).toEqual(
      expect.arrayContaining([
        IPC_CHANNELS.SESSION_START,
        IPC_CHANNELS.SESSION_STOP,
        IPC_CHANNELS.SESSION_SEND_TEXT,
        IPC_CHANNELS.SESSION_GET_STATE,
        IPC_CHANNELS.VOICE_SET_MODE,
        IPC_CHANNELS.VOICE_SET_MUTED
      ])
    );

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SESSION_SEND_TEXT, { text: '' })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.VOICE_SET_MODE, { mode: 'invalid_mode' })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.VOICE_SET_MUTED, { muted: 'yes' })
    ).rejects.toThrow();

    const mutedState = await ipcMain.invoke(IPC_CHANNELS.VOICE_SET_MUTED, { muted: true });
    expect(mutedState).toMatchObject({ muted: true });

    const modeState = await ipcMain.invoke(IPC_CHANNELS.VOICE_SET_MODE, { mode: 'toggle' });
    expect(modeState).toMatchObject({ voiceInputMode: 'toggle' });
  });

  it('validates diagnostics:run and diagnostics:openMicSettings with Zod', async () => {
    const report = await ipcMain.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN);
    expect(report).toMatchObject({
      uac: { level: 'standard' },
      microphone: { status: 'granted' },
      secrets: { openai: false, gemini: false, exa: false, brave: false }
    });

    const withDevices = await ipcMain.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN, {
      devices: [{ deviceId: 'default', label: 'Microfone USB' }]
    });
    expect(withDevices).toMatchObject({
      microphone: {
        status: 'granted',
        devices: [{ deviceId: 'default', label: 'Microfone USB' }]
      }
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN, { invalidField: true })
    ).rejects.toThrow();

    const micRes = await ipcMain.invoke(IPC_CHANNELS.DIAGNOSTICS_OPEN_MIC_SETTINGS);
    expect(micRes).toEqual({ ok: true });
    expect(openExternalSpy).toHaveBeenCalledWith('ms-settings:privacy-microphone');

    await expect(
      ipcMain.invoke(IPC_CHANNELS.DIAGNOSTICS_OPEN_MIC_SETTINGS, 'unexpected')
    ).rejects.toThrow();
  });

  it('validates personalities:list, personalities:save, and personalities:delete with Zod and applies active changes', async () => {
    expect(ipcMain.registeredChannels()).toEqual(
      expect.arrayContaining([
        IPC_CHANNELS.PERSONALITIES_LIST,
        IPC_CHANNELS.PERSONALITIES_SAVE,
        IPC_CHANNELS.PERSONALITIES_DELETE
      ])
    );

    const initialList = (await ipcMain.invoke(IPC_CHANNELS.PERSONALITIES_LIST)) as Array<{
      slug: string;
    }>;
    expect(initialList.map((p) => p.slug)).toEqual([
      'default',
      'grumpy',
      'lazy',
      'super-optimistic',
      'sarcastic'
    ]);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.PERSONALITIES_SAVE, { slug: '../bad', content: '# Bad' })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.PERSONALITIES_SAVE, { slug: 'default', content: '# Override' })
    ).rejects.toThrow(/somente leitura/i);

    const saved = await ipcMain.invoke(IPC_CHANNELS.PERSONALITIES_SAVE, {
      slug: 'mentor',
      content: '# Mentor\n\nExplique passo a passo.'
    });
    expect(saved).toMatchObject({
      slug: 'mentor',
      title: 'Mentor',
      source: 'custom',
      readOnly: false
    });

    // Select custom personality in settings, then delete it -> resets settings.personality to 'default'
    await ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, { personality: 'mentor' });
    const delRes = await ipcMain.invoke(IPC_CHANNELS.PERSONALITIES_DELETE, { slug: 'mentor' });
    expect(delRes).toEqual({ slug: 'mentor', deleted: true });

    const settingsAfterDelete = await ipcMain.invoke(IPC_CHANNELS.SETTINGS_GET);
    expect(settingsAfterDelete).toMatchObject({ personality: 'default' });
  });

  it('validates notes and records CRUD IPC channels with Zod', async () => {
    const note = await ipcMain.invoke(IPC_CHANNELS.NOTES_UPSERT, {
      id: 'n-ipc',
      title: 'Nota IPC',
      content: '# Conteúdo'
    });
    expect(note).toMatchObject({ id: 'n-ipc', title: 'Nota IPC' });

    const notes = await ipcMain.invoke(IPC_CHANNELS.NOTES_LIST);
    expect(notes).toHaveLength(1);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.NOTES_UPSERT, { title: '', content: 'x' })
    ).rejects.toThrow();

    const deletedNote = await ipcMain.invoke(IPC_CHANNELS.NOTES_DELETE, { id: 'n-ipc' });
    expect(deletedNote).toEqual({ deleted: true, id: 'n-ipc' });

    const record = await ipcMain.invoke(IPC_CHANNELS.RECORDS_UPSERT, {
      id: 'r-ipc',
      title: 'Registro IPC',
      kind: 'kv',
      entries: [{ key: 'Canal', value: 'Astrogildo' }]
    });
    expect(record).toMatchObject({ id: 'r-ipc', title: 'Registro IPC' });

    const records = await ipcMain.invoke(IPC_CHANNELS.RECORDS_LIST);
    expect(records).toHaveLength(1);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.RECORDS_DELETE, { id: '../bad' })
    ).rejects.toThrow();

    const deletedRecord = await ipcMain.invoke(IPC_CHANNELS.RECORDS_DELETE, { id: 'r-ipc' });
    expect(deletedRecord).toEqual({ deleted: true, id: 'r-ipc' });
  });

  it('validates artifacts:menuSelect and artifacts:list with Zod', async () => {
    await expect(
      ipcMain.invoke(IPC_CHANNELS.ARTIFACTS_MENU_SELECT, { artifactId: '', optionId: 'a' })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.ARTIFACTS_LIST, { sessionId: '../bad' })
    ).rejects.toThrow();

    const list = await ipcMain.invoke(IPC_CHANNELS.ARTIFACTS_LIST, { sessionId: 'sess-1' });
    expect(list).toEqual([]);
  });

  it('validates thumbnails:getBoard, thumbnails:revert, thumbnails:export, and thumbnails:copy with Zod', async () => {
    const emptyBoard = await ipcMain.invoke(IPC_CHANNELS.THUMBNAILS_GET_BOARD);
    expect(emptyBoard).toEqual({ nextNumber: 1, cards: [] });

    await thumbnailBoardStore.createThumbnail({
      title: 'Thumb 1',
      prompt: 'v1',
      provider: 'openai',
      imageBuffer: Buffer.from('png-1')
    });
    await thumbnailBoardStore.editThumbnail({
      target: 1,
      prompt: 'v2',
      provider: 'gemini',
      imageBuffer: Buffer.from('png-2')
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.THUMBNAILS_REVERT, { number: 0, versionId: 'v1' })
    ).rejects.toThrow();

    const revertedBoard = await ipcMain.invoke(IPC_CHANNELS.THUMBNAILS_REVERT, {
      number: 1,
      versionId: 'v1'
    });
    expect(revertedBoard).toMatchObject({
      nextNumber: 2,
      cards: [{ number: 1, currentVersionId: 'v1' }]
    });

    const exported = await ipcMain.invoke(IPC_CHANNELS.THUMBNAILS_EXPORT, { number: 1 });
    expect(exported).toMatchObject({ exported: true });

    const copied = await ipcMain.invoke(IPC_CHANNELS.THUMBNAILS_COPY, { number: 1 });
    expect(copied).toEqual({ copied: true });
  });

  it('validates window:* and app:quit IPC channels with Zod', async () => {
    const showMain = vi.fn(async () => {});
    const hideToMascot = vi.fn(async () => {});
    const setMascotIgnoreMouse = vi.fn();
    const moveMascotWindow = vi.fn(async (x: number, y: number) => ({
      x,
      y,
      displayId: 1
    }));
    const quit = vi.fn();

    registerIpcHandlers({
      ipcMain,
      localStore,
      secretsManager,
      diagnosticsService,
      windowManager: {
        showMainWindow: showMain,
        hideToMascot,
        setMascotIgnoreMouse,
        moveMascotWindow,
        quit
      }
    });

    await expect(ipcMain.invoke(IPC_CHANNELS.WINDOW_SHOW_MAIN)).resolves.toEqual({ ok: true });
    expect(showMain).toHaveBeenCalledTimes(1);

    await expect(ipcMain.invoke(IPC_CHANNELS.WINDOW_HIDE_TO_MASCOT)).resolves.toEqual({ ok: true });
    expect(hideToMascot).toHaveBeenCalledTimes(1);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.WINDOW_MASCOT_SET_IGNORE_MOUSE, { ignore: false })
    ).resolves.toEqual({ ok: true });
    expect(setMascotIgnoreMouse).toHaveBeenCalledWith(false);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.WINDOW_MASCOT_SET_IGNORE_MOUSE, { ignore: 'yes' })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.WINDOW_MASCOT_MOVE, { x: 100, y: 200, persist: true })
    ).resolves.toEqual({ x: 100, y: 200, displayId: 1 });
    expect(moveMascotWindow).toHaveBeenCalledWith(100, 200, true);

    await expect(
      ipcMain.invoke(IPC_CHANNELS.WINDOW_MASCOT_MOVE, { x: 'bad', y: 200 })
    ).rejects.toThrow();

    await expect(ipcMain.invoke(IPC_CHANNELS.APP_QUIT)).resolves.toEqual({ ok: true });
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it('validates computerUse:getState, computerUse:setEnabled, and computerUse:testWorker with Zod', async () => {
    const { ComputerUseBridge } = await import('../electron/windows/ComputerUseBridge');
    const { EventEmitter } = await import('node:events');
    const { PassThrough } = await import('node:stream');

    const bridge = new ComputerUseBridge({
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
          const cmd = JSON.parse(line) as { id: string; action: string };
          proc.stdout.write(
            `${JSON.stringify({ id: cmd.id, ok: true, data: { uiaAvailable: true, pid: 99 } })}\n`
          );
        });
        return proc;
      }
    });

    const localIpc = new FakeIpcMain();
    registerIpcHandlers({
      ipcMain: localIpc,
      localStore,
      secretsManager,
      diagnosticsService,
      computerUseBridge: bridge
    });

    expect(await localIpc.invoke('computerUse:getState')).toEqual({
      enabled: false,
      workerRunning: false,
      lastError: null
    });

    await expect(
      localIpc.invoke('computerUse:setEnabled', { enabled: 'yes' })
    ).rejects.toThrow();

    await expect(
      localIpc.invoke('computerUse:setEnabled', { enabled: true, extra: 1 })
    ).rejects.toThrow();

    const enabledState = await localIpc.invoke('computerUse:setEnabled', { enabled: true });
    expect(enabledState).toEqual({
      enabled: true,
      workerRunning: true,
      lastError: null
    });

    const workerDiag = await localIpc.invoke('computerUse:testWorker');
    expect(workerDiag).toMatchObject({ status: 'ready' });

    await expect(
      localIpc.invoke('computerUse:testWorker', { unexpected: true })
    ).rejects.toThrow();

    await bridge.dispose();
  });

  it('validates AvatarRmsSchema within [0, 1]', () => {
    expect(AvatarRmsSchema.parse(0)).toBe(0);
    expect(AvatarRmsSchema.parse(0.42)).toBe(0.42);
    expect(AvatarRmsSchema.parse(1)).toBe(1);
    expect(() => AvatarRmsSchema.parse(-0.1)).toThrow();
    expect(() => AvatarRmsSchema.parse(1.1)).toThrow();
    expect(() => AvatarRmsSchema.parse(Number.NaN)).toThrow();
  });
});
