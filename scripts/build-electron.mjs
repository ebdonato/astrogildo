import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildElectronBundle } from './electron-build-lib.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

await buildElectronBundle(rootDir);
