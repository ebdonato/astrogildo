import { z } from 'zod';

export const VoiceProviderSchema = z.enum(['openai', 'gemini']);
export const ImageProviderSchema = z.enum(['openai', 'gemini']);
export const SearchProviderSchema = z.enum(['exa', 'brave', 'disabled']);
export const VoiceInputModeSchema = z.enum(['push_to_talk', 'toggle']);

export const ProvidersSettingsSchema = z
  .object({
    voice: VoiceProviderSchema,
    image: ImageProviderSchema,
    search: SearchProviderSchema
  })
  .strict();

export const ModelOverridesSchema = z
  .object({
    openaiRealtime: z.string().trim().max(120).optional(),
    openaiImage: z.string().trim().max(120).optional(),
    geminiLive: z.string().trim().max(120).optional(),
    geminiImage: z.string().trim().max(120).optional()
  })
  .strict();

export const HotkeysSettingsSchema = z
  .object({
    pushToTalk: z.string().trim().min(1).max(64),
    toggleVoice: z.string().trim().min(1).max(64),
    killSwitch: z.string().trim().min(1).max(64)
  })
  .strict();

export const MascotPositionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    displayId: z.number().int()
  })
  .strict();

export const AppSettingsSchema = z
  .object({
    providers: ProvidersSettingsSchema,
    models: ModelOverridesSchema,
    hotkeys: HotkeysSettingsSchema,
    voiceInputMode: VoiceInputModeSchema,
    personality: z.string().trim().min(1).max(64),
    autoOpenOnArtifact: z.boolean(),
    sessionRetentionCount: z.number().int().min(1).max(500),
    mascotPosition: MascotPositionSchema.nullable()
  })
  .strict();

export const AppSettingsPatchSchema = z
  .object({
    providers: ProvidersSettingsSchema.partial().optional(),
    models: ModelOverridesSchema.optional(),
    hotkeys: HotkeysSettingsSchema.partial().optional(),
    voiceInputMode: VoiceInputModeSchema.optional(),
    personality: z.string().trim().min(1).max(64).optional(),
    autoOpenOnArtifact: z.boolean().optional(),
    sessionRetentionCount: z.number().int().min(1).max(500).optional(),
    mascotPosition: MascotPositionSchema.nullable().optional()
  })
  .strict();

export type AppSettings = z.infer<typeof AppSettingsSchema>;
export type AppSettingsPatch = z.infer<typeof AppSettingsPatchSchema>;

export const DEFAULT_SETTINGS: AppSettings = {
  providers: {
    voice: 'openai',
    image: 'openai',
    search: 'disabled'
  },
  models: {},
  hotkeys: {
    pushToTalk: 'F9',
    toggleVoice: 'Ctrl+Shift+Space',
    killSwitch: 'Shift+Esc'
  },
  voiceInputMode: 'push_to_talk',
  personality: 'default',
  autoOpenOnArtifact: true,
  sessionRetentionCount: 50,
  mascotPosition: null
};
