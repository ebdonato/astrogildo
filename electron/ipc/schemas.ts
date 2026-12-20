import { z } from 'zod';
import {
  AppSettingsPatchSchema,
  AppSettingsSchema,
  type AppSettings,
  type AppSettingsPatch
} from '../store/settingsSchema';
import { SecretsStatusSchema } from '../store/SecretsManager';

export const IPC_CHANNELS = {
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SECRETS_STATUS: 'secrets:status',
  SECRETS_RELOAD: 'secrets:reload'
} as const;

export const NoArgsSchema = z.tuple([]);

export const SettingsUpdateArgsSchema = z.tuple([AppSettingsPatchSchema]);

export { AppSettingsSchema, AppSettingsPatchSchema, SecretsStatusSchema };
export type { AppSettings, AppSettingsPatch };
