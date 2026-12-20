import { describe, expect, it } from 'vitest';
import {
  getImageProviderOptions,
  getSearchProviderOptions,
  getVoiceProviderOptions
} from '../src/components/Settings/providerOptions';

describe('Settings provider options', () => {
  it('disables voice providers without a configured API key and shows a clear indicator', () => {
    const options = getVoiceProviderOptions({
      openai: true,
      gemini: false,
      exa: false,
      brave: false
    });

    expect(options).toEqual([
      { value: 'openai', label: 'OpenAI Realtime', disabled: false },
      { value: 'gemini', label: 'Gemini Live (Chave ausente)', disabled: true }
    ]);
  });

  it('disables image and search providers without configured keys while keeping disabled search enabled', () => {
    const secrets = { openai: false, gemini: true, exa: false, brave: true };

    expect(getImageProviderOptions(secrets)).toEqual([
      { value: 'openai', label: 'OpenAI (Chave ausente)', disabled: true },
      { value: 'gemini', label: 'Gemini', disabled: false }
    ]);

    expect(getSearchProviderOptions(secrets)).toEqual([
      { value: 'disabled', label: 'Desativada', disabled: false },
      { value: 'exa', label: 'Exa (Chave ausente)', disabled: true },
      { value: 'brave', label: 'Brave Search', disabled: false }
    ]);
  });
});
