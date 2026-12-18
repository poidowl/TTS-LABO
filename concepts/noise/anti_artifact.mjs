/**
 * concepts/noise/anti_artifact.mjs
 *
 * Zero-dependency Pure JS — Active Artifact Cancellation (ANC-inspired subtractive voice sculpting)
 *
 * Reverses the physics of Active Noise Control (ANC / NLMS adaptive prediction):
 *   - Real human speech exhibits a steep downward predictability (ERLE) gradient from low to high:
 *     pure, stable fundamental periodicity in Low (100-500 Hz, ~12-18 dB) fading into organic,
 *     unpredictable breath and vocal-fold micro-turbulence in Core (1.3-3.5 kHz, ~5-8 dB)
 *     and Air (3.5-7.5 kHz, ~3-4.5 dB).
 *   - Synthetic TTS often shows the opposite or overly high upper-band predictability ("robotic lock").
 *
 * Exports:
 *   1. measurePredictabilityProfile(samples, sr) — F0-invariant NLMS ANC mirror (band-wise ERLE in dB).
 *   2. separateRoboticLock(samples, sr, opts)    — Splits upper bands via exact zero-phase complementary
 *      filters (0.000 rad skew) + alias-free 16 kHz full-pitch-span NLMS into { sculpted, cancelled }.
 *   3. applyAdaptiveAntiRobot(samples, sr, opts) — Convenience wrapper returning sculpted PCM.
 *   4. applyAntiresonanceNotch(samples, sr, opts)— Physical phase-interference vocal-tract antiresonance
 *      (short-delay destructive zero inspired by piriform fossa / side-branch zeros).
 *   5. sculptVoiceWithAnc(samples, sr, opts)     — Combined single-pass zero-phase notch + anti-robot.
 */

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function makeBandpass(sr, fLo, fHi) {
  const fc = Math.sqrt(Math.max(20, fLo) * Math.min(sr * 0.45, fHi));
  const bw = Math.max(40, fHi - fLo);
  const Q = clamp(fc / bw, 0.35, 12.0);
  const w0 = (2 * Math.PI * fc) / sr;
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b2: -alpha / a0,
    a1: (-2 * Math.cos(w0)) / a0,
    a2: (1 - alpha) / a0,
    x1: 0, x2: 0, y1: 0, y2: 0,
  };
}

function runBandpass(samples, sr, fLo, fHi) {
  const bq = makeBandpass(sr, fLo, fHi);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = bq.b0 * x + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
    bq.x2 = bq.x1; bq.x1 = x;
    bq.y2 = bq.y1; bq.y1 = y;
    out[i] = y;
  }
  return out;
}

function makeButt2LP(sr, fc) {
  const f = clamp(fc, 40, sr * 0.44);
  const w0 = (2 * Math.PI * f) / sr;
  const cosw = Math.cos(w0);
  const alpha = Math.sin(w0) / Math.SQRT2;
  const a0 = 1 + alpha;
  const c = (1 - cosw) * 0.5;
  return {
    b0: c / a0,
    b1: (1 - cosw) / a0,
    b2: c / a0,
    a1: (-2 * cosw) / a0,
    a2: (1 - alpha) / a0,
  };
}

function runBiquad(samples, c) {
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    out[i] = y;
  }
  return out;
}

// Exact zero-phase lowpass (forward + backward 2nd-order Butterworth => 0.000 rad phase distortion)
function zeroPhaseLP(samples, sr, fc) {
  const c = makeButt2LP(sr, fc);
  const fwd = runBiquad(samples, c);
  const n = fwd.length;
  const rev = new Float32Array(n);
  for (let i = 0; i < n; i++) rev[i] = fwd[n - 1 - i];
  const back = runBiquad(rev, c);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = back[n - 1 - i];
  return out;
}

