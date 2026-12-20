import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettingsPatchSchema,
  ArtifactImageActionArgsSchema,
  AvatarRmsSchema,
  ArtifactsListArgsSchema,
  ArtifactsMenuSelectArgsSchema,
  ComputerUseRespondConfirmationArgsSchema,
  ComputerUseSetEnabledArgsSchema,
  DataRecordUpsertInputSchema,
  DeleteByIdArgsSchema,
  DiagnosticsClientContextSchema,
  IPC_CHANNELS,
  MascotMoveArgsSchema,
  MascotSetIgnoreMouseArgsSchema,
  NoteUpsertInputSchema,
  PersonalitiesDeleteArgsSchema,
  PersonalitiesSaveArgsSchema,
  SessionSendTextArgsSchema,
  ThumbnailsNumberArgsSchema,
  ThumbnailsRevertArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema
} from './ipc/preloadSchemas';
import type {
  AppSettings,
  AppSettingsPatch,
  Artifact,
  ArtifactEvent,
  AvatarState,
  ComputerUseState,
  ComputerUseWorkerDiagnostic,
  ConfirmationDecision,
  ConfirmationRequest,
  DataRecord,
  DataRecordUpsertInput,
  DeletePersonalityResult,
  DiagnosticsClientContext,
  ElevatedWindowBlockInfo,
  EnvironmentDiagnosticReport,
  MascotBadgePayload,
  Note,
  NoteUpsertInput,
  OpenMicSettingsResult,
  Personality,
  SavePersonalityInput,
  SessionRuntimeState,
  ThumbnailBoard
} from './ipc/schemas';
import type { VoiceInputMode } from './realtime/OpenAIRealtimeAdapter';
import type { SecretsStatus } from './store/SecretsManager';

