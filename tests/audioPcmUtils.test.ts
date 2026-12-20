import { describe, expect, it } from 'vitest';
import {
  PcmPlaybackQueue,
  computeRmsFromFloat32,
  computeRmsFromPcm16,
  float32ToPcm16,
  pcm16ToFloat32
} from '../src/audio/pcmUtils';

describe('pcmUtils', () => {
  it('converts Float32 to PCM16 Int16Array with clamping and back', () => {
    const input = new Float32Array([-1.5, -1.0, 0, 0.5, 1.0, 1.5]);
    const pcm = float32ToPcm16(input);

    expect(pcm).toBeInstanceOf(Int16Array);
    expect(pcm[0]).toBe(-32768);
    expect(pcm[1]).toBe(-32768);
    expect(pcm[2]).toBe(0);
    expect(pcm[3]).toBeCloseTo(16383, -1);
    expect(pcm[4]).toBe(32767);
    expect(pcm[5]).toBe(32767);

    const restored = pcm16ToFloat32(pcm);
    expect(restored[2]).toBe(0);
    expect(restored[4]).toBeCloseTo(1.0, 3);
  });

  it('computes RMS in [0, 1] for Float32 and PCM16 buffers', () => {
    expect(computeRmsFromFloat32(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(computeRmsFromFloat32(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 5);

    const pcm = new Int16Array([16384, -16384, 16384, -16384]);
    expect(computeRmsFromPcm16(pcm)).toBeCloseTo(0.5, 2);
  });

  it('streams queued PCM16 chunks and clears immediately on barge-in (clear)', () => {
    const queue = new PcmPlaybackQueue();
    queue.enqueue(new Int16Array([1000, 2000, 3000]));
    queue.enqueue(new Int16Array([4000, 5000]));

    expect(queue.bufferedSamples).toBe(5);

    const out = new Float32Array(4);
    const pulled = queue.pull(out);
    expect(pulled).toBe(4);
    expect(queue.bufferedSamples).toBe(1);
    expect(out[0]).toBeCloseTo(1000 / 32768, 4);
    expect(out[3]).toBeCloseTo(4000 / 32768, 4);

    // Barge-in clear
    queue.clear();
    expect(queue.bufferedSamples).toBe(0);

    const afterClear = new Float32Array(4);
    const pulledAfter = queue.pull(afterClear);
    expect(pulledAfter).toBe(0);
    expect(Array.from(afterClear)).toEqual([0, 0, 0, 0]);
  });
});
