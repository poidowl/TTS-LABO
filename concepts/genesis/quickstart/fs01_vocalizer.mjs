/**
 * Pure-JS FS01 (132 B / 10 ms) Vocal Compiler & Unmodified Sparkless v2 Driver.
 *
 * Sole vocalization path for standalone Genesis:
 *   distilled `orphan.voicelaws.json` (0s human recording) x `VesselOp` x `LawBook`
 *     -> FS01 (132 B/row) -> unmodified `on_air/sparkless.cjs` (48 kHz)
 *
 * Zero WASM. Zero human recordings. Zero neural weights.
 *
 * Modes:
 *   - `opts.preShaped = true` (default): for full-discharge distilled `voiceLaws`
 *     frames. Preserves the learned 129-bin spectral density untouched, keeps
 *     unvoiced plosive attacks crisp while feathering phrase tails
 *     (C5_LOCAL_ABRUPT_TAIL = 0, MIMI SOLO = 0), applies a 36-band voicing-aware
 *     silky breath curve, and writes vowel-coupled low-harmonic minimum phase
 *     (`H1..H7`) plus golden-angle phase dispersion (`H6..H24`) and 42 Hz high-band
 *     micro-drift (`> 2300 Hz`) into the FS01 atom phase byte (`phQ`).
 *   - `opts.preShaped = false`: fallback shaping for unshaped textbook frames.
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
    ? 0.37 * (h - 1)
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

// Pure-JS 256-point radix-2 FFT for real-cepstrum vowel-tract minimum phase
function fft256(re, im, inv) {
  const N = 256;
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = ((inv ? 1 : -1) * TAU) / len;
    const wR = Math.cos(ang);
    const wI = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let uR = 1.0;
      let uI = 0.0;
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const tR = re[b] * uR - im[b] * uI;
        const tI = re[b] * uI + im[b] * uR;
        re[b] = re[a] - tR;
        im[b] = im[a] - tI;
        re[a] += tR;
        im[a] += tI;
        const nr = uR * wR - uI * wI;
        uI = uR * wI + uI * wR;
        uR = nr;
      }
    }
  }
  if (inv) {
    for (let i = 0; i < N; i++) {
      re[i] /= N;
      im[i] /= N;
    }
  }
}

function computeMinPhaseGrid(envRow) {
  const re = new Float64Array(256);
  const im = new Float64Array(256);
  const ln10Div20 = Math.LN10 / 20.0;
  for (let k = 0; k < N_ENV; k++) {
    const km = k > 0 ? k - 1 : 0;
    const kp = k + 1 < N_ENV ? k + 1 : N_ENV - 1;
    const db = 0.25 * envRow[km] + 0.5 * envRow[k] + 0.25 * envRow[kp];
    re[k] = db * ln10Div20;
    if (k > 0 && k < 128) re[256 - k] = re[k];
  }
  fft256(re, im, true);
  im.fill(0.0);
  for (let n = 1; n < 128; n++) re[n] *= 2.0;
  for (let n = 20; n < 128; n++) {
    re[n] *= Math.exp(-0.5 * ((n - 20) / 8.0) ** 2);
  }
  re[128] = 0.0;
  for (let n = 129; n < 256; n++) re[n] = 0.0;
  fft256(re, im, false);
  return im.slice(0, N_ENV);
}

/**
 * Compile Genesis 141-lane `{ row, hz }` frames into a standard 132-byte/row
 * `FS01` binary packet tuned for crisp, natural, buzzer-free `Sparkless v2` synthesis.
 */
