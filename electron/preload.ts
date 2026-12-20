import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsPatchSchema,
  DiagnosticsClientContextSchema,
  IPC_CHANNELS,
  type AppSettings,
  type AppSettingsPatch,
  type DiagnosticsClientContext,
  type EnvironmentDiagnosticReport,
  type OpenMicSettingsResult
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
  diagnostics: {
    run: (clientContext?: DiagnosticsClientContext) => Promise<EnvironmentDiagnosticReport>;
    openMicSettings: () => Promise<OpenMicSettingsResult>;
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
  },
  diagnostics: {
    run: (clientContext?: DiagnosticsClientContext) => {
      if (clientContext === undefined) {
        return ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN);
      }
      const validated = DiagnosticsClientContextSchema.parse(clientContext);
      return ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_RUN, validated);
    },
    openMicSettings: () => ipcRenderer.invoke(IPC_CHANNELS.DIAGNOSTICS_OPEN_MIC_SETTINGS)
  }
};

contextBridge.exposeInMainWorld('astrogildo', api);
