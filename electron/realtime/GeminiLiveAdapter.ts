import type WebSocket from 'ws';
import { downsample24kTo16kPcm16 } from './pcmResample';
import {
  DEFAULT_REALTIME_INSTRUCTIONS,
  defaultWebSocketFactory,
  type RealtimeAdapter,
  type RealtimeAdapterEvent,
  type RealtimeConnectOptions,
  type VoiceInputMode,
  type WebSocketFactory,
  type WebSocketLike
} from './RealtimeAdapter';

export interface GeminiLiveAdapterOptions {
  webSocketFactory?: WebSocketFactory;
}

const GEMINI_LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

function normalizeGeminiModel(model: string): string {
  const trimmed = model.trim();
  return trimmed.startsWith('models/') ? trimmed : `models/${trimmed}`;
}

function sanitizeGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeGeminiSchema(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === 'additionalProperties' || key === '$schema') {
      continue;
    }
    if (key === 'type' && Array.isArray(value)) {
      sanitized.type = value.includes('string')
        ? 'string'
        : (value.find((item): item is string => typeof item === 'string') ?? 'string');
      continue;
    }
    sanitized[key] = sanitizeGeminiSchema(value);
  }
  return sanitized;
}

function toGeminiFunctionDeclarations(
  tools?: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  if (!Array.isArray(tools) || tools.length === 0) {
    return [];
  }
  const declarations: Array<Record<string, unknown>> = [];
  for (const tool of tools) {
    const name = typeof tool.name === 'string' ? tool.name : '';
    if (!name) {
      continue;
    }
    const decl: Record<string, unknown> = { name };
    if (typeof tool.description === 'string') {
      decl.description = tool.description;
    }
    if (tool.parameters && typeof tool.parameters === 'object') {
      decl.parameters = sanitizeGeminiSchema(tool.parameters);
    }
    declarations.push(decl);
  }
  return declarations;
}

/**
 * Translates Gemini Multimodal Live API WebSocket protocol events to/from typed internal events.
 * Downsamples 24kHz PCM16 input to 16kHz PCM16 before sending `realtimeInput.mediaChunks`,
 * and forwards 24kHz PCM16 response audio directly to the Renderer.
 */
export class GeminiLiveAdapter implements RealtimeAdapter {
  private readonly webSocketFactory: WebSocketFactory;
  private socket: WebSocketLike | null = null;
  private listeners = new Set<(event: RealtimeAdapterEvent) => void>();
  private responseActive = false;
  private accumulatedAssistantText = '';
  private pendingToolCallNames = new Map<string, string>();
  private voiceInputMode: VoiceInputMode = 'push_to_talk';
  private activityActive = false;

  constructor(options: GeminiLiveAdapterOptions = {}) {
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
  }

