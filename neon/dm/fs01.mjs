/**
 * neon/dm/fs01.mjs — Pure FS01/132 Operator Projection & Sparkless v2 Output Line
 *
 * Adapted directly from poidowl/genesis@16d86f7 (concepts/genesis/operators/fs01.mjs).
 * Zero post-hoc EQ, zero staircase envelope patches, zero manual pause floor.
 * Exact pre-quantization energy conservation: P_harm + P_noise === 10^(0.1 * LEVEL).
 *
 * Physical harmonic-to-silk crossover:
 *   Below ~1.6 kHz on voiced frames, harmonics remain crystal-pure (HNR ~ 19-21 dB);
 *   above ~1.6 kHz, stochastic vocal-tract-shaped silk breath smoothly blends in so
 *   upper formants (2-8 kHz) glow with living breath instead of metallic harmonic buzz.
 */

import sparkless132 from "./sparkless132.cjs";
import { BIN_HZ, HOP, N_ENV, SR } from "./algebra.mjs";

export const FS01_SR = SR;
export const FS01_HOP = HOP;
export const FS01_HEADER_BYTES = 16;
export const FS01_ROW_BYTES = 132;
export const FS01_ATOMS = 24;
export const FS01_RES_BANDS = 36;

const TAU = 2 * Math.PI;
const GOLDEN_CYCLE = (3 - Math.sqrt(5)) / 2;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (x, lo, hi) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const qLevel = (x) => clamp(even(210 + 40 * Math.log10(Math.max(x, 1e-12))), 0, 255);

export function linearAt(arr, pos, length = arr.length) {
  const t = clamp(pos, 0, length - 1);
  const a = Math.min(length - 2, Math.floor(t));
  return arr[a] + (arr[a + 1] - arr[a]) * (t - a);
}

/**
 * Voicing-aware harmonic-to-silk-air partition shared identically by both
 * `partitionFramePower` and `projectFs01_132` (guaranteeing exact <1e-12 energy conservation).
 */
export function makeAperiodicShare(aper) {
  const voiceDeg = clamp(1 - aper[0] * 1.4, 0, 1);
  return (f) => {
    const raw = linearAt(aper, f / 3000) ** 2;
    if (voiceDeg <= 0.05) return raw;
    const bandGate = 0.005 + 0.995 * smoothstep(f, 1500, 4400);
    return voiceDeg * (raw * bandGate) + (1 - voiceDeg) * raw;
  };
}

// Minimum-phase response from 129-point log magnitude (real cepstrum)
const COS256 = Float64Array.from({ length: 256 }, (_, k) => Math.cos((TAU * k) / 256));
const SIN256 = Float64Array.from({ length: 256 }, (_, k) => Math.sin((TAU * k) / 256));

export function minPhase129(env129) {
  const c = new Float64Array(128);
  for (let n = 1; n < 128; n++) {
    let a = env129[0] + (n & 1 ? -1 : 1) * env129[128];
    for (let k = 1; k < 128; k++) a += 2 * env129[k] * COS256[(k * n) & 255];
    c[n] = (a * Math.LN10) / (20 * 128);
  }
  const phi = new Float64Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    let x = 0;
    for (let n = 1; n < 128; n++) x -= c[n] * SIN256[(n * k) & 255];
    phi[k] = x;
  }
  return phi;
}

const EDGES_36 = Array.from({ length: FS01_RES_BANDS + 1 }, (_, i) =>
  Math.ceil((400 * 30 ** (i / FS01_RES_BANDS) - 200) / 50),
);

function bandPowers(hz, density, share, resEdges = EDGES_36) {
  const harmPowers = new Array(FS01_ATOMS);
  let rawSum = 0;
  for (let k = 0; k < FS01_ATOMS; k++) {
    const freq = (k + 1) * hz;
    const p = freq >= 12000 ? 0 : density(freq) * hz * (1 - share(freq));
    harmPowers[k] = p;
    rawSum += p;
  }

  const nBands = resEdges.length - 1;
  const noisePowers = new Array(nBands);
  for (let b = 0; b < nBands; b++) {
    let p = 0;
    for (let k = resEdges[b]; k < resEdges[b + 1]; k++) {
      const f = k * 50;
      p += 50 * density(f) * (f <= (FS01_ATOMS + 0.5) * hz ? share(f) : 1);
    }
    noisePowers[b] = p;
    rawSum += p;
  }
  return { harmPowers, noisePowers, rawSum };
}

