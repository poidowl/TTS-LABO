/**
 * Pure-JS FS01 (132 B / 10 ms) Vocal Compiler & Unmodified Sparkless v2 Driver.
 *
 * Sole vocalization path for standalone Genesis:
 *   LawBook x TrajectoryOp x VesselOp -> FS01 (132 B/row) -> on_air/sparkless.cjs (48 kHz)
 *
 * Zero WASM. Zero recordings. Zero neural weights.
 *
 * Key acoustic lifts applied strictly inside standard FS01 packet compilation:
 *   1. Golden-angle phase dispersion on H6..H24 + high-band phase micro-drift
 *      in the FS01 atom phase byte (`phQ`), eliminating cochlear phase-lock buzz.
 *   2. Throat-preserving non-linear F1/F2 smile warp for short-tract voices
 *      (`vessel.lambda > 1`), while preserving uniform full deepening for
 *      long-tract voices (`vessel.lambda <= 1`).
 *   3. 3-bin all-pole dark-valley floor, H1/H2 warmth pillar, 980 Hz pharyngeal
 *      anti-honk cut, 3.2 kHz smile presence, 4.8 kHz silk roll-off, and
 *      loudness-coupled glottal adduction tilt.
 *   4. Gentle 2-pass temporal smoothing of F0 and frame level + soft obstruent
 *      trim for MIMI SOLO = 0 and coherent cross-band envelope dynamics.
 *   5. Decoded exclusively through unmodified `concepts/genesis/on_air/sparkless.cjs`
 *      with pitch-synchronous glottal modulation & plosive attack shaping active.
 */

import { BIN_HZ, N_ENV, SR } from "../operators/algebra.mjs";
import sparkless132 from "../on_air/sparkless.cjs";

export const FS01_SR = SR;
export const FS01_HOP = 480;
export const FS01_HEADER_BYTES = 16;
export const FS01_ROW_BYTES = 132;
export const FS01_ATOMS = 24;
export const FS01_RES_BANDS = 36;

