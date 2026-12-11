export function decodeRiffWav(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const riff = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  const wave = String.fromCharCode(u8[8], u8[9], u8[10], u8[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') throw new Error('Not a valid RIFF WAVE file');

  let off = 12, audioFmt = 1, numCh = 1, sr = 24000, bits = 16, dataOff = -1, dataLen = 0;
  while (off + 8 <= u8.byteLength) {
    const id = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
    const sz = dv.getUint32(off + 4, true);
    if (id === 'fmt ') {
      audioFmt = dv.getUint16(off + 8, true);
      numCh = dv.getUint16(off + 10, true);
      sr = dv.getUint32(off + 12, true);
      bits = dv.getUint16(off + 22, true);
    } else if (id === 'data') {
      dataOff = off + 8;
      dataLen = Math.min(sz, u8.byteLength - dataOff);
      break;
    }
    off += 8 + sz + (sz & 1);
  }
  if (dataOff < 0) throw new Error('Missing data chunk');

  const bytesPerSample = bits >> 3;
  const stride = bytesPerSample * numCh;
  const n = Math.floor(dataLen / stride);
  const pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < numCh; c++) {
      const p = dataOff + i * stride + c * bytesPerSample;
      if (audioFmt === 3 && bits === 32) sum += dv.getFloat32(p, true);
      else if (bits === 16) sum += dv.getInt16(p, true) / 32768.0;
      else if (bits === 24) {
        const v = (u8[p + 2] << 16) | (u8[p + 1] << 8) | u8[p];
        sum += ((v & 0x800000) ? (v | ~0xffffff) : v) / 8388608.0;
      } else if (bits === 8) sum += (u8[p] - 128) / 128.0;
    }
    pcm[i] = sum / numCh;
  }
  return { pcm, sr };
}

export function encodeRiffWav16(pcm, sr) {
  const n = pcm.length;
  const u8 = new Uint8Array(44 + n * 2);
  const dv = new DataView(u8.buffer);
  const put = (pos, s) => { for (let i = 0; i < s.length; i++) u8[pos + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); put(8, 'WAVE');
  put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  put(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32768.0)));
    dv.setInt16(44 + i * 2, v, true);
  }
  return u8;
}