/**
 * Pre-quantization harmonic vs stochastic power partition for one frame.
 */
export function partitionFramePower(frame, resEdges = EDGES_36) {
  const { row, hz } = frame;
  const envelope = row.slice(0, N_ENV);
  const density = (f) => 10 ** (0.1 * linearAt(envelope, f / BIN_HZ));
  const aper = row.slice(129, 134).map((q) => clamp(q, 0, 1));
  const share = makeAperiodicShare(aper);

  const { harmPowers, noisePowers } = bandPowers(hz, density, share, resEdges);
  const harmSum = harmPowers.reduce((a, b) => a + b, 0);
  const noiseSum = noisePowers.reduce((a, b) => a + b, 0);
  const targetBudget = 10 ** (0.1 * row[140]);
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
  let maxRelError = 0;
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

export function createPacket(nFrames) {
  const code = new Uint8Array(FS01_HEADER_BYTES + FS01_ROW_BYTES * nFrames);
  const view = new DataView(code.buffer);
  code.set([70, 83, 48, 49]); // "FS01"
  view.setUint32(4, SR, true);
  view.setUint32(8, HOP * nFrames, true);
  view.setUint32(12, nFrames, true);

  function write(i, hz, levelDb, env, share, phaseCycles) {
    const off = FS01_HEADER_BYTES + i * FS01_ROW_BYTES;
    const density = (f) => 10 ** (0.1 * linearAt(env, f / BIN_HZ, N_ENV));
    const { harmPowers, noisePowers, rawSum } = bandPowers(hz, density, share);
    const budget = 10 ** (0.1 * levelDb) / Math.max(1e-16, rawSum);
    for (let k = 0; k < FS01_ATOMS; k++) {
      const level = qLevel(Math.sqrt(2 * harmPowers[k] * budget));
      if (!level) continue;
      const freq = hz * (k + 1);
      const idx = off + 4 * k;
      view.setUint16(idx, even(freq * 4), true);
      code[idx + 2] = level;
      code[idx + 3] = even(256 * phaseCycles(k + 1, freq)) & 255;
    }
    for (let b = 0; b < FS01_RES_BANDS; b++) {
      code[off + 4 * FS01_ATOMS + b] = qLevel(Math.sqrt(noisePowers[b] * budget));
    }
  }
  return { code, write };
}

/**
 * Project canonical / vessel-transformed Genesis frames onto FS01/132.
 * Locks H1 phase continuously via relative minimum phase (phi - h*phiH1),
 * preserves LF glottal asymmetry on H1..H3, and applies Schroeder quadratic
 * dispersion on H4..H24 to eliminate high-frequency impulse buzz without EQ.
 */
export function projectFs01_132(frames, opts = {}) {
  const disperseHighPhase = opts.disperseHighPhase ?? true;
  const { code, write } = createPacket(frames.length);
  let angle = 0;
  let prev = 0;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!frame) {
      angle = 0;
      prev = 0;
      continue;
    }
    const { row, hz } = frame;
    if (row.length !== 141 || !row.every(Number.isFinite)) {
      throw new RangeError("Invalid acoustic state");
    }
    if (!(hz >= 60 && hz <= 900)) {
      throw new RangeError(`Pitch out of FS01 range: ${hz}`);
    }
    if (prev) angle = (angle + 0.005 * (prev + hz)) % 1;
    prev = hz;
    const phi = minPhase129(row);
    const phiH1 = linearAt(phi, hz / BIN_HZ);
    const aper = row.slice(129, 134).map((q) => clamp(q, 0, 1));
    write(
      i,
      hz,
      row[140],
      row,
      makeAperiodicShare(aper),
      (h, freq) => {
        const relMp = h <= 7 ? (linearAt(phi, freq / BIN_HZ) - h * phiH1) / TAU : 0;
        const disp = !disperseHighPhase
          ? 0
          : h <= 3
            ? (0.37 * (h - 1)) / TAU
            : 0.5 * (h - 3) * (h - 2) * GOLDEN_CYCLE;
        return angle * h + 0.25 * relMp + disp;
      },
    );
  }
  return code;
}

/**
 * Render a 132-byte FS01 packet via unmodified Sparkless v2 (`sparkless132.cjs`).
 */
export function renderSparkless132(bytes, opts = {}) {
  return sparkless132(bytes, {
    glottalDepth: 0.52,
    plosiveGuard: false,
    fricativeGuard: true,
    residualScale: 1,
    seed: 108,
    ...opts,
  });
}
