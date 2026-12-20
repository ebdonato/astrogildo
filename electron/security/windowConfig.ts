import type { WebPreferences } from 'electron';

/**
 * Returns hardened Electron WebPreferences for BrowserWindow instances.
 */
export function getMainWindowWebPreferences(preloadPath: string): WebPreferences {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false
  };
}
