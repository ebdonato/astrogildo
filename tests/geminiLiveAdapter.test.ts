import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { downsample24kTo16kPcm16 } from '../electron/realtime/pcmResample';
import { GeminiLiveAdapter } from '../electron/realtime/GeminiLiveAdapter';
import type { RealtimeAdapterEvent, WebSocketLike } from '../electron/realtime/RealtimeAdapter';

class MockWebSocket extends EventEmitter implements WebSocketLike {
  public readonly sent: string[] = [];
  public readyState = 0;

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

describe('downsample24kTo16kPcm16', () => {
  it('downsamples 24kHz PCM16 to 16kHz PCM16 using linear interpolation', () => {
    const input = new Int16Array([0, 150, 300, 1000, 1000, -1000]);
    const inputBuf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);

    const outputBuf = downsample24kTo16kPcm16(inputBuf);
    const output = new Int16Array(
      outputBuf.buffer,
      outputBuf.byteOffset,
      outputBuf.byteLength / 2
    );

    expect(Array.from(output)).toEqual([0, 225, 1000, 0]);
  });

  it('returns empty buffer for empty or single-byte input', () => {
    expect(downsample24kTo16kPcm16(Buffer.alloc(0)).byteLength).toBe(0);
    expect(downsample24kTo16kPcm16(Buffer.from([0x01])).byteLength).toBe(0);
  });
});

