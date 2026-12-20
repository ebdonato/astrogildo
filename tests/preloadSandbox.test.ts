import esbuild from 'esbuild';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

describe('Sandboxed preload bundle', () => {
  it('bundles without Node.js built-ins and exposes window.astrogildo in a sandbox', async () => {
    const rootDir = path.resolve(__dirname, '..');
    const result = await esbuild.build({
      entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'cjs',
      target: 'es2022',
      external: ['electron']
    });

    const code = result.outputFiles[0]?.text ?? '';
    const exposed: Record<string, unknown> = {};

    const sandboxRequire = (id: string) => {
      if (id === 'electron') {
        return {
          contextBridge: {
            exposeInMainWorld: (key: string, value: unknown) => {
              exposed[key] = value;
            }
          },
          ipcRenderer: {
            invoke: async () => undefined,
            on: () => undefined,
            removeListener: () => undefined,
            send: () => undefined,
            postMessage: () => undefined
          }
        };
      }
      throw new Error(`Disallowed sandboxed preload require: ${id}`);
    };

    vm.runInNewContext(code, {
      require: sandboxRequire,
      module: { exports: {} },
      exports: {},
      process: {},
      Buffer: Uint8Array,
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      URL
    });

    const api = exposed.astrogildo as Record<string, unknown> | undefined;
    expect(api).toBeDefined();
    expect(Object.keys(api ?? {})).toEqual(
      expect.arrayContaining([
        'settings',
        'secrets',
        'session',
        'voice',
        'audio',
        'diagnostics',
        'personalities',
        'artifacts',
        'notes',
        'records',
        'thumbnails',
        'window',
        'app',
        'computerUse'
      ])
    );
  });
});
