/**
 * src/wav.mjs — Zero-dependency RIFF/WAV Encoder & Decoder (Browser + Node.js ESM)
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
  const bytesPerSample = bits >> 3;
  const frames = Math.floor(dataLen / (bytesPerSample * ch));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < ch; c++) {
      const off = dataOff + (i * ch + c) * bytesPerSample;
      if (fmt === 3 && bits === 32) acc += dv.getFloat32(off, true);
      else if (bits === 16) acc += dv.getInt16(off, true) / 32768.0;
      else if (bits === 8) acc += (u8[off] - 128) / 128.0;
    }
    mono[i] = acc / ch;
  }
  return { samples: mono, sampleRate: sr, channels: ch };
}