export interface AudioChannelHandle {
  sendAudio: (pcm16: Uint8Array) => void;
  close: () => void;
}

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
    emitAvatarRms: (rms: number) => void;
    onAvatarRms: (listener: (rms: number) => void) => () => void;
  };
  voice: {
    setMode: (mode: VoiceInputMode) => Promise<SessionRuntimeState>;
    setMuted: (muted: boolean) => Promise<SessionRuntimeState>;
  };
  audio: {
    openChannel: (
      onMessage: (data: Uint8Array | { type: 'clearPlaybackBuffer' }) => void
    ) => AudioChannelHandle;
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
    copyImage: (sessionId: string, artifactId: string) => Promise<{ copied: boolean }>;
    exportImage: (
      sessionId: string,
      artifactId: string
    ) => Promise<{ exported: boolean; filePath?: string }>;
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
  thumbnails: {
    getBoard: () => Promise<ThumbnailBoard>;
    revert: (number: number, versionId: string) => Promise<ThumbnailBoard>;
    exportPng: (number: number) => Promise<{ exported: boolean; filePath?: string }>;
    copy: (number: number) => Promise<{ copied: boolean }>;
  };
  window: {
    showMain: () => Promise<{ ok: true }>;
    hideToMascot: () => Promise<{ ok: true }>;
    mascotSetIgnoreMouse: (ignore: boolean) => Promise<{ ok: true }>;
    mascotMove: (params: {
      x: number;
      y: number;
      persist?: boolean;
    }) => Promise<{ x: number; y: number; displayId: number }>;
    onMascotBadge: (listener: (payload: MascotBadgePayload) => void) => () => void;
  };
  app: {
    quit: () => Promise<{ ok: true }>;
  };
  computerUse: {
    getState: () => Promise<ComputerUseState>;
    setEnabled: (enabled: boolean) => Promise<ComputerUseState>;
    testWorker: () => Promise<ComputerUseWorkerDiagnostic>;
    respondConfirmation: (
      requestId: string,
      decision: ConfirmationDecision
    ) => Promise<{ handled: boolean }>;
    kill: () => Promise<ComputerUseState>;
    onStateChange: (listener: (state: ComputerUseState) => void) => () => void;
    onConfirmation: (listener: (request: ConfirmationRequest | null) => void) => () => void;
    onElevatedBlock: (listener: (info: ElevatedWindowBlockInfo) => void) => () => void;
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
    },
    emitAvatarRms: (rms: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(rms) ? rms : 0));
      const validated = AvatarRmsSchema.parse(clamped);
      ipcRenderer.send(IPC_CHANNELS.AVATAR_RMS, validated);
    },
    onAvatarRms: (listener) => {
      const handler = (_event: unknown, rms: number) => listener(rms);
      ipcRenderer.on(IPC_CHANNELS.AVATAR_RMS, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.AVATAR_RMS, handler);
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
    openChannel: (onMessage) => {
      const channel = new MessageChannel();
      ipcRenderer.postMessage(IPC_CHANNELS.AUDIO_CONNECT_PORT, null, [channel.port2]);

      channel.port1.onmessage = (event) => {
        const data = event.data;
        if (
          data instanceof ArrayBuffer ||
          Object.prototype.toString.call(data) === '[object ArrayBuffer]'
        ) {
          onMessage(new Uint8Array(data as ArrayBuffer));
        } else if (ArrayBuffer.isView(data)) {
          onMessage(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        } else if (
          data &&
          typeof data === 'object' &&
          (data as { type?: unknown }).type === 'clearPlaybackBuffer'
        ) {
          onMessage({ type: 'clearPlaybackBuffer' });
        }
      };
      channel.port1.start();

      return {
        sendAudio: (pcm16: Uint8Array) => {
          const copy = new Uint8Array(pcm16.byteLength);
          copy.set(pcm16);
          channel.port1.postMessage(copy);
        },
        close: () => {
          channel.port1.close();
        }
      };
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
    copyImage: (sessionId: string, artifactId: string) => {
      const [payload] = ArtifactImageActionArgsSchema.parse([{ sessionId, artifactId }]);
      return ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_COPY_IMAGE, payload);
    },
    exportImage: (sessionId: string, artifactId: string) => {
      const [payload] = ArtifactImageActionArgsSchema.parse([{ sessionId, artifactId }]);
      return ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_EXPORT_IMAGE, payload);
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
  thumbnails: {
    getBoard: () => ipcRenderer.invoke(IPC_CHANNELS.THUMBNAILS_GET_BOARD),
    revert: (number: number, versionId: string) => {
      const [payload] = ThumbnailsRevertArgsSchema.parse([{ number, versionId }]);
      return ipcRenderer.invoke(IPC_CHANNELS.THUMBNAILS_REVERT, payload);
    },
    exportPng: (number: number) => {
      const [payload] = ThumbnailsNumberArgsSchema.parse([{ number }]);
      return ipcRenderer.invoke(IPC_CHANNELS.THUMBNAILS_EXPORT, payload);
    },
    copy: (number: number) => {
      const [payload] = ThumbnailsNumberArgsSchema.parse([{ number }]);
      return ipcRenderer.invoke(IPC_CHANNELS.THUMBNAILS_COPY, payload);
    }
  },
  window: {
    showMain: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SHOW_MAIN),
    hideToMascot: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_HIDE_TO_MASCOT),
    mascotSetIgnoreMouse: (ignore: boolean) => {
      const [payload] = MascotSetIgnoreMouseArgsSchema.parse([{ ignore }]);
      return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MASCOT_SET_IGNORE_MOUSE, payload);
    },
    mascotMove: (params) => {
      const [payload] = MascotMoveArgsSchema.parse([params]);
      return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MASCOT_MOVE, payload);
    },
    onMascotBadge: (listener) => {
      const handler = (_event: unknown, payload: MascotBadgePayload) => listener(payload);
      ipcRenderer.on(IPC_CHANNELS.WINDOW_MASCOT_BADGE, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MASCOT_BADGE, handler);
      };
    }
  },
  app: {
    quit: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT)
  },
  computerUse: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_GET_STATE),
    setEnabled: (enabled: boolean) => {
      const [payload] = ComputerUseSetEnabledArgsSchema.parse([{ enabled }]);
      return ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_SET_ENABLED, payload);
    },
    testWorker: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_TEST_WORKER),
    respondConfirmation: (requestId: string, decision: ConfirmationDecision) => {
      const [payload] = ComputerUseRespondConfirmationArgsSchema.parse([{ requestId, decision }]);
      return ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_RESPOND_CONFIRMATION, payload);
    },
    kill: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_KILL),
    onStateChange: (listener) => {
      const handler = (_event: unknown, state: ComputerUseState) => listener(state);
      ipcRenderer.on(IPC_CHANNELS.COMPUTER_USE_STATE, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.COMPUTER_USE_STATE, handler);
      };
    },
    onConfirmation: (listener) => {
      const handler = (_event: unknown, request: ConfirmationRequest | null) => listener(request);
      ipcRenderer.on(IPC_CHANNELS.COMPUTER_USE_CONFIRMATION, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.COMPUTER_USE_CONFIRMATION, handler);
      };
    },
    onElevatedBlock: (listener) => {
      const handler = (_event: unknown, info: ElevatedWindowBlockInfo) => listener(info);
      ipcRenderer.on(IPC_CHANNELS.COMPUTER_USE_ELEVATED_BLOCK, handler);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.COMPUTER_USE_ELEVATED_BLOCK, handler);
      };
    }
  }
};

contextBridge.exposeInMainWorld('astrogildo', api);
