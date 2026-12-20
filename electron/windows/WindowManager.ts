import path from 'node:path';
import { getMainWindowWebPreferences } from '../security/windowConfig';
import type { LocalStore } from '../store/LocalStore';
import type { ArtifactEvent } from '../tools/ToolRouter';
import { isRichArtifactEvent, shouldAutoRestoreMainWindow } from './autoRestorePolicy';
import {
  clampMascotPosition,
  resolveDisplayForPoint,
  type DisplayBounds,
  type MascotPosition
} from './displayClamp';

export const MASCOT_WINDOW_SIZE = { width: 220, height: 260 } as const;

export interface BrowserWindowLike {
  webContents: {
    send(channel: string, ...args: unknown[]): void;
  };
  on(event: string, listener: (...args: unknown[]) => void): void;
  once(event: string, listener: (...args: unknown[]) => void): void;
  show(): void;
  hide(): void;
  focus(): void;
  close(): void;
  isVisible(): boolean;
  isDestroyed(): boolean;
  setIgnoreMouseEvents(ignore: boolean, options?: { forward?: boolean }): void;
  getBounds(): { x: number; y: number; width: number; height: number };
  setPosition(x: number, y: number): void;
  loadURL(url: string): Promise<void>;
  loadFile(filePath: string): Promise<void>;
}

export interface ScreenLike {
  getPrimaryDisplay(): DisplayBounds;
  getAllDisplays(): DisplayBounds[];
  on(event: string, listener: (...args: unknown[]) => void): void;
  removeListener(event: string, listener: (...args: unknown[]) => void): void;
}

export interface WindowManagerOptions {
  localStore: LocalStore;
  screen: ScreenLike;
  preloadPath: string;
  appRootPath: string;
  devServerUrl?: string;
  createBrowserWindow: (options: Record<string, unknown>) => BrowserWindowLike;
  onQuit: () => void;
}

const CHANNEL_ARTIFACT_EVENT = 'artifact:event';
const CHANNEL_MASCOT_BADGE = 'window:mascotBadge';

/**
 * Manages the dual-window architecture (MainWindow + MascotWindow) per ADR-0001:
 * - MainWindow hides on close/minimize to preserve active Session and audio pipeline.
 * - MascotWindow is frameless, transparent, always-on-top, click-through by default,
 *   and clamped across multi-monitor/DPI changes.
 */
export class WindowManager {
  private readonly localStore: LocalStore;
  private readonly screen: ScreenLike;
  private readonly preloadPath: string;
  private readonly appRootPath: string;
  private readonly devServerUrl?: string;
  private readonly createBrowserWindow: (options: Record<string, unknown>) => BrowserWindowLike;
  private readonly onQuit: () => void;

  private mainWindow: BrowserWindowLike | null = null;
  private mascotWindow: BrowserWindowLike | null = null;
  private isQuitting = false;
  private pendingArtifactCount = 0;

  private readonly handleDisplayChange = (): void => {
    void this.reclampMascotWindow();
  };

  constructor(options: WindowManagerOptions) {
    this.localStore = options.localStore;
    this.screen = options.screen;
    this.preloadPath = options.preloadPath;
    this.appRootPath = options.appRootPath;
    this.devServerUrl = options.devServerUrl;
    this.createBrowserWindow = options.createBrowserWindow;
    this.onQuit = options.onQuit;
  }

  async init(): Promise<void> {
    this.screen.on('display-removed', this.handleDisplayChange);
    this.screen.on('display-metrics-changed', this.handleDisplayChange);
    this.ensureMainWindow();
  }

  dispose(): void {
    this.screen.removeListener('display-removed', this.handleDisplayChange);
    this.screen.removeListener('display-metrics-changed', this.handleDisplayChange);
  }

  getMainWindow(): BrowserWindowLike | null {
    return this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : null;
  }

  getMascotWindow(): BrowserWindowLike | null {
    return this.mascotWindow && !this.mascotWindow.isDestroyed() ? this.mascotWindow : null;
  }

  isMainWindowVisible(): boolean {
    const win = this.getMainWindow();
    return Boolean(win && win.isVisible());
  }

  /**
   * Broadcasts an IPC payload to both MainWindow and MascotWindow when alive.
   */
  broadcast(channel: string, payload: unknown): void {
    const main = this.getMainWindow();
    if (main) {
      main.webContents.send(channel, payload);
    }
    const mascot = this.getMascotWindow();
    if (mascot) {
      mascot.webContents.send(channel, payload);
    }
  }

  async showMainWindow(): Promise<void> {
    const main = this.ensureMainWindow();
    main.show();
    main.focus();

    const mascot = this.getMascotWindow();
    if (mascot && mascot.isVisible()) {
      mascot.hide();
    }

    if (this.pendingArtifactCount > 0) {
      this.pendingArtifactCount = 0;
      mascot?.webContents.send(CHANNEL_MASCOT_BADGE, { count: 0 });
    }
  }

  async hideToMascot(): Promise<void> {
    const main = this.getMainWindow();
    if (main && main.isVisible()) {
      main.hide();
    }

    const mascot = await this.ensureMascotWindow();
    await this.reclampMascotWindow();
    mascot.setIgnoreMouseEvents(true, { forward: true });
    mascot.show();
    mascot.webContents.send(CHANNEL_MASCOT_BADGE, { count: this.pendingArtifactCount });
  }

  async toggleMascotMode(): Promise<void> {
    if (this.isMainWindowVisible()) {
      await this.hideToMascot();
    } else {
      await this.showMainWindow();
    }
  }