describe('GeminiLiveAdapter', () => {
  it('connects with x-goog-api-key header, sends setup payload, and emits ready on setupComplete', async () => {
    let createdSocket: MockWebSocket | null = null;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        createdSocket = new MockWebSocket(url, headers);
        queueMicrotask(() => createdSocket?.simulateOpen());
        return createdSocket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'gemini-2.0-flash-live-001',
      voiceInputMode: 'toggle',
      instructions: 'Contexto inicial de teste.'
    });

    expect(createdSocket).not.toBeNull();
    expect(createdSocket!.url).toBe(
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
    );
    expect(createdSocket!.headers).toEqual({
      'x-goog-api-key': 'AIza-test-key'
    });

    expect(createdSocket!.sent).toHaveLength(1);
    const setupMsg = JSON.parse(createdSocket!.sent[0]);
    expect(setupMsg.setup.model).toBe('models/gemini-2.0-flash-live-001');
    expect(setupMsg.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setupMsg.setup.systemInstruction.parts[0].text).toBe('Contexto inicial de teste.');
    expect(setupMsg.setup.realtimeInputConfig.automaticActivityDetection.disabled).toBe(false);

    createdSocket!.simulateServerMessage({ setupComplete: {} });
    expect(events).toContainEqual({ type: 'ready' });
  });

  it('downsamples 24kHz PCM16 to 16kHz in realtimeInput.mediaChunks and sends audioStreamEnd on PTT commit', async () => {
    let socket!: MockWebSocket;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'models/gemini-2.0-flash-live-001',
      voiceInputMode: 'push_to_talk'
    });

    const setupMsg = JSON.parse(socket.sent[0]);
    expect(setupMsg.setup.model).toBe('models/gemini-2.0-flash-live-001');
    expect(setupMsg.setup.inputAudioTranscription).toEqual({});
    expect(setupMsg.setup.outputAudioTranscription).toEqual({});
    expect(setupMsg.setup.realtimeInputConfig.automaticActivityDetection.disabled).toBe(true);

    const input24k = new Int16Array([0, 150, 300, 1000, 1000, -1000]);
    adapter.startUserTurn();
    adapter.appendAudio(Buffer.from(input24k.buffer));
    adapter.commitAudioAndRespond();

    const startMsg = JSON.parse(socket.sent[1]);
    expect(startMsg).toEqual({ realtimeInput: { activityStart: {} } });

    const mediaMsg = JSON.parse(socket.sent[2]);
    expect(mediaMsg.realtimeInput.audio.mimeType).toBe('audio/pcm;rate=16000');

    const decodedBuf = Buffer.from(mediaMsg.realtimeInput.audio.data, 'base64');
    const decoded16k = new Int16Array(
      decodedBuf.buffer,
      decodedBuf.byteOffset,
      decodedBuf.byteLength / 2
    );
    expect(Array.from(decoded16k)).toEqual([0, 225, 1000, 0]);

    const commitMsg = JSON.parse(socket.sent[3]);
    expect(commitMsg).toEqual({ realtimeInput: { activityEnd: {} } });
    expect(commitMsg.realtimeInput.audioStreamEnd).toBeUndefined();
  });

  it('sends clientContent text and translates 24kHz audio, transcripts, and barge-in interrupted events', async () => {
    let socket!: MockWebSocket;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'gemini-2.0-flash-live-001',
      voiceInputMode: 'toggle'
    });

    adapter.sendText('Olá Gemini');
    const textMsg = JSON.parse(socket.sent[1]);
    expect(textMsg).toEqual({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: 'Olá Gemini' }] }],
        turnComplete: true
      }
    });

    const outPcm24k = Buffer.from([0x10, 0x00, 0x20, 0x00, 0x30, 0x00]);
    socket.simulateServerMessage({
      serverContent: {
        inputTranscription: { text: 'Olá Gemini' }
      }
    });
    socket.simulateServerMessage({
      serverContent: {
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/pcm;rate=24000',
                data: outPcm24k.toString('base64')
              }
            }
          ]
        }
      }
    });
    socket.simulateServerMessage({
      serverContent: {
        outputTranscription: { text: 'Oi! Como posso ajudar?' }
      }
    });
    socket.simulateServerMessage({
      serverContent: {
        turnComplete: true
      }
    });
    socket.simulateServerMessage({
      serverContent: {
        interrupted: true
      }
    });

    expect(events[0]).toEqual({ type: 'user_transcript', text: 'Olá Gemini' });
    expect(events[1]).toEqual({ type: 'response_started' });
    expect(events[2].type).toBe('audio_delta');
    if (events[2].type === 'audio_delta') {
      expect(Buffer.from(events[2].pcm16)).toEqual(outPcm24k);
    }
    expect(events[3]).toEqual({
      type: 'assistant_transcript_delta',
      text: 'Oi! Como posso ajudar?'
    });
    expect(events[4]).toEqual({
      type: 'assistant_transcript_done',
      text: 'Oi! Como posso ajudar?'
    });
    expect(events[5]).toEqual({ type: 'response_done' });
    expect(events[6]).toEqual({ type: 'speech_started' });
  });

  it('passes functionDeclarations in setup, emits tool_call events, and sends toolResponse.functionResponses', async () => {
    let socket!: MockWebSocket;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'gemini-2.0-flash-live-001',
      voiceInputMode: 'toggle',
      tools: [
        {
          type: 'function',
          name: 'save_note',
          description: 'Salva uma Note Markdown.',
          parameters: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              content: { type: 'string' }
            },
            required: ['title', 'content']
          }
        }
      ]
    });

    const setupMsg = JSON.parse(socket.sent[0]);
    expect(setupMsg.setup.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'save_note',
            description: 'Salva uma Note Markdown.',
            parameters: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                content: { type: 'string' }
              },
              required: ['title', 'content']
            }
          }
        ]
      }
    ]);

    socket.simulateServerMessage({
      toolCall: {
        functionCalls: [
          {
            id: 'gem-call-1',
            name: 'save_note',
            args: { title: 'Ideia', content: 'Texto' }
          }
        ]
      }
    });

    expect(events).toContainEqual({
      type: 'tool_call',
      callId: 'gem-call-1',
      name: 'save_note',
      arguments: { title: 'Ideia', content: 'Texto' }
    });

    adapter.sendToolResult('gem-call-1', { ok: true, data: { id: 'note-1' } });
    const toolRespMsg = JSON.parse(socket.sent[1]);
    expect(toolRespMsg).toEqual({
      toolResponse: {
        functionResponses: [
          {
            id: 'gem-call-1',
            name: 'save_note',
            response: { output: { ok: true, data: { id: 'note-1' } } }
          }
        ]
      }
    });
  });

  it('sanitizes array-valued types and unsupported JSON schema keywords in tool declarations', async () => {
    let socket!: MockWebSocket;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'gemini-2.5-flash-native-audio-latest',
      voiceInputMode: 'push_to_talk',
      tools: [
        {
          type: 'function',
          name: 'edit_thumbnail',
          description: 'Edita thumbnail por número.',
          parameters: {
            $schema: 'http://json-schema.org/draft-07/schema#',
            type: 'object',
            additionalProperties: false,
            properties: {
              number: { type: ['number', 'string'] },
              prompt: { type: 'string' },
              nested: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: { type: 'string' }
                }
              }
            },
            required: ['number', 'prompt']
          }
        }
      ]
    });

    const setupMsg = JSON.parse(socket.sent[0]);
    const decl = setupMsg.setup.tools[0].functionDeclarations[0];
    expect(decl.parameters.$schema).toBeUndefined();
    expect(decl.parameters.additionalProperties).toBeUndefined();
    expect(decl.parameters.properties.number.type).toBe('string');
    expect(decl.parameters.properties.nested.items.additionalProperties).toBeUndefined();
  });

  it('ignores internal thought parts while forwarding spoken outputTranscription', async () => {
    let socket!: MockWebSocket;
    const adapter = new GeminiLiveAdapter({
      webSocketFactory: (url, headers) => {
        socket = new MockWebSocket(url, headers);
        queueMicrotask(() => socket.simulateOpen());
        return socket;
      }
    });

    const events: RealtimeAdapterEvent[] = [];
    adapter.onEvent((e) => events.push(e));

    await adapter.connect({
      apiKey: 'AIza-test-key',
      model: 'gemini-2.5-flash-native-audio-latest',
      voiceInputMode: 'push_to_talk'
    });

    socket.simulateServerMessage({
      serverContent: {
        modelTurn: {
          parts: [{ thought: true, text: '**Thinking internally**' }]
        },
        outputTranscription: { text: 'Olá! ' }
      }
    });
    socket.simulateServerMessage({
      serverContent: {
        outputTranscription: { text: 'Como posso ajudar?' },
        turnComplete: true
      }
    });

    expect(events).not.toContainEqual({
      type: 'assistant_transcript_delta',
      text: '**Thinking internally**'
    });
    expect(events).toContainEqual({
      type: 'assistant_transcript_delta',
      text: 'Olá! '
    });
    expect(events).toContainEqual({
      type: 'assistant_transcript_done',
      text: 'Olá! Como posso ajudar?'
    });
    expect(events).toContainEqual({ type: 'response_done' });
  });
});
