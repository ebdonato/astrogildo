import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsPatchSchema,
  ArtifactsListArgsSchema,
  ArtifactsMenuSelectArgsSchema,
  ComputerUseSetEnabledArgsSchema,
  DeleteByIdArgsSchema,
  DiagnosticsClientContextSchema,
  IPC_CHANNELS,
  PersonalitiesDeleteArgsSchema,
  PersonalitiesSaveArgsSchema,
  NoteUpsertInputSchema,
  DataRecordUpsertInputSchema,
  SessionSendTextArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema,
  type AppSettings,
  type AppSettingsPatch,
  type Artifact,
  type ArtifactEvent,
  type AvatarState,
  type ComputerUseState,
  type ComputerUseWorkerDiagnostic,
  type DeletePersonalityResult,
  type DataRecord,
  type DataRecordUpsertInput,
  type DiagnosticsClientContext,
  type EnvironmentDiagnosticReport,
  type Note,
  type NoteUpsertInput,
  type OpenMicSettingsResult,
  type Personality,
  type SavePersonalityInput,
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
  personalities: {
    list: () => Promise<Personality[]>;
    save: (input: SavePersonalityInput) => Promise<Personality>;
    delete: (slug: string) => Promise<DeletePersonalityResult>;
  };
  artifacts: {
    list: (sessionId: string) => Promise<Artifact[]>;
    menuSelect: (params: {
      artifactId: string;
      optionId: string;
      value?: string;
    }) => Promise<SessionRuntimeState>;
    onEvent: (listener: (event: ArtifactEvent) => void) => () => void;
  };
  notes: {
    list: () => Promise<Note[]>;
    upsert: (input: NoteUpsertInput) => Promise<Note>;
    delete: (id: string) => Promise<{ deleted: boolean; id: string }>;
  };
  records: {
    list: () => Promise<DataRecord[]>;
    upsert: (input: DataRecordUpsertInput) => Promise<DataRecord>;
    delete: (id: string) => Promise<{ deleted: boolean; id: string }>;
  };
  computerUse: {
    getState: () => Promise<ComputerUseState>;
    setEnabled: (enabled: boolean) => Promise<ComputerUseState>;
    testWorker: () => Promise<ComputerUseWorkerDiagnostic>;
    onStateChange: (listener: (state: ComputerUseState) => void) => () => void;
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
  },
  personalities: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PERSONALITIES_LIST),
    save: (input: SavePersonalityInput) => {
      const [payload] = PersonalitiesSaveArgsSchema.parse([input]);
      return ipcRenderer.invoke(IPC_CHANNELS.PERSONALITIES_SAVE, payload);
    },
    delete: (slug: string) => {
      const [payload] = PersonalitiesDeleteArgsSchema.parse([{ slug }]);
      return ipcRenderer.invoke(IPC_CHANNELS.PERSONALITIES_DELETE, payload);
    }
  },
  artifacts: {
    list: (sessionId: string) => {
      const [payload] = ArtifactsListArgsSchema.parse([{ sessionId }]);
      return ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_LIST, payload);
    },
    menuSelect: (params) => {
      const [payload] = ArtifactsMenuSelectArgsSchema.parse([params]);
      return ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_MENU_SELECT, payload);
    },
    onEvent: (listener) => {
      const handler = (_event: unknown, artifactEvent: ArtifactEvent) => listener(artifactEvent);
      ipcRenderer.on(IPC_CHANNELS.ARTIFACT_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.ARTIFACT_EVENT, handler);
      };
    }
  },
  notes: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.NOTES_LIST),
    upsert: (input: NoteUpsertInput) => {
      const validated = NoteUpsertInputSchema.parse(input);
      return ipcRenderer.invoke(IPC_CHANNELS.NOTES_UPSERT, validated);
    },
    delete: (id: string) => {
      const [payload] = DeleteByIdArgsSchema.parse([{ id }]);
      return ipcRenderer.invoke(IPC_CHANNELS.NOTES_DELETE, payload);
    }
  },
  records: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.RECORDS_LIST),
    upsert: (input: DataRecordUpsertInput) => {
      const validated = DataRecordUpsertInputSchema.parse(input);
      return ipcRenderer.invoke(IPC_CHANNELS.RECORDS_UPSERT, validated);
    },
    delete: (id: string) => {
      const [payload] = DeleteByIdArgsSchema.parse([{ id }]);
      return ipcRenderer.invoke(IPC_CHANNELS.RECORDS_DELETE, payload);
    }
  },
  computerUse: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_GET_STATE),
    setEnabled: (enabled: boolean) => {
      const [payload] = ComputerUseSetEnabledArgsSchema.parse([{ enabled }]);
      return ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_SET_ENABLED, payload);
    },
    testWorker: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_TEST_WORKER),
    onStateChange: (listener) => {
      const handler = (_event: unknown, state: ComputerUseState) => listener(state);
      ipcRenderer.on(IPC_CHANNELS.COMPUTER_USE_STATE, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.COMPUTER_USE_STATE, handler);
      };
    }
  }
};

contextBridge.exposeInMainWorld('astrogildo', api);
