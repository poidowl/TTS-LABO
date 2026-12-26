/**
 * Quotient Homomorphisms & Falsifiable Acoustic Auditors for the Vocal Operator Algebra.
 *
 * Projects any operator orbit simultaneously onto:
 *   1. Genesis FS01/132 + Sparkless v2 (`on_air/sparkless.cjs`)
 *   2. Astra/Neon FS01/52 + Sparkless (`neon/fs01/sparkless.mjs`)
 *   3. AKINA DM02/8 + Neon S14 (`concepts/akina/neon/score.mjs`)
 *
 * Also provides exact pre-quantization power-conservation auditing, Sparkless
 * cycle-modulator L^2 norm verification, pure-JS Welch PSD slope regression
 * (for verifying White 0 / Pink -3.01 / Brown -6.02 dB/oct), and projection
 * kernel comparison.
 */

import { encode132 } from "../algebra/desk-engine.mjs";
import { encode8, instrument } from "../../akina/neon/score.mjs";
import sparkless132 from "../on_air/sparkless.cjs";
import {
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_RES_EDGES,
  buildFs01Bytes,
  packFs01Freq,
  packFs01Level,
  packFs01Phase,
} from "../../../neon/fs01/fs01_codec.mjs";
import { decodeFs01Sparkless } from "../../../neon/fs01/sparkless.mjs";
import { BIN_HZ, N_ENV, SR, HOP } from "./algebra.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const TAU = 2.0 * Math.PI;

function linearAt(arr, pos) {
  const t = clamp(pos, 0.0, arr.length - 1);
  const a = Math.min(arr.length - 2, Math.floor(t));
  return arr[a] + (arr[a + 1] - arr[a]) * (t - a);
}

// Minimum-phase response from 129-point log magnitude (matches desk-engine.mjs)
const COS256 = Float64Array.from({ length: 256 }, (_, k) => Math.cos((TAU * k) / 256));
const SIN256 = Float64Array.from({ length: 256 }, (_, k) => Math.sin((TAU * k) / 256));

function minPhase129(env129) {
  const c = new Float64Array(128);
  for (let n = 1; n < 128; n++) {
    let a = env129[0] + (n & 1 ? -1 : 1) * env129[128];
    for (let k = 1; k < 128; k++) a += 2.0 * env129[k] * COS256[(k * n) & 255];
    c[n] = (a * Math.LN10) / (20.0 * 128.0);
  }
  const phi = new Float64Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    let x = 0.0;
    for (let n = 1; n < 128; n++) x -= c[n] * SIN256[(n * k) & 255];
    phi[k] = x;
  }
  return phi;
}

const EDGES_36 = Array.from({ length: 37 }, (_, i) => Math.ceil((400 * 30 ** (i / 36) - 200) / 50));
const EDGES_12 = Array.from({ length: FS01_RES_BANDS + 1 }, (_, i) =>
  Math.ceil(FS01_RES_EDGES[i] / 50),
);

/**
 * Compute pre-quantization harmonic vs stochastic power partition for one frame.
 * Identical formula to `encode132` (single RMS budget per 10 ms hop).
 */
export function partitionFramePower(frame, resEdges = EDGES_36) {
  const { row, hz } = frame;
  const envelope = row.slice(0, N_ENV);
  const density = (f) => 10.0 ** (0.1 * linearAt(envelope, f / BIN_HZ));
  const aper = row.slice(129, 134).map((q) => clamp(q, 0.0, 1.0));
  const share = (f) => linearAt(aper, f / 3000.0) ** 2;

  const harmPowers = new Array(24);
  let harmSum = 0.0;
  for (let k = 0; k < 24; k++) {
    const freq = (k + 1) * hz;
    const p = freq >= 12000 ? 0.0 : density(freq) * hz * (1.0 - share(freq));
    harmPowers[k] = p;
    harmSum += p;
  }

  const nBands = resEdges.length - 1;
  const noisePowers = new Array(nBands);
  let noiseSum = 0.0;
  for (let b = 0; b < nBands; b++) {
    let p = 0.0;
    for (let k = resEdges[b]; k < resEdges[b + 1]; k++) {
      const f = k * 50.0;
      p += 50.0 * density(f) * (f <= 24.5 * hz ? share(f) : 1.0);
    }
    noisePowers[b] = p;
    noiseSum += p;
  }

  const targetBudget = 10.0 ** (0.1 * row[140]);
  const rawTotal = Math.max(1e-16, harmSum + noiseSum);
  const scale = targetBudget / rawTotal;
  return {
    targetBudget,
    harmPower: harmSum * scale,
    noisePower: noiseSum * scale,
    totalPower: (harmSum + noiseSum) * scale,
    harmonicShare: harmSum / rawTotal,
    noiseShare: noiseSum / rawTotal,
    scaledHarmPowers: harmPowers.map((p) => p * scale),
    scaledNoisePowers: noisePowers.map((p) => p * scale),
  };
}

