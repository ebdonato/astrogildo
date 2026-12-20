import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { z } from 'zod';
import type { ComputerUseWorkerDiagnostic } from '../diagnostics/DiagnosticsService';
import {
  mapModelPointToVirtualDesktop,
  type CaptureMetadata,
  type RectBounds
} from './coordinateMapper';
import {
  normalizeShortcut,
  validateOpenAppTarget,
  type ConfirmationDecision,
  type ConfirmationRequest,
  type UiaElementRef
} from './riskClassifier';

export const ElevatedWindowBlockInfoSchema = z
  .object({
    code: z.literal('ELEVATED_WINDOW_BLOCKED'),
    processName: z.string().min(1),
    message: z.string().min(1),
    timestamp: z.string().min(1)
  })
  .strict();
export type ElevatedWindowBlockInfo = z.infer<typeof ElevatedWindowBlockInfoSchema>;

export const ComputerUseStateSchema = z
  .object({
    enabled: z.boolean(),
    workerRunning: z.boolean(),
    lastError: z.string().nullable()
  })
  .strict();
export type ComputerUseState = z.infer<typeof ComputerUseStateSchema>;

export interface WorkerResponse {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  code?: string;
}

export interface WorkerProcessLike {
  stdin: Writable | null;
  stdout: Readable | null;
  stderr: Readable | null;
  kill(): boolean;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
}

export interface ScreenCapturePayload {
  imageBase64: string;
  mimeType: 'image/png';
  metadata: CaptureMetadata;
  virtualScreen: RectBounds;
}

export interface ComputerUseBridgeOptions {
  workerScriptPath?: string;
  commandTimeoutMs?: number;
  spawnWorker?: (scriptPath: string) => WorkerProcessLike;
  captureScreen?: (displayId?: number) => Promise<ScreenCapturePayload>;
}

/**
 * Stateful line-buffered JSON-lines parser for `stdout` chunks from the PowerShell worker.
 */
export class JsonLinesParser {
  private buffer = '';

