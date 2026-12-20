import { app, BrowserWindow, ipcMain, nativeTheme, session } from 'electron';
import path from 'node:path';
import { registerIpcHandlers } from './ipc/registerIpcHandlers';
import { buildCspHeader } from './security/csp';
import { getMainWindowWebPreferences } from './security/windowConfig';
import { LocalStore } from './store/LocalStore';
import { SecretsManager } from './store/SecretsManager';

let mainWindow: BrowserWindow | null = null;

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
  const secretsManager = new SecretsManager(resolveEnvFilePath());
  await secretsManager.reload();

  registerIpcHandlers({
    ipcMain,
    localStore,
    secretsManager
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
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
