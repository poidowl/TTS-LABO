// PCM16 for listening and reproducible, lossless stage exports.
export function wav(samples, channels = 1, sr = 48000) {
  if (![1, 2].includes(channels) || samples.length % channels) throw Error("PCM shape");
  const raw = new Uint8Array(44 + samples.length * 2),
    v = new DataView(raw.buffer);
  const label = (i, s) => {
    for (let j = 0; j < s.length; j++) raw[i + j] = s.charCodeAt(j);
  };
  const u = (k, x) => v.setUint32(k, x, true),
    h = (k, x) => v.setUint16(k, x, true);
  label(0, "RIFF");
  u(4, raw.length - 8);
  label(8, "WAVEfmt ");
  u(16, 16);
  h(20, 1);
  h(22, channels);
  u(24, sr);
  u(28, sr * channels * 2);
  h(32, channels * 2);
  h(34, 16);
  label(36, "data");
  u(40, raw.length - 44);
  for (let j = 0; j < samples.length; j++) {
    const s = samples[j];
    if (!Number.isFinite(s) || Math.abs(s) > 1) throw Error("Invalid PCM at sample " + j);
    const x = s * 32767,
      n = Math.floor(x);
    v.setInt16(44 + 2 * j, x - n === 0.5 ? n + (n & 1) : Math.round(x), true);
  }
  return raw;
}
