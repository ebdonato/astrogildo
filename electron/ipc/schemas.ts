import { z } from 'zod';
import {
  ComputerUseWorkerDiagnosticSchema,
  DiagnosticsClientContextSchema,
  EnvironmentDiagnosticReportSchema,
  OpenMicSettingsResultSchema,
  type ComputerUseWorkerDiagnostic,
  type DiagnosticsClientContext,
  type EnvironmentDiagnosticReport,
  type OpenMicSettingsResult
} from '../diagnostics/DiagnosticsService';
import {
  ComputerUseStateSchema,
  ElevatedWindowBlockInfoSchema,
  type ComputerUseState,
  type ElevatedWindowBlockInfo
} from '../windows/ComputerUseBridge';
import {
  ConfirmationDecisionSchema,
  ConfirmationRequestSchema,
  type ConfirmationDecision,
  type ConfirmationRequest
} from '../windows/riskClassifier';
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
import {
  ArtifactImageActionArgsSchema,
  ArtifactsListArgsSchema,
  ArtifactsMenuSelectArgsSchema,
  AvatarRmsSchema,
  ComputerUseRespondConfirmationArgsSchema,
  ComputerUseSetEnabledArgsSchema,
  DeleteByIdArgsSchema,
  IPC_CHANNELS,
  MascotMoveArgsSchema,
  MascotSetIgnoreMouseArgsSchema,
  PersonalitiesDeleteArgsSchema,
  PersonalitiesSaveArgsSchema,
  SessionSendTextArgsSchema,
  ThumbnailsNumberArgsSchema,
  ThumbnailsRevertArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema
} from './preloadSchemas';

export {
  IPC_CHANNELS,
  AvatarRmsSchema,
  SessionSendTextArgsSchema,
  VoiceSetModeArgsSchema,
  VoiceSetMutedArgsSchema,
  PersonalitiesSaveArgsSchema,
  PersonalitiesDeleteArgsSchema,
  ArtifactsListArgsSchema,
  ArtifactsMenuSelectArgsSchema,
  ArtifactImageActionArgsSchema,
  DeleteByIdArgsSchema,
  ThumbnailsNumberArgsSchema,
  ThumbnailsRevertArgsSchema,
  MascotSetIgnoreMouseArgsSchema,
  MascotMoveArgsSchema,
  ComputerUseSetEnabledArgsSchema,
  ComputerUseRespondConfirmationArgsSchema
};

export const NoArgsSchema = z.tuple([]);

export const SettingsUpdateArgsSchema = z.tuple([AppSettingsPatchSchema]);

export const DiagnosticsRunArgsSchema = z.union([
  NoArgsSchema,
  z.tuple([DiagnosticsClientContextSchema])
]);

export const PersonalitiesListResponseSchema = z.array(PersonalitySchema);

export const ArtifactsListResponseSchema = z.array(ArtifactSchema);

export const NotesListResponseSchema = z.array(NoteSchema);
export const NotesUpsertArgsSchema = z.tuple([NoteUpsertInputSchema]);
export const DeleteResultSchema = z
  .object({
    deleted: z.boolean(),
    id: SafeIdSchema
  })
  .strict();

export const RecordsListResponseSchema = z.array(DataRecordSchema);
export const RecordsUpsertArgsSchema = z.tuple([DataRecordUpsertInputSchema]);

export const OkResultSchema = z.object({ ok: z.literal(true) }).strict();

export const ComputerUseRespondConfirmationResultSchema = z
  .object({
    handled: z.boolean()
  })
  .strict();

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

export const MascotMoveResultSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    displayId: z.number().int()
  })
  .strict();

export const MascotBadgeSchema = z
  .object({
    count: z.number().int().min(0)
  })
  .strict();

export type MascotBadgePayload = z.infer<typeof MascotBadgeSchema>;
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
  ComputerUseWorkerDiagnosticSchema,
  ComputerUseStateSchema,
  ConfirmationRequestSchema,
  ConfirmationDecisionSchema,
  ElevatedWindowBlockInfoSchema,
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
  ComputerUseWorkerDiagnostic,
  ComputerUseState,
  ConfirmationRequest,
  ConfirmationDecision,
  ElevatedWindowBlockInfo,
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
