import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  ComputerUseBridge,
  JsonLinesParser,
  type WorkerProcessLike
} from '../electron/windows/ComputerUseBridge';
import type { CaptureMetadata, RectBounds } from '../electron/windows/coordinateMapper';

class MockWorkerProcess extends EventEmitter implements WorkerProcessLike {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;
  readonly receivedCommands: Array<{ id: string; action: string; params?: unknown }> = [];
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

  crash(code = 1): void {
    this.emit('exit', code, null);
  }
}

describe('JsonLinesParser', () => {
  it('buffers partial chunks and parses complete JSON lines', () => {
    const parser = new JsonLinesParser();
    expect(parser.push('{"id":"1","ok":tr')).toEqual([]);
    expect(parser.push('ue,"data":{"a":1}}\n\n{"id":"2","ok":false,"error":"fail"}\r\n')).toEqual([
      { id: '1', ok: true, data: { a: 1 } },
      { id: '2', ok: false, error: 'fail' }
    ]);
  });

  it('ignores non-JSON diagnostic lines when configured or throws on malformed JSON', () => {
    const parser = new JsonLinesParser();
    expect(() => parser.push('not-json\n')).toThrow(/Invalid JSON-line/);
  });
});

describe('ComputerUseBridge', () => {
  const defaultCapture: {
    imageBase64: string;
    mimeType: 'image/png';
    metadata: CaptureMetadata;
    virtualScreen: RectBounds;
  } = {
    imageBase64: 'ZmFrZS1wbmc=',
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
  };

  it('always starts disabled (ComputerUseMode = false) and starts worker on explicit opt-in', async () => {
    const spawned: MockWorkerProcess[] = [];
    const bridge = new ComputerUseBridge({
      spawnWorker: () => {
        const proc = new MockWorkerProcess((cmd, p) => {
          if (cmd.action === 'ping') {
            p.sendResponse({ id: cmd.id, ok: true, data: { uiaAvailable: true, pid: 1234 } });
          } else if (cmd.action === 'shutdown') {
            p.sendResponse({ id: cmd.id, ok: true });
            p.kill();
          }
        });
        spawned.push(proc);
        return proc;
      }
    });

    expect(bridge.isEnabled()).toBe(false);
    expect(bridge.getState()).toEqual({
      enabled: false,
      workerRunning: false,
      lastError: null
    });
    expect(spawned).toHaveLength(0);

    const enabledState = await bridge.setEnabled(true);
    expect(enabledState.enabled).toBe(true);
    expect(enabledState.workerRunning).toBe(true);
    expect(spawned).toHaveLength(1);
    expect(spawned[0].receivedCommands.map((c) => c.action)).toEqual(['ping']);

    const disabledState = await bridge.setEnabled(false);
    expect(disabledState.enabled).toBe(false);
    expect(disabledState.workerRunning).toBe(false);
  });

  it('rejects Level 1 actions when ComputerUseMode is disabled', async () => {
    const bridge = new ComputerUseBridge({
      spawnWorker: () => new MockWorkerProcess(() => undefined)
    });

    await expect(bridge.typeText('hello')).rejects.toThrow(/ComputerUseMode/i);
    await expect(bridge.inspectUi()).rejects.toThrow(/ComputerUseMode/i);
  });

  it('queues Level 1 actions synchronously without cold start per command and maps click coordinates', async () => {
    const spawned: MockWorkerProcess[] = [];
    const bridge = new ComputerUseBridge({
      captureScreen: async () => defaultCapture,
      spawnWorker: () => {
        const proc = new MockWorkerProcess((cmd, p) => {
          p.sendResponse({ id: cmd.id, ok: true, data: { action: cmd.action, params: cmd.params } });
        });
        spawned.push(proc);
        return proc;
      }
    });

    await bridge.setEnabled(true);
    const shot = await bridge.screenshot();
    expect(shot.metadata.imageWidth).toBe(1280);

    await bridge.click(640, 360);
    await bridge.doubleClick(320, 180);
    await bridge.typeText('Astrogildo');
    await bridge.pressEnter();
    await bridge.scroll(-120, 640, 360);
    await bridge.inspectUi({ maxDepth: 3 });

    expect(spawned).toHaveLength(1);
    const actions = spawned[0].receivedCommands.map((c) => c.action);
    expect(actions).toEqual([
      'ping',
      'click',
      'double_click',
      'type_text',
      'press_enter',
      'scroll',
      'inspect_ui'
    ]);

    const clickCmd = spawned[0].receivedCommands[1];
    expect(clickCmd.params).toEqual({
      absX: Math.round((960 / 1919) * 65535),
      absY: Math.round((540 / 1079) * 65535),
      button: 'left'
    });

    await bridge.dispose();
  });

  it('handles per-command timeout and restarts the worker in a controlled manner', async () => {
    const spawned: MockWorkerProcess[] = [];
    let attempt = 0;

    const bridge = new ComputerUseBridge({
      commandTimeoutMs: 40,
      spawnWorker: () => {
        attempt += 1;
        const currentAttempt = attempt;
        const proc = new MockWorkerProcess((cmd, p) => {
          // On attempt 1, hang on inspect_ui to trigger timeout
          if (currentAttempt === 1 && cmd.action === 'inspect_ui') {
            return;
          }
          p.sendResponse({ id: cmd.id, ok: true, data: { attempt: currentAttempt } });
        });
        spawned.push(proc);
        return proc;
      }
    });

    await bridge.setEnabled(true);
    await expect(bridge.inspectUi()).rejects.toThrow(/timeout/i);

    // Controlled restart should allow subsequent command to succeed on a fresh worker
    const result = await bridge.pressEnter();
    expect(result).toEqual({ attempt: 2 });
    expect(spawned).toHaveLength(2);
    expect(spawned[0].killed).toBe(true);

    await bridge.dispose();
  });

  it('recovers from unexpected worker crash when enabled and testWorker leaves disabled state intact', async () => {
    const spawned: MockWorkerProcess[] = [];
    const bridge = new ComputerUseBridge({
      spawnWorker: () => {
        const proc = new MockWorkerProcess((cmd, p) => {
          if (cmd.action === 'ping') {
            p.sendResponse({ id: cmd.id, ok: true, data: { uiaAvailable: true, pid: 42 } });
          } else if (cmd.action === 'shutdown') {
            p.sendResponse({ id: cmd.id, ok: true });
            p.kill();
          } else {
            p.sendResponse({ id: cmd.id, ok: true, data: { ok: true } });
          }
        });
        spawned.push(proc);
        return proc;
      }
    });

    // testWorker while disabled should ping and shut down cleanly, keeping enabled = false
    const diag = await bridge.testWorker();
    expect(diag.status).toBe('ready');
    expect(bridge.isEnabled()).toBe(false);
    expect(bridge.getState().workerRunning).toBe(false);

    // Enable, then simulate crash
    await bridge.setEnabled(true);
    const stateSpy = vi.fn();
    bridge.onStateChange(stateSpy);

    spawned[1].crash(1);
    // Wait microtask for crash handler & controlled restart
    await new Promise((r) => setTimeout(r, 20));

    expect(stateSpy).toHaveBeenCalled();
    const res = await bridge.pressEnter();
    expect(res).toEqual({ ok: true });
    expect(spawned.length).toBeGreaterThanOrEqual(3);

    await bridge.dispose();
  });
});
