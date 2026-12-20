import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageProviderService } from '../electron/providers/ImageProvider';
import { LocalStore } from '../electron/store/LocalStore';
import { SecretsManager } from '../electron/store/SecretsManager';

const tempDirs: string[] = [];

async function createSetup(envContent: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-imgprov-'));
  tempDirs.push(dir);
  const envPath = path.join(dir, '.env.local');
  await fs.writeFile(envPath, envContent, 'utf8');
  const secretsManager = new SecretsManager(envPath);
  await secretsManager.reload();
  const localStore = new LocalStore(path.join(dir, 'data'));
  return { localStore, secretsManager };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('ImageProviderService', () => {
  it('generates and edits images with OpenAI using model overrides', async () => {
    const { localStore, secretsManager } = await createSetup(
      'OPENAI_API_KEY=sk-test-openai\nOPENAI_IMAGE_MODEL=gpt-image-1-env\n'
    );
    await localStore.updateSettings({
      providers: { image: 'openai' },
      models: { openaiImage: 'gpt-image-1-settings' }
    });

    const expectedGen = Buffer.from('openai-generated-png');
    const expectedEdit = Buffer.from('openai-edited-png');

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ b64_json: expectedGen.toString('base64') }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ b64_json: expectedEdit.toString('base64') }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const service = new ImageProviderService({
      localStore,
      secretsManager,
      fetchFn: fetchMock
    });

    const genResult = await service.generateImage({ prompt: 'Astronaut cat', size: '1536x1024' });
    expect(genResult.provider).toBe('openai');
    expect(genResult.model).toBe('gpt-image-1-settings');
    expect(genResult.imageBuffer).toEqual(expectedGen);

    const [genUrl, genInit] = fetchMock.mock.calls[0]!;
    expect(String(genUrl)).toBe('https://api.openai.com/v1/images/generations');
    expect((genInit?.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-openai');
    expect(JSON.parse(String(genInit?.body))).toMatchObject({
      model: 'gpt-image-1-settings',
      prompt: 'Astronaut cat',
      size: '1536x1024'
    });

    const editResult = await service.editImage({
      prompt: 'Add sunglasses',
      sourceImage: expectedGen
    });
    expect(editResult.provider).toBe('openai');
    expect(editResult.imageBuffer).toEqual(expectedEdit);

    const [editUrl, editInit] = fetchMock.mock.calls[1]!;
    expect(String(editUrl)).toBe('https://api.openai.com/v1/images/edits');
    expect(editInit?.body).toBeInstanceOf(FormData);
    const form = editInit?.body as FormData;
    expect(form.get('model')).toBe('gpt-image-1-settings');
    expect(form.get('prompt')).toBe('Add sunglasses');
    expect(form.get('image')).toBeTruthy();
  });

  it('generates and edits images with Gemini using .env.local model override', async () => {
    const { localStore, secretsManager } = await createSetup(
      'GEMINI_API_KEY=gem-test-key\nGEMINI_IMAGE_MODEL=gemini-2.5-flash-image-custom\n'
    );
    await localStore.updateSettings({
      providers: { image: 'gemini' }
    });

    const expectedGen = Buffer.from('gemini-generated-png');
    const expectedEdit = Buffer.from('gemini-edited-png');

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: 'image/png', data: expectedGen.toString('base64') } }]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: 'image/png', data: expectedEdit.toString('base64') } }]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const service = new ImageProviderService({
      localStore,
      secretsManager,
      fetchFn: fetchMock
    });

    const genResult = await service.generateImage({ prompt: 'Cyberpunk thumbnail' });
    expect(genResult.provider).toBe('gemini');
    expect(genResult.model).toBe('gemini-2.5-flash-image-custom');
    expect(genResult.imageBuffer).toEqual(expectedGen);

    const [genUrl, genInit] = fetchMock.mock.calls[0]!;
    expect(String(genUrl)).toContain('gemini-2.5-flash-image-custom:generateContent');
    expect(String(genUrl)).not.toContain('key=');
    expect((genInit?.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-test-key');
    expect(JSON.parse(String(genInit?.body))).toMatchObject({
      contents: [{ parts: [{ text: 'Cyberpunk thumbnail' }] }]
    });

    const editResult = await service.editImage({
      prompt: 'Make text bigger',
      sourceImage: expectedGen
    });
    expect(editResult.provider).toBe('gemini');
    expect(editResult.imageBuffer).toEqual(expectedEdit);

    const [editUrl, editInit] = fetchMock.mock.calls[1]!;
    expect(String(editUrl)).not.toContain('key=');
    expect((editInit?.headers as Record<string, string>)['x-goog-api-key']).toBe('gem-test-key');
    const editBody = JSON.parse(String(editInit?.body));
    expect(editBody.contents[0].parts).toHaveLength(2);
    expect(editBody.contents[0].parts[0].inlineData.data).toBe(expectedGen.toString('base64'));
    expect(editBody.contents[0].parts[1].text).toBe('Make text bigger');
  });

  it('throws a clear error when the selected image provider key is missing', async () => {
    const { localStore, secretsManager } = await createSetup('');
    await localStore.updateSettings({ providers: { image: 'openai' } });

    const service = new ImageProviderService({
      localStore,
      secretsManager,
      fetchFn: vi.fn<typeof fetch>()
    });

    await expect(service.generateImage({ prompt: 'Test' })).rejects.toThrow(/OPENAI_API_KEY/);
  });
});