// Exact complementary zero-phase 5-band split: low + mid + core + air + ultra === samples identically
function splitFiveBandsZeroPhase(samples, sr) {
  const n = samples.length;
  const lp500 = zeroPhaseLP(samples, sr, 500);
  const lp1300 = zeroPhaseLP(samples, sr, 1300);
  const lp3500 = zeroPhaseLP(samples, sr, 3500);
  const lp7500 = sr > 16000 ? zeroPhaseLP(samples, sr, 7500) : samples;
  const mid = new Float32Array(n);
  const core = new Float32Array(n);
  const air = new Float32Array(n);
  const ultra = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mid[i] = lp1300[i] - lp500[i];
    core[i] = lp3500[i] - lp1300[i];
    air[i] = lp7500[i] - lp3500[i];
    ultra[i] = samples[i] - lp7500[i];
  }
  return { low: lp500, mid, core, air, ultra };
}

function decimateTo16k(samples, sr) {
  const factor = Math.max(1, Math.round(sr / 16000));
  if (factor === 1) return samples;
  const outLen = Math.floor(samples.length / factor);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    let s = 0;
    const base = i * factor;
    for (let k = 0; k < factor; k++) s += samples[base + k];
    out[i] = s / factor;
  }
  return out;
}

function nlmsErle16k(x, { delay = 28, taps = 120, mu = 0.20, eps = 1e-6 } = {}) {
  const n = x.length;
  if (n <= delay + taps + 16) return 0;
  const w = new Float64Array(taps);
  let totalSq = 0;
  for (let i = 0; i < n; i++) totalSq += x[i] * x[i];
  const thresh = Math.sqrt(totalSq / Math.max(1, n)) * 0.15;

  let sigPow = 0;
  let errPow = 0;
  for (let i = delay + taps; i < n; i++) {
    const d = x[i];
    let yHat = 0;
    let norm = eps;
    for (let k = 0; k < taps; k++) {
      const xk = x[i - delay - k];
      yHat += w[k] * xk;
      norm += xk * xk;
    }
    const e = d - yHat;
    const step = (mu * e) / norm;
    for (let k = 0; k < taps; k++) {
      w[k] += step * x[i - delay - k];
    }
    if (Math.abs(d) > thresh) {
      sigPow += d * d;
      errPow += e * e;
    }
  }
  return 10 * Math.log10((sigPow + 1e-12) / (errPow + 1e-12));
}

export const PREDICTABILITY_BANDS = Object.freeze([
  { id: "low", label: "Low (100-500 Hz)", fLo: 100, fHi: 500 },
  { id: "mid", label: "Mid (500-1300 Hz)", fLo: 500, fHi: 1300 },
  { id: "core", label: "Core (1300-3500 Hz)", fLo: 1300, fHi: 3500 },
  { id: "air", label: "Air (3500-7500 Hz)", fLo: 3500, fHi: 7500 },
]);

/**
 * Measures F0-invariant NLMS predictability (ERLE in dB) across fullband and 4 vocal bands.
 * Natural voice shows a clear downward gradient (lowDb > midDb > coreDb > airDb).
 */
export function measurePredictabilityProfile(samples, sr = 48000) {
  const fullDb = nlmsErle16k(decimateTo16k(samples, sr));
  const bands = {};
  for (const b of PREDICTABILITY_BANDS) {
    const bp = runBandpass(samples, sr, b.fLo, b.fHi);
    bands[b.id] = nlmsErle16k(decimateTo16k(bp, sr));
  }
  return {
    fullDb,
    lowDb: bands.low,
    midDb: bands.mid,
    coreDb: bands.core,
    airDb: bands.air,
    lowToAirDropDb: bands.low - bands.air,
  };
}

/**
 * Alias-free full-pitch-span NLMS predictor for a band strictly bandlimited below 7.5 kHz.
 * Downsamples cleanly to ~16 kHz (where delay=28..148 covers 1.75..9.25 ms = 108..570 Hz F0),
 * computes the predictable stationary/periodic signal x_hat, then reconstructs back to sr
 * via zero-phase Catmull-Rom cubic interpolation + anti-imaging zero-phase LP (7.5 kHz).
 */