  push(chunk: string | Buffer): WorkerResponse[] {
    this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? '';

    const parsed: WorkerResponse[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }
      try {
        const obj = JSON.parse(line) as WorkerResponse;
        if (!obj || typeof obj !== 'object' || typeof obj.id !== 'string' || typeof obj.ok !== 'boolean') {
          throw new Error('Missing required id/ok fields');
        }
        parsed.push(obj);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid JSON-line from worker: ${detail} (${line.slice(0, 120)})`);
      }
    }
    return parsed;
  }

  reset(): void {
    this.buffer = '';
  }
}

export function resolveWorkerScriptPath(customPath?: string): string {
  if (customPath) {
    return customPath;
  }
  const candidates = [
    path.join(__dirname, 'windows', 'computer-use-worker.ps1'),
    path.join(__dirname, 'computer-use-worker.ps1'),
    path.join(process.cwd(), 'electron', 'windows', 'computer-use-worker.ps1')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function defaultSpawnWorker(scriptPath: string): WorkerProcessLike {
  return spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    }
  );
}

/**
 * Manages the opt-in `ComputerUseMode` state, the persistent PowerShell + .NET
 * worker process over a queued JSON-lines protocol, coordinate mapping, and
 * Level 1 OS actions.
 */
export class ComputerUseBridge {
  private readonly workerScriptPath: string;
  private readonly commandTimeoutMs: number;
  private readonly spawnWorker: (scriptPath: string) => WorkerProcessLike;
  private readonly captureScreenFn?: (displayId?: number) => Promise<ScreenCapturePayload>;

  private enabled = false;
  private worker: WorkerProcessLike | null = null;
  private parser = new JsonLinesParser();
  private lastError: string | null = null;
  private stopping = false;
  private disposed = false;

  private lastCapture: CaptureMetadata | null = null;
  private lastVirtualScreen: RectBounds | null = null;

  private inflight: {
    id: string;
    resolve: (res: WorkerResponse) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  private queueTail: Promise<void> = Promise.resolve();
  private stateListeners = new Set<(state: ComputerUseState) => void>();
  private confirmationListeners = new Set<(request: ConfirmationRequest | null) => void>();
  private elevatedBlockListeners = new Set<(info: ElevatedWindowBlockInfo) => void>();

  private pendingConfirmation: {
    request: ConfirmationRequest;
    resolve: (approved: boolean) => void;
  } | null = null;

  constructor(options: ComputerUseBridgeOptions = {}) {
    this.workerScriptPath = resolveWorkerScriptPath(options.workerScriptPath);
    this.commandTimeoutMs = options.commandTimeoutMs ?? 12000;
    this.spawnWorker = options.spawnWorker ?? defaultSpawnWorker;
    this.captureScreenFn = options.captureScreen;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getState(): ComputerUseState {
    return {
      enabled: this.enabled,
      workerRunning: this.worker !== null,
      lastError: this.lastError
    };
  }

  onStateChange(listener: (state: ComputerUseState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onConfirmationChange(listener: (request: ConfirmationRequest | null) => void): () => void {
    this.confirmationListeners.add(listener);
    return () => {
      this.confirmationListeners.delete(listener);
    };
  }

  onElevatedBlock(listener: (info: ElevatedWindowBlockInfo) => void): () => void {
    this.elevatedBlockListeners.add(listener);
    return () => {
      this.elevatedBlockListeners.delete(listener);
    };
  }

  getPendingConfirmation(): ConfirmationRequest | null {
    return this.pendingConfirmation?.request ?? null;
  }

  private emitConfirmation(request: ConfirmationRequest | null): void {
    for (const listener of this.confirmationListeners) {
      listener(request);
    }
  }

  private emitElevatedBlock(info: ElevatedWindowBlockInfo): void {
    for (const listener of this.elevatedBlockListeners) {
      listener(info);
    }
  }

  private emitState(): void {
    const snapshot = this.getState();
    for (const listener of this.stateListeners) {
      listener(snapshot);
    }
  }

  async setEnabled(enabled: boolean): Promise<ComputerUseState> {
    if (this.disposed) {
      throw new Error('ComputerUseBridge has been disposed.');
    }

    if (!enabled) {
      this.cancelPendingConfirmation();
      this.enabled = false;
      this.lastError = null;
      await this.stopWorker();
      this.emitState();
      return this.getState();
    }

    this.enabled = true;
    this.lastError = null;
    try {
      await this.pingWorker();
      this.emitState();
      return this.getState();
    } catch (error) {
      this.enabled = false;
      this.lastError = error instanceof Error ? error.message : String(error);
      await this.stopWorker();
      this.emitState();
      throw error;
    }
  }

  /**
   * Executes a real `ping` against the PowerShell/.NET worker for `EnvironmentDiagnostic`.
   * If `ComputerUseMode` was disabled before the test, the worker is shut down afterward
   * so `ComputerUseMode` remains disabled.
   */
  async testWorker(): Promise<ComputerUseWorkerDiagnostic> {
    const wasEnabled = this.enabled;
    const hadWorker = this.worker !== null;
    try {
      const data = (await this.sendCommand('ping')) as
        | { uiaAvailable?: boolean; pid?: number }
        | undefined;
      if (!wasEnabled && !hadWorker) {
        await this.stopWorker();
      }
      return {
        status: 'ready',
        message: `Worker PowerShell/.NET operacional (UIA: ${
          data?.uiaAvailable === false ? 'indisponível' : 'ativo'
        }${data?.pid ? `, PID ${data.pid}` : ''}).`
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!wasEnabled && !hadWorker) {
        await this.stopWorker();
      }
      return {
        status: 'error',
        message: `Falha ao testar worker PowerShell/.NET: ${message}`
      };
    }
  }

  async screenshot(displayId?: number): Promise<ScreenCapturePayload> {
    this.assertEnabled();
    if (!this.captureScreenFn) {
      throw new Error('Screen capture provider is not configured.');
    }
    const capture = await this.captureScreenFn(displayId);
    this.lastCapture = capture.metadata;
    this.lastVirtualScreen = capture.virtualScreen;
    return capture;
  }

  async inspectUi(options?: { maxDepth?: number; maxElements?: number }): Promise<unknown> {
    this.assertEnabled();
    return this.sendCommand('inspect_ui', {
      maxDepth: options?.maxDepth ?? 4,
      maxElements: options?.maxElements ?? 120
    });
  }

  async click(
    x: number,
    y: number,
    options?: { button?: 'left' | 'right' }
  ): Promise<unknown> {
    this.assertEnabled();
    const mapped = this.mapCoordinates(x, y);
    return this.sendCommand('click', {
      absX: mapped.absX,
      absY: mapped.absY,
      button: options?.button ?? 'left'
    });
  }

  async doubleClick(x: number, y: number): Promise<unknown> {
    this.assertEnabled();
    const mapped = this.mapCoordinates(x, y);
    return this.sendCommand('double_click', {
      absX: mapped.absX,
      absY: mapped.absY
    });
  }

  async typeText(text: string): Promise<unknown> {
    this.assertEnabled();
    return this.sendCommand('type_text', { text });
  }

  async pressEnter(): Promise<unknown> {
    this.assertEnabled();
    return this.sendCommand('press_enter', {});
  }

  async scroll(deltaY: number, x?: number, y?: number): Promise<unknown> {
    this.assertEnabled();
    const params: Record<string, unknown> = { deltaY };
    if (typeof x === 'number' && typeof y === 'number' && this.lastCapture && this.lastVirtualScreen) {
      const mapped = this.mapCoordinates(x, y);
      params.absX = mapped.absX;
      params.absY = mapped.absY;
    }
    return this.sendCommand('scroll', params);
  }

  async getElementAt(x: number, y: number): Promise<UiaElementRef | null> {
    this.assertEnabled();
    if (!this.lastCapture || !this.lastVirtualScreen) {
      return null;
    }
    try {
      const mapped = this.mapCoordinates(x, y);
      const data = (await this.sendCommand('element_at', {
        absX: mapped.absX,
        absY: mapped.absY
      })) as UiaElementRef | null | undefined;
      if (!data || typeof data !== 'object') {
        return null;
      }
      return {
        name: typeof data.name === 'string' ? data.name : null,
        controlType: typeof data.controlType === 'string' ? data.controlType : null
      };
    } catch {
      return null;
    }
  }

  async openApp(target: string): Promise<unknown> {
    this.assertEnabled();
    const validation = validateOpenAppTarget(target);
    if (!validation.valid) {
      const err = new Error(validation.reason) as Error & { code?: string };
      err.code = 'UNSAFE_OPEN_APP';
      throw err;
    }
    return this.sendCommand('open_app', { target: validation.normalizedTarget });
  }

  async pressHotkey(shortcut: string): Promise<unknown> {
    this.assertEnabled();
    const normalized = normalizeShortcut(shortcut);
    if (normalized === 'Ctrl+Alt+Delete') {
      const err = new Error(
        'O atalho Ctrl+Alt+Del é permanentemente bloqueado por segurança.'
      ) as Error & { code?: string };
      err.code = 'ACTION_BLOCKED';
      throw err;
    }
    return this.sendCommand('press_hotkey', { shortcut: normalized });
  }

  requestConfirmation(
    input: Omit<ConfirmationRequest, 'id' | 'createdAt'>
  ): Promise<boolean> {
    this.cancelPendingConfirmation();

    const request: ConfirmationRequest = {
      ...input,
      id: `conf-${randomUUID()}`,
      createdAt: new Date().toISOString()
    };

    return new Promise<boolean>((resolve) => {
      this.pendingConfirmation = { request, resolve };
      this.emitConfirmation(request);
    });
  }

  respondConfirmation(requestId: string, decision: ConfirmationDecision): boolean {
    if (!this.pendingConfirmation || this.pendingConfirmation.request.id !== requestId) {
      return false;
    }
    const current = this.pendingConfirmation;
    this.pendingConfirmation = null;
    this.emitConfirmation(null);
    current.resolve(decision === 'confirm');
    return true;
  }

  respondActiveConfirmation(decision: ConfirmationDecision): boolean {
    if (!this.pendingConfirmation) {
      return false;
    }
    return this.respondConfirmation(this.pendingConfirmation.request.id, decision);
  }

  async killSwitch(): Promise<ComputerUseState> {
    this.cancelPendingConfirmation();
    this.enabled = false;
    this.lastError = null;
    await this.stopWorker('Abortado pelo KillSwitch.');
    this.emitState();
    return this.getState();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.cancelPendingConfirmation();
    this.enabled = false;
    await this.stopWorker();
    this.emitState();
  }

  private cancelPendingConfirmation(): void {
    if (!this.pendingConfirmation) {
      return;
    }
    const current = this.pendingConfirmation;
    this.pendingConfirmation = null;
    this.emitConfirmation(null);
    current.resolve(false);
  }

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new Error(
        'ComputerUseMode está desativado. Ative o ComputerUseMode antes de executar ações no sistema.'
      );
    }
  }

  private mapCoordinates(x: number, y: number) {
    if (!this.lastCapture || !this.lastVirtualScreen) {
      throw new Error('Capture a screenshot before executing coordinate-based mouse actions.');
    }
    return mapModelPointToVirtualDesktop(x, y, this.lastCapture, this.lastVirtualScreen);
  }

  private async pingWorker(): Promise<unknown> {
    return this.sendCommand('ping');
  }

  private ensureWorker(): WorkerProcessLike {
    if (this.worker) {
      return this.worker;
    }

    this.parser.reset();
    const proc = this.spawnWorker(this.workerScriptPath);
    this.stopping = false;
    this.worker = proc;

    proc.stdout?.on('data', (chunk: Buffer | string) => {
      if (this.worker !== proc) {
        return;
      }
      try {
        const responses = this.parser.push(chunk);
        for (const res of responses) {
          if (this.inflight && res.id === this.inflight.id) {
            const current = this.inflight;
            this.inflight = null;
            clearTimeout(current.timer);
            current.resolve(res);
          }
        }
      } catch (err) {
        if (this.inflight) {
          const current = this.inflight;
          this.inflight = null;
          clearTimeout(current.timer);
          current.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });

    proc.stderr?.on('data', (chunk: Buffer | string) => {
      const msg = (typeof chunk === 'string' ? chunk : chunk.toString('utf8')).trim();
      if (msg) {
        this.lastError = msg;
      }
    });

    proc.on('error', (err) => {
      if (this.worker !== proc) {
        return;
      }
      this.handleWorkerExit(proc, `Worker process error: ${err.message}`);
    });

    proc.on('exit', (code, signal) => {
      if (this.worker !== proc) {
        return;
      }
      const reason = this.stopping
        ? null
        : `Worker exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
      this.handleWorkerExit(proc, reason);
    });

