import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../electron/store/LocalStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import {
  IPC_CHANNELS,
  IpcMainLike,
  registerIpcHandlers
} from '../electron/ipc/registerIpcHandlers';

class FakeIpcMain implements IpcMainLike {
  private readonly handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown>();

  handle(
    channel: string,
    listener: (event: unknown, ...args: unknown[]) => Promise<unknown> | unknown
  ): void {
    this.handlers.set(channel, listener);
  }

  async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
    const handler = this.handlers.get(channel);
    if (!handler) {
      throw new Error(`No handler registered for channel: ${channel}`);
    }
    return handler({}, ...args);
  }

  registeredChannels(): string[] {
    return Array.from(this.handlers.keys());
  }
}

describe('IPC Zod validation & handlers', () => {
  let tempDir: string;
  let localStore: LocalStore;
  let secretsManager: SecretsManager;
  let ipcMain: FakeIpcMain;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-ipc-'));
    localStore = new LocalStore(tempDir);
    secretsManager = new SecretsManager(path.join(tempDir, '.env.local'));
    await secretsManager.reload();
    ipcMain = new FakeIpcMain();
    registerIpcHandlers({ ipcMain, localStore, secretsManager });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('registers all expected settings and secrets IPC channels', () => {
    expect(ipcMain.registeredChannels()).toEqual(
      expect.arrayContaining([
        IPC_CHANNELS.SETTINGS_GET,
        IPC_CHANNELS.SETTINGS_UPDATE,
        IPC_CHANNELS.SECRETS_STATUS,
        IPC_CHANNELS.SECRETS_RELOAD
      ])
    );
  });

  it('returns settings via settings:get and rejects unexpected arguments', async () => {
    const settings = await ipcMain.invoke(IPC_CHANNELS.SETTINGS_GET);
    expect(settings).toMatchObject({
      providers: { voice: 'openai', image: 'openai', search: 'disabled' },
      autoOpenOnArtifact: true
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_GET, { unexpected: true })
    ).rejects.toThrow();
  });

  it('validates settings:update strictly and rejects invalid or unknown fields', async () => {
    const updated = await ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
      providers: { search: 'brave' },
      autoOpenOnArtifact: false
    });

    expect(updated).toMatchObject({
      providers: { voice: 'openai', image: 'openai', search: 'brave' },
      autoOpenOnArtifact: false
    });

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, 'not-an-object')
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
        providers: { voice: 'invalid-provider' }
      })
    ).rejects.toThrow();

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SETTINGS_UPDATE, {
        extraMaliciousKey: 123
      })
    ).rejects.toThrow();
  });

  it('returns only boolean secrets status on secrets:status and secrets:reload', async () => {
    expect(await ipcMain.invoke(IPC_CHANNELS.SECRETS_STATUS)).toEqual({
      openai: false,
      gemini: false,
      exa: false,
      brave: false
    });

    await fs.writeFile(
      path.join(tempDir, '.env.local'),
      'OPENAI_API_KEY=sk-live-secret\nEXA_API_KEY=exa-key\n',
      'utf8'
    );

    const reloaded = await ipcMain.invoke(IPC_CHANNELS.SECRETS_RELOAD);
    expect(reloaded).toEqual({
      openai: true,
      gemini: false,
      exa: true,
      brave: false
    });
    expect(JSON.stringify(reloaded)).not.toContain('sk-live-secret');

    await expect(
      ipcMain.invoke(IPC_CHANNELS.SECRETS_RELOAD, { force: 'invalid-arg' })
    ).rejects.toThrow();
  });
});
