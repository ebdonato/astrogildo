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
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent';

function normalizeGeminiModel(model: string): string {
  const trimmed = model.trim();
  return trimmed.startsWith('models/') ? trimmed : `models/${trimmed}`;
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

    const headers: Record<string, string> = {
      'x-goog-api-key': options.apiKey
    };

    const socket = this.webSocketFactory(GEMINI_LIVE_WS_URL, headers);
    this.socket = socket;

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
    this.sendJson({
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: params.voiceInputMode === 'push_to_talk'
        }
      }
    });
  }

  appendAudio(pcm16: Buffer | Uint8Array): void {
    const downsampled = downsample24kTo16kPcm16(pcm16);
    if (downsampled.byteLength === 0) {
      return;
    }

    this.sendJson({
      realtimeInput: {
        mediaChunks: [
          {
            mimeType: 'audio/pcm;rate=16000',
            data: downsampled.toString('base64')
          }
        ]
      }
    });
  }

  commitAudioAndRespond(): void {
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

        if (typeof typedPart.text === 'string' && typedPart.text.length > 0) {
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
}
