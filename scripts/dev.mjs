import { spawn } from 'node:child_process';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const viteServer = await createServer({
  configFile: path.join(rootDir, 'vite.config.ts')
});
await viteServer.listen();
const address = viteServer.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5173;
const devUrl = `http://localhost:${port}`;

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: path.join(rootDir, 'dist-electron', 'main.cjs'),
    external: ['electron'],
    sourcemap: true
  }),
  esbuild.build({
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: path.join(rootDir, 'dist-electron', 'preload.cjs'),
    external: ['electron'],
    sourcemap: true
  })
]);

const electronBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron'
);

const child = spawn(electronBin, ['.'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl
  }
});

child.on('exit', async (code) => {
  await viteServer.close();
  process.exit(code ?? 0);
});
