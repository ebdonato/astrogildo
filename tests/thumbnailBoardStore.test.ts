import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../electron/store/LocalStore';
import { SessionStore } from '../electron/store/SessionStore';
import { ThumbnailBoardStore } from '../electron/store/ThumbnailBoardStore';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-thumb-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('ThumbnailBoardStore', () => {
  it('persists sequentially numbered cards (#1, #2) and PNG files atomically', async () => {
    const dataDir = await createTempDataDir();
    const localStore = new LocalStore(dataDir);
    const boardStore = new ThumbnailBoardStore(localStore);

    const empty = await boardStore.getBoard();
    expect(empty).toEqual({ nextNumber: 1, cards: [] });

    const png1 = Buffer.from('fake-png-1');
    const card1 = await boardStore.createThumbnail({
      title: 'React 19 Tutorial',
      prompt: 'Bold text REACT 19 with shocked developer',
      provider: 'openai',
      imageBuffer: png1
    });

    expect(card1.number).toBe(1);
    expect(card1.id).toBe('thumb-1');
    expect(card1.currentVersionId).toBe('v1');
    expect(card1.versions).toHaveLength(1);
    expect(card1.versions[0]?.assetPath).toBe('thumbnails/images/thumb-1-v1.png');

    const png2 = Buffer.from('fake-png-2');
    const card2 = await boardStore.createThumbnail({
      title: 'TypeScript Tips',
      prompt: 'Clean dark neon TS logo',
      provider: 'gemini',
      imageBuffer: png2
    });

    expect(card2.number).toBe(2);
    expect(card2.id).toBe('thumb-2');

    // Reload from disk to confirm atomic persistence
    const reloaded = await new ThumbnailBoardStore(new LocalStore(dataDir)).getBoard();
    expect(reloaded.nextNumber).toBe(3);
    expect(reloaded.cards.map((c) => c.number)).toEqual([1, 2]);
    const savedBytes = await fs.readFile(localStore.resolveSafePath(card2.versions[0]!.assetPath));
    expect(savedBytes).toEqual(png2);
  });

  it('edits a thumbnail by number (#2) creating a new ThumbnailVersion and supports reverting', async () => {
    const dataDir = await createTempDataDir();
    const localStore = new LocalStore(dataDir);
    const boardStore = new ThumbnailBoardStore(localStore);

    await boardStore.createThumbnail({
      title: 'Thumb One',
      prompt: 'v1 prompt one',
      provider: 'openai',
      imageBuffer: Buffer.from('png-1-v1')
    });
    await boardStore.createThumbnail({
      title: 'Thumb Two',
      prompt: 'v1 prompt two',
      provider: 'openai',
      imageBuffer: Buffer.from('png-2-v1')
    });

    const current = await boardStore.getCurrentImageBuffer('#2');
    expect(current.card.number).toBe(2);
    expect(current.buffer).toEqual(Buffer.from('png-2-v1'));

    const edited = await boardStore.editThumbnail({
      target: '#2',
      prompt: 'make text bigger',
      provider: 'gemini',
      imageBuffer: Buffer.from('png-2-v2')
    });

    expect(edited.card.currentVersionId).toBe('v2');
    expect(edited.card.versions).toHaveLength(2);
    expect(edited.version.assetPath).toBe('thumbnails/images/thumb-2-v2.png');

    // Revert back to v1
    const reverted = await boardStore.revertVersion(2, 'v1');
    expect(reverted.currentVersionId).toBe('v1');
    expect(reverted.versions).toHaveLength(2);

    const afterRevert = await boardStore.getCurrentImageBuffer(2);
    expect(afterRevert.version.versionId).toBe('v1');
    expect(afterRevert.buffer).toEqual(Buffer.from('png-2-v1'));
  });

  it('exports the active version PNG and is never deleted by SessionStore retention', async () => {
    const dataDir = await createTempDataDir();
    const localStore = new LocalStore(dataDir);
    const boardStore = new ThumbnailBoardStore(localStore);
    const sessionStore = new SessionStore(localStore);

    await boardStore.createThumbnail({
      title: 'Kept Forever',
      prompt: 'evergreen thumbnail',
      provider: 'openai',
      imageBuffer: Buffer.from('png-keep')
    });

    // Create 3 sessions and enforce retention of 1
    for (let i = 0; i < 3; i += 1) {
      const ts = new Date(Date.now() + i * 1000).toISOString();
      await sessionStore.saveSession(
        {
          id: `session-${i}`,
          provider: 'openai',
          model: 'gpt-realtime',
          startedAt: ts,
          messages: [],
          artifactIds: []
        },
        1
      );
    }

    const board = await boardStore.getBoard();
    expect(board.cards).toHaveLength(1);

    const exportDest = path.join(dataDir, 'exported-thumb.png');
    await boardStore.exportPng(1, exportDest);
    expect(await fs.readFile(exportDest)).toEqual(Buffer.from('png-keep'));
  });
});