const TAU = 2.0 * Math.PI;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const qLevel = (x) => clamp(even(210 + 40 * Math.log10(Math.max(x, 1e-12))), 0, 255);
const ramp = (f, lo, hi) => {
  const t = clamp((f - lo) / (hi - lo), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
};

const RES_EDGES_BIN50 = Array.from(
  { length: FS01_RES_BANDS + 1 },
  (_, i) => Math.ceil((400.0 * 30.0 ** (i / FS01_RES_BANDS) - 200.0) / 50.0),
);

const HARM_DISP_PHASE = new Float64Array(FS01_ATOMS + 1);
const DRIFT_RATE = new Float64Array(FS01_ATOMS + 1);
const DRIFT_PH = new Float64Array(FS01_ATOMS + 1);
for (let h = 1; h <= FS01_ATOMS; h++) {
  HARM_DISP_PHASE[h] = h <= 5
    ? -0.35 * (h - 1)
    : (h * 2.399963229728653 + h * h * 0.41887902) % TAU;
  DRIFT_RATE[h] = 42.0 * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
  DRIFT_PH[h] = ((h * 1.61803398875) % 1.0) * TAU;
}

function interp129(arr, fHz) {
  const pos = clamp(fHz / BIN_HZ, 0.0, N_ENV - 1);
  const a = Math.min(N_ENV - 2, Math.floor(pos));
  return arr[a] + (arr[a + 1] - arr[a]) * (pos - a);
}

function warpSmileFreq(f, f1Scale, f2Scale) {
  const wMid = ramp(f, 750.0, 1450.0) * (1.0 - 0.35 * ramp(f, 4500.0, 8200.0));
  return f / (f1Scale + (f2Scale - f1Scale) * wMid);
}

/**
 * Compile Genesis 141-lane `{ row, hz }` frames into a standard 132-byte/row
 * `FS01` binary packet tuned for crisp, natural, buzzer-free `Sparkless v2` synthesis.
 */
export function compileFramesToFs01_132(frames, vessel = null, opts = {}) {
  const nFrames = frames.length;
  const lambda = Number.isFinite(vessel?.lambda) ? vessel.lambda : 1.0;
  const phraseEndSt = Number.isFinite(opts.phraseEndSt) ? opts.phraseEndSt : 0.0;

  const voicedFlag = new Uint8Array(nFrames);
  const activeFlag = new Uint8Array(nFrames);
  const voicedLvls = [];

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (!fr) continue;
    activeFlag[i] = 1;
    const lowSigSq = 0.5 * (fr.row[129] * fr.row[129] + fr.row[130] * fr.row[130]);
    if (lowSigSq < 0.35) {
      voicedFlag[i] = 1;
      voicedLvls.push(fr.row[140]);
    }
  }
  voicedLvls.sort((a, b) => a - b);
  const medVoicedLvl = voicedLvls.length ? voicedLvls[voicedLvls.length >> 1] : -28.0;

  // Smooth F0 contour across voiced runs (+ optional gentle smile lift unused by default)
  const f0Raw = new Float64Array(nFrames);
  let lastHz = 285.0;
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (fr && Number.isFinite(fr.hz) && fr.hz >= 70 && fr.hz <= 850) {
      lastHz = fr.hz;
    }
    f0Raw[i] = lastHz;
  }
  if (phraseEndSt > 0) {
    for (let i = 0; i < nFrames;) {
      if (voicedFlag[i]) {
        let j = i;
        while (j < nFrames && voicedFlag[j]) j++;
        const len = j - i;
        const nextGap = (() => {
          let g = j;
          while (g < nFrames && !voicedFlag[g]) g++;
          return g - j;
        })();
        if (nextGap >= 7 && len >= 5) {
          const tailLen = Math.min(10, len);
          for (let k = 0; k < tailLen; k++) {
            const u = (k + 1) / tailLen;
            f0Raw[j - tailLen + k] = clamp(
              f0Raw[j - tailLen + k] * Math.pow(2.0, (phraseEndSt * u * u * (3.0 - 2.0 * u)) / 12.0),
              70.0,
              850.0,
            );
          }
        }
        i = j;
      } else {
        i++;
      }
    }
  }
  const f0Sm = Float64Array.from(f0Raw);
  for (let pass = 0; pass < 2; pass++) {
    const prev = Float64Array.from(f0Sm);
    for (let i = 1; i + 1 < nFrames; i++) {
      if (voicedFlag[i - 1] && voicedFlag[i] && voicedFlag[i + 1]) {
        f0Sm[i] = 0.24 * prev[i - 1] + 0.52 * prev[i] + 0.24 * prev[i + 1];
      }
    }
  }

  // Per-frame shaped 129-bin envelope & level
  const envDb = Array.from({ length: nFrames }, () => new Float64Array(N_ENV).fill(-95.0));
  const lvlArr = new Float64Array(nFrames).fill(-85.0);
  const useSmileWarp = lambda > 1.0;
  const f1s = 1.0 + 0.15 * (lambda - 1.0);
  const f2s = 1.06 + 0.95 * (lambda - 1.0);
  const rowFill = new Float64Array(N_ENV);

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (!fr) continue;
    const isV = voicedFlag[i] === 1;
    lvlArr[i] = isV ? fr.row[140] : fr.row[140] - 4.5;

    const relLvl = clamp(fr.row[140] - medVoicedLvl, -8.0, 6.0);
    const adduction = isV ? (relLvl / 6.0) * 1.6 : 0.0;

    // 3-bin floor prevents narrow all-pole inter-formant dark valleys
    for (let k = 0; k < N_ENV; k++) {
      const km = k > 0 ? k - 1 : 0;
      const kp = k + 1 < N_ENV ? k + 1 : N_ENV - 1;
      const blur = 0.25 * fr.row[km] + 0.5 * fr.row[k] + 0.25 * fr.row[kp];
      rowFill[k] = isV ? Math.max(fr.row[k], blur - 1.5) : fr.row[k];
    }

    for (let k = 0; k < N_ENV; k++) {
      const f = k === 0 ? 46.875 : k * BIN_HZ;
      const srcF = isV && useSmileWarp ? warpSmileFreq(f * lambda, f1s, f2s) : f;
      let db = interp129(rowFill, srcF);
      if (isV) {
        db -= (1.65 - adduction) * Math.log2(Math.max(240.0, f) / 320.0);
        db += 4.0 * Math.exp(-0.5 * (Math.log2(f / 300.0) / 0.48) ** 2);
        db -= 7.6 * Math.exp(-0.5 * (Math.log2(f / 980.0) / 0.55) ** 2);
        db += 6.2 * Math.exp(-0.5 * (Math.log2(f / 3200.0) / 0.68) ** 2);
        if (f > 4800.0) db -= 7.5 * Math.log2(f / 4800.0);
      } else if (f > 5500.0) {
        db -= 4.0 * Math.log2(f / 5500.0);
      }
      envDb[i][k] = db;
    }
  }

  // Smooth level (prevents MIMI SOLO jumps) and homogeneous intra-run envelopes
  const lvlSm = Float64Array.from(lvlArr);
  for (let pass = 0; pass < 2; pass++) {
    const prev = Float64Array.from(lvlSm);
    for (let i = 1; i + 1 < nFrames; i++) {
      lvlSm[i] = 0.22 * prev[i - 1] + 0.56 * prev[i] + 0.22 * prev[i + 1];
    }
  }
  const envSm = Array.from({ length: nFrames }, (_, i) => Float64Array.from(envDb[i]));
  for (let i = 1; i + 1 < nFrames; i++) {
    if (activeFlag[i] && voicedFlag[i - 1] === voicedFlag[i] && voicedFlag[i + 1] === voicedFlag[i]) {
      for (let k = 0; k < N_ENV; k++) {
        envSm[i][k] = 0.18 * envDb[i - 1][k] + 0.64 * envDb[i][k] + 0.18 * envDb[i + 1][k];
      }
    }
  }

  // Pack standard 132 B/row FS01 packet with golden-angle phase dispersion + micro-drift
  const code = new Uint8Array(FS01_HEADER_BYTES + FS01_ROW_BYTES * nFrames);
  const view = new DataView(code.buffer);
  code.set([70, 83, 48, 49]); // "FS01"
  view.setUint32(4, FS01_SR, true);
  view.setUint32(8, FS01_HOP * nFrames, true);
  view.setUint32(12, nFrames, true);

  let angle = 0.0;
  let prevHz = 0.0;

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (!fr || lvlSm[i] < -80.0) {
      angle = 0.0;
      prevHz = 0.0;
      continue;
    }
    const off = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;
    const hz = clamp(f0Sm[i], 70.0, 850.0);
    const tSec = (i * FS01_HOP) / FS01_SR;
    if (prevHz > 0.0) angle = (angle + 0.005 * (prevHz + hz)) % 1.0;
    prevHz = hz;

    const aper = fr.row.slice(129, 134).map((q) => clamp(q, 0.0, 1.0));
    const share = (f) => {
      const pos = clamp(f / 3000.0, 0.0, 4.0);
      const a = Math.min(3, Math.floor(pos));
      const v = aper[a] + (aper[a + 1] - aper[a]) * (pos - a);
      return v * v;
    };
    const density = (f) => 10.0 ** (0.1 * interp129(envSm[i], f));

    const hPow = new Float64Array(FS01_ATOMS);
    let rawSum = 0.0;
    for (let k = 0; k < FS01_ATOMS; k++) {
      const freq = (k + 1) * hz;
      const p = freq >= 12000.0 ? 0.0 : density(freq) * hz * (1.0 - share(freq));
      hPow[k] = p;
      rawSum += p;
    }

    const nPow = new Float64Array(FS01_RES_BANDS);
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      let p = 0.0;
      const hi = RES_EDGES_BIN50[b + 1];
      for (let k = RES_EDGES_BIN50[b]; k < hi; k++) {
        const f = k * 50.0;
        p += 50.0 * density(f) * (f <= 24.5 * hz ? share(f) : 1.0);
      }
      nPow[b] = p;
      rawSum += p;
    }

    const budget = (10.0 ** (0.1 * lvlSm[i])) / Math.max(1e-16, rawSum);

    for (let k = 0; k < FS01_ATOMS; k++) {
      const lvl = qLevel(Math.sqrt(2.0 * hPow[k] * budget));
      if (!lvl) continue;
      const h = k + 1;
      const freq = hz * h;
      let ph = TAU * angle * h + HARM_DISP_PHASE[h];
      if (freq > 2300.0) {
        const depth = clamp((freq - 2300.0) / 2200.0, 0.0, 1.0) * 1.85;
        ph += depth * Math.sin(TAU * DRIFT_RATE[h] * tSec + DRIFT_PH[h]);
      }
      const idx = off + 4 * k;
      view.setUint16(idx, even(freq * 4.0), true);
      code[idx + 2] = lvl;
      code[idx + 3] = even((256.0 * ph) / TAU) & 255;
    }

    for (let b = 0; b < FS01_RES_BANDS; b++) {
      code[off + 96 + b] = qLevel(Math.sqrt(nPow[b] * budget));
    }
  }

  return code;
}

/**
 * Decode an FS01 (132 B/row) packet strictly through unmodified
 * `concepts/genesis/on_air/sparkless.cjs` with glottal cycle modulation and
 * plosive attack guard enabled, applying clean peak-safe output normalization.
 */
export function renderFs01Sparkless(fs01Bytes, vessel = null, opts = {}) {
  const depthScale = Number.isFinite(vessel?.depthScale) ? vessel.depthScale : 1.0;
  const seed = Number.isFinite(opts.seed) ? opts.seed : 108;
  const raw = sparkless132(fs01Bytes, {
    glottalDepth: clamp(0.48 * depthScale, 0.0, 0.85),
    plosiveGuard: true,
    residualScale: 0.92,
    seed,
  });

  const out = raw instanceof Float32Array ? raw : Float32Array.from(raw);
  let sumSq = 0.0;
  let peak = 0.0;
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, out.length));
  if (rms > 1e-6) {
    let gain = 0.14 / rms;
    if (peak * gain > 0.88) gain = 0.88 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
  return out;
}
