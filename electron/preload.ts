import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsPatchSchema,
  IPC_CHANNELS,
  type AppSettings,
  type AppSettingsPatch
} from './ipc/schemas';
import type { SecretsStatus } from './store/SecretsManager';

export interface AstrogildoApi {
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: AppSettingsPatch) => Promise<AppSettings>;
  };
  secrets: {
    status: () => Promise<SecretsStatus>;
    reload: () => Promise<SecretsStatus>;
  };
}

const api: AstrogildoApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch: AppSettingsPatch) => {
      const validated = AppSettingsPatchSchema.parse(patch);
      return ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, validated);
    }
  },
  secrets: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_STATUS),
    reload: () => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_RELOAD)
  }
};

contextBridge.exposeInMainWorld('astrogildo', api);