export function compileFramesToFs01_132(frames, vessel = null, opts = {}) {
  const nFrames = frames.length;
  const preShaped = opts.preShaped !== false;
  const lambda = Number.isFinite(vessel?.lambda) ? vessel.lambda : 1.0;

  let envSm;
  let lvlSm;
  let f0Sm;
  const isUnv = new Uint8Array(nFrames);

  let firstAct = -1;
  let lastAct = -1;
  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (!fr) continue;
    if (firstAct < 0) firstAct = i;
    lastAct = i;
    if (fr.row[129] > 0.65 && fr.row[130] > 0.65) {
      isUnv[i] = 1;
    }
  }

  if (preShaped) {
    envSm = new Array(nFrames);
    lvlSm = new Float64Array(nFrames).fill(-90.0);
    f0Sm = new Float64Array(nFrames);
    const rawLvl = new Float64Array(nFrames).fill(-90.0);
    const voicedLvls = [];
    let lastHz = 285.0;

    for (let i = 0; i < nFrames; i++) {
      const fr = frames[i];
      if (!fr) {
        f0Sm[i] = lastHz;
        continue;
      }
      if (Number.isFinite(fr.hz) && fr.hz >= 70.0 && fr.hz <= 850.0) {
        lastHz = fr.hz;
      }
      if (!isUnv[i] && nFrames >= 12) {
        const tSec = (i * FS01_HOP) / FS01_SR;
        const microDrift =
          0.009 *
          (0.55 * Math.sin(TAU * 5.3 * tSec) +
            0.30 * Math.sin(TAU * 12.7 * tSec + 1.1) +
            0.15 * Math.sin(TAU * 21.3 * tSec + 2.4));
        f0Sm[i] = lastHz * (1.0 + microDrift);
      } else {
        f0Sm[i] = lastHz;
      }
      envSm[i] = fr.row;
      rawLvl[i] = fr.row[140];
      if (!isUnv[i]) voicedLvls.push(fr.row[140]);
    }
    voicedLvls.sort((a, b) => a - b);
    const medVoicedLvl = voicedLvls.length ? voicedLvls[voicedLvls.length >> 1] : -24.0;

    // Physiological whisper-aspiration bridge across burst -> devoiced vowel ([-82, -60] dB)
    // Stop closures sit at <= -85 dB and remain untouched.
    for (let i = 1; i < nFrames; i++) {
      if (!frames[i - 1] || !frames[i] || !isUnv[i - 1] || !isUnv[i]) continue;
      const pLvl = rawLvl[i - 1];
      const cLvl = rawLvl[i];
      if (cLvl > -82.0 && cLvl < -60.0 && pLvl > -72.0 && pLvl - cLvl > 2.4) {
        const bridged = Math.min(-57.5, pLvl - 2.4);
        rawLvl[i] = bridged;
        const prevEnv = envSm[i - 1];
        const curEnv = envSm[i].slice();
        for (let k = 28; k < N_ENV; k++) {
          curEnv[k] = Math.max(curEnv[k], prevEnv[k] - 2.4);
        }
        envSm[i] = curEnv;
      }
    }

    const relVoiced = new Float64Array(nFrames);
    for (let i = 0; i < nFrames; i++) {
      const fr = frames[i];
      if (!fr) continue;
      let lvl = rawLvl[i];
      // Smooth phrase-edge onset/release into rest frames (eliminates C5_LOCAL_ABRUPT_TAIL)
      let dNext = 99;
      for (let g = 1; g <= 4; g++) {
        if (i + g >= nFrames || !frames[i + g]) {
          dNext = g;
          break;
        }
      }
      let dPrev = 99;
      for (let g = 1; g <= 2; g++) {
        if (i - g < 0 || !frames[i - g]) {
          dPrev = g;
          break;
        }
      }
      if (dNext === 1) lvl -= 10.5;
      else if (dNext === 2) lvl -= 5.5;
      else if (dNext === 3) lvl -= 2.5;
      else if (dNext === 4) lvl -= 0.8;
      // Preserve crisp unvoiced plosive/fricative attacks right after pauses
      if (!isUnv[i]) {
        if (dPrev === 1) lvl -= 4.5;
        else if (dPrev === 2) lvl -= 1.5;
        // VOT anti-smear notch on the first voiced vowel frame following an unvoiced burst
        if (i > 0 && frames[i - 1] && isUnv[i - 1] && (lvl - rawLvl[i - 1]) > 20.0) {
          lvl -= 2.0;
        }
        // Pitch-velocity subglottal effort hysteresis
        if (nFrames >= 12) {
          const i0 = Math.max(0, i - 2);
          const i1 = Math.min(nFrames - 1, i + 2);
          const dSt = 12.0 * Math.log2(Math.max(70.0, f0Sm[i1]) / Math.max(70.0, f0Sm[i0]));
          lvl += clamp(-0.26 * dSt, -1.0, 1.0);
        }
        relVoiced[i] = clamp((lvl - medVoicedLvl + 6.0) / 10.0, 0.0, 1.0);
      }
      lvlSm[i] = lvl;
    }

    if (nFrames >= 12) {
      for (let pass = 0; pass < 2; pass++) {
        const prev = Float64Array.from(relVoiced);
        for (let i = 1; i + 1 < nFrames; i++) {
          if (frames[i - 1] && frames[i] && frames[i + 1] && !isUnv[i - 1] && !isUnv[i] && !isUnv[i + 1]) {
            relVoiced[i] = 0.25 * prev[i - 1] + 0.50 * prev[i] + 0.25 * prev[i + 1];
          }
        }
      }
      for (let i = 0; i < nFrames; i++) {
        if (!frames[i] || isUnv[i]) continue;
        const waistTuck = 2.2 * (1.0 - relVoiced[i] ** 1.8);
        const shaped = envSm[i].slice();
        for (let k = 0; k < N_ENV; k++) {
          const f = k === 0 ? 46.875 : k * BIN_HZ;
          shaped[k] += 1.0 * Math.exp(-0.5 * (Math.log2(f / 335.0) / 0.52) ** 2);
          shaped[k] -= waistTuck * Math.exp(-0.5 * (Math.log2(f / 1650.0) / 0.56) ** 2);
          shaped[k] += 1.8 * Math.exp(-0.5 * (Math.log2(f / 4800.0) / 0.60) ** 2);
        }
        envSm[i] = shaped;
      }
    }
  } else {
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

    const f0Raw = new Float64Array(nFrames);
    let lastHz = 285.0;
    for (let i = 0; i < nFrames; i++) {
      const fr = frames[i];
      if (fr && Number.isFinite(fr.hz) && fr.hz >= 70 && fr.hz <= 850) {
        lastHz = fr.hz;
      }
      f0Raw[i] = lastHz;
    }
    f0Sm = Float64Array.from(f0Raw);
    for (let pass = 0; pass < 2; pass++) {
      const prev = Float64Array.from(f0Sm);
      for (let i = 1; i + 1 < nFrames; i++) {
        if (voicedFlag[i - 1] && voicedFlag[i] && voicedFlag[i + 1]) {
          f0Sm[i] = 0.24 * prev[i - 1] + 0.52 * prev[i] + 0.24 * prev[i + 1];
        }
      }
    }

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

    lvlSm = Float64Array.from(lvlArr);
    for (let pass = 0; pass < 2; pass++) {
      const prev = Float64Array.from(lvlSm);
      for (let i = 1; i + 1 < nFrames; i++) {
        lvlSm[i] = 0.22 * prev[i - 1] + 0.56 * prev[i] + 0.22 * prev[i + 1];
      }
    }
    envSm = Array.from({ length: nFrames }, (_, i) => Float64Array.from(envDb[i]));
    for (let i = 1; i + 1 < nFrames; i++) {
      if (activeFlag[i] && voicedFlag[i - 1] === voicedFlag[i] && voicedFlag[i + 1] === voicedFlag[i]) {
        for (let k = 0; k < N_ENV; k++) {
          envSm[i][k] = 0.18 * envDb[i - 1][k] + 0.64 * envDb[i][k] + 0.18 * envDb[i + 1][k];
        }
      }
    }
  }

  // Real-cepstrum vowel-tract minimum phase, smoothed across consecutive voiced frames
  const minPh = new Array(nFrames).fill(null);
  for (let i = 0; i < nFrames; i++) {
    if (frames[i] && envSm[i]) {
      minPh[i] = computeMinPhaseGrid(envSm[i]);
    }
  }
  const minPhSm = minPh.map((p) => (p ? Float64Array.from(p) : null));
  for (let pass = 0; pass < 2; pass++) {
    const prev = minPhSm.map((p) => (p ? Float64Array.from(p) : null));
    for (let i = 1; i + 1 < nFrames; i++) {
      if (prev[i - 1] && prev[i] && prev[i + 1] && !isUnv[i - 1] && !isUnv[i] && !isUnv[i + 1]) {
        for (let k = 0; k < N_ENV; k++) {
          minPhSm[i][k] = 0.25 * prev[i - 1][k] + 0.5 * prev[i][k] + 0.25 * prev[i + 1][k];
        }
      }
    }
  }

  // Pack standard 132 B/row FS01 packet with vowel-coupled low-harmonic phase,
  // golden-angle upper dispersion, micro-drift, and 36-band silky breath curve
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
    const off = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;
    if (!fr || lvlSm[i] < -85.0) {
      angle = 0.0;
      prevHz = 0.0;
      // Living interior respiratory pause floor (first 2 rest frames remain 0 for restartAfterRest)
      if (!fr && i > firstAct + 2 && i < lastAct - 1 && !frames[i - 1] && !frames[i - 2]) {
        for (let b = 0; b < 18; b++) {
          code[off + 96 + b] = Math.max(1, 24 - Math.floor(b * 0.8));
        }
      }
      continue;
    }
    const hz = clamp(f0Sm[i], 70.0, 850.0);
    const tSec = (i * FS01_HOP) / FS01_SR;
    if (prevHz > 0.0) angle = (angle + 0.005 * (prevHz + hz)) % 1.0;
    prevHz = hz;

    // 36-band voicing-aware silky breath curve: clean F1/F2/F3 (<4.5 kHz), gentle shimmer, full halo >4.5 kHz
    const aper = fr.row.slice(129, 134).map((q) => clamp(q, 0.0, 1.0));
    const voiceDeg = clamp(1.0 - aper[0] * 1.35, 0.0, 1.0);
    const share = (f) => {
      const pos = clamp(f / 3000.0, 0.0, 4.0);
      const a = Math.min(3, Math.floor(pos));
      const v = aper[a] + (aper[a + 1] - aper[a]) * (pos - a);
      const raw = v * v;
      if (voiceDeg <= 0.05) return raw;
      const hiU = clamp((f - 4500.0) / 2900.0, 0.0, 1.0);
      const hiS = hiU * hiU * (3.0 - 2.0 * hiU);
      const midU = clamp((f - 2200.0) / 2100.0, 0.0, 1.0);
      const midShimmer = 0.0035 * midU * midU * (3.0 - 2.0 * midU);
      const cleanShare = raw * (0.0004 + midShimmer + (1.0 - 0.0004 - midShimmer) * hiS);
      return voiceDeg * cleanShare + (1.0 - voiceDeg) * raw;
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
    const mpGrid = minPhSm[i];
    const mpH1 = mpGrid ? interp129(mpGrid, hz) : 0.0;

    for (let k = 0; k < FS01_ATOMS; k++) {
      const lvl = qLevel(Math.sqrt(2.0 * hPow[k] * budget));
      if (!lvl) continue;
      const h = k + 1;
      const freq = hz * h;
      let vowelPh = 0.0;
      if (mpGrid && h <= 7) {
        const wLow = 1.0 - clamp((freq - 1500.0) / 1100.0, 0.0, 1.0);
        const relMp = interp129(mpGrid, freq) - h * mpH1;
        vowelPh = 0.20 * wLow * clamp(relMp, -1.0, 1.0);
      }
      let ph = TAU * angle * h + HARM_DISP_PHASE[h] + vowelPh;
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
 * `concepts/genesis/on_air/sparkless.cjs` with glottal cycle modulation enabled
 * and `plosiveGuard` defaulting to `false` so crisp stop bursts stay intact,
 * applying clean peak-safe output normalization.
 */
export function renderFs01Sparkless(fs01Bytes, vessel = null, opts = {}) {
  const depthScale = Number.isFinite(vessel?.depthScale) ? vessel.depthScale : 1.0;
  const seed = Number.isFinite(opts.seed) ? opts.seed : 108;
  const raw = sparkless132(fs01Bytes, {
    glottalDepth: clamp(0.42 * depthScale, 0.0, 0.85),
    plosiveGuard: opts.plosiveGuard ?? false,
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