  setMascotIgnoreMouse(ignore: boolean): void {
    const mascot = this.getMascotWindow();
    if (!mascot) {
      return;
    }
    if (ignore) {
      mascot.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mascot.setIgnoreMouseEvents(false);
    }
  }

  async moveMascotWindow(x: number, y: number, persist: boolean): Promise<MascotPosition> {
    const displays = this.getActiveDisplays();
    const matchedDisplay = resolveDisplayForPoint(x, y, MASCOT_WINDOW_SIZE, displays);
    const clamped = clampMascotPosition(
      {
        x,
        y,
        displayId: matchedDisplay?.id ?? displays[0]?.id ?? 0
      },
      displays,
      MASCOT_WINDOW_SIZE
    );

    const mascot = this.getMascotWindow();
    if (mascot) {
      mascot.setPosition(clamped.x, clamped.y);
    }

    if (persist) {
      await this.localStore.updateSettings({ mascotPosition: clamped });
    }

    return clamped;
  }

  async handleArtifactEvent(
    event: ArtifactEvent,
    options: { computerUseActive: boolean }
  ): Promise<void> {
    this.broadcast(CHANNEL_ARTIFACT_EVENT, event);

    const settings = await this.localStore.getSettings();
    const mainVisible = this.isMainWindowVisible();

    if (
      shouldAutoRestoreMainWindow({
        event,
        mainWindowVisible: mainVisible,
        autoOpenOnArtifact: settings.autoOpenOnArtifact,
        computerUseActive: options.computerUseActive
      })
    ) {
      await this.showMainWindow();
      return;
    }

    if (!mainVisible && isRichArtifactEvent(event)) {
      this.pendingArtifactCount += 1;
      const mascot = this.getMascotWindow();
      mascot?.webContents.send(CHANNEL_MASCOT_BADGE, { count: this.pendingArtifactCount });
    }
  }

  quit(): void {
    this.isQuitting = true;
    this.dispose();

    const mascot = this.getMascotWindow();
    if (mascot) {
      mascot.close();
    }
    const main = this.getMainWindow();
    if (main) {
      main.close();
    }

    this.onQuit();
  }

  private getActiveDisplays(): DisplayBounds[] {
    const all = this.screen.getAllDisplays();
    if (all.length > 0) {
      return all;
    }
    return [this.screen.getPrimaryDisplay()];
  }

  private async reclampMascotWindow(): Promise<void> {
    const mascot = this.getMascotWindow();
    if (!mascot) {
      return;
    }
    const settings = await this.localStore.getSettings();
    const clamped = clampMascotPosition(
      settings.mascotPosition,
      this.getActiveDisplays(),
      MASCOT_WINDOW_SIZE
    );
    mascot.setPosition(clamped.x, clamped.y);

    const prev = settings.mascotPosition;
    if (
      !prev ||
      prev.x !== clamped.x ||
      prev.y !== clamped.y ||
      prev.displayId !== clamped.displayId
    ) {
      await this.localStore.updateSettings({ mascotPosition: clamped });
    }
  }

  private ensureMainWindow(): BrowserWindowLike {
    const existing = this.getMainWindow();
    if (existing) {
      return existing;
    }

    const win = this.createBrowserWindow({
      width: 1180,
      height: 760,
      minWidth: 900,
      minHeight: 620,
      title: 'Astrogildo',
      backgroundColor: '#0b0e14',
      frame: true,
      transparent: false,
      show: false,
      webPreferences: getMainWindowWebPreferences(this.preloadPath)
    });

    win.once('ready-to-show', () => {
      win.show();
    });

    win.on('close', (rawEvent: unknown) => {
      if (this.isQuitting) {
        return;
      }
      const event = rawEvent as { preventDefault?: () => void } | undefined;
      event?.preventDefault?.();
      void this.hideToMascot();
    });

    win.on('minimize', (rawEvent: unknown) => {
      if (this.isQuitting) {
        return;
      }
      const event = rawEvent as { preventDefault?: () => void } | undefined;
      event?.preventDefault?.();
      void this.hideToMascot();
    });

    win.on('closed', () => {
      if (this.mainWindow === win) {
        this.mainWindow = null;
      }
    });

    if (this.devServerUrl) {
      void win.loadURL(this.devServerUrl);
    } else {
      void win.loadFile(path.join(this.appRootPath, 'dist', 'index.html'));
    }

    this.mainWindow = win;
    return win;
  }

  private async ensureMascotWindow(): Promise<BrowserWindowLike> {
    const existing = this.getMascotWindow();
    if (existing) {
      return existing;
    }

    const settings = await this.localStore.getSettings();
    const initialPos = clampMascotPosition(
      settings.mascotPosition,
      this.getActiveDisplays(),
      MASCOT_WINDOW_SIZE
    );

    const win = this.createBrowserWindow({
      x: initialPos.x,
      y: initialPos.y,
      width: MASCOT_WINDOW_SIZE.width,
      height: MASCOT_WINDOW_SIZE.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: getMainWindowWebPreferences(this.preloadPath)
    });

    win.setIgnoreMouseEvents(true, { forward: true });

    win.on('closed', () => {
      if (this.mascotWindow === win) {
        this.mascotWindow = null;
      }
    });

    if (this.devServerUrl) {
      const base = this.devServerUrl.endsWith('/')
        ? this.devServerUrl.slice(0, -1)
        : this.devServerUrl;
      void win.loadURL(`${base}/mascot.html`);
    } else {
      void win.loadFile(path.join(this.appRootPath, 'dist', 'mascot.html'));
    }

    this.mascotWindow = win;
    return win;
  }
}
