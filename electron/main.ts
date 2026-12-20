import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  protocol,
  screen,
  session,
  shell,
  systemPreferences,
  Tray
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DiagnosticsService,
  MIC_PRIVACY_SETTINGS_URI,
  type MicrophonePermissionStatus
} from './diagnostics/DiagnosticsService';
import { HotkeyManager } from './hotkeys/HotkeyManager';
import { IPC_CHANNELS, registerIpcHandlers } from './ipc/registerIpcHandlers';
import { AvatarRmsSchema } from './ipc/schemas';
import { PersonalityManager } from './personalities/PersonalityManager';
import { ImageProviderService } from './providers/ImageProvider';
import { WebSearchProvider } from './providers/WebSearchProvider';
import { RealtimeOrchestrator } from './realtime/RealtimeOrchestrator';
import {
  registerAssetProtocolHandler,
  registerPrivilegedAssetScheme
} from './security/AssetProtocol';
import { buildCspHeader } from './security/csp';
import { ArtifactStore } from './store/ArtifactStore';
import { LocalStore } from './store/LocalStore';
import { NotesRecordsStore } from './store/NotesRecordsStore';
import { SecretsManager } from './store/SecretsManager';
import { SessionStore } from './store/SessionStore';
import { ThumbnailBoardStore } from './store/ThumbnailBoardStore';
import { ToolRouter } from './tools/ToolRouter';
import { ComputerUseBridge } from './windows/ComputerUseBridge';
import { captureDisplayForComputerUse } from './windows/screenCapture';
import { TrayManager } from './windows/TrayManager';
import { WindowManager } from './windows/WindowManager';

let windowManager: WindowManager | null = null;
let trayManager: TrayManager | null = null;
let orchestrator: RealtimeOrchestrator | null = null;
let hotkeyManager: HotkeyManager | null = null;
let computerUseBridge: ComputerUseBridge | null = null;

// 16x16 cyan-accented PNG for Windows System Tray without external asset dependency
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVR4nGNgGAWjgP6ASf//fwYkTExMkD6w4Z9B8z8DAwMDAwMDw3+G/wz/Gf4z/Gf4z/Cf4T/Df4b/DP8Z/jP8Z/jP8J/hP8N/hv8M/xn+M/xn+M/wHwA2fR0b9U3fAAAAAElFTkSuQmCC';

function resolveAppDataDir(): string {
  return app.isPackaged
    ? path.join(app.getPath('userData'), 'data')
    : path.join(app.getAppPath(), 'data');
}

function resolveEnvFilePath(): string {
  return app.isPackaged
    ? path.join(path.dirname(app.getPath('exe')), '.env.local')
    : path.join(app.getAppPath(), '.env.local');
}

