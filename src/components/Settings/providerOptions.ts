import type { SecretsStatus } from '../../../electron/store/SecretsManager';

export interface ProviderOption<T extends string> {
  value: T;
  label: string;
  disabled: boolean;
}

function formatOption<T extends string>(
  value: T,
  baseLabel: string,
  configured: boolean
): ProviderOption<T> {
  return {
    value,
    label: configured ? baseLabel : `${baseLabel} (Chave ausente)`,
    disabled: !configured
  };
}

export function getVoiceProviderOptions(
  secretsStatus: SecretsStatus
): ProviderOption<'openai' | 'gemini'>[] {
  return [
    formatOption('openai', 'OpenAI Realtime', secretsStatus.openai),
    formatOption('gemini', 'Gemini Live', secretsStatus.gemini)
  ];
}

export function getImageProviderOptions(
  secretsStatus: SecretsStatus
): ProviderOption<'openai' | 'gemini'>[] {
  return [
    formatOption('openai', 'OpenAI', secretsStatus.openai),
    formatOption('gemini', 'Gemini', secretsStatus.gemini)
  ];
}

export function getSearchProviderOptions(
  secretsStatus: SecretsStatus
): ProviderOption<'disabled' | 'exa' | 'brave'>[] {
  return [
    { value: 'disabled', label: 'Desativada', disabled: false },
    formatOption('exa', 'Exa', secretsStatus.exa),
    formatOption('brave', 'Brave Search', secretsStatus.brave)
  ];
}
