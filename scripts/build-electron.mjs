import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: path.join(rootDir, 'dist-electron', 'main.cjs'),
    external: ['electron', 'uiohook-napi'],
    sourcemap: true
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: path.join(rootDir, 'dist-electron', 'preload.cjs'),
    external: ['electron', 'uiohook-napi'],
    sourcemap: true
  })
]);

const workerSrc = path.join(rootDir, 'electron', 'windows', 'computer-use-worker.ps1');
const workerDestDir = path.join(rootDir, 'dist-electron', 'windows');
await fs.mkdir(workerDestDir, { recursive: true });
await fs.copyFile(workerSrc, path.join(workerDestDir, 'computer-use-worker.ps1'));
