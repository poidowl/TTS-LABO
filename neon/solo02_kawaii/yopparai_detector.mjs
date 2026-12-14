/**
 * neon/solo02_kawaii/yopparai_detector.mjs
 *
 * Tape-Speedup / Chipmunk ("帰って来たヨッパライ") Acoustic Detector.
 * Catches uniform linear pitch+formant speedup (chipmunk trap) while passing
 * grounded human speech and F1-anchored non-linear smiling voices.
 *
 * Zero external dependencies, pure JavaScript ES Module.
 */

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

/**
 * @param {Float32Array|Float64Array} samples
 * @param {number} [sr=48000]
 * @returns {{ f0MedHz: number, f1CentroidHz: number, subCoreDb: number, yopparaiScore: number, trapFlag: boolean }}
 */
export function detectYopparai(samples, sr = 48000) {
  const win = 1024;
  const hop = Math.max(1, Math.round(0.010 * sr));
  let f1Sum = 0, f1Cnt = 0;
  let subPow = 0, upF1Pow = 0;
  const f0s = [];

  const hann = new Float64Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));

  const re = new Float64Array(win);
  const im = new Float64Array(win);
  const lagMin = Math.max(2, Math.floor(sr / 520));
  const lagMax = Math.min(win - 2, Math.floor(sr / 120));

  for (let off = 0; off + win <= samples.length; off += hop) {
    let r0 = 0;
    for (let i = 0; i < win; i++) {
      const v = samples[off + i];
      r0 += v * v;
    }
    if (Math.sqrt(r0 / win) < 0.025) continue;

    let bestR = 0, bestLag = 0;
    for (let lag = lagMin; lag <= lagMax; lag++) {
      let r = 0;
      for (let i = 0; i < win - lag; i++) r += samples[off + i] * samples[off + i + lag];
      if (r > bestR) { bestR = r; bestLag = lag; }
    }
    if (bestLag > 0 && bestR / Math.max(1e-9, r0) > 0.45) {
      f0s.push(sr / bestLag);
    } else {
      continue;
    }

    for (let i = 0; i < win; i++) { re[i] = samples[off + i] * hann[i]; im[i] = 0; }
    for (let i = 1, j = 0; i < win; i++) {
      let bit = win >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; }
    }
    for (let m = 2; m <= win; m <<= 1) {
      const half = m >> 1;
      const ang = (-2 * Math.PI) / m;
      const wmr = Math.cos(ang), wmi = Math.sin(ang);
      for (let k = 0; k < win; k += m) {
        let wr = 1, wi = 0;
        for (let j = 0; j < half; j++) {
          const u = k + j, v = u + half;
          const tr = wr * re[v] - wi * im[v];
          const ti = wr * im[v] + wi * re[v];
          re[v] = re[u] - tr; im[v] = im[u] - ti;
          re[u] += tr; im[u] += ti;
          const nwr = wr * wmr - wi * wmi;
          wi = wr * wmi + wi * wmr;
          wr = nwr;
        }
      }
    }

    let num = 0, den = 0;
    for (let k = 1; k <= win / 2; k++) {
      const f = (k * sr) / win;
      const p = re[k] * re[k] + im[k] * im[k];
      if (f >= 250 && f <= 1150) { num += f * p; den += p; }
      if (f >= 220 && f <= 520) subPow += p;
      if (f >= 650 && f <= 1350) upF1Pow += p;
    }
    if (den > 1e-12) { f1Sum += num / den; f1Cnt++; }
  }

  f0s.sort((a, b) => a - b);
  const f0Med = f0s.length ? f0s[f0s.length >> 1] : 0;
  const f1CentroidHz = f1Cnt ? f1Sum / f1Cnt : 0;
  const subCoreDb = 10 * Math.log10((subPow + 1e-12) / (upF1Pow + 1e-12));

  const sF0 = clamp((f0Med - 315) / 65, 0, 1);
  const sF1 = clamp((f1CentroidHz - 615) / 95, 0, 1);
  const sCore = clamp((-subCoreDb - 0.5) / 5.5, 0, 1);
  const yopparaiScore = Math.round((0.40 * sF0 + 0.35 * sF1 + 0.25 * sCore) * 100);

  return {
    f0MedHz: Number(f0Med.toFixed(1)),
    f1CentroidHz: Number(f1CentroidHz.toFixed(1)),
    subCoreDb: Number(subCoreDb.toFixed(2)),
    yopparaiScore,
    trapFlag: yopparaiScore >= 50,
  };
}
