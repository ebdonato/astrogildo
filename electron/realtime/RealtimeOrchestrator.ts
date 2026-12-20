import crypto from 'node:crypto';
import { z } from 'zod';
import { ArtifactStore } from '../store/ArtifactStore';
import { PushToTalkStateMachine } from '../hotkeys/PushToTalkStateMachine';
import { LocalStore } from '../store/LocalStore';
import { SecretsManager } from '../store/SecretsManager';
import {
  SessionRecordSchema,
  SessionStore,
  type SessionMessage,
  type SessionRecord
} from '../store/SessionStore';
import { VoiceInputModeSchema, type AppSettings } from '../store/settingsSchema';
import { BUILTIN_PRESETS, PersonalityManager } from '../personalities/PersonalityManager';
import { composeSystemPrompt } from '../personalities/promptComposer';
import { ToolRouter } from '../tools/ToolRouter';
import type { ComputerUseBridge } from '../windows/ComputerUseBridge';
import type { ConfirmationDecision } from '../windows/riskClassifier';
import { GeminiLiveAdapter } from './GeminiLiveAdapter';
import { OpenAIRealtimeAdapter } from './OpenAIRealtimeAdapter';
import {
  DEFAULT_REALTIME_INSTRUCTIONS,
  type RealtimeAdapter,
  type RealtimeAdapterEvent,
  type VoiceInputMode
} from './RealtimeAdapter';

export type VoiceProvider = 'openai' | 'gemini';

export const AvatarStateSchema = z.enum([
  'idle',
  'listening',
  'thinking',
  'speaking',
  'working',
  'error'
]);

export type AvatarState = z.infer<typeof AvatarStateSchema>;

export const SessionRuntimeStateSchema = z
  .object({
    active: z.boolean(),
    muted: z.boolean(),
    voiceInputMode: VoiceInputModeSchema,
    avatarState: AvatarStateSchema,
    errorMessage: z.string().nullable(),
    streamingAssistantText: z.string(),
    session: SessionRecordSchema.nullable()
  })
  .strict();

export type SessionRuntimeState = z.infer<typeof SessionRuntimeStateSchema>;

export interface MessagePortLike {
  start(): void;
  close(): void;
  postMessage(message: unknown): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): unknown;
}

export interface RealtimeOrchestratorOptions {
  localStore: LocalStore;
  sessionStore: SessionStore;
  secretsManager: SecretsManager;
  adapter?: RealtimeAdapter;
  adapters?: Partial<Record<VoiceProvider, RealtimeAdapter>>;
  personalityManager?: PersonalityManager;
  onGeminiPersonalityReconnect?: (payload: {
    instructions: string;
    sessionContext: string;
  }) => Promise<void>;
  toolRouter?: ToolRouter;
  artifactStore?: ArtifactStore;
  computerUseBridge?: ComputerUseBridge;
}

const DEFAULT_OPENAI_REALTIME_MODEL = 'gpt-4o-realtime-preview';
const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-2.0-flash-live-001';

function buildReconnectContextSummary(session: SessionRecord): string {
  const recentMessages = session.messages.slice(-10);
  if (recentMessages.length === 0 && session.artifactIds.length === 0) {
    return DEFAULT_REALTIME_INSTRUCTIONS;
  }

  const lines: string[] = [
    DEFAULT_REALTIME_INSTRUCTIONS,
    '',
    'Resumo do contexto recente da Session (mantido após troca de provedor):'
  ];

  for (const msg of recentMessages) {
    const speaker =
      msg.role === 'user' ? 'Usuário' : msg.role === 'assistant' ? 'Astrogildo' : 'Sistema';
    lines.push(`- ${speaker} (${msg.modality}): ${msg.text}`);
  }

  if (session.artifactIds.length > 0) {
    lines.push(`- Artifacts produzidos nesta Session: ${session.artifactIds.join(', ')}`);
  }

  return lines.join('\n');
}

