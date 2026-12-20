class AstrogildoPlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._chunks = [];
    this._headOffset = 0;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (!data) {
        return;
      }
      if (data.type === 'clearPlaybackBuffer') {
        this._chunks = [];
        this._headOffset = 0;
        return;
      }
      if (data.type === 'audio' && data.buffer instanceof ArrayBuffer) {
        this._chunks.push(new Int16Array(data.buffer));
      } else if (data instanceof ArrayBuffer) {
        this._chunks.push(new Int16Array(data));
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || !output[0]) {
      return true;
    }

    const channel = output[0];
    channel.fill(0);

    let written = 0;
    let sumSq = 0;

    while (written < channel.length && this._chunks.length > 0) {
      const head = this._chunks[0];
      const available = head.length - this._headOffset;
      const needed = channel.length - written;
      const count = Math.min(available, needed);

      for (let i = 0; i < count; i += 1) {
        const s = head[this._headOffset + i];
        const f = s < 0 ? s / 32768 : s / 32767;
        channel[written + i] = f;
        sumSq += f * f;
      }

      written += count;
      this._headOffset += count;

      if (this._headOffset >= head.length) {
        this._chunks.shift();
        this._headOffset = 0;
      }
    }

    if (written > 0) {
      const rms = Math.min(1, Math.sqrt(sumSq / channel.length));
      this.port.postMessage({ type: 'rms', rms });
    }

    return true;
  }
}

registerProcessor('astrogildo-playback-processor', AstrogildoPlaybackProcessor);