async function bootstrap(): Promise<void> {
  nativeTheme.themeSource = 'dark';

  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
  const cspHeader = buildCspHeader(isDev);

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [cspHeader]
      }
    });
  });

  const dataDir = resolveAppDataDir();
  registerAssetProtocolHandler(protocol, dataDir);

  const localStore = new LocalStore(dataDir);
  const sessionStore = new SessionStore(localStore);
  const personalityManager = new PersonalityManager(localStore.resolveSafePath('personalities'));
  const artifactStore = new ArtifactStore(localStore);
  const notesRecordsStore = new NotesRecordsStore(localStore);
  const thumbnailBoardStore = new ThumbnailBoardStore(localStore);
  const secretsManager = new SecretsManager(resolveEnvFilePath());
  await secretsManager.reload();
  const initialSettings = await localStore.getSettings();
  const imageProvider = new ImageProviderService({ localStore, secretsManager });

  computerUseBridge = new ComputerUseBridge({
    captureScreen: captureDisplayForComputerUse
  });
  computerUseBridge.onStateChange((state) => {
    windowManager?.broadcast(IPC_CHANNELS.COMPUTER_USE_STATE, state);
    trayManager?.updateState({ computerUseActive: state.enabled });
  });
  computerUseBridge.onConfirmationChange((request) => {
    windowManager?.broadcast(IPC_CHANNELS.COMPUTER_USE_CONFIRMATION, request);
  });
  computerUseBridge.onElevatedBlock((info) => {
    windowManager?.broadcast(IPC_CHANNELS.COMPUTER_USE_ELEVATED_BLOCK, info);
  });

  const webSearchProvider = new WebSearchProvider({
    localStore,
    secretsManager
  });

  const toolRouter = new ToolRouter({
    artifactStore,
    notesRecordsStore,
    computerUseBridge,
    imageProvider,
    thumbnailBoardStore,
    webSearchProvider
  });

  windowManager = new WindowManager({
    localStore,
    screen,
    preloadPath: path.join(__dirname, 'preload.cjs'),
    appRootPath: app.getAppPath(),
    devServerUrl: process.env.VITE_DEV_SERVER_URL,
    createBrowserWindow: (options) => new BrowserWindow(options),
    onQuit: () => {
      app.quit();
    }
  });

  toolRouter.onArtifactEvent((event) => {
    void windowManager?.handleArtifactEvent(event, {
      computerUseActive: computerUseBridge?.getState().enabled ?? false
    });
  });

  orchestrator = new RealtimeOrchestrator({
    localStore,
    sessionStore,
    secretsManager,
    personalityManager,
    toolRouter,
    artifactStore,
    computerUseBridge
  });

  hotkeyManager = new HotkeyManager({
    globalShortcut,
    onPushToTalkDown: () => {
      orchestrator?.handlePushToTalkDown();
    },
    onPushToTalkUp: () => {
      orchestrator?.handlePushToTalkUp();
    },
    onToggleVoice: () => {
      orchestrator?.toggleMute();
    },
    onKillSwitch: () => {
      void computerUseBridge?.killSwitch();
    }
  });
  hotkeyManager.start(initialSettings.hotkeys);

  orchestrator.onStateChange((state) => {
    windowManager?.broadcast(IPC_CHANNELS.STATE_SYNC, state);
    trayManager?.updateState({ muted: state.muted });
  });

  orchestrator.onAvatarStateChange((avatarState) => {
    windowManager?.broadcast(IPC_CHANNELS.AVATAR_STATE, avatarState);
  });

  ipcMain.on(IPC_CHANNELS.AVATAR_RMS, (_event, rawRms: unknown) => {
    const parsed = AvatarRmsSchema.safeParse(rawRms);
    if (parsed.success) {
      windowManager?.broadcast(IPC_CHANNELS.AVATAR_RMS, parsed.data);
    }
  });

  ipcMain.on(IPC_CHANNELS.AUDIO_CONNECT_PORT, (event) => {
    const port = event.ports[0];
    if (port && orchestrator) {
      orchestrator.attachAudioPort(port);
    }
  });

  const diagnosticsService = new DiagnosticsService({
    secretsManager,
    getGlobalHotkeyStatus: () =>
      hotkeyManager?.getDiagnostic() ?? {
        status: 'pending',
        engine: 'uninitialized',
        message: 'Aguardando inicialização do HotkeyManager (push_to_talk / toggle).'
      },
    testComputerUseWorker: () =>
      computerUseBridge?.testWorker() ??
      Promise.resolve({
        status: 'pending',
        message: 'Worker do ComputerUseMode indisponível.'
      }),
    getMicAccessStatus: (): MicrophonePermissionStatus => {
      try {
        const status = systemPreferences.getMediaAccessStatus('microphone');
        if (
          status === 'granted' ||
          status === 'denied' ||
          status === 'not-determined' ||
          status === 'restricted'
        ) {
          return status;
        }
        return 'unknown';
      } catch {
        return 'unknown';
      }
    },
    openExternal: async (uri: string) => {
      if (uri !== MIC_PRIVACY_SETTINGS_URI) {
        throw new Error(`Disallowed external URI: ${uri}`);
      }
      await shell.openExternal(uri);
    }
  });

  registerIpcHandlers({
    ipcMain,
    localStore,
    secretsManager,
    diagnosticsService,
    personalityManager,
    orchestrator,
    artifactStore,
    notesRecordsStore,
    thumbnailBoardStore,
    copyPngToClipboard: (buffer) => {
      const image = nativeImage.createFromBuffer(buffer);
      clipboard.writeImage(image);
    },
    exportPngWithDialog: async (buffer, defaultFileName) => {
      const saveOptions = {
        title: 'Exportar imagem PNG',
        defaultPath: defaultFileName,
        filters: [{ name: 'PNG Image', extensions: ['png'] }]
      };
      const focused = BrowserWindow.getFocusedWindow();
      const result = focused
        ? await dialog.showSaveDialog(focused, saveOptions)
        : await dialog.showSaveDialog(saveOptions);
      if (result.canceled || !result.filePath) {
        return null;
      }
      await fs.writeFile(result.filePath, buffer);
      return result.filePath;
    },
    windowManager,
    computerUseBridge,
    onSettingsUpdated: async (updated) => {
      hotkeyManager?.updateHotkeys(updated.hotkeys);
      if (orchestrator && orchestrator.getState().voiceInputMode !== updated.voiceInputMode) {
        await orchestrator.setVoiceInputMode(updated.voiceInputMode);
      }
    }
  });

  await windowManager.init();

  trayManager = new TrayManager({
    createTray: () => new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL)),
    buildMenu: (template) => Menu.buildFromTemplate(template),
    onShowMain: () => {
      void windowManager?.showMainWindow();
    },
    onToggleMascot: () => {
      void windowManager?.toggleMascotMode();
    },
    onToggleMute: () => {
      orchestrator?.toggleMute();
    },
    onDisableComputerUse: () => {
      void computerUseBridge?.killSwitch();
    },
    onQuit: () => {
      windowManager?.quit();
    }
  });
  trayManager.init();
}

registerPrivilegedAssetScheme(protocol);

app.whenReady().then(() => {
  void bootstrap();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void windowManager?.showMainWindow();
    }
  });
});

app.on('will-quit', () => {
  hotkeyManager?.stop();
  trayManager?.destroy();
  windowManager?.dispose();
  void computerUseBridge?.dispose();
});

app.on('window-all-closed', () => {
  if (orchestrator) {
    void orchestrator.stopSession().catch(() => undefined);
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
