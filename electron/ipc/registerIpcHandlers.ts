import { z } from 'zod';
import { DiagnosticsService } from '../diagnostics/DiagnosticsService';
import { LocalStore } from '../store/LocalStore';
import { SecretsManager } from '../store/SecretsManager';
import {
  AppSettingsSchema,
  DiagnosticsRunArgsSchema,
  EnvironmentDiagnosticReportSchema,
  IPC_CHANNELS,
  NoArgsSchema,
  OpenMicSettingsResultSchema,
  SecretsStatusSchema,
  SettingsUpdateArgsSchema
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
  diagnosticsService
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
    ([patch]) => localStore.updateSettings(patch)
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
}
