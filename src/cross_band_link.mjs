/**
 * src/cross_band_link.mjs — Zero-FFT Pure-JS Cross-Band Envelope Coherence Meter ("Link 01")
 *
 * Bridges three generations of speech & auditory research in 100% Pure JavaScript:
 *   1. Linkwitz (1976) 4th-order complementary crossover (LR4 -24 dB/oct at 3000 Hz)
 *      for clean low-band (< 3 kHz) and high-band (> 3 kHz) time-domain separation.
 *   2. McDermott & Simoncelli (2011) Cross-Band Envelope Correlation (auditory comodulation).
 *   3. Astra's Link 01 / Relink 01 (`concepts/astra/trajectory/LINK.md`, 2026):
 *      conventional multi-band MAE and MIMI spike counts fail to detect +/- 60 ms
 *      opposing timing warps across 3 kHz (AUC ~ 0.49), whereas the cosine similarity
 *      of 10 ms dB-envelope first differences (dLow[t] vs dHigh[t]) catches cross-band
 *      decoupling cleanly without any reference recording.
 */

export function splitCrossBandLr4(samples, sr, splitHz = 3000.0) {
  const fc = Math.max(200.0, Math.min(splitHz, 0.44 * sr));
  const w0 = (2.0 * Math.PI * fc) / sr;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2.0 * Math.SQRT1_2);
  const invA0 = 1.0 / (1.0 + alpha);

  const lpB0 = (1.0 - cosW) * 0.5 * invA0;
  const lpB1 = (1.0 - cosW) * invA0;
  const hpB0 = (1.0 + cosW) * 0.5 * invA0;
  const hpB1 = -(1.0 + cosW) * invA0;
  const a1 = -2.0 * cosW * invA0;
  const a2 = (1.0 - alpha) * invA0;

  const n = samples.length;
  const lo = new Float32Array(n);
  const hi = new Float32Array(n);

  let lx1 = 0, lx2 = 0, ly1 = 0, ly2 = 0;
  let l2x1 = 0, l2x2 = 0, l2y1 = 0, l2y2 = 0;
  let hx1 = 0, hx2 = 0, hy1 = 0, hy2 = 0;
  let h2x1 = 0, h2x2 = 0, h2y1 = 0, h2y2 = 0;

  for (let i = 0; i < n; i++) {
    const x = samples[i];

    const uL = lpB0 * x + lpB1 * lx1 + lpB0 * lx2 - a1 * ly1 - a2 * ly2;
    lx2 = lx1; lx1 = x; ly2 = ly1; ly1 = uL;
    const yL = lpB0 * uL + lpB1 * l2x1 + lpB0 * l2x2 - a1 * l2y1 - a2 * l2y2;
    l2x2 = l2x1; l2x1 = uL; l2y2 = l2y1; l2y1 = yL;
    lo[i] = yL;

    const uH = hpB0 * x + hpB1 * hx1 + hpB0 * hx2 - a1 * hy1 - a2 * hy2;
    hx2 = hx1; hx1 = x; hy2 = hy1; hy1 = uH;
    const yH = hpB0 * uH + hpB1 * h2x1 + hpB0 * h2x2 - a1 * h2y1 - a2 * h2y2;
    h2x2 = h2x1; h2x1 = uH; h2y2 = h2y1; h2y1 = yH;
    hi[i] = yH;
  }

  return { lo, hi };
}

// Flight's normalized periodicity floor on the LR4 low band. A 35 ms
// window also covers low voices whose period exceeds one 10 ms hop.
// Neither the sign nor size of the envelope changes enters this mask.
function hasVoicing(lo, sr, center) {
  const half = Math.round(sr * 0.0175);
  const start = Math.max(0, center - half);
  const end = Math.min(lo.length, center + half);
  const stride = Math.max(1, Math.floor(sr / 12000));
  let mean = 0;
  for (let i = start; i < end; i++) mean += lo[i];
  mean /= end - start;
  for (let lag = Math.ceil(sr / 500); lag <= sr / 75; lag += stride) {
    let dot = 0, power = 0;
    for (let i = start; i + lag < end; i += stride) {
      const a = lo[i] - mean, b = lo[i + lag] - mean;
      dot += a * b;
      power += a * a + b * b;
    }
    if (power > 0 && 2 * dot >= 0.57 * power) return true;
  }
  return false;
}

export function measureCrossBandLink1D(samples, sr, opts = {}) {
  const splitHz = opts.splitHz ?? 3000.0;
  const frameMs = opts.frameMs ?? 10.0;
  const minCosine = opts.minCosine ?? 0.342; // Historical L1 reference, not calibrated for real speech
  const frameLen = Math.max(16, Math.round((sr * frameMs) / 1000.0));
  const nFrames = Math.floor(samples.length / frameLen);

  if (nFrames < 8) {
    return {
      splitHz,
      frameMs,
      activeFrames: 0,
      diffCosine: 0,
      balanceMadDb: 0,
      status: "INSUFFICIENT_VOICING",
    };
  }

  const { lo, hi } = splitCrossBandLr4(samples, sr, splitHz);
  const loDb = new Float64Array(nFrames);
  const hiDb = new Float64Array(nFrames);
  const totDb = new Float64Array(nFrames);
  const EPS = 1e-12;
  let peakDb = -120.0;

  for (let f = 0; f < nFrames; f++) {
    const base = f * frameLen;
    let sumTot = 0.0, sumLo = 0.0, sumHi = 0.0;
    for (let i = 0; i < frameLen; i++) {
      const x = samples[base + i];
      const l = lo[base + i];
      const h = hi[base + i];
      sumTot += x * x;
      sumLo += l * l;
      sumHi += h * h;
    }
    const dTot = 10.0 * Math.log10(sumTot / frameLen + EPS);
    totDb[f] = dTot;
    loDb[f] = 10.0 * Math.log10(sumLo / frameLen + EPS);
    hiDb[f] = 10.0 * Math.log10(sumHi / frameLen + EPS);
    if (dTot > peakDb) peakDb = dTot;
  }

  const gateDb = Math.max(-65.0, peakDb - 35.0);
  let dot = 0.0, normLo = 0.0, normHi = 0.0, balSum = 0.0;
  let pairs = 0;
  let previousVoiced = false;

  for (let f = 0; f < nFrames; f++) {
    // Exclude high-band-dominant frication even beside a periodic vowel.
    const voiced = totDb[f] >= gateDb && loDb[f] >= hiDb[f] &&
      hasVoicing(lo, sr, f * frameLen + (frameLen >> 1));
    if (previousVoiced && voiced) {
      const dL = loDb[f] - loDb[f - 1];
      const dH = hiDb[f] - hiDb[f - 1];
      dot += dL * dH;
      normLo += dL * dL;
      normHi += dH * dH;
      balSum += Math.abs(dL - dH);
      pairs++;
    }
    previousVoiced = voiced;
  }

  if (pairs < 5 || normLo < 1e-9 || normHi < 1e-9) {
    return {
      splitHz,
      frameMs,
      activeFrames: pairs,
      diffCosine: 0,
      balanceMadDb: 0,
      status: "INSUFFICIENT_VOICING",
    };
  }

  const cos = dot / Math.sqrt(normLo * normHi);
  const bal = balSum / pairs;

  return {
    splitHz,
    frameMs,
    activeFrames: pairs,
    diffCosine: Number(cos.toFixed(3)),
    balanceMadDb: Number(bal.toFixed(3)),
    status: cos >= minCosine ? "COHERENT" : "DESYNC_SUSPECT",
  };
}
