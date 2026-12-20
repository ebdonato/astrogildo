/**
 * Converts a Buffer or Uint8Array of little-endian 16-bit PCM samples
 * from 24kHz mono to 16kHz mono using linear interpolation.
 */
export function downsample24kTo16kPcm16(pcm16: Buffer | Uint8Array): Buffer {
  const inputBuffer = Buffer.isBuffer(pcm16)
    ? pcm16
    : Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);

  const inputSamples = Math.floor(inputBuffer.byteLength / 2);
  if (inputSamples === 0) {
    return Buffer.alloc(0);
  }

  const outputSamples = Math.floor((inputSamples * 16000) / 24000);
  if (outputSamples === 0) {
    return Buffer.alloc(0);
  }

  const out = Buffer.allocUnsafe(outputSamples * 2);
  const ratio = 24000 / 16000; // 1.5

  for (let i = 0; i < outputSamples; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, inputSamples - 1);
    const frac = srcPos - idx0;

    const s0 = inputBuffer.readInt16LE(idx0 * 2);
    const s1 = inputBuffer.readInt16LE(idx1 * 2);
    const interpolated = Math.round(s0 + (s1 - s0) * frac);
    const clamped = Math.max(-32768, Math.min(32767, interpolated));

    out.writeInt16LE(clamped, i * 2);
  }

  return out;
}