function predictBandAliasFree(band, sr, {
  delay16k = 28,
  taps16k = 120,
  mu = 0.22,
  leak = 0.9995,
  eps = 1e-6,
} = {}) {
  const n = band.length;
  const factor = sr >= 44100 ? 3 : sr >= 22050 ? 2 : 1;
  const m = Math.floor(n / factor);
  if (m <= delay16k + taps16k + 8) return new Float32Array(n);

  const x = new Float32Array(m);
  for (let i = 0; i < m; i++) x[i] = band[i * factor];

  const w = new Float64Array(taps16k);
  const predSub = new Float32Array(m);
  for (let i = delay16k + taps16k; i < m; i++) {
    const d = x[i];
    let yHat = 0;
    let norm = eps;
    for (let k = 0; k < taps16k; k++) {
      const xk = x[i - delay16k - k];
      yHat += w[k] * xk;
      norm += xk * xk;
    }
    const maxMag = Math.abs(d) * 1.15 + 1e-5;
    predSub[i] = clamp(yHat, -maxMag, maxMag);

    const e = d - yHat;
    const step = (mu * e) / norm;
    for (let k = 0; k < taps16k; k++) {
      w[k] = leak * w[k] + step * x[i - delay16k - k];
    }
  }

  if (factor === 1) return predSub;

  const predFull = new Float32Array(n);
  for (let i = 1; i < m - 2; i++) {
    const p0 = predSub[i - 1];
    const p1 = predSub[i];
    const p2 = predSub[i + 1];
    const p3 = predSub[i + 2];
    const base = i * factor;
    for (let s = 0; s < factor; s++) {
      const t = s / factor;
      const t2 = t * t;
      const t3 = t2 * t;
      predFull[base + s] = 0.5 * (
        2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3
      );
    }
  }
  return zeroPhaseLP(predFull, sr, Math.min(7500, sr * 0.42));
}

function matchOutputRms(orig, out) {
  const n = orig.length;
  let sqIn = 0, sqOut = 0;
  for (let i = 0; i < n; i++) {
    sqIn += orig[i] * orig[i];
    sqOut += out[i] * out[i];
  }
  const g = sqOut > 1e-12 ? Math.sqrt(sqIn / sqOut) : 1.0;
  let pk = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(out[i] * g);
    if (a > pk) pk = a;
  }
  const safeG = pk > 0.92 ? g * (0.92 / pk) : g;
  for (let i = 0; i < n; i++) out[i] *= safeG;
  return out;
}

/**
 * Separates upper-band predictable robotic harmonic lock from organic breath/transients
 * using exact zero-phase complementary splitting + alias-free full-pitch-span NLMS.
 * Returns { sculpted, cancelled } where sculpted = samples - cancelled (prior to optional RMS match).
 */
