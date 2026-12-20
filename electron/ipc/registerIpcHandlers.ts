import { z } from 'zod';
import { DiagnosticsService } from '../diagnostics/DiagnosticsService';
import { ArtifactStore } from '../store/ArtifactStore';
import { LocalStore } from '../store/LocalStore';
import { NotesRecordsStore } from '../store/NotesRecordsStore';
import { SecretsManager } from '../store/SecretsManager';
import type { AppSettings } from '../store/settingsSchema';
import { RealtimeOrchestrator } from '../realtime/RealtimeOrchestrator';
import {
  AppSettingsSchema,
  ArtifactsListArgsSchema,
  ArtifactsListResponseSchema,
  ArtifactsMenuSelectArgsSchema,
  DataRecordSchema,
  DeleteByIdArgsSchema,
  DeleteResultSchema,
  DiagnosticsRunArgsSchema,
  EnvironmentDiagnosticReportSchema,
  IPC_CHANNELS,
  NoArgsSchema,
  NoteSchema,
  NotesListResponseSchema,
  NotesUpsertArgsSchema,
  OpenMicSettingsResultSchema,
  RecordsListResponseSchema,
  RecordsUpsertArgsSchema,
  SecretsStatusSchema,
  SessionRuntimeStateSchema,
  SessionSendTextArgsSchema,
  SettingsUpdateArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema
} from './schemas';

export { IPC_CHANNELS };

export interface IpcMainLike {
  handle(
    channel: string,
    listener: (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown
  ): void;
}

export interface RegisterIpcDependencies {
  ipcMain: IpcMainLike;
  localStore: LocalStore;
  secretsManager: SecretsManager;
  diagnosticsService: DiagnosticsService;
  orchestrator?: RealtimeOrchestrator;
  artifactStore?: ArtifactStore;
  notesRecordsStore?: NotesRecordsStore;
  onSettingsUpdated?: (settings: AppSettings) => Promise<void> | void;
}

function registerValidatedChannel<TArgs extends z.ZodTypeAny, TRes extends z.ZodTypeAny>(
  ipcMain: IpcMainLike,
  channel: string,
  argsSchema: TArgs,
  responseSchema: TRes,
  handler: (args: z.infer<TArgs>) => Promise<z.infer<TRes>> | z.infer<TRes>
): void {
  ipcMain.handle(channel, async (_event, ...rawArgs: unknown[]) => {
    const parsedArgs = argsSchema.parse(rawArgs);
    const result = await handler(parsedArgs);
    return responseSchema.parse(result);
  });
}

/**
 * Registers all strictly validated IPC handlers on the Electron Main process.
 */
export function registerIpcHandlers({
  ipcMain,
  localStore,
  secretsManager,
  diagnosticsService,
  orchestrator,
  artifactStore,
  notesRecordsStore,
  onSettingsUpdated
}: RegisterIpcDependencies): void {
  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.SETTINGS_GET,
    NoArgsSchema,
    AppSettingsSchema,
    () => localStore.getSettings()
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.SETTINGS_UPDATE,
    SettingsUpdateArgsSchema,
    AppSettingsSchema,
    async ([patch]) => {
      const updated = await localStore.updateSettings(patch);
      if (orchestrator) {
        const current = orchestrator.getState();
        if (
          current.active &&
          current.session &&
          patch.providers?.voice &&
          current.session.provider !== updated.providers.voice
        ) {
          await orchestrator.switchVoiceProvider(updated.providers.voice);
        }
      }
      await onSettingsUpdated?.(updated);
      return updated;
    }
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.SECRETS_STATUS,
    NoArgsSchema,
    SecretsStatusSchema,
    () => secretsManager.getStatus()
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.SECRETS_RELOAD,
    NoArgsSchema,
    SecretsStatusSchema,
    () => secretsManager.reload()
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.DIAGNOSTICS_RUN,
    DiagnosticsRunArgsSchema,
    EnvironmentDiagnosticReportSchema,
    ([clientContext]) => diagnosticsService.run(clientContext)
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.DIAGNOSTICS_OPEN_MIC_SETTINGS,
    NoArgsSchema,
    OpenMicSettingsResultSchema,
    () => diagnosticsService.openMicSettings()
  );

  if (orchestrator) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.SESSION_START,
      NoArgsSchema,
      SessionRuntimeStateSchema,
      () => orchestrator.startSession()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.SESSION_STOP,
      NoArgsSchema,
      SessionRuntimeStateSchema,
      () => orchestrator.stopSession()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.SESSION_SEND_TEXT,
      SessionSendTextArgsSchema,
      SessionRuntimeStateSchema,
      ([{ text }]) => orchestrator.sendText(text)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.SESSION_GET_STATE,
      NoArgsSchema,
      SessionRuntimeStateSchema,
      () => orchestrator.getState()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.VOICE_SET_MODE,
      VoiceSetModeArgsSchema,
      SessionRuntimeStateSchema,
      ([{ mode }]) => orchestrator.setVoiceInputMode(mode)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.VOICE_SET_MUTED,
      VoiceSetMutedArgsSchema,
      SessionRuntimeStateSchema,
      ([{ muted }]) => orchestrator.setMuted(muted)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.ARTIFACTS_MENU_SELECT,
      ArtifactsMenuSelectArgsSchema,
      SessionRuntimeStateSchema,
      ([selection]) => orchestrator.selectMenuOption(selection)
    );
  }

  if (artifactStore) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.ARTIFACTS_LIST,
      ArtifactsListArgsSchema,
      ArtifactsListResponseSchema,
      ([{ sessionId }]) => artifactStore.listSessionArtifacts(sessionId)
    );
  }

  if (notesRecordsStore) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.NOTES_LIST,
      NoArgsSchema,
      NotesListResponseSchema,
      () => notesRecordsStore.listNotes()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.NOTES_UPSERT,
      NotesUpsertArgsSchema,
      NoteSchema,
      ([input]) => notesRecordsStore.upsertNote(input)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.NOTES_DELETE,
      DeleteByIdArgsSchema,
      DeleteResultSchema,
      async ([{ id }]) => ({
        deleted: await notesRecordsStore.deleteNote(id),
        id
      })
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.RECORDS_LIST,
      NoArgsSchema,
      RecordsListResponseSchema,
      () => notesRecordsStore.listRecords()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.RECORDS_UPSERT,
      RecordsUpsertArgsSchema,
      DataRecordSchema,
      ([input]) => notesRecordsStore.upsertRecord(input)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.RECORDS_DELETE,
      DeleteByIdArgsSchema,
      DeleteResultSchema,
      async ([{ id }]) => ({
        deleted: await notesRecordsStore.deleteRecord(id),
        id
      })
    );
  }
}
