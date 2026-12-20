import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../electron/store/LocalStore';
import {
  MASCOT_WINDOW_SIZE,
  WindowManager,
  type BrowserWindowLike,
  type ScreenLike
} from '../electron/windows/WindowManager';
import { TrayManager, type TrayLike } from '../electron/windows/TrayManager';
import type { ArtifactEvent } from '../electron/tools/ToolRouter';

const tempDirs: string[] = [];

async function createTempStore(): Promise<LocalStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-wm-'));
  tempDirs.push(dir);
  return new LocalStore(dir);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

class FakeBrowserWindow implements BrowserWindowLike {
  readonly options: Record<string, unknown>;
  readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  readonly sentMessages: Array<{ channel: string; payload: unknown }> = [];
  visible = false;
  focused = false;
  destroyed = false;
  closed = false;
  bounds = { x: 0, y: 0, width: 220, height: 260 };
  ignoreMouseCalls: Array<{ ignore: boolean; options?: { forward?: boolean } }> = [];

  webContents = {
    send: (channel: string, payload: unknown) => {
      this.sentMessages.push({ channel, payload });
    }
  };

  constructor(options: Record<string, unknown>) {
    this.options = options;
    if (typeof options.x === 'number') this.bounds.x = options.x;
    if (typeof options.y === 'number') this.bounds.y = options.y;
    if (typeof options.width === 'number') this.bounds.width = options.width;
    if (typeof options.height === 'number') this.bounds.height = options.height;
  }

  on(event: string, listener: (...args: unknown[]) => void): void {
    const list = this.handlers.get(event) ?? [];
    list.push(listener);
    this.handlers.set(event, list);
  }

  once(event: string, listener: (...args: unknown[]) => void): void {
    const wrapper = (...args: unknown[]) => {
      const list = this.handlers.get(event) ?? [];
      this.handlers.set(
        event,
        list.filter((fn) => fn !== wrapper)
      );
      listener(...args);
    };
    this.on(event, wrapper);
  }

  emit(event: string, ...args: unknown[]): void {
    for (const fn of [...(this.handlers.get(event) ?? [])]) {
      fn(...args);
    }
  }

  show(): void {
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }

  focus(): void {
    this.focused = true;
  }

  close(): void {
    const evt = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      }
    };
    this.emit('close', evt);
    if (!evt.defaultPrevented) {
      this.closed = true;
      this.destroyed = true;
      this.emit('closed');
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  setIgnoreMouseEvents(ignore: boolean, options?: { forward?: boolean }): void {
    this.ignoreMouseCalls.push({ ignore, options });
  }

  getBounds(): { x: number; y: number; width: number; height: number } {
    return { ...this.bounds };
  }

  setPosition(x: number, y: number): void {
    this.bounds.x = x;
    this.bounds.y = y;
  }

  loadURL(_url: string): Promise<void> {
    return Promise.resolve();
  }

  loadFile(_filePath: string): Promise<void> {
    return Promise.resolve();
  }
}

class FakeScreen implements ScreenLike {
  displays = [
    { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } }
  ];
  private readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>();

  getPrimaryDisplay() {
    return this.displays[0];
  }

  getAllDisplays() {
    return this.displays;
  }

  on(event: string, listener: (...args: unknown[]) => void): void {
    const list = this.handlers.get(event) ?? [];
    list.push(listener);
    this.handlers.set(event, list);
  }

  removeListener(event: string, listener: (...args: unknown[]) => void): void {
    const list = this.handlers.get(event) ?? [];
    this.handlers.set(
      event,
      list.filter((fn) => fn !== listener)
    );
  }

  emit(event: string): void {
    for (const fn of [...(this.handlers.get(event) ?? [])]) {
      fn();
    }
  }
}

