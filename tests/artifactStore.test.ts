import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-artifacts-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('ArtifactStore', () => {
  it('persists artifacts atomically under data/artifacts/<sessionId>/<artifactId>.json and lists them', async () => {
    const dir = await createTempDataDir();
    const store = new ArtifactStore(new LocalStore(dir));

    const md = await store.saveArtifact({
      id: 'art-1',
      sessionId: 'sess-1',
      type: 'markdown',
      title: 'Resumo',
      content: '## Tudo certo'
    });

    const menu = await store.saveArtifact({
      id: 'art-2',
      sessionId: 'sess-1',
      type: 'menu',
      title: 'Escolha um formato',
      options: [
        { id: 'opt-1', label: 'Shorts', value: 'shorts' },
        { id: 'opt-2', label: 'Vídeo Longo', value: 'long' }
      ]
    });

    expect(md.type).toBe('markdown');
    expect(menu.type).toBe('menu');

    const exists = await fs
      .stat(path.join(dir, 'artifacts', 'sess-1', 'art-1.json'))
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);

    const list = await store.listSessionArtifacts('sess-1');
    expect(list.map((a) => a.id)).toEqual(['art-1', 'art-2']);
  });

  it('updates an existing progress artifact by ID', async () => {
    const dir = await createTempDataDir();
    const store = new ArtifactStore(new LocalStore(dir));

    await store.saveArtifact({
      id: 'prog-1',
      sessionId: 'sess-1',
      type: 'progress',
      title: 'Gerando Thumbnails',
      percentage: 20,
      status: 'running',
      message: 'Preparando prompt...'
    });

    const updated = await store.updateProgress('sess-1', 'prog-1', {
      percentage: 100,
      status: 'completed',
      message: 'Concluído!'
    });

    expect(updated).not.toBeNull();
    expect(updated?.percentage).toBe(100);
    expect(updated?.status).toBe('completed');
    expect(updated?.message).toBe('Concluído!');

    const missing = await store.updateProgress('sess-1', 'prog-missing', {
      percentage: 50
    });
    expect(missing).toBeNull();
  });

  it('marks a menu option as selected and persists the selection', async () => {
    const dir = await createTempDataDir();
    const store = new ArtifactStore(new LocalStore(dir));

    await store.saveArtifact({
      id: 'menu-1',
      sessionId: 'sess-1',
      type: 'menu',
      title: 'Ação',
      options: [{ id: 'a', label: 'Continuar', value: 'continue' }]
    });

    const updated = await store.markMenuSelected('sess-1', 'menu-1', 'a');
    expect(updated?.selectedOptionId).toBe('a');

    const reloaded = await store.getArtifact('sess-1', 'menu-1');
    expect(reloaded?.type === 'menu' && reloaded.selectedOptionId).toBe('a');
  });
});
