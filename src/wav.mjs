/**
 * src/wav.mjs — Zero-dependency RIFF/WAV Encoder, Decoder & Resampler (Browser + Node.js ESM)
 */

export function encodeWav(samples, sampleRate = 44100) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  writeStr(8, "WAVEfmt ");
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
    const s = Math.max(-1.0, Math.min(1.0, samples[i]));
    dv.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return new Uint8Array(buf);
}

export function decodeWav(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (off) => String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Invalid WAV header");
  let fmt = 1, ch = 1, sr = 44100, bits = 16, dataOff = -1, dataLen = 0;
  let pos = 12;
  while (pos + 8 <= u8.byteLength) {
    const id = tag(pos);
    const sz = dv.getUint32(pos + 4, true);
    if (id === "fmt ") {
      fmt = dv.getUint16(pos + 8, true);
      ch = dv.getUint16(pos + 10, true);
      sr = dv.getUint32(pos + 12, true);
      bits = dv.getUint16(pos + 22, true);
    } else if (id === "data") {
      dataOff = pos + 8;
      dataLen = Math.min(sz, u8.byteLength - dataOff);
      break;
    }
    pos += 8 + sz + (sz & 1);
  }
  if (dataOff < 0) throw new Error("WAV data chunk not found");
  const bytesPerSample = Math.max(1, bits >> 3);
  const frames = Math.floor(dataLen / (bytesPerSample * ch));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < ch; c++) {
      const off = dataOff + (i * ch + c) * bytesPerSample;
      if (fmt === 3 && bits === 32) acc += dv.getFloat32(off, true);
      else if (bits === 24) {
        const b0 = u8[off], b1 = u8[off + 1], b2 = u8[off + 2];
        const v = (b2 << 16) | (b1 << 8) | b0;
        acc += ((v & 0x800000) ? (v | ~0xffffff) : v) / 8388608.0;
      } else if (bits === 16) acc += dv.getInt16(off, true) / 32768.0;
      else if (bits === 8) acc += (u8[off] - 128) / 128.0;
    }
    mono[i] = acc / ch;
  }
  return { samples: mono, sampleRate: sr, channels: ch };
}

export function resampleTo(samples, srFrom, srTo) {
  if (!samples || !samples.length) return new Float32Array(0);
  if (srFrom === srTo) return samples instanceof Float32Array ? samples : Float32Array.from(samples);
  const ratio = srFrom / srTo;
  const outLen = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLen);
  if (ratio > 1.05) {
    const half = Math.max(1, Math.ceil(ratio * 0.5));
    for (let i = 0; i < outLen; i++) {
      const center = i * ratio;
      const a = Math.max(0, Math.floor(center - half));
      const b = Math.min(samples.length - 1, Math.ceil(center + half));
      let s = 0, wSum = 0;
      for (let k = a; k <= b; k++) {
        const w = Math.max(0, 1 - Math.abs(k - center) / (half + 0.5));
        s += samples[k] * w;
        wSum += w;
      }
      out[i] = wSum > 0 ? s / wSum : samples[Math.min(samples.length - 1, Math.round(center))];
    }
    return out;
  }
  for (let i = 0; i < outLen; i++) {
    const p = i * ratio;
    const i0 = Math.min(samples.length - 1, p | 0);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const f = p - i0;
    out[i] = samples[i0] * (1 - f) + samples[i1] * f;
  }
  return out;
}

export function concatSamplesWithPause(samplesA, samplesB, sampleRate, pauseSec = 0.3) {
  const gap = Math.max(0, Math.round(sampleRate * pauseSec));
  const out = new Float32Array(samplesA.length + gap + samplesB.length);
  out.set(samplesA, 0);
  out.set(samplesB, samplesA.length + gap);
  return out;
}
