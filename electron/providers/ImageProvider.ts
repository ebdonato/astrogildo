import { LocalStore } from '../store/LocalStore';
import { SecretsManager } from '../store/SecretsManager';

export const DEFAULT_OPENAI_IMAGE_MODEL = 'gpt-image-1';
export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-2.5-flash-image';

export type ImageProviderName = 'openai' | 'gemini';

export interface GenerateImageRequest {
  prompt: string;
  size?: '1024x1024' | '1536x1024' | '1024x1536' | 'auto';
  provider?: ImageProviderName;
}

export interface EditImageRequest {
  prompt: string;
  sourceImage: Buffer;
  size?: '1024x1024' | '1536x1024' | '1024x1536' | 'auto';
  provider?: ImageProviderName;
}

export interface ImageProviderResult {
  provider: ImageProviderName;
  model: string;
  imageBuffer: Buffer;
}

export interface ImageProviderServiceOptions {
  localStore: LocalStore;
  secretsManager: SecretsManager;
  fetchFn?: typeof fetch;
}

interface OpenAIImageResponse {
  data?: Array<{
    b64_json?: string;
    url?: string;
  }>;
  error?: { message?: string };
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }>;
    };
  }>;
  error?: { message?: string };
}

/**
 * Provider-agnostic image generation & editing service supporting OpenAI and Gemini,
 * reading credentials exclusively from SecretsManager and model overrides from
 * LocalStore / `.env.local` / `process.env`.
 */
export class ImageProviderService {
  private readonly localStore: LocalStore;
  private readonly secretsManager: SecretsManager;
  private readonly fetchFn: typeof fetch;

  constructor(options: ImageProviderServiceOptions) {
    this.localStore = options.localStore;
    this.secretsManager = options.secretsManager;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async resolveConfig(overrideProvider?: ImageProviderName): Promise<{
    provider: ImageProviderName;
    model: string;
    apiKey: string;
  }> {
    const settings = await this.localStore.getSettings();
    const provider = overrideProvider ?? settings.providers.image;
    const envOverrides = this.secretsManager.getModelOverrides();

    if (provider === 'openai') {
      const apiKey = this.secretsManager.getSecret('OPENAI_API_KEY') ?? process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new Error(
          'Chave OPENAI_API_KEY ausente em .env.local para geração/edição de imagens.'
        );
      }
      const model =
        settings.models.openaiImage?.trim() ||
        envOverrides.openaiImage ||
        process.env.OPENAI_IMAGE_MODEL?.trim() ||
        DEFAULT_OPENAI_IMAGE_MODEL;
      return { provider, model, apiKey };
    }

    const apiKey = this.secretsManager.getSecret('GEMINI_API_KEY') ?? process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'Chave GEMINI_API_KEY ausente em .env.local para geração/edição de imagens.'
      );
    }
    const model =
      settings.models.geminiImage?.trim() ||
      envOverrides.geminiImage ||
      process.env.GEMINI_IMAGE_MODEL?.trim() ||
      DEFAULT_GEMINI_IMAGE_MODEL;
    return { provider, model, apiKey };
  }

  async generateImage(request: GenerateImageRequest): Promise<ImageProviderResult> {
    const { provider, model, apiKey } = await this.resolveConfig(request.provider);
    if (provider === 'openai') {
      const imageBuffer = await this.generateOpenAI(apiKey, model, request);
      return { provider, model, imageBuffer };
    }
    const imageBuffer = await this.generateGemini(apiKey, model, request.prompt);
    return { provider, model, imageBuffer };
  }

  async editImage(request: EditImageRequest): Promise<ImageProviderResult> {
    const { provider, model, apiKey } = await this.resolveConfig(request.provider);
    if (provider === 'openai') {
      const imageBuffer = await this.editOpenAI(apiKey, model, request);
      return { provider, model, imageBuffer };
    }
    const imageBuffer = await this.editGemini(apiKey, model, request.prompt, request.sourceImage);
    return { provider, model, imageBuffer };
  }

  private async extractOpenAIImageBuffer(payload: OpenAIImageResponse): Promise<Buffer> {
    const item = payload.data?.[0];
    if (item?.b64_json) {
      return Buffer.from(item.b64_json, 'base64');
    }
    if (item?.url) {
      const download = await this.fetchFn(item.url);
      if (!download.ok) {
        throw new Error(`Falha ao baixar imagem gerada (${download.status}).`);
      }
      return Buffer.from(await download.arrayBuffer());
    }
    throw new Error('Resposta da OpenAI Images API não contém imagem.');
  }

  private async generateOpenAI(
    apiKey: string,
    model: string,
    request: GenerateImageRequest
  ): Promise<Buffer> {
    const response = await this.fetchFn('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        prompt: request.prompt,
        n: 1,
        ...(request.size && request.size !== 'auto' ? { size: request.size } : {})
      })
    });

    const payload = (await response.json()) as OpenAIImageResponse;
    if (!response.ok) {
      throw new Error(
        `OpenAI image generation failed (${response.status}): ${payload.error?.message ?? response.statusText}`
      );
    }
    return this.extractOpenAIImageBuffer(payload);
  }

  private async editOpenAI(
    apiKey: string,
    model: string,
    request: EditImageRequest
  ): Promise<Buffer> {
    const formData = new FormData();
    formData.append('model', model);
    formData.append('prompt', request.prompt);
    formData.append(
      'image',
      new Blob([new Uint8Array(request.sourceImage)], { type: 'image/png' }),
      'source.png'
    );
    if (request.size && request.size !== 'auto') {
      formData.append('size', request.size);
    }

    const response = await this.fetchFn('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`
      },
      body: formData
    });

    const payload = (await response.json()) as OpenAIImageResponse;
    if (!response.ok) {
      throw new Error(
        `OpenAI image edit failed (${response.status}): ${payload.error?.message ?? response.statusText}`
      );
    }
    return this.extractOpenAIImageBuffer(payload);
  }

  private extractGeminiImageBuffer(payload: GeminiGenerateContentResponse): Buffer {
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const b64 = part.inlineData?.data ?? part.inline_data?.data;
      if (b64) {
        return Buffer.from(b64, 'base64');
      }
    }
    throw new Error('Resposta da Gemini Image API não contém imagem inline.');
  }

  private async generateGemini(apiKey: string, model: string, prompt: string): Promise<Buffer> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      })
    });

    const payload = (await response.json()) as GeminiGenerateContentResponse;
    if (!response.ok) {
      throw new Error(
        `Gemini image generation failed (${response.status}): ${payload.error?.message ?? response.statusText}`
      );
    }
    return this.extractGeminiImageBuffer(payload);
  }

  private async editGemini(
    apiKey: string,
    model: string,
    prompt: string,
    sourceImage: Buffer
  ): Promise<Buffer> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType: 'image/png',
                  data: sourceImage.toString('base64')
                }
              },
              { text: prompt }
            ]
          }
        ],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      })
    });

    const payload = (await response.json()) as GeminiGenerateContentResponse;
    if (!response.ok) {
      throw new Error(
        `Gemini image edit failed (${response.status}): ${payload.error?.message ?? response.statusText}`
      );
    }
    return this.extractGeminiImageBuffer(payload);
  }
}
