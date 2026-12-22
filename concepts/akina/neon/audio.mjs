import { decodeWav } from "../../../src/wav.mjs";

// The shared decoder can silently skip unsupported byte layouts. Check the
// container and frame alignment before decoding research material.
export function readMono(b) {
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" ||
      b.toString("ascii", 8, 12) !== "WAVE" || b.readUInt32LE(4) + 8 !== b.length)
    throw Error("Expected complete RIFF WAVE");
  let align = 0;
  for (let i = 12; i + 8 <= b.length;) {
    const tag = b.toString("ascii", i, i + 4), size = b.readUInt32LE(i + 4);
    if (i + 8 + size > b.length) throw Error("Truncated WAV");
    if (tag === "fmt ") {
      if (size < 16 || align) throw Error("Invalid WAV format");
      const fmt = b.readUInt16LE(i + 8), channels = b.readUInt16LE(i + 10);
      const bits = b.readUInt16LE(i + 22);
      align = b.readUInt16LE(i + 20);
      if (channels !== 1 || b.readUInt32LE(i + 12) !== 48000 || bits !== 8 * align ||
          !(fmt === 1 && [16, 24].includes(bits) || fmt === 3 && bits === 32))
        throw Error("Expected 48 kHz mono PCM16, PCM24 or Float32");
    } else if (tag === "data") {
      if (!align || !size || size % align || size / align > 600 * 48000)
        throw Error("Expected 0 < duration <= 600 s");
      const { samples } = decodeWav(b);
      if (!samples.every(Number.isFinite)) throw Error("Non-finite audio");
      return samples;
    }
    i += 8 + size + (size & 1);
  }
  throw Error("No WAV payload");
}

// Unity gain. Saturation is counted in the report. 32768 preserves PCM16
// input codes exactly, including -1. No per-stem peak normalization.
export function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(b.length - 44, 40);
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = Math.round(samples[i] * 32768);
    if (!Number.isFinite(x)) throw Error("Non-finite audio");
    if (x < -32768 || x > 32767) clipped++;
    b.writeInt16LE(Math.min(32767, Math.max(-32768, x)), 44 + 2 * i);
  }
  return { bytes: b, clipped };
}
