class AstrogildoCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufferSize = 960; // 40ms at 24kHz
    this._accum = new Float32Array(this._bufferSize);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    for (let i = 0; i < channel.length; i += 1) {
      this._accum[this._offset] = channel[i];
      this._offset += 1;

      if (this._offset >= this._bufferSize) {
        const pcm16 = new Int16Array(this._bufferSize);
        let sumSq = 0;
        for (let j = 0; j < this._bufferSize; j += 1) {
          const s = Math.max(-1, Math.min(1, this._accum[j]));
          sumSq += s * s;
          pcm16[j] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
        }
        const rms = Math.min(1, Math.sqrt(sumSq / this._bufferSize));
        this.port.postMessage({ type: 'audio', buffer: pcm16.buffer, rms }, [pcm16.buffer]);
        this._offset = 0;
      }
    }

    return true;
  }
}

registerProcessor('astrogildo-capture-processor', AstrogildoCaptureProcessor);
