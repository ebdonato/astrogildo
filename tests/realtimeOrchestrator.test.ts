import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtifactStore } from '../electron/store/ArtifactStore';
import { LocalStore } from '../electron/store/LocalStore';
import { NotesRecordsStore } from '../electron/store/NotesRecordsStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import { SessionStore } from '../electron/store/SessionStore';
import { ToolRouter } from '../electron/tools/ToolRouter';
import {
  OpenAIRealtimeAdapter,
  type WebSocketLike
} from '../electron/realtime/OpenAIRealtimeAdapter';
import {
  RealtimeOrchestrator,
  type AvatarState,
  type MessagePortLike
} from '../electron/realtime/RealtimeOrchestrator';

class MockWebSocket extends EventEmitter implements WebSocketLike {
  public readonly sent: string[] = [];
  public readyState = 1;

  constructor(
    public readonly url: string,
    public readonly headers: Record<string, string>
  ) {
    super();
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ''): void {
    this.readyState = 3;
    this.emit('close', code, Buffer.from(reason));
  }

  simulateOpen(): void {
    this.readyState = 1;
    this.emit('open');
  }

  simulateServerMessage(payload: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(payload), 'utf8'));
  }
}

class MockMessagePort extends EventEmitter implements MessagePortLike {
  public readonly posted: unknown[] = [];
  public started = false;
  public closed = false;

  start(): void {
    this.started = true;
  }

  close(): void {
    this.closed = true;
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  simulateIncoming(data: unknown): void {
    this.emit('message', { data });
  }
}

const tempDirs: string[] = [];

async function setupEnv(envContent: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-orch-'));
  tempDirs.push(dir);
  const envPath = path.join(dir, '.env.local');
  await fs.writeFile(envPath, envContent, 'utf8');

  const localStore = new LocalStore(path.join(dir, 'data'));
  const sessionStore = new SessionStore(localStore);
  const secretsManager = new SecretsManager(envPath);
  await secretsManager.reload();

  return { dir, localStore, sessionStore, secretsManager };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('RealtimeOrchestrator', () => {
  it('fails gracefully and sets AvatarState to error when OPENAI_API_KEY is missing', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv('');
    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter: new OpenAIRealtimeAdapter({
        webSocketFactory: (url, headers) => new MockWebSocket(url, headers)
      })
    });

    const avatarStates: AvatarState[] = [];
    orchestrator.onAvatarStateChange((s) => avatarStates.push(s));

    await expect(orchestrator.startSession()).rejects.toThrow(/OPENAI_API_KEY/i);
    expect(orchestrator.getState().active).toBe(false);
    expect(avatarStates[avatarStates.length - 1]).toBe('error');
  });

