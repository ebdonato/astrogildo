import WebSocket from 'ws';

export type VoiceInputMode = 'push_to_talk' | 'toggle';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: 'open', listener: () => void): this;
  on(event: 'message', listener: (data: WebSocket.RawData) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'close', listener: (code: number, reason: Buffer) => void): this;
}

export type WebSocketFactory = (url: string, headers: Record<string, string>) => WebSocketLike;

export interface OpenAIRealtimeConnectOptions {
  apiKey: string;
  model: string;
  voiceInputMode: VoiceInputMode;
  instructions?: string;
  voice?: string;
  tools?: Array<Record<string, unknown>>;
}

export type RealtimeAdapterEvent =
  | { type: 'ready' }
  | { type: 'speech_started' }
  | { type: 'speech_stopped' }
  | { type: 'user_transcript'; text: string }
  | { type: 'response_started' }
  | { type: 'audio_delta'; pcm16: Uint8Array }
  | { type: 'assistant_transcript_delta'; text: string }
  | { type: 'assistant_transcript_done'; text: string }
  | { type: 'tool_call'; callId: string; name: string; arguments: unknown }
  | { type: 'response_done' }
  | { type: 'error'; message: string }
  | { type: 'closed'; code: number; reason: string };

export interface OpenAIRealtimeAdapterOptions {
  webSocketFactory?: WebSocketFactory;
}

const DEFAULT_INSTRUCTIONS =
  'Você é o Astrogildo, um assistente pessoal local para Windows. Seja claro, útil e objetivo, respondendo no idioma do usuário (padrão PT-BR).';

function defaultWebSocketFactory(url: string, headers: Record<string, string>): WebSocketLike {
  return new WebSocket(url, { headers });
}

/**
 * Translates OpenAI Realtime API WebSocket protocol events to/from typed internal events.
 * Runs exclusively in the Electron Main process so API keys never reach the Renderer.
 */
export class OpenAIRealtimeAdapter {
  private readonly webSocketFactory: WebSocketFactory;
  private socket: WebSocketLike | null = null;
  private listeners = new Set<(event: RealtimeAdapterEvent) => void>();

  constructor(options: OpenAIRealtimeAdapterOptions = {}) {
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

  async connect(options: OpenAIRealtimeConnectOptions): Promise<void> {
    if (this.socket) {
      this.disconnect();
    }

    const encodedModel = encodeURIComponent(options.model);
    const url = `wss://api.openai.com/v1/realtime?model=${encodedModel}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.apiKey}`,
      'OpenAI-Beta': 'realtime=v1'
    };

    const socket = this.webSocketFactory(url, headers);
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      socket.on('open', () => {
        if (!settled) {
          settled = true;
          this.sendSessionUpdate({
            voiceInputMode: options.voiceInputMode,
            instructions: options.instructions ?? DEFAULT_INSTRUCTIONS,
            voice: options.voice ?? 'alloy',
            tools: options.tools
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
    tools?: Array<Record<string, unknown>>;
  }): void {
    const turnDetection =
      params.voiceInputMode === 'toggle' ? { type: 'server_vad' } : null;

    this.sendJson({
      type: 'session.update',
      session: {
        modalities: ['audio', 'text'],
        ...(params.instructions ? { instructions: params.instructions } : {}),
        ...(params.voice ? { voice: params.voice } : {}),
        ...(params.tools && params.tools.length > 0
          ? { tools: params.tools, tool_choice: 'auto' }
          : {}),
        input_audio_format: 'pcm16',
        output_audio_format: 'pcm16',
        input_audio_transcription: { model: 'whisper-1' },
        turn_detection: turnDetection
      }
    });
  }

  appendAudio(pcm16: Buffer | Uint8Array): void {
    const buf = Buffer.isBuffer(pcm16)
      ? pcm16
      : Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    if (buf.byteLength === 0) {
      return;
    }
    this.sendJson({
      type: 'input_audio_buffer.append',
      audio: buf.toString('base64')
    });
  }

  commitAudioAndRespond(): void {
    this.sendJson({ type: 'input_audio_buffer.commit' });
    this.sendJson({ type: 'response.create' });
  }

  sendText(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    this.sendJson({
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: trimmed }]
      }
    });
    this.sendJson({ type: 'response.create' });
  }

  cancelResponse(): void {
    this.sendJson({ type: 'response.cancel' });
  }

  sendToolResult(callId: string, output: unknown): void {
    this.sendJson({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(output)
      }
    });
    this.sendJson({ type: 'response.create' });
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

    const type = typeof msg.type === 'string' ? msg.type : '';
    switch (type) {
      case 'session.created':
      case 'session.updated':
        this.emit({ type: 'ready' });
        break;
      case 'input_audio_buffer.speech_started':
        this.emit({ type: 'speech_started' });
        break;
      case 'input_audio_buffer.speech_stopped':
        this.emit({ type: 'speech_stopped' });
        break;
      case 'conversation.item.input_audio_transcription.completed':
        if (typeof msg.transcript === 'string' && msg.transcript.trim()) {
          this.emit({ type: 'user_transcript', text: msg.transcript.trim() });
        }
        break;
      case 'response.created':
        this.emit({ type: 'response_started' });
        break;
      case 'response.audio.delta':
        if (typeof msg.delta === 'string' && msg.delta.length > 0) {
          const pcm16 = new Uint8Array(Buffer.from(msg.delta, 'base64'));
          this.emit({ type: 'audio_delta', pcm16 });
        }
        break;
      case 'response.audio_transcript.delta':
        if (typeof msg.delta === 'string') {
          this.emit({ type: 'assistant_transcript_delta', text: msg.delta });
        }
        break;
      case 'response.audio_transcript.done':
        if (typeof msg.transcript === 'string') {
          this.emit({ type: 'assistant_transcript_done', text: msg.transcript });
        }
        break;
      case 'response.function_call_arguments.done': {
        const callId = typeof msg.call_id === 'string' ? msg.call_id : '';
        const name = typeof msg.name === 'string' ? msg.name : '';
        if (callId && name) {
          let parsedArgs: unknown = {};
          if (typeof msg.arguments === 'string' && msg.arguments.trim().length > 0) {
            try {
              parsedArgs = JSON.parse(msg.arguments);
            } catch {
              parsedArgs = {};
            }
          }
          this.emit({ type: 'tool_call', callId, name, arguments: parsedArgs });
        }
        break;
      }
      case 'response.done':
        this.emit({ type: 'response_done' });
        break;
      case 'error': {
        const errObj = msg.error as { message?: unknown } | undefined;
        const message =
          typeof errObj?.message === 'string' ? errObj.message : 'OpenAI Realtime error';
        this.emit({ type: 'error', message });
        break;
      }
      default:
        break;
    }
  }
}
