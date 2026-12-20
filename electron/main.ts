import { app, BrowserWindow, ipcMain, nativeTheme, session } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS, registerIpcHandlers } from './ipc/registerIpcHandlers';
import { RealtimeOrchestrator } from './realtime/RealtimeOrchestrator';
import { buildCspHeader } from './security/csp';
import { getMainWindowWebPreferences } from './security/windowConfig';
import { LocalStore } from './store/LocalStore';
import { SecretsManager } from './store/SecretsManager';
import { SessionStore } from './store/SessionStore';

let mainWindow: BrowserWindow | null = null;
let orchestrator: RealtimeOrchestrator | null = null;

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
  const secretsManager = new SecretsManager(resolveEnvFilePath());
  await secretsManager.reload();

  orchestrator = new RealtimeOrchestrator({
    localStore,
    sessionStore,
    secretsManager
  });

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

  registerIpcHandlers({
    ipcMain,
    localStore,
    secretsManager,
    orchestrator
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

app.on('window-all-closed', () => {
  if (orchestrator) {
    void orchestrator.stopSession().catch(() => undefined);
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
