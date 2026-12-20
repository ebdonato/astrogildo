import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { DiagnosticsService } from '../electron/diagnostics/DiagnosticsService';
import { IPC_CHANNELS, registerIpcHandlers, type IpcMainLike } from '../electron/ipc/registerIpcHandlers';
import type {
  RealtimeAdapter,
  RealtimeAdapterEvent,
  RealtimeConnectOptions
} from '../electron/realtime/RealtimeAdapter';
import { RealtimeOrchestrator } from '../electron/realtime/RealtimeOrchestrator';
import { LocalStore } from '../electron/store/LocalStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import { SessionStore } from '../electron/store/SessionStore';
import {
  ComputerUseBridge,
  type WorkerProcessLike
} from '../electron/windows/ComputerUseBridge';

class MockWorkerProcess extends EventEmitter implements WorkerProcessLike {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;
  private buffer = '';

  constructor(
    private readonly handler: (
      cmd: { id: string; action: string; params?: unknown },
      proc: MockWorkerProcess
    ) => void
  ) {
    super();
    this.stdin.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const cmd = JSON.parse(trimmed) as { id: string; action: string; params?: unknown };
        this.handler(cmd, this);
      }
    });
  }

  sendResponse(payload: Record<string, unknown>): void {
    this.stdout.write(`${JSON.stringify(payload)}\n`);
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit', 0, null);
    return true;
  }
}

class FakeRealtimeAdapter extends EventEmitter implements RealtimeAdapter {
  readonly provider = 'openai' as const;
  private listener: ((event: RealtimeAdapterEvent) => void) | null = null;

  onEvent(listener: (event: RealtimeAdapterEvent) => void): () => void {
    this.listener = listener;
    return () => {
      this.listener = null;
    };
  }

  emitEvent(event: RealtimeAdapterEvent): void {
    this.listener?.(event);
  }

  async connect(_options: RealtimeConnectOptions): Promise<void> {}
  async disconnect(): Promise<void> {}
  isConnected(): boolean {
    return true;
  }
  sendSessionUpdate(): void {}
  appendAudio(): void {}
  sendAudioChunk(): void {}
  commitAudioAndRespond(): void {}
  cancelResponse(): void {}
  sendText(): void {}
  sendTextMessage(): void {}
  sendToolResult(): void {}
  updateInstructions(): void {}
  setVoiceInputMode(): void {}
}

class FakeIpcMain implements IpcMainLike {
  private readonly handlers = new Map<
    string,
    (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown
  >();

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

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('Voice confirmation & ComputerUse safety IPC', () => {
  it('resolves pending ConfirmationRequest via voice transcript ("confirmar" / "cancelar") in RealtimeOrchestrator', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-voice-conf-'));
    tempDirs.push(tempDir);

    const localStore = new LocalStore(tempDir);
    const sessionStore = new SessionStore(localStore);
    await fs.writeFile(path.join(tempDir, '.env.local'), 'OPENAI_API_KEY=test-key\n', 'utf8');
    const secretsManager = new SecretsManager(path.join(tempDir, '.env.local'));
    await secretsManager.reload();

    const bridge = new ComputerUseBridge({
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          proc.sendResponse({ id: cmd.id, ok: true, data: {} });
        })
    });
    await bridge.setEnabled(true);

    const adapter = new FakeRealtimeAdapter();
    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter,
      computerUseBridge: bridge
    });

    await orchestrator.startSession();

    const confirmPromise = bridge.requestConfirmation({
      action: 'open_app',
      summary: 'Abrir notepad',
      riskReason: 'Nível 2'
    });
    adapter.emitEvent({ type: 'user_transcript', text: 'Confirmar.' });
    await expect(confirmPromise).resolves.toBe(true);

    const cancelPromise = bridge.requestConfirmation({
      action: 'press_hotkey',
      summary: 'Alt+F4',
      riskReason: 'Nível 2'
    });
    adapter.emitEvent({ type: 'user_transcript', text: 'cancelar' });
    await expect(cancelPromise).resolves.toBe(false);

    await orchestrator.stopSession();
  });

  it('validates and handles computerUse:respondConfirmation and computerUse:kill IPC channels', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-ipc-cu-'));
    tempDirs.push(tempDir);

    const localStore = new LocalStore(tempDir);
    const secretsManager = new SecretsManager(path.join(tempDir, '.env.local'));
    await secretsManager.reload();
    const diagnosticsService = new DiagnosticsService({ secretsManager });
    const bridge = new ComputerUseBridge({
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          proc.sendResponse({ id: cmd.id, ok: true, data: {} });
        })
    });
    await bridge.setEnabled(true);

    const ipcMain = new FakeIpcMain();
    registerIpcHandlers({
      ipcMain,
      localStore,
      secretsManager,
      diagnosticsService,
      computerUseBridge: bridge
    });

    expect(ipcMain.registeredChannels()).toEqual(
      expect.arrayContaining([
        IPC_CHANNELS.COMPUTER_USE_RESPOND_CONFIRMATION,
        IPC_CHANNELS.COMPUTER_USE_KILL
      ])
    );

    const pendingPromise = bridge.requestConfirmation({
      action: 'open_app',
      summary: 'Abrir calc',
      riskReason: 'Nível 2'
    });
    const pending = bridge.getPendingConfirmation()!;

    await expect(
      ipcMain.invoke(IPC_CHANNELS.COMPUTER_USE_RESPOND_CONFIRMATION, {
        requestId: pending.id,
        decision: 'invalid'
      })
    ).rejects.toThrow();

    const respondRes = await ipcMain.invoke(IPC_CHANNELS.COMPUTER_USE_RESPOND_CONFIRMATION, {
      requestId: pending.id,
      decision: 'confirm'
    });
    expect(respondRes).toEqual({ handled: true });
    await expect(pendingPromise).resolves.toBe(true);

    const killRes = await ipcMain.invoke(IPC_CHANNELS.COMPUTER_USE_KILL);
    expect(killRes).toEqual({
      enabled: false,
      workerRunning: false,
      lastError: null
    });
    expect(bridge.isEnabled()).toBe(false);
  });
});
