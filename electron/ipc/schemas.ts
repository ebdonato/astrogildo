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
  VoiceInputModeSchema,
  type AppSettings,
  type AppSettingsPatch
} from '../store/settingsSchema';
import { SecretsStatusSchema } from '../store/SecretsManager';
import {
  AvatarStateSchema,
  SessionRuntimeStateSchema,
  type AvatarState,
  type SessionRuntimeState
} from '../realtime/RealtimeOrchestrator';
import {
  DeletePersonalityResultSchema,
  PersonalitySchema,
  PersonalitySlugSchema,
  SavePersonalityInputSchema,
  type DeletePersonalityResult,
  type Personality,
  type SavePersonalityInput
} from '../personalities/PersonalityManager';

export const IPC_CHANNELS = {
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SECRETS_STATUS: 'secrets:status',
  SECRETS_RELOAD: 'secrets:reload',
  SESSION_START: 'session:start',
  SESSION_STOP: 'session:stop',
  SESSION_SEND_TEXT: 'session:sendText',
  SESSION_GET_STATE: 'session:getState',
  VOICE_SET_MODE: 'voice:setMode',
  VOICE_SET_MUTED: 'voice:setMuted',
  AUDIO_CONNECT_PORT: 'audio:connect-port',
  STATE_SYNC: 'state:sync',
  AVATAR_STATE: 'avatar:state',
  DIAGNOSTICS_RUN: 'diagnostics:run',
  DIAGNOSTICS_OPEN_MIC_SETTINGS: 'diagnostics:openMicSettings',
  PERSONALITIES_LIST: 'personalities:list',
  PERSONALITIES_SAVE: 'personalities:save',
  PERSONALITIES_DELETE: 'personalities:delete'
} as const;

export const NoArgsSchema = z.tuple([]);

export const SettingsUpdateArgsSchema = z.tuple([AppSettingsPatchSchema]);

export const SessionSendTextArgsSchema = z.tuple([
  z
    .object({
      text: z.string().trim().min(1).max(16000)
    })
    .strict()
]);

export const VoiceSetModeArgsSchema = z.tuple([
  z
    .object({
      mode: VoiceInputModeSchema
    })
    .strict()
]);

export const VoiceSetMutedArgsSchema = z.tuple([
  z
    .object({
      muted: z.boolean()
    })
    .strict()
]);

export const DiagnosticsRunArgsSchema = z.union([
  NoArgsSchema,
  z.tuple([DiagnosticsClientContextSchema])
]);

export const PersonalitiesListResponseSchema = z.array(PersonalitySchema);
export const PersonalitiesSaveArgsSchema = z.tuple([SavePersonalityInputSchema]);
export const PersonalitiesDeleteArgsSchema = z.tuple([
  z
    .object({
      slug: PersonalitySlugSchema
    })
    .strict()
]);

export {
  AppSettingsSchema,
  AppSettingsPatchSchema,
  SecretsStatusSchema,
  SessionRuntimeStateSchema,
  AvatarStateSchema,
  VoiceInputModeSchema,
  DiagnosticsClientContextSchema,
  EnvironmentDiagnosticReportSchema,
  OpenMicSettingsResultSchema,
  PersonalitySchema,
  SavePersonalityInputSchema,
  DeletePersonalityResultSchema
};
export type {
  AppSettings,
  AppSettingsPatch,
  SessionRuntimeState,
  AvatarState,
  DiagnosticsClientContext,
  EnvironmentDiagnosticReport,
  OpenMicSettingsResult,
  Personality,
  SavePersonalityInput,
  DeletePersonalityResult
};
