/**
 * src/wav.mjs — Zero-dependency PCM / IEEE-Float WAV decoder, encoder & windowed-sinc resampler.
 * Works identically in Node.js (Buffer / Uint8Array) and browsers (ArrayBuffer / Uint8Array).
 */

export function decodeWav(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : (input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.byteLength < 44) throw new Error("WAV too short (< 44 bytes)");
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error("Invalid WAV header (expected RIFF/WAVE)");
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 48000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataLength = 0;

  let pos = 12;
  while (pos + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const size = dv.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === "fmt " && body + 16 <= bytes.byteLength) {
      audioFormat = dv.getUint16(body, true);
      numChannels = Math.max(1, dv.getUint16(body + 2, true));
      sampleRate = dv.getUint32(body + 4, true);
      bitsPerSample = dv.getUint16(body + 14, true);
      if (audioFormat === 0xfffe && size >= 40 && body + 26 <= bytes.byteLength) {
        audioFormat = dv.getUint16(body + 24, true);
      }
    } else if (id === "data") {
      dataOffset = body;
      dataLength = Math.min(size, bytes.byteLength - body);
      break;
    }
    pos = body + size + (size & 1);
  }

  if (dataOffset < 0) throw new Error("WAV missing data chunk");
  const bytesPerSample = Math.max(1, bitsPerSample >> 3);
  const frameSize = bytesPerSample * numChannels;
  const numFrames = Math.floor(dataLength / frameSize);
  const mono = new Float32Array(numFrames);

  for (let i = 0; i < numFrames; i++) {
    let sum = 0;
    const frameBase = dataOffset + i * frameSize;
    for (let ch = 0; ch < numChannels; ch++) {
      const off = frameBase + ch * bytesPerSample;
      let v = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        v = dv.getFloat32(off, true);
      } else if (audioFormat === 3 && bitsPerSample === 64) {
        v = dv.getFloat64(off, true);
      } else if (bitsPerSample === 8) {
        v = (bytes[off] - 128) / 128.0;
      } else if (bitsPerSample === 16) {
        v = dv.getInt16(off, true) / 32768.0;
      } else if (bitsPerSample === 24) {
        const b0 = bytes[off], b1 = bytes[off + 1], b2 = bytes[off + 2];
        const raw = (b2 << 16) | (b1 << 8) | b0;
        const signed = (raw & 0x800000) ? (raw | ~0xffffff) : raw;
        v = signed / 8388608.0;
      } else if (bitsPerSample === 32) {
        v = dv.getInt32(off, true) / 2147483648.0;
      }
      sum += Number.isFinite(v) ? v : 0;
    }
    mono[i] = sum / numChannels;
  }

  return { samples: mono, sampleRate, numChannels, durationSec: numFrames / sampleRate };
}

export function encodeWav(samples, sampleRate = 48000) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, "data");
  dv.setUint32(40, n * 2, true);

  for (let i = 0; i < n; i++) {
    const c = Math.max(-1, Math.min(1, samples[i] || 0));
    dv.setInt16(44 + i * 2, c < 0 ? Math.round(c * 32768) : Math.round(c * 32767), true);
  }
  return new Uint8Array(buf);
}

export function resampleTo(samples, srIn, srOut = 48000) {
  if (!samples || samples.length === 0) return new Float32Array(0);
  if (srIn === srOut) return Float32Array.from(samples);
  const ratio = srIn / srOut;
  const nOut = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(nOut);
  const cutoff = Math.min(0.47, 0.47 / ratio);
  const taps = ratio > 1.0 ? Math.min(24, Math.ceil(12 * ratio)) : 12;

  for (let i = 0; i < nOut; i++) {
    const center = i * ratio;
    const cInt = Math.floor(center);
    let acc = 0, wSum = 0;
    for (let k = -taps; k <= taps; k++) {
      const idx = cInt + k;
      if (idx < 0 || idx >= samples.length) continue;
      const d = idx - center;
      const x = 2 * Math.PI * cutoff * d;
      const sinc = Math.abs(x) < 1e-9 ? 1.0 : Math.sin(x) / x;
      const win = 0.5 * (1.0 + Math.cos((Math.PI * d) / (taps + 1)));
      const w = sinc * win;
      acc += samples[idx] * w;
      wSum += w;
    }
    out[i] = wSum > 1e-12 ? acc / wSum : 0;
  }
  return out;
}
