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

export interface RealtimeConnectOptions {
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

export interface RealtimeAdapter {
  onEvent(listener: (event: RealtimeAdapterEvent) => void): () => void;
  connect(options: RealtimeConnectOptions): Promise<void>;
  disconnect(): void;
  isConnected(): boolean;
  sendSessionUpdate(params: {
    voiceInputMode: VoiceInputMode;
    instructions?: string;
    voice?: string;
    tools?: Array<Record<string, unknown>>;
  }): void;
  appendAudio(pcm16: Buffer | Uint8Array): void;
  startUserTurn?(): void;
  commitAudioAndRespond(): void;
  sendText(text: string): void;
  cancelResponse(): void;
  sendToolResult?(callId: string, output: unknown): void;
}

export const DEFAULT_REALTIME_INSTRUCTIONS =
  'Você é o Astrogildo, um assistente pessoal local para Windows. Seja claro, útil e objetivo, respondendo no idioma do usuário (padrão PT-BR).';

export function defaultWebSocketFactory(
  url: string,
  headers: Record<string, string>
): WebSocketLike {
  return new WebSocket(url, { headers });
}
