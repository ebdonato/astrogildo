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
import {
  ArtifactSchema,
  type Artifact
} from '../store/ArtifactStore';
import {
  DataRecordSchema,
  DataRecordUpsertInputSchema,
  NoteSchema,
  NoteUpsertInputSchema,
  SafeIdSchema,
  type DataRecord,
  type DataRecordUpsertInput,
  type Note,
  type NoteUpsertInput
} from '../store/NotesRecordsStore';
import {
  ThumbnailBoardSchema,
  ThumbnailCardSchema,
  ThumbnailVersionSchema,
  type ThumbnailBoard,
  type ThumbnailCard,
  type ThumbnailVersion
} from '../store/ThumbnailBoardStore';
import type { ArtifactEvent } from '../tools/ToolRouter';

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
  ARTIFACT_EVENT: 'artifact:event',
  ARTIFACTS_LIST: 'artifacts:list',
  ARTIFACTS_MENU_SELECT: 'artifacts:menuSelect',
  NOTES_LIST: 'notes:list',
  NOTES_UPSERT: 'notes:upsert',
  NOTES_DELETE: 'notes:delete',
  RECORDS_LIST: 'records:list',
  RECORDS_UPSERT: 'records:upsert',
  RECORDS_DELETE: 'records:delete',
  THUMBNAILS_GET_BOARD: 'thumbnails:getBoard',
  THUMBNAILS_REVERT: 'thumbnails:revert',
  THUMBNAILS_EXPORT: 'thumbnails:export',
  THUMBNAILS_COPY: 'thumbnails:copy',
  ARTIFACTS_EXPORT_IMAGE: 'artifacts:exportImage',
  ARTIFACTS_COPY_IMAGE: 'artifacts:copyImage',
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

export const ArtifactsListArgsSchema = z.tuple([
  z
    .object({
      sessionId: SafeIdSchema
    })
    .strict()
]);

export const ArtifactsListResponseSchema = z.array(ArtifactSchema);

export const ArtifactsMenuSelectArgsSchema = z.tuple([
  z
    .object({
      artifactId: SafeIdSchema,
      optionId: z.string().trim().min(1).max(128),
      value: z.string().trim().min(1).max(500).optional()
    })
    .strict()
]);

export const NotesListResponseSchema = z.array(NoteSchema);
export const NotesUpsertArgsSchema = z.tuple([NoteUpsertInputSchema]);
export const DeleteByIdArgsSchema = z.tuple([z.object({ id: SafeIdSchema }).strict()]);
export const DeleteResultSchema = z
  .object({
    deleted: z.boolean(),
    id: SafeIdSchema
  })
  .strict();

export const RecordsListResponseSchema = z.array(DataRecordSchema);
export const RecordsUpsertArgsSchema = z.tuple([DataRecordUpsertInputSchema]);

export const ThumbnailsRevertArgsSchema = z.tuple([
  z
    .object({
      number: z.number().int().positive(),
      versionId: z.string().trim().min(1).max(32)
    })
    .strict()
]);

export const ThumbnailsNumberArgsSchema = z.tuple([
  z
    .object({
      number: z.number().int().positive()
    })
    .strict()
]);

export const ThumbnailsExportResponseSchema = z
  .object({
    exported: z.boolean(),
    filePath: z.string().optional()
  })
  .strict();

export const CopyImageResponseSchema = z
  .object({
    copied: z.boolean()
  })
  .strict();

export const ArtifactImageActionArgsSchema = z.tuple([
  z
    .object({
      sessionId: SafeIdSchema,
      artifactId: SafeIdSchema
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
  DeletePersonalityResultSchema,
  ArtifactSchema,
  NoteSchema,
  NoteUpsertInputSchema,
  DataRecordSchema,
  DataRecordUpsertInputSchema,
  ThumbnailBoardSchema,
  ThumbnailCardSchema,
  ThumbnailVersionSchema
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
  DeletePersonalityResult,
  Artifact,
  ArtifactEvent,
  Note,
  NoteUpsertInput,
  DataRecord,
  DataRecordUpsertInput,
  ThumbnailBoard,
  ThumbnailCard,
  ThumbnailVersion
};
