import { z } from 'zod';
import { SecretsManager, SecretsStatusSchema } from '../store/SecretsManager';
import {
  detectUacPrivilege,
  UacDiagnostic,
  UacDiagnosticSchema
} from './uacDetector';

export const MIC_PRIVACY_SETTINGS_URI = 'ms-settings:privacy-microphone';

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

export const MicrophoneDiagnosticSchema = z
  .object({
    status: MicrophonePermissionStatusSchema,
    devices: z.array(AudioInputDeviceSchema),
    message: z.string()
  })
  .strict();
export type MicrophoneDiagnostic = z.infer<typeof MicrophoneDiagnosticSchema>;

export const GlobalHotkeyDiagnosticSchema = z
  .object({
    status: z.enum(['ready', 'fallback', 'pending']),
    engine: z.enum(['uiohook-napi', 'globalShortcut', 'uninitialized']),
    message: z.string()
  })
  .strict();
export type GlobalHotkeyDiagnostic = z.infer<typeof GlobalHotkeyDiagnosticSchema>;

export const ComputerUseWorkerDiagnosticSchema = z
  .object({
    status: z.enum(['ready', 'error', 'pending']),
    message: z.string()
  })
  .strict();
export type ComputerUseWorkerDiagnostic = z.infer<typeof ComputerUseWorkerDiagnosticSchema>;

export const CriticalIssueSchema = z
  .object({
    id: z.enum(['missing_voice_key', 'microphone_denied']),
    title: z.string(),
    message: z.string()
  })
  .strict();
export type CriticalIssue = z.infer<typeof CriticalIssueSchema>;

export const EnvironmentDiagnosticReportSchema = z
  .object({
    checkedAt: z.string(),
    microphone: MicrophoneDiagnosticSchema,
    uac: UacDiagnosticSchema,
    secrets: SecretsStatusSchema,
    globalHotkey: GlobalHotkeyDiagnosticSchema,
    computerUseWorker: ComputerUseWorkerDiagnosticSchema,
    criticalIssues: z.array(CriticalIssueSchema)
  })
  .strict();
export type EnvironmentDiagnosticReport = z.infer<typeof EnvironmentDiagnosticReportSchema>;

export const OpenMicSettingsResultSchema = z
  .object({
    ok: z.boolean()
  })
  .strict();
export type OpenMicSettingsResult = z.infer<typeof OpenMicSettingsResultSchema>;

export interface DiagnosticsServiceOptions {
  secretsManager: SecretsManager;
  detectUac?: () => Promise<UacDiagnostic>;
  getMicAccessStatus?: () => MicrophonePermissionStatus;
  getGlobalHotkeyStatus?: () => GlobalHotkeyDiagnostic;
  testComputerUseWorker?: () => Promise<ComputerUseWorkerDiagnostic>;
  openExternal?: (uri: string) => Promise<void>;
}

function buildMicrophoneMessage(
  status: MicrophonePermissionStatus,
  deviceCount: number
): string {
  if (status === 'denied' || status === 'restricted') {
    return 'Acesso ao microfone bloqueado no Windows. Abra as Configurações de Privacidade do Microfone para liberar.';
  }
  if (status === 'granted') {
    return deviceCount > 0
      ? `Permissão concedida (${deviceCount} dispositivo(s) de entrada detectado(s)).`
      : 'Permissão concedida.';
  }
  if (status === 'not-determined') {
    return 'Permissão de microfone ainda não solicitada. Será pedida ao iniciar a sessão de voz.';
  }
  return 'Status do microfone indisponível neste ambiente.';
}

/**
 * Aggregates Windows EnvironmentDiagnostic checks:
 * microphone, UAC/UIPI privileges, `.env.local` API key booleans,
 * global hotkey slot, and ComputerUseMode worker slot.
 */
export class DiagnosticsService {
  private readonly secretsManager: SecretsManager;
  private readonly detectUac: () => Promise<UacDiagnostic>;
  private readonly getMicAccessStatus: () => MicrophonePermissionStatus;
  private readonly getGlobalHotkeyStatus: () => GlobalHotkeyDiagnostic;
  private readonly testComputerUseWorker: () => Promise<ComputerUseWorkerDiagnostic>;
  private readonly openExternal?: (uri: string) => Promise<void>;

  constructor(options: DiagnosticsServiceOptions) {
    this.secretsManager = options.secretsManager;
    this.detectUac = options.detectUac ?? (() => detectUacPrivilege());
    this.getMicAccessStatus = options.getMicAccessStatus ?? (() => 'unknown');
    this.getGlobalHotkeyStatus =
      options.getGlobalHotkeyStatus ??
      (() => ({
        status: 'pending',
        engine: 'uninitialized',
        message: 'Aguardando inicialização do HotkeyManager (push_to_talk / toggle).'
      }));
    this.testComputerUseWorker =
      options.testComputerUseWorker ??
      (async () => ({
        status: 'pending',
        message: 'Worker do ComputerUseMode ainda não conectado. Disponível para teste após integração.'
      }));
    this.openExternal = options.openExternal;
  }

  async run(clientContext?: DiagnosticsClientContext): Promise<EnvironmentDiagnosticReport> {
    const [uac, computerUseWorker] = await Promise.all([
      this.detectUac(),
      this.testComputerUseWorker()
    ]);

    const mainMicStatus = this.getMicAccessStatus();
    const micStatus =
      mainMicStatus !== 'unknown'
        ? mainMicStatus
        : clientContext?.microphonePermission ?? 'unknown';
    const devices = clientContext?.devices ?? [];

    const microphone: MicrophoneDiagnostic = {
      status: micStatus,
      devices,
      message: buildMicrophoneMessage(micStatus, devices.length)
    };

    const secrets = this.secretsManager.getStatus();
    const globalHotkey = this.getGlobalHotkeyStatus();

    const criticalIssues: CriticalIssue[] = [];
    if (!secrets.openai && !secrets.gemini) {
      criticalIssues.push({
        id: 'missing_voice_key',
        title: 'Nenhuma chave de voz configurada',
        message:
          'Configure OPENAI_API_KEY ou GEMINI_API_KEY em .env.local e clique em "Recarregar .env.local".'
      });
    }
    if (micStatus === 'denied' || micStatus === 'restricted') {
      criticalIssues.push({
        id: 'microphone_denied',
        title: 'Microfone bloqueado',
        message:
          'Libere o acesso ao microfone nas Configurações de Privacidade do Windows para usar interação por voz.'
      });
    }

    return {
      checkedAt: new Date().toISOString(),
      microphone,
      uac,
      secrets,
      globalHotkey,
      computerUseWorker,
      criticalIssues
    };
  }

  async openMicSettings(): Promise<OpenMicSettingsResult> {
    if (!this.openExternal) {
      return { ok: false };
    }
    await this.openExternal(MIC_PRIVACY_SETTINGS_URI);
    return { ok: true };
  }
}