/**
 * Audit exact pre-quantization frame power conservation across a trajectory:
 *   P_harm + P_noise === 10^(0.1 * LEVEL)
 */
export function auditEnergyConservation(frames) {
  let maxRelError = 0.0;
  const harmonicShareByFrame = [];
  let activeCount = 0;
  for (const frame of frames) {
    if (!frame) continue;
    activeCount++;
    const p = partitionFramePower(frame, EDGES_36);
    const relErr = Math.abs(p.totalPower - p.targetBudget) / Math.max(1e-18, p.targetBudget);
    if (relErr > maxRelError) maxRelError = relErr;
    harmonicShareByFrame.push(p.harmonicShare);
  }
  return {
    activeCount,
    maxRelError,
    conserved: maxRelError < 1e-12,
    harmonicShareByFrame,
  };
}

/**
 * Quotient projection pi_{FS01/132}: frames -> Genesis 132-byte FS01 packet.
 */
export function projectFs01_132(frames) {
  return encode132(frames);
}

/**
 * Render a 132-byte FS01 packet via Sparkless v2 (`on_air/sparkless.cjs`).
 */
export function renderSparkless132(bytes, opts = {}) {
  return sparkless132(bytes, {
    glottalDepth: 0,
    plosiveGuard: false,
    residualScale: 1,
    seed: 108,
    ...opts,
  });
}

/**
 * Quotient projection pi_{FS01/52}: frames -> Astra/Neon 52-byte FS01 packet
 * (10 strongest harmonic atoms + 12 geometric residual bands sharing one budget).
 */
export function projectFs01_52(frames) {
  let angle = 0.0;
  let prevHz = 0.0;
  const rows = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!frame) {
      angle = 0.0;
      prevHz = 0.0;
      rows.push({
        atoms: Array.from({ length: FS01_ATOMS }, () => ({
          freqHz: 0,
          mag: 0,
          phaseRad: 0,
        })),
        resLevels: new Float64Array(FS01_RES_BANDS),
      });
      continue;
    }
    const { row, hz } = frame;
    if (!(hz >= 70 && hz <= 850)) throw new RangeError(`Pitch out of FS01 range: ${hz}`);
    if (prevHz > 0) angle = (angle + 0.005 * (prevHz + hz)) % 1.0;
    prevHz = hz;

    const phi = minPhase129(row.slice(0, N_ENV));
    const part = partitionFramePower(frame, EDGES_12);
    // Select top-10 harmonic atoms by power
    const cands = part.scaledHarmPowers
      .map((p, k) => ({ k, p, freq: (k + 1) * hz }))
      .filter((c) => c.p > 0 && c.freq < 12000)
      .sort((a, b) => b.p - a.p)
      .slice(0, FS01_ATOMS);

    const atoms = Array.from({ length: FS01_ATOMS }, (_, idx) => {
      const c = cands[idx];
      if (!c) return { freqHz: 0, mag: 0, phaseRad: 0 };
      const mag = Math.sqrt(2.0 * c.p);
      if (!packFs01Level(mag)) return { freqHz: 0, mag: 0, phaseRad: 0 };
      const phRad = TAU * angle * (c.k + 1) + linearAt(phi, c.freq / BIN_HZ);
      return { freqHz: c.freq, mag, phaseRad: phRad };
    });

    const resLevels = new Float64Array(FS01_RES_BANDS);
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      resLevels[b] = Math.sqrt(part.scaledNoisePowers[b]);
    }
    rows.push({ atoms, resLevels });
  }
  return buildFs01Bytes(rows, frames.length * HOP);
}

/**
 * Render a 52-byte FS01 packet via shared Astra/Neon Sparkless (`neon/fs01/sparkless.mjs`).
 */
export function renderSparkless52(bytes, opts = {}) {
  return decodeFs01Sparkless(bytes, {
    glottalDepth: 0,
    plosiveGuard: false,
    residualScale: 1,
    seed: 108,
    version: 2,
    ...opts,
  });
}

/**
 * Quotient projection pi_{DM02}: frames -> AKINA 8-byte DM02 gesture stream.
 */
export function projectAkinaDm02(frames) {
  return encode8(frames);
}

/**
 * Render an AKINA DM02 object via Neon S14 (`concepts/akina/neon/score.mjs`).
 */
export function renderAkinaNeon(dm, opts = { announcer: true }) {
  return instrument(dm, opts);
}

/**
 * Verify exact L^2(T) isometry of Sparkless's cycle modulator:
 *   env(theta) = (1 - d) + d * (0.5 + 0.5 * cos(theta))^2
 *   M_d(theta) = env(theta) / sqrt((1-d)^2 + 0.75*(1-d)*d + (35/128)*d^2)
 */
