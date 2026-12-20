export interface AudioEngineCallbacks {
  onInputRms?: (rms: number) => void;
  onOutputRms?: (rms: number) => void;
  onError?: (error: Error) => void;
}

/**
 * Manages Renderer-side 24kHz mono AudioWorklet capture & cancelable playback,
 * bridging PCM16 frames directly to the Main process via MessageChannelMain.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private captureNode: AudioWorkletNode | null = null;
  private playbackNode: AudioWorkletNode | null = null;
  private mainPort: MessagePort | null = null;
  private muted = false;

  async start(
    connectMainPort: (port: MessagePort) => void,
    callbacks: AudioEngineCallbacks = {}
  ): Promise<void> {
    if (this.context) {
      return;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 24000
      }
    });

    const context = new AudioContext({ sampleRate: 24000 });
    await context.audioWorklet.addModule('./worklets/capture-processor.js');
    await context.audioWorklet.addModule('./worklets/playback-processor.js');

    const source = context.createMediaStreamSource(stream);
    const captureNode = new AudioWorkletNode(context, 'astrogildo-capture-processor');
    const playbackNode = new AudioWorkletNode(context, 'astrogildo-playback-processor');

    const silentGain = context.createGain();
    silentGain.gain.value = 0;

    source.connect(captureNode);
    captureNode.connect(silentGain);
    silentGain.connect(context.destination);

    playbackNode.connect(context.destination);

    const channel = new MessageChannel();
    const rendererPort = channel.port1;
    const mainPort = channel.port2;

    rendererPort.onmessage = (event) => {
      const data = event.data;
      if (data instanceof ArrayBuffer) {
        playbackNode.port.postMessage({ type: 'audio', buffer: data }, [data]);
      } else if (data && typeof data === 'object' && data.type === 'clearPlaybackBuffer') {
        playbackNode.port.postMessage({ type: 'clearPlaybackBuffer' });
        callbacks.onOutputRms?.(0);
      }
    };
    rendererPort.start();
    connectMainPort(mainPort);

    captureNode.port.onmessage = (event) => {
      const data = event.data as { type?: string; buffer?: ArrayBuffer; rms?: number };
      if (data?.type === 'audio' && data.buffer instanceof ArrayBuffer) {
        if (typeof data.rms === 'number') {
          callbacks.onInputRms?.(this.muted ? 0 : data.rms);
        }
        if (!this.muted) {
          rendererPort.postMessage(data.buffer, [data.buffer]);
        }
      }
    };

    playbackNode.port.onmessage = (event) => {
      const data = event.data as { type?: string; rms?: number };
      if (data?.type === 'rms' && typeof data.rms === 'number') {
        callbacks.onOutputRms?.(data.rms);
      }
    };

    if (context.state === 'suspended') {
      await context.resume();
    }

    this.mediaStream = stream;
    this.context = context;
    this.captureNode = captureNode;
    this.playbackNode = playbackNode;
    this.mainPort = rendererPort;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  clearPlaybackBuffer(): void {
    this.playbackNode?.port.postMessage({ type: 'clearPlaybackBuffer' });
  }

  async stop(): Promise<void> {
    this.clearPlaybackBuffer();

    if (this.mainPort) {
      this.mainPort.close();
      this.mainPort = null;
    }

    if (this.captureNode) {
      this.captureNode.disconnect();
      this.captureNode = null;
    }

    if (this.playbackNode) {
      this.playbackNode.disconnect();
      this.playbackNode = null;
    }

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }

    if (this.context) {
      await this.context.close();
      this.context = null;
    }
  }
}
