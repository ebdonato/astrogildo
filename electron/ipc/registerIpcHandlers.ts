import { z } from 'zod';
import { DiagnosticsService } from '../diagnostics/DiagnosticsService';
import { PersonalityManager } from '../personalities/PersonalityManager';
import { ArtifactStore } from '../store/ArtifactStore';
import { LocalStore } from '../store/LocalStore';
import { NotesRecordsStore } from '../store/NotesRecordsStore';
import { SecretsManager } from '../store/SecretsManager';
import { ThumbnailBoardStore } from '../store/ThumbnailBoardStore';
import type { AppSettings } from '../store/settingsSchema';
import { RealtimeOrchestrator } from '../realtime/RealtimeOrchestrator';
import { ComputerUseBridge } from '../windows/ComputerUseBridge';
import {
  AppSettingsSchema,
  ArtifactImageActionArgsSchema,
  ComputerUseRespondConfirmationArgsSchema,
  ComputerUseRespondConfirmationResultSchema,
  ComputerUseSetEnabledArgsSchema,
  ComputerUseStateSchema,
  ComputerUseWorkerDiagnosticSchema,
  DeletePersonalityResultSchema,
  ArtifactsListArgsSchema,
  ArtifactsListResponseSchema,
  ArtifactsMenuSelectArgsSchema,
  CopyImageResponseSchema,
  DataRecordSchema,
  DeleteByIdArgsSchema,
  DeleteResultSchema,
  DiagnosticsRunArgsSchema,
  EnvironmentDiagnosticReportSchema,
  IPC_CHANNELS,
  MascotMoveArgsSchema,
  MascotMoveResultSchema,
  MascotSetIgnoreMouseArgsSchema,
  NoArgsSchema,
  NoteSchema,
  NotesListResponseSchema,
  NotesUpsertArgsSchema,
  OkResultSchema,
  OpenMicSettingsResultSchema,
  PersonalitiesDeleteArgsSchema,
  PersonalitiesListResponseSchema,
  PersonalitiesSaveArgsSchema,
  PersonalitySchema,
  RecordsListResponseSchema,
  RecordsUpsertArgsSchema,
  SecretsStatusSchema,
  SessionRuntimeStateSchema,
  SessionSendTextArgsSchema,
  SettingsUpdateArgsSchema,
  ThumbnailBoardSchema,
  ThumbnailsExportResponseSchema,
  ThumbnailsNumberArgsSchema,
  ThumbnailsRevertArgsSchema,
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

export interface WindowManagerLike {
  showMainWindow(): Promise<void> | void;
  hideToMascot(): Promise<void> | void;
  setMascotIgnoreMouse(ignore: boolean): void;
  moveMascotWindow(
    x: number,
    y: number,
    persist: boolean
  ): Promise<{ x: number; y: number; displayId: number }>;
  quit(): void;
}

export interface RegisterIpcDependencies {
  ipcMain: IpcMainLike;
  localStore: LocalStore;
  secretsManager: SecretsManager;
  diagnosticsService: DiagnosticsService;
  personalityManager?: PersonalityManager;
  orchestrator?: RealtimeOrchestrator;
  artifactStore?: ArtifactStore;
  notesRecordsStore?: NotesRecordsStore;
  thumbnailBoardStore?: ThumbnailBoardStore;
  copyPngToClipboard?: (buffer: Buffer) => Promise<void> | void;
  exportPngWithDialog?: (buffer: Buffer, defaultFileName: string) => Promise<string | null>;
  windowManager?: WindowManagerLike;
  computerUseBridge?: ComputerUseBridge;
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
  personalityManager: providedPersonalityManager,
  orchestrator,
  artifactStore,
  notesRecordsStore,
  thumbnailBoardStore,
  copyPngToClipboard,
  exportPngWithDialog,
  windowManager,
  computerUseBridge,
  onSettingsUpdated
}: RegisterIpcDependencies): void {
  const personalityManager =
    providedPersonalityManager ??
    new PersonalityManager(localStore.resolveSafePath('personalities'));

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
        if (patch.personality) {
          await orchestrator.applyPersonality(updated.personality);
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

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.PERSONALITIES_LIST,
    NoArgsSchema,
    PersonalitiesListResponseSchema,
    () => personalityManager.list()
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.PERSONALITIES_SAVE,
    PersonalitiesSaveArgsSchema,
    PersonalitySchema,
    async ([input]) => {
      const saved = await personalityManager.save(input);
      const settings = await localStore.getSettings();
      if (settings.personality === saved.slug && orchestrator) {
        await orchestrator.applyPersonality(saved.slug);
      }
      return saved;
    }
  );

  registerValidatedChannel(
    ipcMain,
    IPC_CHANNELS.PERSONALITIES_DELETE,
    PersonalitiesDeleteArgsSchema,
    DeletePersonalityResultSchema,
    async ([{ slug }]) => {
      const result = await personalityManager.delete(slug);
      const settings = await localStore.getSettings();
      if (result.deleted && settings.personality === slug) {
        await localStore.updateSettings({ personality: 'default' });
        if (orchestrator) {
          await orchestrator.applyPersonality('default');
        }
      }
      return result;
    }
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

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.ARTIFACTS_COPY_IMAGE,
      ArtifactImageActionArgsSchema,
      CopyImageResponseSchema,
      async ([{ sessionId, artifactId }]) => {
        if (!copyPngToClipboard) {
          throw new Error('Clipboard image handler unavailable.');
        }
        const artifact = await artifactStore.getArtifact(sessionId, artifactId);
        if (!artifact || artifact.type !== 'image') {
          throw new Error(`Image artifact not found: ${artifactId}`);
        }
        const buffer = await artifactStore.readAssetBuffer(artifact.assetPath);
        await copyPngToClipboard(buffer);
        return { copied: true };
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.ARTIFACTS_EXPORT_IMAGE,
      ArtifactImageActionArgsSchema,
      ThumbnailsExportResponseSchema,
      async ([{ sessionId, artifactId }]) => {
        if (!exportPngWithDialog) {
          throw new Error('Export PNG dialog handler unavailable.');
        }
        const artifact = await artifactStore.getArtifact(sessionId, artifactId);
        if (!artifact || artifact.type !== 'image') {
          throw new Error(`Image artifact not found: ${artifactId}`);
        }
        const buffer = await artifactStore.readAssetBuffer(artifact.assetPath);
        const savedPath = await exportPngWithDialog(buffer, `${artifact.id}.png`);
        return savedPath ? { exported: true, filePath: savedPath } : { exported: false };
      }
    );
  }

  if (thumbnailBoardStore) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.THUMBNAILS_GET_BOARD,
      NoArgsSchema,
      ThumbnailBoardSchema,
      () => thumbnailBoardStore.getBoard()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.THUMBNAILS_REVERT,
      ThumbnailsRevertArgsSchema,
      ThumbnailBoardSchema,
      async ([{ number, versionId }]) => {
        await thumbnailBoardStore.revertVersion(number, versionId);
        return thumbnailBoardStore.getBoard();
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.THUMBNAILS_EXPORT,
      ThumbnailsNumberArgsSchema,
      ThumbnailsExportResponseSchema,
      async ([{ number }]) => {
        if (!exportPngWithDialog) {
          throw new Error('Export PNG dialog handler unavailable.');
        }
        const { card, version, buffer } = await thumbnailBoardStore.getCurrentImageBuffer(number);
        const savedPath = await exportPngWithDialog(
          buffer,
          `thumbnail-${card.number}-${version.versionId}.png`
        );
        return savedPath ? { exported: true, filePath: savedPath } : { exported: false };
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.THUMBNAILS_COPY,
      ThumbnailsNumberArgsSchema,
      CopyImageResponseSchema,
      async ([{ number }]) => {
        if (!copyPngToClipboard) {
          throw new Error('Clipboard image handler unavailable.');
        }
        const { buffer } = await thumbnailBoardStore.getCurrentImageBuffer(number);
        await copyPngToClipboard(buffer);
        return { copied: true };
      }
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

  if (windowManager) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.WINDOW_SHOW_MAIN,
      NoArgsSchema,
      OkResultSchema,
      async () => {
        await windowManager.showMainWindow();
        return { ok: true as const };
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.WINDOW_HIDE_TO_MASCOT,
      NoArgsSchema,
      OkResultSchema,
      async () => {
        await windowManager.hideToMascot();
        return { ok: true as const };
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.WINDOW_MASCOT_SET_IGNORE_MOUSE,
      MascotSetIgnoreMouseArgsSchema,
      OkResultSchema,
      ([{ ignore }]) => {
        windowManager.setMascotIgnoreMouse(ignore);
        return { ok: true as const };
      }
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.WINDOW_MASCOT_MOVE,
      MascotMoveArgsSchema,
      MascotMoveResultSchema,
      ([{ x, y, persist }]) => windowManager.moveMascotWindow(x, y, persist ?? false)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.APP_QUIT,
      NoArgsSchema,
      OkResultSchema,
      () => {
        windowManager.quit();
        return { ok: true as const };
      }
    );
  }

  if (computerUseBridge) {
    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.COMPUTER_USE_GET_STATE,
      NoArgsSchema,
      ComputerUseStateSchema,
      () => computerUseBridge.getState()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.COMPUTER_USE_SET_ENABLED,
      ComputerUseSetEnabledArgsSchema,
      ComputerUseStateSchema,
      ([{ enabled }]) => computerUseBridge.setEnabled(enabled)
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.COMPUTER_USE_TEST_WORKER,
      NoArgsSchema,
      ComputerUseWorkerDiagnosticSchema,
      () => computerUseBridge.testWorker()
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.COMPUTER_USE_RESPOND_CONFIRMATION,
      ComputerUseRespondConfirmationArgsSchema,
      ComputerUseRespondConfirmationResultSchema,
      ([{ requestId, decision }]) => ({
        handled: computerUseBridge.respondConfirmation(requestId, decision)
      })
    );

    registerValidatedChannel(
      ipcMain,
      IPC_CHANNELS.COMPUTER_USE_KILL,
      NoArgsSchema,
      ComputerUseStateSchema,
      () => computerUseBridge.killSwitch()
    );
  }
}