/**
 * Coordinates the active voice/text Session in the Electron Main process,
 * managing the unified Realtime WebSocket proxy (OpenAI & Gemini), MessageChannelMain audio port,
 * AvatarState transitions, and SessionStore persistence.
 */
export class RealtimeOrchestrator {
  private readonly localStore: LocalStore;
  private readonly sessionStore: SessionStore;
  private readonly secretsManager: SecretsManager;
  private readonly adapters: Record<VoiceProvider, RealtimeAdapter>;
  private activeAdapter: RealtimeAdapter;
  private readonly personalityManager: PersonalityManager;
  private readonly onGeminiPersonalityReconnect?: (payload: {
    instructions: string;
    sessionContext: string;
  }) => Promise<void>;
  private readonly toolRouter?: ToolRouter;
  private readonly artifactStore?: ArtifactStore;
  private readonly computerUseBridge?: ComputerUseBridge;

  private audioPort: MessagePortLike | null = null;
  private stateListeners = new Set<(state: SessionRuntimeState) => void>();
  private avatarListeners = new Set<(avatarState: AvatarState) => void>();

  private state: SessionRuntimeState = {
    active: false,
    muted: false,
    voiceInputMode: 'push_to_talk',
    avatarState: 'idle',
    errorMessage: null,
    streamingAssistantText: '',
    session: null
  };

  private assistantSpeaking = false;
  private activeToolCount = 0;
  private preWorkingAvatarState: AvatarState = 'idle';
  private persistQueue: Promise<void> = Promise.resolve();
  private readonly pttStateMachine: PushToTalkStateMachine;

  constructor(options: RealtimeOrchestratorOptions) {
    this.localStore = options.localStore;
    this.sessionStore = options.sessionStore;
    this.secretsManager = options.secretsManager;
    this.toolRouter = options.toolRouter;
    this.artifactStore = options.artifactStore;
    this.computerUseBridge = options.computerUseBridge;
    this.adapters = {
      openai: options.adapters?.openai ?? options.adapter ?? new OpenAIRealtimeAdapter(),
      gemini: options.adapters?.gemini ?? new GeminiLiveAdapter()
    };
    this.activeAdapter = this.adapters.openai;
    this.personalityManager =
      options.personalityManager ??
      new PersonalityManager(this.localStore.resolveSafePath('personalities'));
    this.onGeminiPersonalityReconnect = options.onGeminiPersonalityReconnect;
    this.pttStateMachine = new PushToTalkStateMachine({
      onTransmitStart: () => {
        if (!this.state.active || this.state.muted || this.state.voiceInputMode !== 'push_to_talk') {
          return;
        }
        if (this.assistantSpeaking) {
          this.assistantSpeaking = false;
          this.activeAdapter.cancelResponse();
          this.sendClearPlaybackBuffer();
        }
        this.setAvatarState('listening');
      },
      onCommitTurn: () => {
        this.commitPushToTalk();
      }
    });

    for (const adapter of Object.values(this.adapters)) {
      adapter.onEvent((event) => {
        if (adapter !== this.activeAdapter) {
          return;
        }
        this.handleAdapterEvent(event);
      });
    }
  }

  getState(): SessionRuntimeState {
    return structuredClone(this.state);
  }

