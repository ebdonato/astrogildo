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
    const postMessageCalls: Array<{ channel: string; message: unknown; transfer?: unknown[] }> =
      [];

    const createdChannels: Array<{
      port1: {
        onmessage: ((event: { data: unknown }) => void) | null;
        start: () => void;
        close: () => void;
        postMessage: (data: unknown, transfer?: unknown[]) => void;
        started: boolean;
        closed: boolean;
        sent: Array<{ data: unknown; transfer?: unknown[] }>;
      };
      port2: { id: string };
    }> = [];

    class FakeMessageChannel {
      port1: (typeof createdChannels)[number]['port1'];
      port2: { id: string };
      constructor() {
        const port1 = {
          onmessage: null as ((event: { data: unknown }) => void) | null,
          started: false,
          closed: false,
          sent: [] as Array<{ data: unknown; transfer?: unknown[] }>,
          start: () => {
            port1.started = true;
          },
          close: () => {
            port1.closed = true;
          },
          postMessage: (data: unknown, transfer?: unknown[]) => {
            port1.sent.push({ data, transfer });
          }
        };
        const port2 = { id: `port2-${createdChannels.length + 1}` };
        this.port1 = port1;
        this.port2 = port2;
        createdChannels.push({ port1, port2 });
      }
    }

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
            postMessage: (channel: string, message: unknown, transfer?: unknown[]) => {
              postMessageCalls.push({ channel, message, transfer });
            }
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
      MessageChannel: FakeMessageChannel,
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      URL
    });

    const api = exposed.astrogildo as
      | {
          audio: {
            openChannel: (
              onMessage: (data: Uint8Array | { type: 'clearPlaybackBuffer' }) => void
            ) => { sendAudio: (pcm16: Uint8Array) => void; close: () => void };
          };
          [key: string]: unknown;
        }
      | undefined;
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

    const received: Array<Uint8Array | { type: 'clearPlaybackBuffer' }> = [];
    const handle = api!.audio.openChannel((data) => received.push(data));
    expect(createdChannels).toHaveLength(1);
    const { port1, port2 } = createdChannels[0];
    expect(port1.started).toBe(true);
    expect(postMessageCalls).toEqual([
      { channel: 'audio:connect-port', message: null, transfer: [port2] }
    ]);

    handle.sendAudio(new Uint8Array([1, 2, 3, 4]));
    expect(port1.sent).toHaveLength(1);
    expect(ArrayBuffer.isView(port1.sent[0].data)).toBe(true);
    expect(Array.from(port1.sent[0].data as Uint8Array)).toEqual([1, 2, 3, 4]);
    expect(port1.sent[0].transfer).toBeUndefined();

    const incoming = new Uint8Array([9, 8, 7]).buffer;
    port1.onmessage?.({ data: incoming });
    port1.onmessage?.({ data: { type: 'clearPlaybackBuffer' } });
    expect(received).toHaveLength(2);
    expect(Array.from(received[0] as Uint8Array)).toEqual([9, 8, 7]);
    expect(received[1]).toEqual({ type: 'clearPlaybackBuffer' });

    handle.close();
    expect(port1.closed).toBe(true);
  });
});
