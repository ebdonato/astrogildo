import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AssetPathError,
  resolveAssetFilePath,
  toAssetUrl
} from '../electron/security/AssetProtocol';

const tempDirs: string[] = [];

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-asset-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AssetProtocol', () => {
  it('resolves valid app-asset:// URLs inside dataDir', async () => {
    const dataDir = await createTempDataDir();
    const imgDir = path.join(dataDir, 'thumbnails', 'images');
    await fs.mkdir(imgDir, { recursive: true });
    const imgPath = path.join(imgDir, 'thumb-1-v1.png');
    await fs.writeFile(imgPath, Buffer.from([137, 80, 78, 71]));

    const url = toAssetUrl('thumbnails/images/thumb-1-v1.png');
    expect(url).toBe('app-asset://data/thumbnails/images/thumb-1-v1.png');

    const resolved = await resolveAssetFilePath(dataDir, url);
    expect(resolved).toBe(path.resolve(imgPath));
  });

  it('rejects non-app-asset schemes', async () => {
    const dataDir = await createTempDataDir();
    await expect(resolveAssetFilePath(dataDir, 'file:///C:/Windows/win.ini')).rejects.toThrow(
      AssetPathError
    );
    await expect(resolveAssetFilePath(dataDir, 'https://example.com/a.png')).rejects.toThrow(
      AssetPathError
    );
  });

  it('blocks path traversal attempts including .., encoded traversal, and backslashes', async () => {
    const dataDir = await createTempDataDir();
    const outsideFile = path.join(path.dirname(dataDir), 'secret.txt');
    await fs.writeFile(outsideFile, 'secret', 'utf8');

    const traversalUrls = [
      'app-asset://data/../secret.txt',
      'app-asset://data/thumbnails/../../secret.txt',
      'app-asset://data/%2e%2e/secret.txt',
      'app-asset://data/%2e%2e%5csecret.txt',
      'app-asset://data/..%2fsecret.txt',
      'app-asset://data/..\\secret.txt',
      'app-asset://data/C:/Windows/win.ini',
      'app-asset://data/'
    ];

    for (const url of traversalUrls) {
      await expect(resolveAssetFilePath(dataDir, url)).rejects.toThrow(AssetPathError);
    }
  });

  it('blocks symlinks/junctions that point outside dataDir', async () => {
    const dataDir = await createTempDataDir();
    const outsideDir = await createTempDataDir();
    const outsideFile = path.join(outsideDir, 'outside.png');
    await fs.writeFile(outsideFile, 'secret-png', 'utf8');

    const linkPath = path.join(dataDir, 'linked-outside');
    try {
      await fs.symlink(outsideDir, linkPath, 'junction');
    } catch {
      // If symlink creation is restricted on the host, skip symlink assertion
      return;
    }

    await expect(
      resolveAssetFilePath(dataDir, 'app-asset://data/linked-outside/outside.png')
    ).rejects.toThrow(AssetPathError);
  });
});
