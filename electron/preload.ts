import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsPatchSchema,
  DiagnosticsClientContextSchema,
  IPC_CHANNELS,
  SessionSendTextArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema,
  type AppSettings,
  type AppSettingsPatch,
  type AvatarState,
  type DiagnosticsClientContext,
  type EnvironmentDiagnosticReport,
  type OpenMicSettingsResult,
  type SessionRuntimeState
} from './ipc/schemas';
import type { VoiceInputMode } from './realtime/OpenAIRealtimeAdapter';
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
  session: {
    start: () => Promise<SessionRuntimeState>;
    stop: () => Promise<SessionRuntimeState>;
    sendText: (text: string) => Promise<SessionRuntimeState>;
    getState: () => Promise<SessionRuntimeState>;
    onStateSync: (listener: (state: SessionRuntimeState) => void) => () => void;
    onAvatarState: (listener: (avatarState: AvatarState) => void) => () => void;
  };
  voice: {
    setMode: (mode: VoiceInputMode) => Promise<SessionRuntimeState>;
    setMuted: (muted: boolean) => Promise<SessionRuntimeState>;
  };
  audio: {
    connectPort: (port: MessagePort) => void;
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
  session: {
    start: () => ipcRenderer.invoke(IPC_CHANNELS.SESSION_START),
    stop: () => ipcRenderer.invoke(IPC_CHANNELS.SESSION_STOP),
    sendText: (text: string) => {
      const [payload] = SessionSendTextArgsSchema.parse([{ text }]);
      return ipcRenderer.invoke(IPC_CHANNELS.SESSION_SEND_TEXT, payload);
    },
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.SESSION_GET_STATE),
    onStateSync: (listener) => {
      const handler = (_event: unknown, state: SessionRuntimeState) => listener(state);
      ipcRenderer.on(IPC_CHANNELS.STATE_SYNC, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.STATE_SYNC, handler);
      };
    },
    onAvatarState: (listener) => {
      const handler = (_event: unknown, avatarState: AvatarState) => listener(avatarState);
      ipcRenderer.on(IPC_CHANNELS.AVATAR_STATE, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.AVATAR_STATE, handler);
      };
    }
  },
  voice: {
    setMode: (mode: VoiceInputMode) => {
      const [payload] = VoiceSetModeArgsSchema.parse([{ mode }]);
      return ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_MODE, payload);
    },
    setMuted: (muted: boolean) => {
      const [payload] = VoiceSetMutedArgsSchema.parse([{ muted }]);
      return ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_MUTED, payload);
    }
  },
  audio: {
    connectPort: (port: MessagePort) => {
      ipcRenderer.postMessage(IPC_CHANNELS.AUDIO_CONNECT_PORT, null, [port]);
    }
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