    return proc;
  }

  private handleWorkerExit(proc: WorkerProcessLike, reason: string | null): void {
    if (this.worker === proc) {
      this.worker = null;
    }

    if (this.inflight) {
      const current = this.inflight;
      this.inflight = null;
      clearTimeout(current.timer);
      current.reject(new Error(reason ?? 'Worker stopped'));
    }

    if (reason && !this.stopping) {
      this.lastError = reason;
    }
    this.emitState();
  }

  private async stopWorker(reason = 'Worker shutting down'): Promise<void> {
    const proc = this.worker;
    if (!proc) {
      return;
    }
    this.stopping = true;

    if (this.inflight) {
      const current = this.inflight;
      this.inflight = null;
      clearTimeout(current.timer);
      current.reject(new Error(reason));
    }

    try {
      proc.kill();
    } catch {
      // Ignore kill errors on already-exited processes
    }
    this.worker = null;
    this.stopping = false;
  }

  private sendCommand(action: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const run = async (): Promise<unknown> => {
      const proc = this.ensureWorker();
      if (!proc.stdin) {
        throw new Error('Worker stdin stream is unavailable.');
      }

      const id = randomUUID();
      const payload = JSON.stringify({ id, action, params }) + '\n';

      const response = await new Promise<WorkerResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (this.inflight?.id === id) {
            this.inflight = null;
          }
          // Controlled restart: kill hung worker so the next command spawns a clean one
          void this.stopWorker().finally(() => {
            this.lastError = `Command "${action}" timed out after ${this.commandTimeoutMs}ms`;
            this.emitState();
            reject(new Error(`Worker command timeout (${action}, ${this.commandTimeoutMs}ms)`));
          });
        }, this.commandTimeoutMs);

        this.inflight = { id, resolve, reject, timer };
        proc.stdin!.write(payload, 'utf8', (writeErr) => {
          if (writeErr && this.inflight?.id === id) {
            const current = this.inflight;
            this.inflight = null;
            clearTimeout(current.timer);
            reject(writeErr);
          }
        });
      });

      if (!response.ok) {
        const error = new Error(response.error ?? `Worker action "${action}" failed`) as Error & {
          code?: string;
          processName?: string;
        };
        if (response.code) {
          error.code = response.code;
        }
        if (response.code === 'ELEVATED_WINDOW_BLOCKED') {
          const dataObj =
            response.data && typeof response.data === 'object'
              ? (response.data as { processName?: unknown })
              : undefined;
          const processName =
            typeof dataObj?.processName === 'string' && dataObj.processName.trim()
              ? dataObj.processName.trim()
              : 'processo elevado';
          error.processName = processName;
          this.emitElevatedBlock({
            code: 'ELEVATED_WINDOW_BLOCKED',
            processName,
            message: error.message,
            timestamp: new Date().toISOString()
          });
        }
        throw error;
      }

      this.lastError = null;
      return response.data;
    };

    const next = this.queueTail.then(run, run);
    this.queueTail = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }
}
