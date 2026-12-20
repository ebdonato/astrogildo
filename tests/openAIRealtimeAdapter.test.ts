import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  OpenAIRealtimeAdapter,
  type RealtimeAdapterEvent,
  type WebSocketLike
} from '../electron/realtime/OpenAIRealtimeAdapter';

class MockWebSocket extends EventEmitter implements WebSocketLike {
  public readonly sent: string[] = [];
  public readyState = 0; // CONNECTING
  public closedWith: { code?: number; reason?: string } | null = null;

  constructor(
    public readonly url: string,
    public readonly headers: Record<string, string>
  ) {
    super();
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
    this.emit('close', code ?? 1000, Buffer.from(reason ?? ''));
  }

  simulateOpen(): void {
    this.readyState = 1; // OPEN
    this.emit('open');
  }

  simulateServerMessage(payload: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(payload), 'utf8'));
  }
}

describe('OpenAIRealtimeAdapter', () => {
  it('connects with Authorization & OpenAI-Beta headers and sends session.update', async () => {
    let createdSocket: MockWebSocket | null = null;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        createdSocket = new MockWebSocket(url, headers);
        queueMicrotask(() => createdSocket?.simulateOpen());
        return createdSocket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'sk-test-secret',
      model: 'gpt-4o-realtime-preview',
      voiceInputMode: 'toggle',
      instructions: 'Be helpful.'
    });

    expect(createdSocket).not.toBeNull();
    expect(createdSocket!.url).toBe('wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview');
    expect(createdSocket!.headers).toEqual({
      Authorization: 'Bearer sk-test-secret',
      'OpenAI-Beta': 'realtime=v1'
    });

    expect(createdSocket!.sent).toHaveLength(1);
    const firstMsg = JSON.parse(createdSocket!.sent[0]);
    expect(firstMsg.type).toBe('session.update');
    expect(firstMsg.session.input_audio_format).toBe('pcm16');
    expect(firstMsg.session.output_audio_format).toBe('pcm16');
    expect(firstMsg.session.turn_detection).toEqual({ type: 'server_vad' });
    expect(firstMsg.session.instructions).toBe('Be helpful.');

    createdSocket!.simulateServerMessage({ type: 'session.created', session: { id: 'rt-1' } });
    expect(events).toContainEqual({ type: 'ready' });
  });

  it('disables server VAD in push_to_talk mode and commits + creates response explicitly', async () => {
    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    await adapter.connect({
      apiKey: 'sk-test',
      model: 'gpt-4o-realtime-preview',
      voiceInputMode: 'push_to_talk'
    });

    const sessionUpdate = JSON.parse(socket.sent[0]);
    expect(sessionUpdate.session.turn_detection).toBeNull();

    const pcm = Buffer.from([0x01, 0x02, 0x03, 0x04]);
    adapter.appendAudio(pcm);
    adapter.commitAudioAndRespond();

    const appendMsg = JSON.parse(socket.sent[1]);
    expect(appendMsg).toEqual({
      type: 'input_audio_buffer.append',
      audio: pcm.toString('base64')
    });

    const commitMsg = JSON.parse(socket.sent[2]);
    expect(commitMsg).toEqual({ type: 'input_audio_buffer.commit' });

    const responseCreateMsg = JSON.parse(socket.sent[3]);
    expect(responseCreateMsg).toEqual({ type: 'response.create' });
  });

  it('sends text messages and translates audio, transcript, and barge-in speech_started events', async () => {
    let socket!: MockWebSocket;
    const adapter = new OpenAIRealtimeAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'sk-test',
      model: 'gpt-4o-realtime-preview',
      voiceInputMode: 'toggle'
    });

    adapter.sendText('Olá Astrogildo');
    const itemCreate = JSON.parse(socket.sent[1]);
    expect(itemCreate.type).toBe('conversation.item.create');
    expect(itemCreate.item.content[0]).toEqual({ type: 'input_text', text: 'Olá Astrogildo' });
    expect(JSON.parse(socket.sent[2])).toEqual({ type: 'response.create' });

    // Simulate server events
    socket.simulateServerMessage({ type: 'input_audio_buffer.speech_started' });
    socket.simulateServerMessage({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: 'Oi tudo bem'
    });
    socket.simulateServerMessage({ type: 'response.created' });

    const outPcm = Buffer.from([0x10, 0x00, 0x20, 0x00]);
    socket.simulateServerMessage({
      type: 'response.audio.delta',
      delta: outPcm.toString('base64')
    });
    socket.simulateServerMessage({
      type: 'response.audio_transcript.delta',
      delta: 'Tudo ótimo!'
    });
    socket.simulateServerMessage({
      type: 'response.audio_transcript.done',
      transcript: 'Tudo ótimo!'
    });
    socket.simulateServerMessage({ type: 'response.done' });

    expect(events[0]).toEqual({ type: 'speech_started' });
    expect(events[1]).toEqual({ type: 'user_transcript', text: 'Oi tudo bem' });
    expect(events[2]).toEqual({ type: 'response_started' });
    expect(events[3].type).toBe('audio_delta');
    if (events[3].type === 'audio_delta') {
      expect(Buffer.from(events[3].pcm16)).toEqual(outPcm);
    }
    expect(events[4]).toEqual({ type: 'assistant_transcript_delta', text: 'Tudo ótimo!' });
    expect(events[5]).toEqual({ type: 'assistant_transcript_done', text: 'Tudo ótimo!' });
    expect(events[6]).toEqual({ type: 'response_done' });

    adapter.cancelResponse();
    expect(JSON.parse(socket.sent[3])).toEqual({ type: 'response.cancel' });
  });
});