  onStateChange(listener: (state: SessionRuntimeState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onAvatarStateChange(listener: (avatarState: AvatarState) => void): () => void {
    this.avatarListeners.add(listener);
    return () => {
      this.avatarListeners.delete(listener);
    };
  }

  attachAudioPort(port: MessagePortLike): void {
    if (this.audioPort && this.audioPort !== port) {
      this.audioPort.close();
    }
    this.audioPort = port;
    port.on('message', (event) => {
      this.handlePortMessage(event.data);
    });
    port.start();
  }

  pushAudioFrame(pcm16: Buffer | Uint8Array): void {
    if (!this.state.active || this.state.muted) {
      return;
    }
    if (this.state.voiceInputMode === 'push_to_talk' && !this.pttStateMachine.isTransmitting()) {
      return;
    }
    this.activeAdapter.appendAudio(pcm16);
  }

  private resolveProviderCredentials(
    provider: VoiceProvider,
    settings: AppSettings
  ): { keyName: 'OPENAI_API_KEY' | 'GEMINI_API_KEY'; apiKey: string | undefined; model: string } {
    const envModels = this.secretsManager.getModelOverrides();
    if (provider === 'gemini') {
      return {
        keyName: 'GEMINI_API_KEY',
        apiKey: this.secretsManager.getSecret('GEMINI_API_KEY'),
        model:
          settings.models.geminiLive ||
          envModels.geminiLive ||
          process.env.GEMINI_LIVE_MODEL ||
          DEFAULT_GEMINI_LIVE_MODEL
      };
    }

    return {
      keyName: 'OPENAI_API_KEY',
      apiKey: this.secretsManager.getSecret('OPENAI_API_KEY'),
      model:
        settings.models.openaiRealtime ||
        envModels.openaiRealtime ||
        process.env.OPENAI_REALTIME_MODEL ||
        DEFAULT_OPENAI_REALTIME_MODEL
    };
  }

  handlePushToTalkDown(): void {
    if (!this.state.active || this.state.muted || this.state.voiceInputMode !== 'push_to_talk') {
      return;
    }
    this.pttStateMachine.press();
  }

  handlePushToTalkUp(): void {
    if (this.state.voiceInputMode !== 'push_to_talk') {
      return;
    }
    this.pttStateMachine.release();
  }

  toggleMute(): SessionRuntimeState {
    if (!this.state.active) {
      return this.getState();
    }
    return this.setMuted(!this.state.muted);
  }

  async startSession(): Promise<SessionRuntimeState> {
    if (this.state.active) {
      return this.getState();
    }

    const settings = await this.localStore.getSettings();
    const provider = settings.providers.voice;
    const { keyName, apiKey, model } = this.resolveProviderCredentials(provider, settings);

    if (!apiKey) {
      const errorMessage = `${keyName} não configurada em .env.local.`;
      this.state = {
        ...this.state,
        active: false,
        errorMessage
      };
      this.setAvatarState('error');
      throw new Error(errorMessage);
    }

    const sessionId = `sess-${crypto.randomUUID()}`;
    const newSession: SessionRecord = {
      id: sessionId,
      provider,
      model,
      startedAt: new Date().toISOString(),
      messages: [],
      artifactIds: []
    };

    const adapter = this.adapters[provider];
    this.activeAdapter = adapter;

    this.state = {
      ...this.state,
      active: true,
      voiceInputMode: settings.voiceInputMode,
      avatarState: 'thinking',
      errorMessage: null,
      streamingAssistantText: '',
      session: newSession
    };
    this.assistantSpeaking = false;
    this.emitState();

    try {
      const instructions = await this.buildLayeredInstructions(settings.personality);
      await adapter.connect({
        apiKey,
        model,
        voiceInputMode: settings.voiceInputMode,
        instructions,
        tools: this.toolRouter?.getToolDefinitions() as unknown as Array<Record<string, unknown>>
      });
      await this.persistCurrentSession(settings.sessionRetentionCount);
      this.setAvatarState(this.resolveReadyAvatarState());
      return this.getState();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.state = {
        ...this.state,
        active: false,
        errorMessage: message
      };
      this.setAvatarState('error');
      throw error;
    }
  }

  async switchVoiceProvider(nextProvider: VoiceProvider): Promise<SessionRuntimeState> {
    if (!this.state.active || !this.state.session) {
      return this.getState();
    }
    if (this.state.session.provider === nextProvider && this.activeAdapter.isConnected()) {
      return this.getState();
    }

    const settings = await this.localStore.getSettings();
    const { keyName, apiKey, model } = this.resolveProviderCredentials(nextProvider, settings);
    if (!apiKey) {
      throw new Error(`${keyName} não configurada em .env.local.`);
    }

    const currentSession = this.state.session;
    const instructions = buildReconnectContextSummary(currentSession);
    const previousAdapter = this.activeAdapter;
    const nextAdapter = this.adapters[nextProvider];

    // Update activeAdapter before disconnecting so the old socket's `closed` event is ignored.
    this.activeAdapter = nextAdapter;
    previousAdapter.disconnect();

    this.assistantSpeaking = false;
    this.sendClearPlaybackBuffer();

    this.state = {
      ...this.state,
      avatarState: 'thinking',
      errorMessage: null,
      streamingAssistantText: ''
    };
    this.emitState();

    try {
      await nextAdapter.connect({
        apiKey,
        model,
        voiceInputMode: this.state.voiceInputMode,
        instructions
      });

      const activeSession = this.state.session ?? currentSession;
      this.state = {
        ...this.state,
        session: {
          ...activeSession,
          provider: nextProvider,
          model
        }
      };
      await this.persistCurrentSession(settings.sessionRetentionCount);
      this.setAvatarState(this.state.muted ? 'idle' : 'listening');
      this.emitState();
      return this.getState();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.state = {
        ...this.state,
        active: false,
        errorMessage: message
      };
      this.setAvatarState('error');
      throw error;
    }
  }

  async stopSession(): Promise<SessionRuntimeState> {
    this.pttStateMachine.reset();
    this.activeAdapter.disconnect();
    this.assistantSpeaking = false;
    this.sendClearPlaybackBuffer();

    if (this.state.session) {
      const settings = await this.localStore.getSettings();
      const finished: SessionRecord = {
        ...this.state.session,
        endedAt: new Date().toISOString()
      };
      this.state = {
        ...this.state,
        active: false,
        avatarState: 'idle',
        streamingAssistantText: '',
        session: finished
      };
      await this.enqueuePersist(() =>
        this.sessionStore.saveSession(finished, settings.sessionRetentionCount)
      );
    } else {
      this.state = {
        ...this.state,
        active: false,
        avatarState: 'idle',
        streamingAssistantText: ''
      };
    }

    this.emitState();
    return this.getState();
  }

  async sendText(text: string): Promise<SessionRuntimeState> {
    const trimmed = text.trim();
    if (!trimmed) {
      return this.getState();
    }
    if (!this.state.active || !this.state.session) {
      throw new Error('Nenhuma Session ativa para enviar texto.');
    }

    this.appendSessionMessage({
      id: `msg-${crypto.randomUUID()}`,
      role: 'user',
      modality: 'text',
      text: trimmed,
      createdAt: new Date().toISOString()
    });

    this.setAvatarState('thinking');
    this.activeAdapter.sendText(trimmed);

    const settings = await this.localStore.getSettings();
    await this.persistCurrentSession(settings.sessionRetentionCount);
    return this.getState();
  }

  setMuted(muted: boolean): SessionRuntimeState {
    if (muted) {
      this.pttStateMachine.reset();
    }
    this.state = {
      ...this.state,
      muted
    };
    if (this.state.active) {
      if (muted) {
        this.setAvatarState(this.assistantSpeaking ? 'speaking' : 'idle');
      } else if (!this.assistantSpeaking) {
        this.setAvatarState(this.resolveReadyAvatarState());
      }
    }
    this.emitState();
    return this.getState();
  }

  async setVoiceInputMode(mode: VoiceInputMode): Promise<SessionRuntimeState> {
    this.pttStateMachine.reset();
    const updated = await this.localStore.updateSettings({ voiceInputMode: mode });
    this.state = {
      ...this.state,
      voiceInputMode: updated.voiceInputMode
    };
    if (this.state.active && this.activeAdapter.isConnected()) {
      this.activeAdapter.sendSessionUpdate({ voiceInputMode: updated.voiceInputMode });
    }
    if (this.state.active && !this.assistantSpeaking) {
      this.setAvatarState(this.resolveReadyAvatarState());
    }
    this.emitState();
    return this.getState();
  }

  /**
   * Applies the active (or specified) Personality immediately to an active Session:
   * sends `session.update` on OpenAI Realtime or performs transparent reconnect on Gemini Live.
   */
  async applyPersonality(slug?: string): Promise<SessionRuntimeState> {
    if (!this.state.active || !this.state.session) {
      return this.getState();
    }

    const targetSlug = slug ?? (await this.localStore.getSettings()).personality;
    const sessionContext = this.buildSessionContextSummary();
    const instructions = await this.buildLayeredInstructions(targetSlug, sessionContext);

    if (this.state.session.provider === 'openai' && this.activeAdapter.isConnected()) {
      this.activeAdapter.sendSessionUpdate({
        voiceInputMode: this.state.voiceInputMode,
        instructions
      });
    } else if (this.state.session.provider === 'gemini') {
      this.assistantSpeaking = false;
      this.sendClearPlaybackBuffer();
      if (this.onGeminiPersonalityReconnect) {
        await this.onGeminiPersonalityReconnect({ instructions, sessionContext });
      } else if (this.activeAdapter.isConnected()) {
        const settings = await this.localStore.getSettings();
        const { apiKey, model } = this.resolveProviderCredentials('gemini', settings);
        if (apiKey) {
          this.activeAdapter.disconnect();
          await this.activeAdapter.connect({
            apiKey,
            model,
            voiceInputMode: this.state.voiceInputMode,
            instructions
          });
        }
      }
    }

    return this.getState();
  }

  private async buildLayeredInstructions(slug: string, sessionContext?: string): Promise<string> {
    let personality = await this.personalityManager.get(slug).catch(() => null);
    if (!personality) {
      personality =
        (await this.personalityManager.get('default').catch(() => null)) ?? BUILTIN_PRESETS[0];
    }
    return composeSystemPrompt({ personality, sessionContext });
  }

  private buildSessionContextSummary(): string {
    const messages = this.state.session?.messages ?? [];
    if (messages.length === 0) {
      return '';
    }
    return messages
      .slice(-8)
      .map((m) => `${m.role}: ${m.text}`)
      .join('\n');
  }

  commitPushToTalk(): void {
    if (!this.state.active || this.state.muted) {
      return;
    }
    this.setAvatarState('thinking');
    this.activeAdapter.commitAudioAndRespond();
  }

  setWorkingState(working: boolean): void {
    if (working) {
      if (this.activeToolCount === 0 && this.state.avatarState !== 'working') {
        this.preWorkingAvatarState = this.state.avatarState;
      }
      this.activeToolCount += 1;
      this.setAvatarState('working');
      return;
    }

    this.activeToolCount = Math.max(0, this.activeToolCount - 1);
    if (this.activeToolCount === 0 && this.state.avatarState === 'working') {
      if (!this.state.active) {
        this.setAvatarState('idle');
      } else if (this.assistantSpeaking) {
        this.setAvatarState('speaking');
      } else if (this.state.muted) {
        this.setAvatarState('idle');
      } else {
        this.setAvatarState(
          this.preWorkingAvatarState !== 'working' ? this.preWorkingAvatarState : 'listening'
        );
      }
    }
  }

  async selectMenuOption(params: {
    artifactId: string;
    optionId: string;
    value?: string;
  }): Promise<SessionRuntimeState> {
    if (!this.state.active || !this.state.session) {
      throw new Error('Nenhuma Session ativa para enviar seleção de menu.');
    }

    let resolvedText = params.value?.trim() || '';
    if (this.artifactStore) {
      const updated = await this.artifactStore.markMenuSelected(
        this.state.session.id,
        params.artifactId,
        params.optionId
      );
      if (updated && !resolvedText) {
        const matched = updated.options.find((opt) => opt.id === params.optionId);
        resolvedText = matched?.value ?? matched?.label ?? params.optionId;
      }
    }

    if (!resolvedText) {
      resolvedText = params.optionId;
    }

    return this.sendText(resolvedText);
  }

  private handlePortMessage(data: unknown): void {
    if (!data) {
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.pushAudioFrame(new Uint8Array(data));
      return;
    }
    if (ArrayBuffer.isView(data)) {
      this.pushAudioFrame(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      return;
    }
    if (typeof data === 'object' && data !== null && 'type' in data) {
      const msg = data as { type?: string; buffer?: ArrayBuffer };
      if (msg.type === 'audio' && msg.buffer instanceof ArrayBuffer) {
        this.pushAudioFrame(new Uint8Array(msg.buffer));
      } else if (msg.type === 'commit') {
        this.commitPushToTalk();
      }
    }
  }

  private handleAdapterEvent(event: RealtimeAdapterEvent): void {
    switch (event.type) {
      case 'ready':
        if (this.state.active && !this.assistantSpeaking) {
          this.setAvatarState(this.resolveReadyAvatarState());
        }
        break;
      case 'speech_started':
        if (this.assistantSpeaking) {
          this.assistantSpeaking = false;
          this.activeAdapter.cancelResponse();
          this.sendClearPlaybackBuffer();
        }
        if (this.state.active) {
          this.setAvatarState('listening');
        }
        break;
      case 'speech_stopped':
        if (this.state.active && !this.assistantSpeaking) {
          this.setAvatarState('thinking');
        }
        break;
      case 'user_transcript':
        this.tryResolveVoiceConfirmation(event.text);
        this.appendSessionMessage({
          id: `msg-${crypto.randomUUID()}`,
          role: 'user',
          modality: 'voice',
          text: event.text,
          createdAt: new Date().toISOString()
        });
        void this.persistWithDefaultRetention();
        break;
      case 'response_started':
        this.state = {
          ...this.state,
          streamingAssistantText: ''
        };
        if (this.state.active) {
          this.setAvatarState('thinking');
        }
        break;
      case 'audio_delta':
        this.assistantSpeaking = true;
        if (this.state.avatarState !== 'speaking') {
          this.setAvatarState('speaking');
        }
        if (this.audioPort) {
          const copy = new Uint8Array(event.pcm16.byteLength);
          copy.set(event.pcm16);
          this.audioPort.postMessage(copy.buffer);
        }
        break;
      case 'assistant_transcript_delta':
        this.state = {
          ...this.state,
          streamingAssistantText: this.state.streamingAssistantText + event.text
        };
        this.emitState();
        break;
      case 'assistant_transcript_done':
        this.appendSessionMessage({
          id: `msg-${crypto.randomUUID()}`,
          role: 'assistant',
          modality: 'voice',
          text: event.text,
          createdAt: new Date().toISOString()
        });
        this.state = {
          ...this.state,
          streamingAssistantText: ''
        };
        this.emitState();
        void this.persistWithDefaultRetention();
        break;
      case 'tool_call':
        void this.handleToolCall(event.callId, event.name, event.arguments);
        break;
      case 'response_done':
        this.assistantSpeaking = false;
        if (this.state.active) {
          this.setAvatarState(this.resolveReadyAvatarState());
        }
        break;
      case 'error':
        this.assistantSpeaking = false;
        this.state = {
          ...this.state,
          avatarState: 'error',
          errorMessage: event.message
        };
        this.emitState();
        break;
      case 'closed':
        this.assistantSpeaking = false;
        if (this.state.active) {
          this.state = {
            ...this.state,
            active: false,
            avatarState: 'idle'
          };
          this.emitState();
        }
        break;
    }
  }

  private async handleToolCall(callId: string, name: string, args: unknown): Promise<void> {
    if (!this.toolRouter) {
      this.activeAdapter.sendToolResult?.(callId, {
        ok: false,
        error: 'ToolRouter is not configured.'
      });
      return;
    }

    this.setWorkingState(true);
    try {
      const result = await this.toolRouter.executeTool({
        name,
        arguments: args,
        sessionId: this.state.session?.id
      });

      if (
        result.ok &&
        name === 'create_artifact' &&
        result.data &&
        typeof result.data === 'object' &&
        'id' in result.data &&
        typeof (result.data as { id?: unknown }).id === 'string'
      ) {
        this.recordArtifactId((result.data as { id: string }).id);
      }

      this.activeAdapter.sendToolResult?.(callId, result);
    } finally {
      this.setWorkingState(false);
    }
  }

  private tryResolveVoiceConfirmation(text: string): boolean {
    if (!this.computerUseBridge || !this.computerUseBridge.getPendingConfirmation()) {
      return false;
    }
    const normalized = text
      .trim()
      .toLowerCase()
      .replace(/[.,!?;:]+$/g, '')
      .trim();

    let decision: ConfirmationDecision | null = null;
    if (/^(?:confirmar|sim,?\s*confirmar|pode\s*confirmar|confirmo)$/.test(normalized)) {
      decision = 'confirm';
    } else if (/^(?:cancelar|n[aã]o,?\s*cancelar|pode\s*cancelar|cancelo)$/.test(normalized)) {
      decision = 'cancel';
    }

    if (!decision) {
      return false;
    }
    return this.computerUseBridge.respondActiveConfirmation(decision);
  }

  private recordArtifactId(artifactId: string): void {
    if (!this.state.session) {
      return;
    }
    if (this.state.session.artifactIds.includes(artifactId)) {
      return;
    }
    this.state = {
      ...this.state,
      session: {
        ...this.state.session,
        artifactIds: [...this.state.session.artifactIds, artifactId]
      }
    };
    this.emitState();
    void this.persistWithDefaultRetention();
  }

  private sendClearPlaybackBuffer(): void {
    if (this.audioPort) {
      this.audioPort.postMessage({ type: 'clearPlaybackBuffer' });
    }
  }

  private appendSessionMessage(message: SessionMessage): void {
    if (!this.state.session) {
      return;
    }
    this.state = {
      ...this.state,
      session: {
        ...this.state.session,
        messages: [...this.state.session.messages, message]
      }
    };
    this.emitState();
  }

  private async persistCurrentSession(retentionCount: number): Promise<void> {
    if (!this.state.session) {
      return;
    }
    const snapshot = structuredClone(this.state.session);
    await this.enqueuePersist(() =>
      this.sessionStore.saveSession(snapshot, retentionCount)
    );
  }

  private async persistWithDefaultRetention(): Promise<void> {
    if (!this.state.session || !this.state.active) {
      return;
    }
    const snapshot = structuredClone(this.state.session);
    await this.enqueuePersist(async () => {
      const settings = await this.localStore.getSettings().catch(() => null);
      await this.sessionStore
        .saveSession(snapshot, settings?.sessionRetentionCount ?? 50)
        .catch(() => undefined);
    });
  }

  private enqueuePersist(task: () => Promise<unknown>): Promise<void> {
    this.persistQueue = this.persistQueue.then(
      async () => {
        await task();
      },
      async () => {
        await task();
      }
    );
    return this.persistQueue;
  }

  private resolveReadyAvatarState(): AvatarState {
    if (this.state.muted) {
      return 'idle';
    }
    if (this.state.voiceInputMode === 'push_to_talk') {
      return this.pttStateMachine.isTransmitting() ? 'listening' : 'idle';
    }
    return 'listening';
  }

  private setAvatarState(avatarState: AvatarState): void {
    if (this.state.avatarState === avatarState) {
      return;
    }
    this.state = {
      ...this.state,
      avatarState
    };
    for (const listener of this.avatarListeners) {
      listener(avatarState);
    }
    this.emitState();
  }

  private emitState(): void {
    const snapshot = this.getState();
    for (const listener of this.stateListeners) {
      listener(snapshot);
    }
  }
}