  onEvent(listener: (event: RealtimeAdapterEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: RealtimeAdapterEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async connect(options: RealtimeConnectOptions): Promise<void> {
    if (this.socket) {
      this.disconnect();
    }

    this.responseActive = false;
    this.accumulatedAssistantText = '';
    this.pendingToolCallNames.clear();
    this.voiceInputMode = options.voiceInputMode;
    this.activityActive = false;

    const headers: Record<string, string> = {
      'x-goog-api-key': options.apiKey
    };

    const socket = this.webSocketFactory(GEMINI_LIVE_WS_URL, headers);
    this.socket = socket;

    const functionDeclarations = toGeminiFunctionDeclarations(options.tools);

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      socket.on('open', () => {
        if (!settled) {
          settled = true;
          this.sendJson({
            setup: {
              model: normalizeGeminiModel(options.model),
              generationConfig: {
                responseModalities: ['AUDIO'],
                ...(options.voice
                  ? {
                      speechConfig: {
                        voiceConfig: {
                          prebuiltVoiceConfig: {
                            voiceName: options.voice
                          }
                        }
                      }
                    }
                  : {})
              },
              systemInstruction: {
                parts: [{ text: options.instructions ?? DEFAULT_REALTIME_INSTRUCTIONS }]
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              ...(functionDeclarations.length > 0
                ? {
                    tools: [{ functionDeclarations }]
                  }
                : {}),
              realtimeInputConfig: {
                automaticActivityDetection: {
                  disabled: options.voiceInputMode === 'push_to_talk'
                }
              }
            }
          });
          resolve();
        }
      });

      socket.on('error', (err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (!settled) {
          settled = true;
          reject(new Error(message));
          return;
        }
        this.emit({ type: 'error', message });
      });

      socket.on('close', (code, reasonBuf) => {
        const reason = reasonBuf ? reasonBuf.toString('utf8') : '';
        if (!settled) {
          settled = true;
          reject(new Error(`WebSocket closed before opening (${code}): ${reason}`));
          return;
        }
        if (this.socket === socket) {
          this.socket = null;
        }
        this.emit({ type: 'closed', code, reason });
      });

      socket.on('message', (raw) => {
        this.handleServerMessage(raw);
      });
    });
  }

  disconnect(): void {
    this.activityActive = false;
    if (this.socket) {
      const current = this.socket;
      this.socket = null;
      current.close(1000, 'Session stopped');
    }
  }

  isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === 1;
  }

