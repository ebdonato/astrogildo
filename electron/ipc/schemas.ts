import { z } from 'zod';
import {
  DiagnosticsClientContextSchema,
  EnvironmentDiagnosticReportSchema,
  OpenMicSettingsResultSchema,
  type DiagnosticsClientContext,
  type EnvironmentDiagnosticReport,
  type OpenMicSettingsResult
} from '../diagnostics/DiagnosticsService';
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
  SECRETS_RELOAD: 'secrets:reload',
  DIAGNOSTICS_RUN: 'diagnostics:run',
  DIAGNOSTICS_OPEN_MIC_SETTINGS: 'diagnostics:openMicSettings'
} as const;

export const NoArgsSchema = z.tuple([]);

export const SettingsUpdateArgsSchema = z.tuple([AppSettingsPatchSchema]);

export const DiagnosticsRunArgsSchema = z.union([
  NoArgsSchema,
  z.tuple([DiagnosticsClientContextSchema])
]);

export {
  AppSettingsSchema,
  AppSettingsPatchSchema,
  SecretsStatusSchema,
  DiagnosticsClientContextSchema,
  EnvironmentDiagnosticReportSchema,
  OpenMicSettingsResultSchema
};
export type {
  AppSettings,
  AppSettingsPatch,
  DiagnosticsClientContext,
  EnvironmentDiagnosticReport,
  OpenMicSettingsResult
};
