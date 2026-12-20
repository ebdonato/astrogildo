import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { GeminiLiveAdapter } from '../electron/realtime/GeminiLiveAdapter';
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

    await localStore.updateSettings({ voiceInputMode: 'toggle' });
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
    expect(orchestrator.getState().avatarState).toBe('idle');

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
    expect(orchestrator.getState().avatarState).toBe('idle');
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

  it('gates audio in push_to_talk mode, keeps 250ms tail on keyup, then commits turn', async () => {
    vi.useFakeTimers();
    try {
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

      // Server VAD must be disabled in push_to_talk mode
      const sessionUpdate = socket.sent
        .map((s) => JSON.parse(s))
        .find((m) => m.type === 'session.update');
      expect(sessionUpdate?.session?.turn_detection).toBeNull();

      // Audio before PTT keydown is dropped
      port.simulateIncoming(new Int16Array([10, 20]).buffer);
      expect(
        socket.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'input_audio_buffer.append')
      ).toHaveLength(0);

      // Press PTT -> audio is forwarded and avatar becomes listening
      orchestrator.handlePushToTalkDown();
      expect(orchestrator.getState().avatarState).toBe('listening');
      port.simulateIncoming(new Int16Array([30, 40]).buffer);
      expect(
        socket.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'input_audio_buffer.append')
      ).toHaveLength(1);

      // Release PTT -> audio continues during 250ms tail
      orchestrator.handlePushToTalkUp();
      vi.advanceTimersByTime(100);
      port.simulateIncoming(new Int16Array([50, 60]).buffer);
      expect(
        socket.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'input_audio_buffer.append')
      ).toHaveLength(2);

      // Before 250ms, no commit yet
      expect(
        socket.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'input_audio_buffer.commit')
      ).toHaveLength(0);

      // At 250ms, commit + response.create are sent and subsequent audio is gated
      vi.advanceTimersByTime(150);
      const sentTypes = socket.sent.map((s) => JSON.parse(s).type);
      expect(sentTypes).toContain('input_audio_buffer.commit');
      expect(sentTypes).toContain('response.create');

      port.simulateIncoming(new Int16Array([70, 80]).buffer);
      expect(
        socket.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'input_audio_buffer.append')
      ).toHaveLength(2);

      await orchestrator.stopSession();
    } finally {
      vi.useRealTimers();
    }
  });

  it('enables server VAD and toggles mute in toggle mode', async () => {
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

    await localStore.updateSettings({ voiceInputMode: 'toggle' });
    await orchestrator.startSession();

    const sessionUpdate = socket.sent
      .map((s) => JSON.parse(s))
      .find((m) => m.type === 'session.update');
    expect(sessionUpdate?.session?.turn_detection).toEqual({ type: 'server_vad' });
    expect(orchestrator.getState().muted).toBe(false);

    const mutedState = orchestrator.toggleMute();
    expect(mutedState.muted).toBe(true);
    expect(mutedState.avatarState).toBe('idle');

    const unmutedState = orchestrator.toggleMute();
    expect(unmutedState.muted).toBe(false);
    expect(unmutedState.avatarState).toBe('listening');

    await orchestrator.stopSession();
  });

  it('starts session with Gemini Live when voice provider is gemini', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'GEMINI_API_KEY=AIza-test\nGEMINI_LIVE_MODEL=gemini-2.0-flash-live-001\n'
    );
    await localStore.updateSettings({ providers: { voice: 'gemini' } });

    let geminiSocket!: MockWebSocket;
    const geminiAdapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        geminiSocket = new MockWebSocket(url, headers);
        queueMicrotask(() => geminiSocket.simulateOpen());
        return geminiSocket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapters: { gemini: geminiAdapter }
    });

    const state = await orchestrator.startSession();
    expect(state.active).toBe(true);
    expect(state.session?.provider).toBe('gemini');
    expect(state.session?.model).toBe('gemini-2.0-flash-live-001');
    expect(geminiSocket.headers['x-goog-api-key']).toBe('AIza-test');

    await orchestrator.stopSession();
  });

  it('switches voice provider openai -> gemini -> openai at runtime preserving Session history, clearing playback, and injecting context summary', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-test\nGEMINI_API_KEY=AIza-test\n'
    );

    let openaiSocket!: MockWebSocket;
    let geminiSocket!: MockWebSocket;

    const openaiAdapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        openaiSocket = new MockWebSocket(url, headers);
        queueMicrotask(() => openaiSocket.simulateOpen());
        return openaiSocket;
      }
    });

    const geminiAdapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        geminiSocket = new MockWebSocket(url, headers);
        queueMicrotask(() => geminiSocket.simulateOpen());
        return geminiSocket;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapters: {
        openai: openaiAdapter,
        gemini: geminiAdapter
      }
    });

    const port = new MockMessagePort();
    orchestrator.attachAudioPort(port);

    const started = await orchestrator.startSession();
    const originalSessionId = started.session!.id;

    await orchestrator.sendText('Crie um resumo sobre TypeScript');
    openaiSocket.simulateServerMessage({
      type: 'response.audio_transcript.done',
      transcript: 'TypeScript adiciona tipagem estática ao JavaScript.'
    });
    openaiSocket.simulateServerMessage({ type: 'response.done' });

    // Switch to Gemini during active session
    const switchedToGemini = await orchestrator.switchVoiceProvider('gemini');

    expect(openaiSocket.readyState).toBe(3); // previous socket closed
    expect(port.posted).toContainEqual({ type: 'clearPlaybackBuffer' });
    expect(switchedToGemini.active).toBe(true);
    expect(switchedToGemini.session?.id).toBe(originalSessionId);
    expect(switchedToGemini.session?.provider).toBe('gemini');
    expect(switchedToGemini.session?.messages).toHaveLength(2);

    const geminiSetup = JSON.parse(geminiSocket.sent[0]);
    const setupInstructions = geminiSetup.setup.systemInstruction.parts[0].text as string;
    expect(setupInstructions).toContain('Crie um resumo sobre TypeScript');
    expect(setupInstructions).toContain('TypeScript adiciona tipagem estática ao JavaScript.');

    // Continue session on Gemini
    await orchestrator.sendText('E sobre Zod?');
    const geminiTextMsg = JSON.parse(geminiSocket.sent[1]);
    expect(geminiTextMsg.clientContent.turns[0].parts[0].text).toBe('E sobre Zod?');

    // Switch back to OpenAI
    const switchedToOpenAI = await orchestrator.switchVoiceProvider('openai');
    expect(geminiSocket.readyState).toBe(3);
    expect(switchedToOpenAI.active).toBe(true);
    expect(switchedToOpenAI.session?.id).toBe(originalSessionId);
    expect(switchedToOpenAI.session?.provider).toBe('openai');
    expect(switchedToOpenAI.session?.messages).toHaveLength(3);

    const openaiReconnectUpdate = JSON.parse(openaiSocket.sent[0]);
    expect(openaiReconnectUpdate.session.instructions).toContain('E sobre Zod?');

    await orchestrator.stopSession();
  });

  it('composes layered Personality prompt on startSession and sends immediate session.update on OpenAI when personality changes', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\n'
    );
    await localStore.updateSettings({ personality: 'sarcastic' });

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

    await orchestrator.startSession();

    const initialUpdates = socket.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'session.update');
    expect(initialUpdates).toHaveLength(1);
    expect(initialUpdates[0].session.instructions).toContain('CAMADA 1: REGRAS BASE IMUTÁVEIS');
    expect(initialUpdates[0].session.instructions).toContain('Sarcástico');

    await orchestrator.applyPersonality('grumpy');

    const allUpdates = socket.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'session.update');
    expect(allUpdates).toHaveLength(2);
    expect(allUpdates[1].session.instructions).toContain('CAMADA 1: REGRAS BASE IMUTÁVEIS');
    expect(allUpdates[1].session.instructions).toContain('Rabugento');

    await orchestrator.stopSession();
  });

  it('performs transparent reconnect preserving context, layered rules, and tools on Gemini Live when personality changes', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'GEMINI_API_KEY=AIza-test-key\n'
    );
    await localStore.updateSettings({
      providers: { voice: 'gemini', image: 'openai', search: 'exa' }
    });
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const toolRouter = new ToolRouter({ artifactStore, notesRecordsStore });

    const sockets: MockWebSocket[] = [];
    const geminiAdapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        const ws = new MockWebSocket(url, headers);
        sockets.push(ws);
        queueMicrotask(() => ws.simulateOpen());
        return ws;
      }
    });

    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      adapters: { gemini: geminiAdapter },
      toolRouter,
      artifactStore
    });

    const port = new MockMessagePort();
    orchestrator.attachAudioPort(port);
    await orchestrator.startSession();
    await orchestrator.sendText('Qual o status do projeto?');

    await orchestrator.applyPersonality('super-optimistic');

    expect(sockets).toHaveLength(2);
    const reconnectSetup = JSON.parse(sockets[1].sent[0]);
    const instructions = reconnectSetup.setup.systemInstruction.parts[0].text as string;
    expect(instructions).toContain('CAMADA 1: REGRAS BASE IMUTÁVEIS');
    expect(instructions).toContain('Super Otimista');
    expect(instructions).toContain('Qual o status do projeto?');
    expect(reconnectSetup.setup.tools[0].functionDeclarations.length).toBeGreaterThan(0);
    expect(port.posted).toContainEqual({ type: 'clearPlaybackBuffer' });

    await orchestrator.stopSession();
  });

  it('preserves layered Personality, session context, and tools when switching voice providers', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\nGEMINI_API_KEY=AIza-test-key\n'
    );
    await localStore.updateSettings({ personality: 'sarcastic' });
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const toolRouter = new ToolRouter({ artifactStore, notesRecordsStore });

    let openaiSocket!: MockWebSocket;
    let geminiSocket!: MockWebSocket;
    const orchestrator = new RealtimeOrchestrator({
      localStore,
      sessionStore,
      secretsManager,
      toolRouter,
      artifactStore,
      adapters: {
        openai: new OpenAIRealtimeAdapter({
          webSocketFactory: (url, headers) => {
            openaiSocket = new MockWebSocket(url, headers);
            queueMicrotask(() => openaiSocket.simulateOpen());
            return openaiSocket;
          }
        }),
        gemini: new GeminiLiveAdapter({
          webSocketFactory: (url, headers) => {
            geminiSocket = new MockWebSocket(url, headers);
            queueMicrotask(() => geminiSocket.simulateOpen());
            return geminiSocket;
          }
        })
      }
    });

    await orchestrator.startSession();
    await orchestrator.sendText('Lembrar dessa frase na troca');

    await orchestrator.switchVoiceProvider('gemini');
    const geminiSetup = JSON.parse(geminiSocket.sent[0]);
    const instructions = geminiSetup.setup.systemInstruction.parts[0].text as string;
    expect(instructions).toContain('CAMADA 1: REGRAS BASE IMUTÁVEIS');
    expect(instructions).toContain('Sarcástico');
    expect(instructions).toContain('Lembrar dessa frase na troca');
    expect(geminiSetup.setup.tools[0].functionDeclarations.length).toBeGreaterThan(0);

    await orchestrator.switchVoiceProvider('openai');
    const openaiUpdate = JSON.parse(openaiSocket.sent[0]);
    expect(openaiUpdate.session.instructions).toContain('CAMADA 1: REGRAS BASE IMUTÁVEIS');
    expect(openaiUpdate.session.instructions).toContain('Sarcástico');
    expect(openaiUpdate.session.tools.length).toBeGreaterThan(0);

    await orchestrator.stopSession();
  });

  it('records artifactId in session.artifactIds for generate_image and edit_image tool calls', async () => {
    const { localStore, sessionStore, secretsManager } = await setupEnv(
      'OPENAI_API_KEY=sk-live-test\n'
    );
    const artifactStore = new ArtifactStore(localStore);
    const notesRecordsStore = new NotesRecordsStore(localStore);
    const toolRouter = new ToolRouter({ artifactStore, notesRecordsStore });

    const executeSpy = vi.spyOn(toolRouter, 'executeTool');
    executeSpy
      .mockResolvedValueOnce({
        ok: true,
        data: { id: 'img-gen-1', type: 'image', title: 'Gerada' }
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { id: 'img-edit-2', type: 'image', title: 'Editada' }
      });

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

    await orchestrator.startSession();

    socket.simulateServerMessage({
      type: 'response.function_call_arguments.done',
      call_id: 'call-gen',
      name: 'generate_image',
      arguments: JSON.stringify({ title: 'Gerada', prompt: 'um gato' })
    });
    socket.simulateServerMessage({
      type: 'response.function_call_arguments.done',
      call_id: 'call-edit',
      name: 'edit_image',
      arguments: JSON.stringify({ artifactId: 'img-gen-1', prompt: 'chapéu azul' })
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(orchestrator.getState().session?.artifactIds).toEqual(['img-gen-1', 'img-edit-2']);
    await orchestrator.stopSession();
  });
});