  sendSessionUpdate(params: {
    voiceInputMode: VoiceInputMode;
    instructions?: string;
    voice?: string;
  }): void {
    this.voiceInputMode = params.voiceInputMode;
    this.activityActive = false;
    this.sendJson({
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: params.voiceInputMode === 'push_to_talk'
        }
      }
    });
  }

  startUserTurn(): void {
    if (this.voiceInputMode !== 'push_to_talk' || this.activityActive) {
      return;
    }
    this.activityActive = true;
    this.sendJson({
      realtimeInput: {
        activityStart: {}
      }
    });
  }

  appendAudio(pcm16: Buffer | Uint8Array): void {
    const downsampled = downsample24kTo16kPcm16(pcm16);
    if (downsampled.byteLength === 0) {
      return;
    }

    if (this.voiceInputMode === 'push_to_talk' && !this.activityActive) {
      this.startUserTurn();
    }

    this.sendJson({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: downsampled.toString('base64')
        }
      }
    });
  }

  commitAudioAndRespond(): void {
    if (this.voiceInputMode === 'push_to_talk') {
      if (!this.activityActive) {
        this.sendJson({
          realtimeInput: {
            activityStart: {}
          }
        });
      }
      this.activityActive = false;
      this.sendJson({
        realtimeInput: {
          activityEnd: {}
        }
      });
      return;
    }

    this.sendJson({
      realtimeInput: {
        audioStreamEnd: true
      }
    });
  }

  sendText(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    this.sendJson({
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [{ text: trimmed }]
          }
        ],
        turnComplete: true
      }
    });
  }

  cancelResponse(): void {
    // Gemini Live cancels active generation automatically on client barge-in / new input.
  }

  sendToolResult(callId: string, output: unknown): void {
    const name = this.pendingToolCallNames.get(callId);
    this.pendingToolCallNames.delete(callId);
    this.sendJson({
      toolResponse: {
        functionResponses: [
          {
            id: callId,
            ...(name ? { name } : {}),
            response: { output }
          }
        ]
      }
    });
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (!this.socket || this.socket.readyState !== 1) {
      return;
    }
    this.socket.send(JSON.stringify(payload));
  }

  private handleServerMessage(raw: WebSocket.RawData): void {
    const text = typeof raw === 'string' ? raw : raw.toString('utf8');
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }

    if ('setupComplete' in msg) {
      this.emit({ type: 'ready' });
      return;
    }

    if ('error' in msg && msg.error && typeof msg.error === 'object') {
      const errObj = msg.error as { message?: unknown };
      const message =
        typeof errObj.message === 'string' ? errObj.message : 'Gemini Live error';
      this.emit({ type: 'error', message });
      return;
    }

    const serverContent = msg.serverContent as Record<string, unknown> | undefined;
    const toolCall = (msg.toolCall ?? serverContent?.toolCall) as
      | { functionCalls?: unknown[] }
      | undefined;
    if (toolCall && Array.isArray(toolCall.functionCalls)) {
      this.emitToolCalls(toolCall.functionCalls);
    }

    if (!serverContent || typeof serverContent !== 'object') {
      return;
    }

    const inputTranscription = serverContent.inputTranscription as { text?: unknown } | undefined;
    if (typeof inputTranscription?.text === 'string' && inputTranscription.text.trim()) {
      this.emit({ type: 'user_transcript', text: inputTranscription.text.trim() });
    }

    const modelTurn = serverContent.modelTurn as { parts?: unknown[] } | undefined;
    if (Array.isArray(modelTurn?.parts)) {
      for (const part of modelTurn.parts) {
        if (!part || typeof part !== 'object') {
          continue;
        }
        const typedPart = part as {
          text?: unknown;
          thought?: unknown;
          inlineData?: { mimeType?: unknown; data?: unknown };
        };

        if (
          typedPart.inlineData &&
          typeof typedPart.inlineData.mimeType === 'string' &&
          typedPart.inlineData.mimeType.startsWith('audio/pcm') &&
          typeof typedPart.inlineData.data === 'string' &&
          typedPart.inlineData.data.length > 0
        ) {
          if (!this.responseActive) {
            this.responseActive = true;
            this.emit({ type: 'response_started' });
          }
          const pcm16 = new Uint8Array(Buffer.from(typedPart.inlineData.data, 'base64'));
          this.emit({ type: 'audio_delta', pcm16 });
        }

        if (
          typeof typedPart.text === 'string' &&
          typedPart.text.length > 0 &&
          typedPart.thought !== true
        ) {
          if (!this.responseActive) {
            this.responseActive = true;
            this.emit({ type: 'response_started' });
          }
          this.accumulatedAssistantText += typedPart.text;
          this.emit({ type: 'assistant_transcript_delta', text: typedPart.text });
        }
      }
    }

    const outputTranscription = serverContent.outputTranscription as { text?: unknown } | undefined;
    if (typeof outputTranscription?.text === 'string' && outputTranscription.text.length > 0) {
      if (!this.responseActive) {
        this.responseActive = true;
        this.emit({ type: 'response_started' });
      }
      this.accumulatedAssistantText += outputTranscription.text;
      this.emit({ type: 'assistant_transcript_delta', text: outputTranscription.text });
    }

    if (serverContent.turnComplete === true) {
      if (this.accumulatedAssistantText.trim()) {
        this.emit({
          type: 'assistant_transcript_done',
          text: this.accumulatedAssistantText
        });
      }
      this.accumulatedAssistantText = '';
      this.responseActive = false;
      this.emit({ type: 'response_done' });
    }

    if (serverContent.interrupted === true) {
      this.accumulatedAssistantText = '';
      this.responseActive = false;
      this.emit({ type: 'speech_started' });
    }
  }

  private emitToolCalls(functionCalls: unknown[]): void {
    for (const rawCall of functionCalls) {
      if (!rawCall || typeof rawCall !== 'object') {
        continue;
      }
      const call = rawCall as { id?: unknown; name?: unknown; args?: unknown };
      const name = typeof call.name === 'string' ? call.name : '';
      const callId = typeof call.id === 'string' ? call.id : name;
      if (!callId || !name) {
        continue;
      }
      let parsedArgs: unknown = {};
      if (typeof call.args === 'string' && call.args.trim().length > 0) {
        try {
          parsedArgs = JSON.parse(call.args);
        } catch {
          parsedArgs = {};
        }
      } else if (call.args !== undefined) {
        parsedArgs = call.args;
      }
      this.pendingToolCallNames.set(callId, name);
      this.emit({
        type: 'tool_call',
        callId,
        name,
        arguments: parsedArgs
      });
    }
  }
}