  it('starts session, sends text, records unified transcript, and persists on stop', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\nOPENAI_REALTIME_MODEL=gpt-4o-mini-realtime-preview\n'
    );

    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter
    });

    const startedState = await orchestrator.startSession();
    expect(startedState.active).toBe(true);
    expect(startedState.session?.model).toBe('gpt-4o-mini-realtime-preview');
    expect(socket.url).toContain('model=gpt-4o-mini-realtime-preview');

    await orchestrator.sendText('Qual é a capital do Brasil?');
    socket.simulateServerMessage({
      type: 'response.audio_transcript.done',
      transcript: 'A capital do Brasil é Brasília.'
    });
    socket.simulateServerMessage({ type: 'response.done' });

    const stateBeforeStop = orchestrator.getState();
    expect(stateBeforeStop.session?.messages).toHaveLength(2);
    expect(stateBeforeStop.session?.messages[0]).toMatchObject({
      role: 'user',
      modality: 'text',
      text: 'Qual é a capital do Brasil?'
    });
    expect(stateBeforeStop.session?.messages[1]).toMatchObject({
      role: 'assistant',
      modality: 'voice',
      text: 'A capital do Brasil é Brasília.'
    });

    await orchestrator.stopSession();
    expect(orchestrator.getState().active).toBe(false);

    const persisted = await sessionStore.getSession(startedState.session!.id);
    expect(persisted).not.toBeNull();
    expect(persisted?.endedAt).toBeDefined();
    expect(persisted?.messages).toHaveLength(2);
  });

  it('forwards PCM16 over MessagePort and clears playback buffer on barge-in (speech_started)', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\n'
    );

    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter
    });

    const port = new MockMessagePort();
    orchestrator.attachAudioPort(port);
    expect(port.started).toBe(true);

    await orchestrator.startSession();

    // Renderer -> Main PCM16 audio
    const micChunk = new Int16Array([100, -100, 200, -200]);
    port.simulateIncoming(micChunk.buffer);

    const appendMsgs = socket.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'input_audio_buffer.append');
    expect(appendMsgs).toHaveLength(1);

    // Main -> Renderer audio delta
    const outPcm = Buffer.from([1, 0, 2, 0]);
    socket.simulateServerMessage({
      type: 'response.audio.delta',
      delta: outPcm.toString('base64')
    });
    expect(orchestrator.getState().avatarState).toBe('speaking');
    expect(port.posted.length).toBeGreaterThanOrEqual(1);

    // Barge-in! User starts speaking while assistant is speaking
    socket.simulateServerMessage({ type: 'input_audio_buffer.speech_started' });

    expect(orchestrator.getState().avatarState).toBe('listening');
    expect(port.posted).toContainEqual({ type: 'clearPlaybackBuffer' });
    const cancelMsgs = socket.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'response.cancel');
    expect(cancelMsgs).toHaveLength(1);

    await orchestrator.stopSession();
  });

  it('stops forwarding mic audio when muted', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\n'
    );

    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter
    });

    const port = new MockMessagePort();
    orchestrator.attachAudioPort(port);
    await orchestrator.startSession();

    orchestrator.setMuted(true);
    port.simulateIncoming(new Int16Array([500, -500]).buffer);

    const appendMsgs = socket.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'input_audio_buffer.append');
    expect(appendMsgs).toHaveLength(0);

    await orchestrator.stopSession();
  });

  it('transitions AvatarState to working during tool execution, restores it, and supports menu selection', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\n'
    );
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const toolRouter = new ToolRouter({ artifactStore, notesRecordsStore });

    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapter,
      toolRouter,
      artifactStore
    });

    const avatarStates: AvatarState[] = [];
    orchestrator.onAvatarStateChange((s) => avatarStates.push(s));

    await orchestrator.startSession();
    expect(orchestrator.getState().avatarState).toBe('listening');

    socket.simulateServerMessage({
      type: 'response.function_call_arguments.done',
      call_id: 'call-123',
      name: 'create_artifact',
      arguments: JSON.stringify({
        id: 'menu-1',
        type: 'menu',
        title: 'Escolha',
        options: [
          { id: 'opt-a', label: 'Opção A', value: 'Escolho a opção A' },
          { id: 'opt-b', label: 'Opção B', value: 'Escolho a opção B' }
        ]
      })
    });

    // Wait for async tool execution
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(avatarStates).toContain('working');
    expect(orchestrator.getState().avatarState).toBe('listening');
    expect(orchestrator.getState().session?.artifactIds).toContain('menu-1');

    const sentToolOutputs = socket.sent
      .map((s) => JSON.parse(s) as { type: string; item?: { type?: string; call_id?: string } })
      .filter((m) => m.type === 'conversation.item.create' && m.item?.type === 'function_call_output');
    expect(sentToolOutputs).toHaveLength(1);
    expect(sentToolOutputs[0]?.item?.call_id).toBe('call-123');

    const afterMenu = await orchestrator.selectMenuOption({
      artifactId: 'menu-1',
      optionId: 'opt-a'
    });
    expect(afterMenu.session?.messages.some((m) => m.text === 'Escolho a opção A')).toBe(true);

    await orchestrator.stopSession();
  });
});