export function sparklessCycleModulatorRms(depth, nGrid = 4096) {
  const d = clamp(depth, 0.0, 1.0);
  const analyticMeanSq = (1 - d) * (1 - d) + 0.75 * (1 - d) * d + (35 / 128) * d * d;
  const rmsInv = 1.0 / Math.sqrt(analyticMeanSq);
  let sumSq = 0.0;
  for (let i = 0; i < nGrid; i++) {
    const theta = (TAU * i) / nGrid;
    const u = 0.5 + 0.5 * Math.cos(theta);
    const val = (1.0 - d + d * u * u) * rmsInv;
    sumSq += val * val;
  }
  return Math.sqrt(sumSq / nGrid);
}

// Pure-JS radix-2 FFT for Welch PSD slope estimation
function fftRadix2(re, im) {
  const N = re.length;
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
    const ang = -TAU / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let uRe = 1.0;
      let uIm = 0.0;
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const tRe = re[b] * uRe - im[b] * uIm;
        const tIm = re[b] * uIm + im[b] * uRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const nr = uRe * wRe - uIm * wIm;
        uIm = uRe * wIm + uIm * wRe;
        uRe = nr;
      }
    }
  }
}

/**
 * Pure-JS Welch averaged periodogram log-log slope regression (dB / octave).
 *   White noise ->  0.00 dB/oct
 *   Pink noise  -> -3.01 dB/oct
 *   Brown noise -> -6.02 dB/oct
 */
export function estimateLogPsdSlopeDbPerOct(
  samples,
  sr = SR,
  fLo = 250.0,
  fHi = 10000.0,
  nfft = 2048,
) {
  const win = new Float64Array(nfft);
  let winPow = 0.0;
  for (let n = 0; n < nfft; n++) {
    const w = 0.5 - 0.5 * Math.cos((TAU * n) / (nfft - 1));
    win[n] = w;
    winPow += w * w;
  }
  const half = nfft >> 1;
  const psd = new Float64Array(half + 1);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  let segs = 0;
  for (let off = 0; off + nfft <= samples.length; off += half) {
    for (let n = 0; n < nfft; n++) {
      re[n] = samples[off + n] * win[n];
      im[n] = 0.0;
    }
    fftRadix2(re, im);
    for (let k = 0; k <= half; k++) {
      psd[k] += re[k] * re[k] + im[k] * im[k];
    }
    segs++;
  }
  if (segs === 0) throw new Error("Signal shorter than Welch FFT window");
  const norm = 1.0 / (segs * sr * winPow);
  const xs = [];
  const ys = [];
  for (let k = 1; k <= half; k++) {
    const hz = (k * sr) / nfft;
    if (hz >= fLo && hz <= fHi) {
      xs.push(Math.log2(hz));
      ys.push(10.0 * Math.log10(Math.max(1e-24, psd[k] * norm)));
    }
  }
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0.0;
  let den = 0.0;
  let ssTot = 0.0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    den += dx * dx;
    ssTot += dy * dy;
  }
  const slopeDbPerOct = num / Math.max(1e-18, den);
  const intercept = my - slopeDbPerOct * mx;
  let ssRes = 0.0;
  for (let i = 0; i < n; i++) {
    const err = ys[i] - (slopeDbPerOct * xs[i] + intercept);
    ssRes += err * err;
  }
  const r2 = 1.0 - ssRes / Math.max(1e-18, ssTot);
  return { slopeDbPerOct, intercept, r2, segments: segs, bins: n };
}

function countDiffBytes(a, b) {
  const n = Math.max(a.length, b.length);
  let d = 0;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d;
}

/**
 * Compare quotient projection byte diffs across DM02 (8 B), FS01/132 (132 B),
 * and FS01/52 (52 B) to expose their exact distinct kernels.
 */
export function compareProjectionKernels(framesA, framesB) {
  const dm02Diff = countDiffBytes(projectAkinaDm02(framesA).bytes, projectAkinaDm02(framesB).bytes);
  const fs01_132Diff = countDiffBytes(projectFs01_132(framesA), projectFs01_132(framesB));
  const fs01_52Diff = countDiffBytes(projectFs01_52(framesA), projectFs01_52(framesB));
  return {
    dm02Diff,
    fs01_132Diff,
    fs01_52Diff,
    inBothKernels: dm02Diff === 0 && fs01_132Diff === 0 && fs01_52Diff === 0,
    dm02BlindOnly: dm02Diff === 0 && (fs01_132Diff > 0 || fs01_52Diff > 0),
    fs01BlindOnly: fs01_132Diff === 0 && fs01_52Diff === 0 && dm02Diff > 0,
  };
}

/**
 * Compute spectral centroid (Hz) of a 141-lane frame's positive linear power density.
 */
export function spectralCentroidHz(frame) {
  let num = 0.0;
  let den = 0.0;
  for (let k = 0; k < N_ENV; k++) {
    const f = k * BIN_HZ;
    const p = 10.0 ** (0.1 * frame.row[k]);
    num += f * p;
    den += p;
  }
  return num / Math.max(1e-18, den);
}
