import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalStore, DEFAULT_SETTINGS } from '../electron/store/LocalStore';

describe('LocalStore', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-store-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('returns default settings when settings.json does not exist yet', async () => {
    const store = new LocalStore(tempDir);
    const settings = await store.getSettings();

    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(settings.providers).toEqual({
      voice: 'openai',
      image: 'openai',
      search: 'disabled'
    });
    expect(settings.autoOpenOnArtifact).toBe(true);
    expect(settings.hotkeys).toEqual({
      pushToTalk: 'F9',
      toggleVoice: 'Ctrl+Shift+Space',
      killSwitch: 'Shift+Esc'
    });
  });

  it('persists settings atomically across restarts without leaving .tmp files', async () => {
    const store1 = new LocalStore(tempDir);
    const updated = await store1.updateSettings({
      providers: {
        voice: 'gemini',
        image: 'gemini',
        search: 'exa'
      },
      autoOpenOnArtifact: false,
      hotkeys: {
        pushToTalk: 'F10',
        toggleVoice: 'Ctrl+Alt+Space',
        killSwitch: 'Shift+Esc'
      },
      mascotPosition: {
        x: 320,
        y: 480,
        displayId: 1
      }
    });

    expect(updated.providers.voice).toBe('gemini');
    expect(updated.autoOpenOnArtifact).toBe(false);
    expect(updated.mascotPosition).toEqual({ x: 320, y: 480, displayId: 1 });

    // Re-instantiate to verify persistence on disk
    const store2 = new LocalStore(tempDir);
    const reloaded = await store2.getSettings();
    expect(reloaded).toEqual(updated);

    // Ensure no leftover .tmp files exist in dataDir
    const entries = await fs.readdir(tempDir);
    expect(entries).toEqual(['settings.json']);
  });

  it('rejects invalid settings payloads via strict Zod schema', async () => {
    const store = new LocalStore(tempDir);

    await expect(
      store.updateSettings({
        // @ts-expect-error testing runtime rejection of invalid provider
        providers: { voice: 'anthropic', image: 'openai', search: 'disabled' }
      })
    ).rejects.toThrow();

    await expect(
      store.updateSettings({
        // @ts-expect-error testing runtime rejection of unknown property
        unknownField: 'not-allowed'
      })
    ).rejects.toThrow();
  });

  it('blocks path traversal outside dataDir in writeJsonAtomic', async () => {
    const store = new LocalStore(tempDir);
    await expect(store.writeJsonAtomic('../escape.json', { bad: true })).rejects.toThrow(
      /path traversal/i
    );
  });
});
