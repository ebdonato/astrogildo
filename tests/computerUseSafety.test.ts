import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { ToolRouter } from '../electron/tools/ToolRouter';
import {
  ComputerUseBridge,
  type ElevatedWindowBlockInfo,
  type WorkerProcessLike
} from '../electron/windows/ComputerUseBridge';
import type { ConfirmationRequest } from '../electron/windows/riskClassifier';

class MockWorkerProcess extends EventEmitter implements WorkerProcessLike {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;
  readonly receivedCommands: Array<{ id: string; action: string; params?: Record<string, unknown> }> = [];
  private buffer = '';

  constructor(
    private readonly handler: (
      cmd: { id: string; action: string; params?: Record<string, unknown> },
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
        const cmd = JSON.parse(trimmed) as {
          id: string;
          action: string;
          params?: Record<string, unknown>;
        };
        this.receivedCommands.push(cmd);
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

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createRouterWithBridge(bridge: ComputerUseBridge): Promise<ToolRouter> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-cu-safety-'));
  tempDirs.push(tempDir);
  const localStore = new LocalStore(tempDir);
  return new ToolRouter({
    artifactStore: new ArtifactStore(localStore),
    notesRecordsStore: new NotesRecordsStore(localStore),
    computerUseBridge: bridge
  });
}

describe('ComputerUse safety: ConfirmationRequest, ElevatedWindowBlock, and KillSwitch', () => {
  it('pauses Level 2 open_app for ConfirmationRequest and executes only when confirmed', async () => {
    const confirmations: Array<ConfirmationRequest | null> = [];
    const executedActions: string[] = [];

    const bridge = new ComputerUseBridge({
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          executedActions.push(cmd.action);
          proc.sendResponse({ id: cmd.id, ok: true, data: { launched: true } });
        })
    });
    bridge.onConfirmationChange((req) => confirmations.push(req));
    await bridge.setEnabled(true);

    const router = await createRouterWithBridge(bridge);
    const pendingPromise = router.executeTool({
      name: 'open_app',
      arguments: { target: 'notepad' }
    });

    await vi.waitFor(() => {
      expect(bridge.getPendingConfirmation()).not.toBeNull();
    });

    const pending = bridge.getPendingConfirmation()!;
    expect(pending.action).toBe('open_app');
    expect(pending.targetLabel).toBe('notepad');
    expect(executedActions).toEqual(['ping']);

    expect(bridge.respondConfirmation(pending.id, 'confirm')).toBe(true);

    const result = await pendingPromise;
    expect(result.ok).toBe(true);
    expect(executedActions).toEqual(['ping', 'open_app']);
    expect(bridge.getPendingConfirmation()).toBeNull();
    expect(confirmations.at(-1)).toBeNull();
  });

  it('cancels Level 2 sensitive UIA click when user responds cancel without sending click to worker', async () => {
    const executedActions: string[] = [];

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
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          executedActions.push(cmd.action);
          if (cmd.action === 'element_at') {
            proc.sendResponse({
              id: cmd.id,
              ok: true,
              data: { name: 'Excluir conta', controlType: 'ControlType.Button' }
            });
            return;
          }
          proc.sendResponse({ id: cmd.id, ok: true, data: {} });
        })
    });

    await bridge.setEnabled(true);
    await bridge.screenshot();

    const router = await createRouterWithBridge(bridge);
    const pendingPromise = router.executeTool({
      name: 'click',
      arguments: { x: 300, y: 400 }
    });

    await vi.waitFor(() => {
      expect(bridge.getPendingConfirmation()).not.toBeNull();
    });

    const pending = bridge.getPendingConfirmation()!;
    expect(pending.targetLabel).toBe('Excluir conta');
    bridge.respondConfirmation(pending.id, 'cancel');

    const result = await pendingPromise;
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/cancelad/i);
    expect(executedActions).not.toContain('click');
  });

  it('blocks Ctrl+Alt+Del and unsafe open_app targets before worker execution', async () => {
    const executedActions: string[] = [];
    const bridge = new ComputerUseBridge({
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          executedActions.push(cmd.action);
          proc.sendResponse({ id: cmd.id, ok: true, data: {} });
        })
    });
    await bridge.setEnabled(true);

    const router = await createRouterWithBridge(bridge);

    const ctrlAltDel = await router.executeTool({
      name: 'press_hotkey',
      arguments: { shortcut: 'Ctrl+Alt+Del' }
    });
    expect(ctrlAltDel.ok).toBe(false);
    expect(ctrlAltDel.error).toMatch(/bloqueado/i);

    const unsafeOpen = await router.executeTool({
      name: 'open_app',
      arguments: { target: 'cmd /c calc.exe' }
    });
    expect(unsafeOpen.ok).toBe(false);
    expect(unsafeOpen.error).toMatch(/shell|permitida|bloqueado/i);

    expect(executedActions).toEqual(['ping']);
  });

  it('surfaces ELEVATED_WINDOW_BLOCKED with target process name without crashing worker', async () => {
    const elevatedEvents: ElevatedWindowBlockInfo[] = [];
    const bridge = new ComputerUseBridge({
      spawnWorker: () =>
        new MockWorkerProcess((cmd, proc) => {
          if (cmd.action === 'type_text') {
            proc.sendResponse({
              id: cmd.id,
              ok: false,
              code: 'ELEVATED_WINDOW_BLOCKED',
              error: 'A janela alvo (Taskmgr) está elevada (UAC).',
              data: { code: 'ELEVATED_WINDOW_BLOCKED', processName: 'Taskmgr' }
            });
            return;
          }
          proc.sendResponse({ id: cmd.id, ok: true, data: {} });
        })
    });
    bridge.onElevatedBlock((info) => elevatedEvents.push(info));
    await bridge.setEnabled(true);

    const router = await createRouterWithBridge(bridge);
    const result = await router.executeTool({
      name: 'type_text',
      arguments: { text: 'test' }
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Taskmgr|UAC|elevada/i);
    expect(elevatedEvents).toHaveLength(1);
    expect(elevatedEvents[0]).toMatchObject({
      code: 'ELEVATED_WINDOW_BLOCKED',
      processName: 'Taskmgr'
    });
    expect(bridge.getState().enabled).toBe(true);
    expect(bridge.getState().workerRunning).toBe(true);
  });

  it('KillSwitch immediately aborts in-flight worker command, cancels pending confirmation, and disables ComputerUseMode', async () => {
    let workerProc: MockWorkerProcess | null = null;
    const bridge = new ComputerUseBridge({
      spawnWorker: () => {
        workerProc = new MockWorkerProcess((cmd, proc) => {
          if (cmd.action === 'ping') {
            proc.sendResponse({ id: cmd.id, ok: true, data: { uiaAvailable: true } });
          }
          // Intentionally leave `inspect_ui` hanging in-flight
        });
        return workerProc;
      }
    });
    await bridge.setEnabled(true);

    const inflightPromise = bridge.inspectUi();
    const router = await createRouterWithBridge(bridge);
    const pendingConfirmPromise = router.executeTool({
      name: 'press_hotkey',
      arguments: { shortcut: 'Alt+F4' }
    });

    await vi.waitFor(() => {
      expect(bridge.getPendingConfirmation()).not.toBeNull();
    });

    await bridge.killSwitch();

    await expect(inflightPromise).rejects.toThrow(/KillSwitch|shutting down/i);
    const confirmResult = await pendingConfirmPromise;
    expect(confirmResult.ok).toBe(false);
    expect(bridge.getPendingConfirmation()).toBeNull();
    expect(bridge.isEnabled()).toBe(false);
    expect(bridge.getState().workerRunning).toBe(false);
    expect(workerProc!.killed).toBe(true);
  });
});
