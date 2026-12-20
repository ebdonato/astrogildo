import { z } from 'zod';
import { PersonalitySlugSchema } from '../personalities/presets';
import { AppSettingsPatchSchema, VoiceInputModeSchema } from '../store/settingsSchema';
import { ConfirmationDecisionSchema } from '../windows/riskClassifier';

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
  AVATAR_RMS: 'avatar:rms',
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
  PERSONALITIES_DELETE: 'personalities:delete',
  WINDOW_SHOW_MAIN: 'window:showMain',
  WINDOW_HIDE_TO_MASCOT: 'window:hideToMascot',
  WINDOW_MASCOT_SET_IGNORE_MOUSE: 'window:mascotSetIgnoreMouse',
  WINDOW_MASCOT_MOVE: 'window:mascotMove',
  WINDOW_MASCOT_BADGE: 'window:mascotBadge',
  APP_QUIT: 'app:quit',
  COMPUTER_USE_GET_STATE: 'computerUse:getState',
  COMPUTER_USE_SET_ENABLED: 'computerUse:setEnabled',
  COMPUTER_USE_TEST_WORKER: 'computerUse:testWorker',
  COMPUTER_USE_RESPOND_CONFIRMATION: 'computerUse:respondConfirmation',
  COMPUTER_USE_KILL: 'computerUse:kill',
  COMPUTER_USE_STATE: 'computerUse:state',
  COMPUTER_USE_CONFIRMATION: 'computerUse:confirmation',
  COMPUTER_USE_ELEVATED_BLOCK: 'computerUse:elevatedBlock'
} as const;

export const MicrophonePermissionStatusSchema = z.enum([
  'granted',
  'denied',
  'not-determined',
  'restricted',
  'unknown'
]);
export type MicrophonePermissionStatus = z.infer<typeof MicrophonePermissionStatusSchema>;

export const AudioInputDeviceSchema = z
  .object({
    deviceId: z.string(),
    label: z.string()
  })
  .strict();
export type AudioInputDevice = z.infer<typeof AudioInputDeviceSchema>;

export const DiagnosticsClientContextSchema = z
  .object({
    microphonePermission: MicrophonePermissionStatusSchema.optional(),
    devices: z.array(AudioInputDeviceSchema).optional()
  })
  .strict();
export type DiagnosticsClientContext = z.infer<typeof DiagnosticsClientContextSchema>;

export const SafeIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'ID must contain only alphanumeric characters, underscores, or hyphens');

export const NoteUpsertInputSchema = z
  .object({
    id: SafeIdSchema.optional(),
    title: z.string().trim().min(1).max(300),
    content: z.string()
  })
  .strict();
export type NoteUpsertInput = z.infer<typeof NoteUpsertInputSchema>;

export const RecordEntrySchema = z
  .object({
    key: z.string().trim().min(1).max(200),
    value: z.string()
  })
  .strict();
export type RecordEntry = z.infer<typeof RecordEntrySchema>;

export const RecordKindSchema = z.enum(['kv', 'table']);
export type RecordKind = z.infer<typeof RecordKindSchema>;

export const DataRecordUpsertInputSchema = z
  .object({
    id: SafeIdSchema.optional(),
    title: z.string().trim().min(1).max(300),
    kind: RecordKindSchema.default('kv'),
    entries: z.array(RecordEntrySchema).optional(),
    columns: z.array(z.string()).optional(),
    rows: z.array(z.record(z.string(), z.string())).optional()
  })
  .strict();
export type DataRecordUpsertInput = z.input<typeof DataRecordUpsertInputSchema>;

export const SavePersonalityInputSchema = z
  .object({
    slug: PersonalitySlugSchema,
    content: z.string().min(1).max(32000)
  })
  .strict();
export type SavePersonalityInput = z.infer<typeof SavePersonalityInputSchema>;

export const AvatarRmsSchema = z.number().finite().min(0).max(1);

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

export const ArtifactsMenuSelectArgsSchema = z.tuple([
  z
    .object({
      artifactId: SafeIdSchema,
      optionId: z.string().trim().min(1).max(128),
      value: z.string().trim().min(1).max(500).optional()
    })
    .strict()
]);

export const ArtifactImageActionArgsSchema = z.tuple([
  z
    .object({
      sessionId: SafeIdSchema,
      artifactId: SafeIdSchema
    })
    .strict()
]);

export const DeleteByIdArgsSchema = z.tuple([z.object({ id: SafeIdSchema }).strict()]);

export const ThumbnailsNumberArgsSchema = z.tuple([
  z
    .object({
      number: z.number().int().positive()
    })
    .strict()
]);

export const ThumbnailsRevertArgsSchema = z.tuple([
  z
    .object({
      number: z.number().int().positive(),
      versionId: z.string().trim().min(1).max(32)
    })
    .strict()
]);

export const MascotSetIgnoreMouseArgsSchema = z.tuple([
  z
    .object({
      ignore: z.boolean()
    })
    .strict()
]);

export const MascotMoveArgsSchema = z.tuple([
  z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      persist: z.boolean().optional()
    })
    .strict()
]);

export const ComputerUseSetEnabledArgsSchema = z.tuple([
  z
    .object({
      enabled: z.boolean()
    })
    .strict()
]);

export const ComputerUseRespondConfirmationArgsSchema = z.tuple([
  z
    .object({
      requestId: z.string().trim().min(1).max(128),
      decision: ConfirmationDecisionSchema
    })
    .strict()
]);

export {
  AppSettingsPatchSchema,
  ConfirmationDecisionSchema,
  PersonalitySlugSchema,
  VoiceInputModeSchema
};
