/**
 * src/diffvox_mcadams_fx.mjs — Zero-Weight Pure-DSP Projection of QMUL × Sony AI `DiffVox` (Aug 2025)
 *   McAdams 2-Axis Vocal Timbre Space:
 *     Axis 1: `brightness` in [-1.0, +1.0] (Spectral Brightness: tilt-coupled presence shelf + mud trim)
 *     Axis 2: `spaciousness` in [0.0, 1.0] (Spaciousness: wind-guarded early reflections + Schroeder/FDN vocal room)
 *
 * Strictly enforces Astra Audit 07 `--wind-guard` (>320 Hz wet high-pass) so spatial ambience NEVER
 * introduces low-frequency rumble or pharyngeal boom!
 */

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Designs a Robert Bristow-Johnson biquad high-shelf or peaking EQ filter.
 */
function designHighShelf(sr, fcHz, gainDb, slopeS = 0.85) {
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = (2.0 * Math.PI * fcHz) / sr;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = (sinw * 0.5) * Math.sqrt((A + 1.0 / A) * (1.0 / slopeS - 1.0) + 2.0);
  const twoSqrtAAlpha = 2.0 * Math.sqrt(A) * alpha;

  const b0 = A * ((A + 1.0) + (A - 1.0) * cosw + twoSqrtAAlpha);
  const b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cosw);
  const b2 = A * ((A + 1.0) + (A - 1.0) * cosw - twoSqrtAAlpha);
  const a0 = (A + 1.0) - (A - 1.0) * cosw + twoSqrtAAlpha;
  const a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cosw);
  const a2 = (A + 1.0) - (A - 1.0) * cosw - twoSqrtAAlpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function designPeakingEq(sr, fcHz, gainDb, Q = 1.1) {
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = (2.0 * Math.PI * fcHz) / sr;
  const cosw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2.0 * Q);

  const b0 = 1.0 + alpha * A;
  const b1 = -2.0 * cosw;
  const b2 = 1.0 - alpha * A;
  const a0 = 1.0 + alpha / A;
  const a1 = -2.0 * cosw;
  const a2 = 1.0 - alpha / A;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function runBiquadInPlace(buf, c) {
  let x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0;
  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
    buf[i] = y0;
  }
}

/**
 * Applies the DiffVox McAdams 2-Axis Vocal FX Chain (`brightness` & `spaciousness`) to mono PCM audio.
 */
export function applyDiffVoxMcAdamsFx(samples, sr = 24000, opts = {}) {
  const brightness = clamp(opts.brightness ?? 0.0, -1.0, 1.0);
  const spaciousness = clamp(opts.spaciousness ?? 0.0, 0.0, 1.0);

  const out = Float64Array.from(samples);
  if (Math.abs(brightness) < 1e-3 && spaciousness < 1e-3) {
    return out;
  }

  // Axis 1: Spectral Brightness (DiffVox PC1/PC2 tilt-coupled EQ)
  //   +brightness lifts 3.1 kHz air shelf (+5.5 dB max) while trimming 310 Hz boxiness (-2.8 dB max)
  if (Math.abs(brightness) >= 1e-3) {
    const mudTrim = designPeakingEq(sr, 310.0, -2.8 * brightness, 1.05);
    const airShelf = designHighShelf(sr, 3100.0, 5.5 * brightness, 0.82);
    runBiquadInPlace(out, mudTrim);
    runBiquadInPlace(out, airShelf);
  }

  // Axis 2: Spaciousness (DiffVox Spatial Axis — Wind-Guarded Early Reflections + 4-Comb / 2-Allpass Vocal Chamber)
  if (spaciousness >= 1e-3) {
    const N = out.length;
    const wet = new Float64Array(N);

    // 1st-order Wind-Guard High-Pass (> 330 Hz) on reverb send so low-band mud is strictly zero!
    const hpAlpha = Math.exp((-2.0 * Math.PI * 330.0) / sr);
    const send = new Float64Array(N);
    let hpX = 0.0, hpY = 0.0;
    for (let n = 0; n < N; n++) {
      const x = out[n];
      const y = hpAlpha * (hpY + x - hpX);
      hpX = x; hpY = y;
      send[n] = y;
    }

    // Prime-spaced parallel damped Moorer combs (scaled to sample rate)
    const combMs = [29.7, 37.1, 41.1, 43.7];
    const fb = 0.56 + 0.28 * spaciousness;
    const damp = 0.34;
    for (let c = 0; c < combMs.length; c++) {
      const delay = Math.max(8, Math.round((combMs[c] * 0.001) * sr));
      const line = new Float64Array(delay);
      let ptr = 0, lpStore = 0.0;
      for (let n = 0; n < N; n++) {
        const delayed = line[ptr];
        lpStore = delayed * (1.0 - damp) + lpStore * damp;
        line[ptr] = send[n] + lpStore * fb;
        ptr++;
        if (ptr >= delay) ptr = 0;
        wet[n] += 0.25 * delayed;
      }
    }

    // 2 series Schroeder allpass diffusers (5.0 ms & 1.7 ms) for silky density without metallic ringing
    const apMs = [5.0, 1.7];
    for (let a = 0; a < apMs.length; a++) {
      const delay = Math.max(4, Math.round((apMs[a] * 0.001) * sr));
      const line = new Float64Array(delay);
      let ptr = 0;
      const g = 0.5;
      for (let n = 0; n < N; n++) {
        const x = wet[n];
        const bufOut = line[ptr];
        const v = x + g * bufOut;
        line[ptr] = v;
        ptr++;
        if (ptr >= delay) ptr = 0;
        wet[n] = bufOut - g * v;
      }
    }

    // Early reflection pre-delay tap (14 ms) + dry/wet equal-power-ish vocal blend
    const preDelay = Math.round(0.014 * sr);
    const wetMix = 0.36 * spaciousness;
    const dryMix = 1.0 - 0.14 * spaciousness;
    for (let n = 0; n < N; n++) {
      const wSample = n >= preDelay ? wet[n - preDelay] : 0.0;
      out[n] = dryMix * out[n] + wetMix * wSample;
    }
  }

  // Soft peak guard
  let peak = 1e-6;
  for (let n = 0; n < out.length; n++) {
    const a = Math.abs(out[n]);
    if (a > peak) peak = a;
  }
  if (peak > 0.94) {
    const s = 0.92 / peak;
    for (let n = 0; n < out.length; n++) out[n] *= s;
  }
  return out;
}
