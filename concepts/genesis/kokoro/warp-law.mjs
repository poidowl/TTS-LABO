const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const lerp = (a, b, t) => a + t * (b - a);
const BIN_HZ = 93.75; // 24000 Hz / 256 = 93.75 Hz per FS01 spectral bin

// Piecewise-linear frequency-axis warp of a speaker's own 7x141 A.targets law.
// Maps output frequency anchors dstHz back to input frequency anchors srcHz,
// leaving bins above the highest anchor (>= 3400 Hz) and aperiodicity untouched
// so the speaker's upper-tract timbre and voice identity stay intact.
export function warpLaw(srcLaw, srcHz, dstHz, dbShift = 0) {
  const mapBin = new Float64Array(129);
  for (let k = 0; k < 129; k++) {
    const f = k * BIN_HZ;
    if (f <= dstHz[0] || f >= dstHz[dstHz.length - 1]) {
      mapBin[k] = k;
    } else {
      let idx = 0;
      while (idx < dstHz.length - 2 && dstHz[idx + 1] < f) idx++;
      const t = (f - dstHz[idx]) / Math.max(1, dstHz[idx + 1] - dstHz[idx]);
      const sf = lerp(srcHz[idx], srcHz[idx + 1], t);
      mapBin[k] = clamp(sf / BIN_HZ, 0, 128);
    }
  }
  return srcLaw.map((row) => {
    const out = row.slice();
    for (let k = 0; k < 129; k++) {
      const b = mapBin[k];
      const b0 = Math.floor(b);
      const b1 = Math.min(128, b0 + 1);
      out[k] = lerp(row[b0], row[b1], b - b0);
    }
    out[140] += dbShift;
    return out;
  });
}