describe('WindowManager', () => {
  it('hides MainWindow on close/minimize instead of quitting and shows transparent click-through MascotWindow', async () => {
    const localStore = await createTempStore();
    const screen = new FakeScreen();
    const windows: FakeBrowserWindow[] = [];

    const manager = new WindowManager({
      localStore,
      screen,
      preloadPath: '/preload.cjs',
      appRootPath: '/app',
      createBrowserWindow: (opts) => {
        const win = new FakeBrowserWindow(opts);
        windows.push(win);
        return win;
      },
      onQuit: vi.fn()
    });

    await manager.init();
    const mainWin = windows[0];
    mainWin.emit('ready-to-show');
    expect(mainWin.isVisible()).toBe(true);

    // Close (X) hides MainWindow and shows MascotWindow
    mainWin.close();
    expect(mainWin.closed).toBe(false);
    expect(mainWin.isVisible()).toBe(false);

    await vi.waitFor(() => {
      expect(windows[1]).toBeDefined();
      expect(windows[1].isVisible()).toBe(true);
    });

    const mascotWin = windows[1];
    expect(mascotWin).toBeDefined();
    expect(mascotWin.options.frame).toBe(false);
    expect(mascotWin.options.transparent).toBe(true);
    expect(mascotWin.options.alwaysOnTop).toBe(true);
    expect(mascotWin.options.skipTaskbar).toBe(true);
    expect(mascotWin.options.resizable).toBe(false);
    expect(mascotWin.options.hasShadow).toBe(false);
    expect(mascotWin.options.width).toBe(MASCOT_WINDOW_SIZE.width);
    expect(mascotWin.options.height).toBe(MASCOT_WINDOW_SIZE.height);
    expect(mascotWin.isVisible()).toBe(true);
    expect(mascotWin.ignoreMouseCalls.at(-1)).toEqual({
      ignore: true,
      options: { forward: true }
    });

    // Dynamic click-through toggle
    manager.setMascotIgnoreMouse(false);
    expect(mascotWin.ignoreMouseCalls.at(-1)).toEqual({ ignore: false, options: undefined });
    manager.setMascotIgnoreMouse(true);
    expect(mascotWin.ignoreMouseCalls.at(-1)).toEqual({
      ignore: true,
      options: { forward: true }
    });
  });

  it('persists mascot position on move and clamps it when a display is removed', async () => {
    const localStore = await createTempStore();
    const screen = new FakeScreen();
    const windows: FakeBrowserWindow[] = [];

    const manager = new WindowManager({
      localStore,
      screen,
      preloadPath: '/preload.cjs',
      appRootPath: '/app',
      createBrowserWindow: (opts) => {
        const win = new FakeBrowserWindow(opts);
        windows.push(win);
        return win;
      },
      onQuit: vi.fn()
    });

    await manager.init();
    await manager.hideToMascot();
    const mascotWin = windows[1];

    // Move to secondary monitor and persist
    await manager.moveMascotWindow(2500, 320, true);
    const saved = (await localStore.getSettings()).mascotPosition;
    expect(saved).toEqual({ x: 2500, y: 320, displayId: 2 });

    // Disconnect secondary monitor -> clamps into primary monitor workArea
    screen.displays = [screen.displays[0]];
    screen.emit('display-removed');

    // Allow async clamp persistence to settle
    await new Promise((r) => setTimeout(r, 20));
    const bounds = mascotWin.getBounds();
    expect(bounds.x).toBe(1920 - MASCOT_WINDOW_SIZE.width);
    expect(bounds.y).toBe(320);
  });

  it('applies auto-restore policy on ArtifactEvents (restores for rich, badge-only in ComputerUseMode, never for progress)', async () => {
    const localStore = await createTempStore();
    const screen = new FakeScreen();
    const windows: FakeBrowserWindow[] = [];

    const manager = new WindowManager({
      localStore,
      screen,
      preloadPath: '/preload.cjs',
      appRootPath: '/app',
      createBrowserWindow: (opts) => {
        const win = new FakeBrowserWindow(opts);
        windows.push(win);
        return win;
      },
      onQuit: vi.fn()
    });

    await manager.init();
    await manager.hideToMascot();
    const mainWin = windows[0];
    const mascotWin = windows[1];

    const progressEvent: ArtifactEvent = {
      type: 'artifact_created',
      artifact: {
        id: 'p-1',
        sessionId: 's-1',
        type: 'progress',
        title: 'Working',
        percentage: 40,
        status: 'running',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z'
      }
    };

    await manager.handleArtifactEvent(progressEvent, { computerUseActive: false });
    expect(mainWin.isVisible()).toBe(false);

    const richEvent: ArtifactEvent = {
      type: 'artifact_created',
      artifact: {
        id: 'm-1',
        sessionId: 's-1',
        type: 'markdown',
        title: 'Relatório',
        content: '# Ok',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z'
      }
    };

    // ComputerUseMode active -> badge only, do NOT restore MainWindow
    await manager.handleArtifactEvent(richEvent, { computerUseActive: true });
    expect(mainWin.isVisible()).toBe(false);
    expect(
      mascotWin.sentMessages.some(
        (m) => m.channel === 'window:mascotBadge' && (m.payload as { count: number }).count === 1
      )
    ).toBe(true);

    // ComputerUseMode inactive -> auto-restore MainWindow and reset badge
    await manager.handleArtifactEvent(richEvent, { computerUseActive: false });
    expect(mainWin.isVisible()).toBe(true);
    expect(mascotWin.isVisible()).toBe(false);
  });
});

describe('TrayManager', () => {
  it('builds context menu with required actions and invokes callbacks', () => {
    let lastTemplate: Array<{ label?: string; click?: () => void }> = [];
    const fakeTray: TrayLike = {
      setToolTip: vi.fn(),
      setContextMenu: vi.fn(),
      on: vi.fn(),
      destroy: vi.fn()
    };

    const onShowMain = vi.fn();
    const onToggleMascot = vi.fn();
    const onToggleMute = vi.fn();
    const onQuit = vi.fn();

    const trayManager = new TrayManager({
      createTray: () => fakeTray,
      buildMenu: (template) => {
        lastTemplate = template as Array<{ label?: string; click?: () => void }>;
        return template;
      },
      onShowMain,
      onToggleMascot,
      onToggleMute,
      onQuit
    });

    trayManager.init();
    const labels = lastTemplate.map((item) => item.label).filter(Boolean);
    expect(labels).toContain('Abrir Janela Principal');
    expect(labels).toContain('Alternar Modo Mascote');
    expect(labels).toContain('Mutar Voz');
    expect(labels).toContain('Sair do Astrogildo');

    lastTemplate.find((i) => i.label === 'Abrir Janela Principal')?.click?.();
    lastTemplate.find((i) => i.label === 'Alternar Modo Mascote')?.click?.();
    lastTemplate.find((i) => i.label === 'Mutar Voz')?.click?.();
    lastTemplate.find((i) => i.label === 'Sair do Astrogildo')?.click?.();

    expect(onShowMain).toHaveBeenCalledTimes(1);
    expect(onToggleMascot).toHaveBeenCalledTimes(1);
    expect(onToggleMute).toHaveBeenCalledTimes(1);
    expect(onQuit).toHaveBeenCalledTimes(1);

    trayManager.updateState({ muted: true, computerUseActive: false });
    expect(lastTemplate.map((i) => i.label)).toContain('Ativar Voz');
  });
});