export function separateRoboticLock(samples, sr = 48000, opts = {}) {
  const {
    midCancel = 0.0,
    coreCancel = 0.70,
    airCancel = 0.92,
    mu = 0.22,
    matchRms = false,
  } = opts;

  const n = samples.length;
  const { low, mid, core, air, ultra } = splitFiveBandsZeroPhase(samples, sr);
  const cancelled = new Float32Array(n);

  if (midCancel > 0) {
    const p = predictBandAliasFree(mid, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += midCancel * p[i];
  }
  if (coreCancel > 0) {
    const p = predictBandAliasFree(core, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += coreCancel * p[i];
  }
  if (airCancel > 0) {
    const p = predictBandAliasFree(air, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += airCancel * p[i];
  }

  const sculpted = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sculpted[i] = low[i] + mid[i] + core[i] + air[i] + ultra[i] - cancelled[i];
  }
  if (matchRms) matchOutputRms(samples, sculpted);
  return { sculpted, cancelled };
}

/**
 * Weapon 1: Adaptive Anti-Robot Subtractive Filter.
 * Cancels predictable periodic lock in Core/Air while preserving Low fundamental and organic breath.
 */
export function applyAdaptiveAntiRobot(samples, sr = 48000, opts = {}) {
  return separateRoboticLock(samples, sr, { matchRms: true, ...opts }).sculpted;
}

/**
 * Weapon 2: Phase-Interference Vocal-Tract Antiresonance (Inverted-Phase Delay Zero).
 * Carves natural vocal-tract hollowness (piriform fossa / pharyngeal side-branch zero)
 * inside the zero-phase Mid band (500-1300 Hz) via half-period destructive phase interference:
 *   at f = notchHz, tau = 1/(2*f) => mid[n - tau] = -mid[n] => 0.5*(mid[n] - mid[n - tau]) = mid[n].
 */
export function applyAntiresonanceNotch(samples, sr = 48000, opts = {}) {
  const {
    notchHz = 900,
    depth = 0.25,
    matchRms = true,
  } = opts;

  const n = samples.length;
  const out = new Float32Array(samples);
  if (depth <= 0 || n === 0) return out;

  const { low, mid, core, air, ultra } = splitFiveBandsZeroPhase(samples, sr);
  const tauFloat = sr / (2 * clamp(notchHz, 200, sr * 0.25));
  const tauInt = Math.floor(tauFloat);
  const frac = tauFloat - tauInt;

  for (let i = 0; i < n; i++) {
    const idx = i - tauInt;
    let delayed = 0;
    if (idx >= 1) delayed = mid[idx] * (1 - frac) + mid[idx - 1] * frac;
    else if (idx === 0) delayed = mid[0] * (1 - frac);
    const carvedMid = mid[i] - 0.5 * depth * (mid[i] - delayed);
    out[i] = low[i] + carvedMid + core[i] + air[i] + ultra[i];
  }

  return matchRms ? matchOutputRms(samples, out) : out;
}

/**
 * Combined Single-Pass ANC-Sculpting Pipeline:
 * 1) Low (100-500 Hz) and Ultra (>7.5 kHz) untouched -> pure fundamental + crisp top air
 * 2) Mid (500-1300 Hz) -> optional physical phase-interference antiresonance notch
 * 3) Core (1300-3500 Hz) & Air (3500-7500 Hz) -> alias-free full-pitch-span NLMS anti-phase cancellation
 */
export function sculptVoiceWithAnc(samples, sr = 48000, opts = {}) {
  const {
    notchHz = 900,
    notchDepth = 0.16,
    midCancel = 0.0,
    coreCancel = 0.72,
    airCancel = 0.94,
    mu = 0.22,
    matchRms = true,
  } = opts;

  const n = samples.length;
  const { low, mid, core, air, ultra } = splitFiveBandsZeroPhase(samples, sr);

  let midCarved = mid;
  if (notchDepth > 0) {
    midCarved = new Float32Array(n);
    const tauFloat = sr / (2 * clamp(notchHz, 200, sr * 0.25));
    const tauInt = Math.floor(tauFloat);
    const frac = tauFloat - tauInt;
    for (let i = 0; i < n; i++) {
      const idx = i - tauInt;
      let delayed = 0;
      if (idx >= 1) delayed = mid[idx] * (1 - frac) + mid[idx - 1] * frac;
      else if (idx === 0) delayed = mid[0] * (1 - frac);
      midCarved[i] = mid[i] - 0.5 * notchDepth * (mid[i] - delayed);
    }
  }

  const cancelled = new Float32Array(n);
  if (midCancel > 0) {
    const p = predictBandAliasFree(midCarved, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += midCancel * p[i];
  }
  if (coreCancel > 0) {
    const p = predictBandAliasFree(core, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += coreCancel * p[i];
  }
  if (airCancel > 0) {
    const p = predictBandAliasFree(air, sr, { mu });
    for (let i = 0; i < n; i++) cancelled[i] += airCancel * p[i];
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = low[i] + midCarved[i] + core[i] + air[i] + ultra[i] - cancelled[i];
  }
  return matchRms ? matchOutputRms(samples, out) : out;
}
