/**
 * Converts a Float32Array [-1, 1] audio buffer to signed 16-bit PCM (little-endian).
 */
export function float32ToPcm16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }
  return out;
}

/**
 * Converts a signed 16-bit PCM Int16Array to normalized Float32Array [-1, 1].
 */
export function pcm16ToFloat32(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    out[i] = pcm[i] < 0 ? pcm[i] / 32768 : pcm[i] / 32767;
  }
  return out;
}

/**
 * Computes root-mean-square level in [0, 1] from Float32 samples.
 */
export function computeRmsFromFloat32(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sumSq += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length));
}

/**
 * Computes root-mean-square level in [0, 1] from Int16 PCM16 samples.
 */
export function computeRmsFromPcm16(pcm: Int16Array): number {
  if (pcm.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const normalized = pcm[i] < 0 ? pcm[i] / 32768 : pcm[i] / 32767;
    sumSq += normalized * normalized;
  }
  return Math.min(1, Math.sqrt(sumSq / pcm.length));
}

/**
 * Cancelable FIFO queue for 24kHz mono PCM16 playback.
 * Supports instant `clear()` on barge-in.
 */
export class PcmPlaybackQueue {
  private chunks: Int16Array[] = [];
  private headOffset = 0;
  private totalSamples = 0;

  get bufferedSamples(): number {
    return this.totalSamples;
  }

  enqueue(chunk: Int16Array): void {
    if (chunk.length === 0) {
      return;
    }
    this.chunks.push(chunk);
    this.totalSamples += chunk.length;
  }

  clear(): void {
    this.chunks = [];
    this.headOffset = 0;
    this.totalSamples = 0;
  }

  /**
   * Fills `target` with up to `target.length` Float32 samples from the queue,
   * zero-padding any remainder. Returns the number of queued samples consumed.
   */
  pull(target: Float32Array): number {
    target.fill(0);
    let written = 0;

    while (written < target.length && this.chunks.length > 0) {
      const head = this.chunks[0];
      const available = head.length - this.headOffset;
      const needed = target.length - written;
      const count = Math.min(available, needed);

      for (let i = 0; i < count; i += 1) {
        const sample = head[this.headOffset + i];
        target[written + i] = sample < 0 ? sample / 32768 : sample / 32767;
      }

      written += count;
      this.headOffset += count;
      this.totalSamples -= count;

      if (this.headOffset >= head.length) {
        this.chunks.shift();
        this.headOffset = 0;
      }
    }

    return written;
  }
}
