import { z } from 'zod';
import { DiagnosticsService } from '../diagnostics/DiagnosticsService';
import { LocalStore } from '../store/LocalStore';
import { SecretsManager } from '../store/SecretsManager';
import type { AppSettings } from '../store/settingsSchema';
import { RealtimeOrchestrator } from '../realtime/RealtimeOrchestrator';
import {
  AppSettingsSchema,
  DiagnosticsRunArgsSchema,
  EnvironmentDiagnosticReportSchema,
  IPC_CHANNELS,
  NoArgsSchema,
  OpenMicSettingsResultSchema,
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
  }
}
