import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  nativeTheme,
  session,
  shell,
  systemPreferences
} from 'electron';
import path from 'node:path';
import {
  DiagnosticsService,
  MIC_PRIVACY_SETTINGS_URI,
  type MicrophonePermissionStatus
} from './diagnostics/DiagnosticsService';
import { HotkeyManager } from './hotkeys/HotkeyManager';
import { IPC_CHANNELS, registerIpcHandlers } from './ipc/registerIpcHandlers';
import { PersonalityManager } from './personalities/PersonalityManager';
import { WebSearchProvider } from './providers/WebSearchProvider';
import { RealtimeOrchestrator } from './realtime/RealtimeOrchestrator';
import { buildCspHeader } from './security/csp';
import { getMainWindowWebPreferences } from './security/windowConfig';
import { ArtifactStore } from './store/ArtifactStore';
import { LocalStore } from './store/LocalStore';
import { NotesRecordsStore } from './store/NotesRecordsStore';
import { SecretsManager } from './store/SecretsManager';
import { SessionStore } from './store/SessionStore';
import { ToolRouter } from './tools/ToolRouter';
import { ComputerUseBridge } from './windows/ComputerUseBridge';
import { captureDisplayForComputerUse } from './windows/screenCapture';

let mainWindow: BrowserWindow | null = null;
let orchestrator: RealtimeOrchestrator | null = null;
let hotkeyManager: HotkeyManager | null = null;
let computerUseBridge: ComputerUseBridge | null = null;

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

function createMainWindow(): BrowserWindow {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    title: 'Astrogildo',
    backgroundColor: '#0b0e14',
    frame: true,
    transparent: false,
    show: false,
    webPreferences: getMainWindowWebPreferences(preloadPath)
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  return win;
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

  const localStore = new LocalStore(resolveAppDataDir());
  const sessionStore = new SessionStore(localStore);
  const personalityManager = new PersonalityManager(localStore.resolveSafePath('personalities'));
  const artifactStore = new ArtifactStore(localStore);
  const notesRecordsStore = new NotesRecordsStore(localStore);
  const secretsManager = new SecretsManager(resolveEnvFilePath());
  await secretsManager.reload();
  const initialSettings = await localStore.getSettings();

  computerUseBridge = new ComputerUseBridge({
    captureScreen: captureDisplayForComputerUse
  });
  computerUseBridge.onStateChange((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.COMPUTER_USE_STATE, state);
    }
  });

  const webSearchProvider = new WebSearchProvider({
    localStore,
    secretsManager
  });

  const toolRouter = new ToolRouter({
    artifactStore,
    notesRecordsStore,
    computerUseBridge,
    webSearchProvider
  });

  toolRouter.onArtifactEvent((event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.ARTIFACT_EVENT, event);
    }
  });

  orchestrator = new RealtimeOrchestrator({
    localStore,
    sessionStore,
    secretsManager,
    personalityManager,
    toolRouter,
    artifactStore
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
    }
  });
  hotkeyManager.start(initialSettings.hotkeys);

  orchestrator.onStateChange((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.STATE_SYNC, state);
    }
  });

  orchestrator.onAvatarStateChange((avatarState) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.AVATAR_STATE, avatarState);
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
    computerUseBridge,
    onSettingsUpdated: async (updated) => {
      hotkeyManager?.updateHotkeys(updated.hotkeys);
      if (orchestrator && orchestrator.getState().voiceInputMode !== updated.voiceInputMode) {
        await orchestrator.setVoiceInputMode(updated.voiceInputMode);
      }
    }
  });

  mainWindow = createMainWindow();
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  void bootstrap();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('will-quit', () => {
  hotkeyManager?.stop();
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
