import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SecretsManager } from '../electron/store/SecretsManager';

describe('SecretsManager', () => {
  let tempDir: string;
  let envPath: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-secrets-'));
    envPath = path.join(tempDir, '.env.local');
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('starts gracefully with all false status when .env.local does not exist', async () => {
    const manager = new SecretsManager(envPath);
    const status = await manager.reload();

    expect(status).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: false
    });
    expect(manager.getSecret('OPENAI_API_KEY')).toBeUndefined();
  });

  it('treats empty or whitespace-only values as unconfigured', async () => {
    await fs.writeFile(
      envPath,
      [
        '# Comment line',
        'OPENAI_API_KEY=""',
        'GEMINI_API_KEY=   ',
        'EXA_API_KEY=exa-secret-123',
        "BRAVE_API_KEY=''"
      ].join('\r\n'),
      'utf8'
    );

    const manager = new SecretsManager(envPath);
    const status = await manager.reload();

    expect(status).toEqual({
      openai: false,
      gemini: false,
      exa: true,
      brave: false
    });
  });

  it('exposes only boolean flags in getStatus() and never leaks raw key strings', async () => {
    const secretValue = 'sk-super-secret-value-999';
    await fs.writeFile(
      envPath,
      `OPENAI_API_KEY=${secretValue}\nGEMINI_API_KEY="gem-abc-123"\n`,
      'utf8'
    );

    const manager = new SecretsManager(envPath);
    await manager.reload();

    const status = manager.getStatus();
    expect(status).toEqual({
      openai: true,
      gemini: true,
      exa: false,
      brave: false
    });

    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain(secretValue);
    expect(serialized).not.toContain('gem-abc-123');
    expect(manager.getSecret('OPENAI_API_KEY')).toBe(secretValue);
  });

  it('updates status on reload() when .env.local changes', async () => {
    const manager = new SecretsManager(envPath);
    expect(await manager.reload()).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: false
    });

    await fs.writeFile(envPath, 'BRAVE_API_KEY=brave-token-1\n', 'utf8');
    expect(await manager.reload()).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: true
    });
  });
});
