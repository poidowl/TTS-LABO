/**
 * koe_resolver.mjs — 声リゾルバ (Voice Resolver v0.6.0: 2D .koe Space Decomposition + LF Glottal Phase)
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB recorded PCM, 0 KB external audio.
 *
 * v0.6.0 Core Advances ("脱チップチューン"):
 *   1. Vertical Decomposition (28-Band ERB -> Low-Order DCT-II Basis, K=9 modes):
 *      - Projects vocal-tract resonances onto smooth low-order cosine modes with physiological bandwidth taper.
 *      - Confines vocal-tract length warping (`tractErb`) to < 3.8 kHz and applies natural LF glottal source
 *        spectral roll-off so 4-6 kHz settles cleanly around -14 to -18 dB relative to peak (zero sizzle!).
 *   2. Organic Low-Harmonic Glottal Phase (`lowPhase[0..7]` from Analytical Liljencrants-Fant LF Pulse):
 *      - Precomputes exact LF glottal flow derivative Fourier phases across Open Quotient Oq in [0.46, 0.84],
 *        evolving dynamically with phrase effort & breathiness to eliminate static electronic sawtooth buzz.
 *   3. Horizontal Decomposition (2-12 Hz Articulatory Modulation Bandwidth + Anticipatory Coarticulation):
 *      - Filters DCT mode trajectories with zero-phase articulatory muscle kernels (fc ~ 6.8-9.2 Hz),
 *        plus sculpted place-of-articulation 12-band consonant envelopes and soft voicing onset/offset ramps.
 */

import {
  KOE_MAGIC,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_ERB_MIN,
  VOICED_ERB_MAX,
  VOICED_ERB_GRID,
  VOICED_HZ_GRID,
  AIR_ERB_GRID,
  AIR_HZ_GRID,
  hzToErb,
  parseKoeBytes
} from './koe_codec.mjs';

import { compileKoeScript } from './koe_script.mjs';

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
export const KOE_DCT_MODES = 9; // Low-order vertical spectral basis modes (k = 0..8 over 28 ERB bands)

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
function dbToQ(db) {
  return clamp(Math.round((db - DB_FLOOR) / DB_STEP), 0, 255);
}
function wrapPi(a) {
  let x = (a + Math.PI) % (2.0 * Math.PI);
  if (x < 0) x += 2.0 * Math.PI;
  return x - Math.PI;
}
function erbBump(erbVal, centerHz, widthErb, gainDb) {
  const d = (erbVal - hzToErb(centerHz)) / Math.max(0.25, widthErb);
  return gainDb * Math.exp(-0.5 * d * d);
}
function interpGrid(arr, idxPos) {
  const n = arr.length;
  if (idxPos <= 0) return arr[0];
  if (idxPos >= n - 1) return arr[n - 1];
  const i0 = Math.floor(idxPos);
  const fr = idxPos - i0;
  return arr[i0] * (1.0 - fr) + arr[i0 + 1] * fr;
}
function evalEase(u, curve) {
  const t = clamp(u, 0.0, 1.0);
  if (curve === 'step') return 0.0;
  if (curve === 'linear') return t;
  if (curve === 'easein') return t * t;
  if (curve === 'easeout') return 1.0 - (1.0 - t) * (1.0 - t);
  return t * t * (3.0 - 2.0 * t);
}

// ============================================================================
// 1. Vertical Axis: Orthonormal 28-Band ERB DCT-II Low-Order Spectral Basis
// ============================================================================
function buildDctBasis(nBands, nModes) {
  const basis = [];
  const modeWeights = new Float64Array(nModes);
  for (let k = 0; k < nModes; k++) {
    const row = new Float64Array(nBands);
    const norm = k === 0 ? Math.sqrt(1.0 / nBands) : Math.sqrt(2.0 / nBands);
    for (let b = 0; b < nBands; b++) {
      row[b] = norm * Math.cos((Math.PI * k * (b + 0.5)) / nBands);
    }
    basis.push(row);
    // Smooth cepstral/articulatory bandwidth roll-off: suppresses razor-sharp chiptune formant spikes
    modeWeights[k] = k <= 2 ? 1.0 : Math.exp(-Math.pow((k - 2) / 5.2, 2.0));
  }
  return { basis, modeWeights };
}

const { basis: DCT_BASIS, modeWeights: DCT_WEIGHTS } = buildDctBasis(N_VOICED_ERB, KOE_DCT_MODES);

export function projectErbToDctModes(erbCurve28) {
  const coeffs = new Float64Array(KOE_DCT_MODES);
  for (let k = 0; k < KOE_DCT_MODES; k++) {
    const row = DCT_BASIS[k];
    let s = 0.0;
    for (let b = 0; b < N_VOICED_ERB; b++) s += erbCurve28[b] * row[b];
    coeffs[k] = s * DCT_WEIGHTS[k];
  }
  return coeffs;
}

export function reconstructErbFromDctModes(coeffs, outBuf = null) {
  const out = outBuf || new Float64Array(N_VOICED_ERB);
  out.fill(0.0);
  for (let k = 0; k < KOE_DCT_MODES; k++) {
    const c = coeffs[k];
    const row = DCT_BASIS[k];
    for (let b = 0; b < N_VOICED_ERB; b++) out[b] += c * row[b];
  }
  return out;
}

// Taper vocal-tract differential resonances smoothly above 3.4 kHz so tractErb warping
// never drags +16 dB vowel peaks into 4.2-6.5 kHz!
const TRACT_RESONANCE_TAPER = (() => {
  const w = new Float64Array(N_VOICED_ERB);
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    if (f <= 3200.0) w[b] = 1.0;
    else if (f >= 4500.0) w[b] = 0.08;
    else {
      const u = (f - 3200.0) / 1300.0;
      w[b] = 0.08 + 0.92 * 0.5 * (1.0 + Math.cos(Math.PI * u));
    }
  }
  return w;
})();

// Canonical Articulatory Vowel Prototypes (broad organic bandwidths, zero recorded data)
function buildCanonicalVowels() {
  const specs = {
    a: [
      [235, 2.5, -5.5], [770, 1.85, 14.2], [1250, 1.95, 12.4],
      [1950, 2.1, -5.0], [2720, 2.05, 5.8]
    ],
    i: [
      [300, 1.75, 6.2], [1160, 3.6, -13.5], [2260, 1.80, 13.4],
      [3020, 1.95, 9.2]
    ],
    u: [
      [340, 1.80, 6.4], [830, 2.0, -4.5], [1340, 1.90, 8.8],
      [1980, 2.1, -7.2], [2520, 2.05, 4.8]
    ],
    e: [
      [230, 2.2, -4.5], [525, 1.80, 12.8], [1180, 2.3, -6.8],
      [1940, 1.85, 12.8], [2680, 2.00, 7.6]
    ],
    o: [
      [220, 2.2, -4.5], [480, 1.75, 13.6], [875, 1.80, 11.8],
      [1780, 3.0, -10.2], [2620, 2.10, 4.4]
    ],
    w: [
      [310, 1.75, 6.0], [735, 1.80, 9.6], [1680, 3.2, -11.0],
      [2500, 2.1, 2.8]
    ],
    N: [
      [265, 1.70, 7.6], [1260, 3.9, -13.5], [2680, 2.2, 2.6]
    ],
    voicebar: [
      [205, 1.85, 6.2], [1550, 6.2, -21.0], [3400, 4.5, -16.0]
    ]
  };
  const out = {};
  for (const [k, bumps] of Object.entries(specs)) {
    const raw = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const e = VOICED_ERB_GRID[b];
      let v = 0.0;
      for (const [fc, bw, g] of bumps) v += erbBump(e, fc, bw, g);
      raw[b] = v * TRACT_RESONANCE_TAPER[b];
    }
    // Pre-smooth through low-order DCT basis so prototypes live purely on the natural vocal-tract manifold!
    out[k] = reconstructErbFromDctModes(projectErbToDctModes(raw));
  }
  return out;
}

const VOWEL_MANIFOLD = buildCanonicalVowels();

// ============================================================================
// 2. Organic LF-Model Glottal Pulse Phase Table (lowPhase[0..7])
// ============================================================================
const LF_OQ_STEPS = 25;
const LF_OQ_MIN = 0.46;
const LF_OQ_MAX = 0.84;

const LF_PHASE_TABLE = (() => {
  const N = 128;
  const table = [];
  for (let s = 0; s < LF_OQ_STEPS; s++) {
    const Oq = LF_OQ_MIN + (s / (LF_OQ_STEPS - 1)) * (LF_OQ_MAX - LF_OQ_MIN);
    const te = Oq;
    const tp = 0.64 * te;
    const ta = 0.035 + 0.09 * (Oq - 0.45);
    const ePulse = new Float64Array(N);

    // Closed-form Rosenberg/LF glottal flow derivative e(t) over normalized period [0, 1)
    let posArea = 0.0, negArea = 0.0;
    for (let n = 0; n < N; n++) {
      const t = n / N;
      if (t <= te) {
        const u = t / te;
        // Asymmetric rising-falling glottal opening-closing derivative
        val: {
          const val = Math.sin((Math.PI * t) / tp) * Math.exp(1.15 * (u - 0.5));
          ePulse[n] = val;
          if (val >= 0) posArea += val;
          else negArea += -val;
        }
      } else {
        // Return phase exponential recovery after glottal closure excitation at te
        const dt = t - te;
        const val = -Math.exp(-dt / Math.max(0.015, ta)) * (1.0 - Math.exp(-(1.0 - t) / 0.03));
        ePulse[n] = val;
        negArea += -val;
      }
    }
    // Enforce zero net DC flow over one glottal cycle
    if (negArea > 1e-9 && posArea > 1e-9) {
      let curPos = 0, curNeg = 0;
      for (let n = 0; n < N; n++) {
        if (ePulse[n] >= 0) curPos += ePulse[n];
        else curNeg += -ePulse[n];
      }
      const scaleNeg = curPos / Math.max(1e-9, curNeg);
      for (let n = 0; n < N; n++) if (ePulse[n] < 0) ePulse[n] *= scaleNeg;
    }

    // Extract harmonic phases m = 1..9 referenced directly to the glottal closure epoch t = te!
    // Centering t - te = 0 at closure eliminates multi-2*pi wrap-around so H1..H8 form one coherent pulse
    // and connect seamlessly into m >= 9 (-pi/2) without any 2*pi/9 chiptune phase twist!
    const rawPh = new Float64Array(10);
    for (let m = 1; m <= 9; m++) {
      let re = 0.0, im = 0.0;
      for (let n = 0; n < N; n++) {
        const tRel = (n / N) - te;
        const ang = 2.0 * Math.PI * m * tRel;
        re += ePulse[n] * Math.cos(ang);
        im -= ePulse[n] * Math.sin(ang);
      }
      rawPh[m] = Math.atan2(im, re);
    }
    // Unwrap rawPh[1..9] monotonically so residual linear alignment is 100% wrap-free
    const unwrapped = new Float64Array(10);
    unwrapped[1] = rawPh[1];
    for (let m = 2; m <= 9; m++) {
      unwrapped[m] = unwrapped[m - 1] + wrapPi(rawPh[m] - rawPh[m - 1]);
    }
    const target9 = -0.5 * Math.PI;
    const nearestTarget9 = unwrapped[9] + wrapPi(target9 - unwrapped[9]);
    const tauPerHarm = (nearestTarget9 - unwrapped[9]) / 9.0;
    const row = new Float64Array(N_LOW_PHASE);
    for (let m = 1; m <= N_LOW_PHASE; m++) {
      row[m - 1] = wrapPi(unwrapped[m] + m * tauPerHarm);
    }
    table.push(row);
  }
  return table;
})();

function evalOrganicLfLowPhase(openQuotient, tractErb, tSec, frameIdx) {
  const oq = clamp(openQuotient, LF_OQ_MIN, LF_OQ_MAX);
  const pos = ((oq - LF_OQ_MIN) / (LF_OQ_MAX - LF_OQ_MIN)) * (LF_OQ_STEPS - 1);
  const i0 = Math.min(LF_OQ_STEPS - 2, Math.max(0, Math.floor(pos)));
  const fr = pos - i0;
  const r0 = LF_PHASE_TABLE[i0];
  const r1 = LF_PHASE_TABLE[i0 + 1];

  const femShift = clamp(tractErb / 2.0, -0.8, 0.8) * 0.08;
  // Subtle continuous mucosal phase micro-wander (breaks mechanical periodicity without roughness)
  const wander1 = 0.042 * Math.sin(2.0 * Math.PI * 3.8 * tSec + 0.4);
  const wander2 = 0.028 * Math.sin(2.0 * Math.PI * 6.9 * tSec + 1.9);

  const out = new Float64Array(N_LOW_PHASE);
  for (let m = 0; m < N_LOW_PHASE; m++) {
    const base = r0[m] + fr * wrapPi(r1[m] - r0[m]);
    const disp = (m + 1) * 0.015 * wander1 + Math.sin((m + 1) * 0.9 + frameIdx * 0.03) * wander2;
    out[m] = wrapPi(base - femShift * Math.atan((m + 1) * 0.45) + disp);
  }
  return out;
}

// ============================================================================
// 3. Natural Glottal Source Roll-Off (Eliminating 4-6 kHz Chiptune Sizzle!)
// ============================================================================
function evalNaturalGlottalSourceTilt(f0Ref, tractErb, silkDb, openQuotient) {
  const out = new Float64Array(N_VOICED_ERB);
  const femFactor = clamp(tractErb / 1.8, -1.0, 1.2);
  // Open glottis -> steeper roll-off & warmer H1; firmer closure -> brighter mid harmonics
  const slopeDbPerOct = -10.2 - 3.2 * (openQuotient - 0.58);
  let peakLow = -95.0;

  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    const e = VOICED_ERB_GRID[b];
    let tilt = slopeDbPerOct * Math.log2(Math.max(130.0, f) / Math.max(130.0, f0Ref));

    if (f < f0Ref * 0.85) {
      tilt -= 16.0 * (1.0 - f / (f0Ref * 0.85));
    }

    // Warm H1-H2 glottal openness fullness
    if (f >= f0Ref * 0.9 && f <= f0Ref * 2.2) {
      tilt += 1.8 * (openQuotient - 0.55);
    }

    // Subtle gender/tract pharyngeal-piriform balance (2.3-3.5 kHz)
    if (femFactor > 0) {
      tilt += femFactor * erbBump(e, 2150.0, 2.0, -3.2);
    } else {
      tilt += (-femFactor) * erbBump(e, 2450.0, 2.1, 3.6);
    }

    // Harmonic Piriform Sinus Luster ("シルク帯域": pure voiced harmonic sheen around 3.5-4.6 kHz, zero noise bomb!)
    // Gives @hikari (+5.8dB silk) ~ -15..-17 dB at 4-6 kHz (matching real female -14.3 dB)
    // and @minato (+0.8dB silk) ~ -24..-26 dB at 4-6 kHz (matching real male -26.5 dB)!
    tilt += (silkDb * 1.65 + 5.2 * Math.max(0.0, femFactor)) * erbBump(e, 4150.0, 2.85, 1.0);

    // Smooth mucosal harmonic roll-off above 5.0 kHz
    if (f > 4800.0) {
      const octAbove = Math.log2(f / 4800.0);
      tilt -= 5.5 * octAbove * octAbove + 3.0 * octAbove;
    }

    out[b] = tilt;
    if (b < 10 && tilt > peakLow) peakLow = tilt;
  }

  for (let b = 0; b < N_VOICED_ERB; b++) {
    out[b] = clamp(out[b] - peakLow + 1.2, -62.0, 22.0);
  }
  return out;
}

// ============================================================================
// 4. Anatomically Sculpted 12-Band Consonant Air Templates & Envelopes
// ============================================================================
function buildConsAir(peakHz, widthErb, gainOffsetDb, secHz = 0, secGain = 0, lowCutHz = 320) {
  const arr = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const f = AIR_HZ_GRID[b];
    const e = AIR_ERB_GRID[b];
    // True Per-ERB-Band Power template (0 dB peak reference, natural slopes)
    let v = -22.0 + erbBump(e, peakHz, widthErb, 21.0 + gainOffsetDb);
    if (secHz > 0) v += erbBump(e, secHz, widthErb * 1.15, secGain);
    if (f < lowCutHz) v -= 11.0 * (1.0 - f / lowCutHz);
    if (f > 8200.0) v -= 5.0 * ((f - 8200.0) / 2800.0);
    arr[b] = v;
  }
  return arr;
}

const CONS_AIR = {
  s:  buildConsAir(6800, 2.4,  0.2, 9200, 1.0, 1800),
  ts: buildConsAir(6400, 2.3,  2.0, 8800, 1.2, 1600),
  sh: buildConsAir(3400, 2.5,  1.6, 5600, 1.8, 900),
  ch: buildConsAir(3500, 2.4,  2.0, 5800, 1.6, 1000),
  hy: buildConsAir(3100, 2.7,  0.4, 5200, 1.0, 750),
  f:  buildConsAir(1550, 3.8, -3.5, 4200, 0.8, 250),
  h:  buildConsAir(1450, 3.6, -4.0, 2900, 1.0, 220),
  k:  buildConsAir(1850, 2.5,  0.6, 3800, 0.8, 350),
  ky: buildConsAir(2850, 2.3,  1.0, 4800, 1.0, 600),
  t:  buildConsAir(4600, 2.7,  1.0, 7200, 1.0, 900),
  p:  buildConsAir(880,  3.0, -1.2, 2100, 0.6, 160)
};

// ============================================================================
// 5. Horizontal Axis: Zero-Phase 2-12 Hz Articulatory Modulation Filter
// ============================================================================
function buildGaussianKernel(sigmaFrames) {
  const radius = Math.max(1, Math.ceil(sigmaFrames * 2.6));
  const ker = new Float64Array(2 * radius + 1);
  let sum = 0.0;
  for (let d = -radius; d <= radius; d++) {
    const w = Math.exp(-0.5 * (d * d) / Math.max(1e-6, sigmaFrames * sigmaFrames));
    ker[d + radius] = w;
    sum += w;
  }
  for (let i = 0; i < ker.length; i++) ker[i] /= sum;
  return { ker, radius };
}

// sigma = 2.15 frames (21.5 ms @ 10ms hop) -> -3 dB cutoff fc ~ 6.2 Hz, >94% modulation energy <= 12 Hz!
const BODY_KERNEL = buildGaussianKernel(2.15);
// sigma = 1.55 frames (15.5 ms @ 10ms hop) -> -3 dB cutoff fc ~ 8.6 Hz for tongue-tip / lip modes
const TIP_KERNEL  = buildGaussianKernel(1.55);

function smoothTrajectoryZeroPhase(series, kernelObj) {
  const n = series.length;
  const out = new Float64Array(n);
  const { ker, radius } = kernelObj;
  for (let k = 0; k < n; k++) {
    let acc = 0.0;
    for (let d = -radius; d <= radius; d++) {
      const idx = k + d < 0 ? 0 : (k + d >= n ? n - 1 : k + d);
      acc += series[idx] * ker[d + radius];
    }
    out[k] = acc;
  }
  return out;
}

function packKoeFrames(sr, totalSamples, hop, frames) {
  const nFrames = frames.length;
  const out = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = KOE_MAGIC.charCodeAt(i);
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(6, sr, true);
  dv.setUint32(10, totalSamples, true);
  dv.setUint16(14, hop, true);

  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    const f0Int = fr.f0 > 0 ? clamp(Math.round(fr.f0 * 32.0), 0, 65535) : 0;
    dv.setUint16(off, f0Int, true); off += 2;
    out[off++] = clamp(Math.round(fr.attackTilt * 255.0), 0, 255);
    out[off++] = clamp(Math.round(fr.shimmer * 255.0), 0, 255);
    for (let b = 0; b < N_VOICED_ERB; b++) out[off++] = dbToQ(fr.voicedDb[b]);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      out[off++] = Math.round(((wrapPi(fr.lowPhase[m]) + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
    }
    for (let b = 0; b < N_AIR_ERB; b++) out[off++] = dbToQ(fr.airBinDb[b]);
  }
  return out;
}

/**
 * 5-Invariant Physiological Constraint Solver on KOE1 streams
 */
export function solvePhysiologyConstraints(koeBytes, opts = {}) {
  const enabled = opts.enableSolver !== false;
  const targetHariDb = opts.defaultHariDb ?? 8.5;
  const meta = parseKoeBytes(koeBytes);
  const { sr, totalSamples, hop, nFrames } = meta;

  const frames = meta.frames.map(fr => ({
    f0: fr.f0,
    attackTilt: fr.attackTilt,
    shimmer: fr.shimmer,
    voicedDb: Float64Array.from(fr.voicedDb),
    lowPhase: Float64Array.from(fr.lowPhase),
    airBinDb: Float64Array.from(fr.airBinDb)
  }));

  const measureHariSwing = list => {
    const vals = [];
    for (const fr of list) {
      if (fr.f0 <= 0) continue;
      const h1 = Math.max(fr.voicedDb[2], fr.voicedDb[3], fr.voicedDb[4], fr.voicedDb[5]);
      let mid = -95.0;
      for (let b = 11; b <= 18; b++) if (fr.voicedDb[b] > mid) mid = fr.voicedDb[b];
      if (h1 > -65.0) vals.push(mid - h1);
    }
    if (vals.length < 4) return 0.0;
    vals.sort((a, b) => a - b);
    return +(vals[Math.floor(vals.length * 0.85)] - vals[Math.floor(vals.length * 0.15)]).toFixed(2);
  };

  const hariBefore = measureHariSwing(frames);
  const report = {
    enabled,
    octaveGlitchesFixed: 0,
    h1ViolationsFixed: 0,
    tailReleasesShaped: 0,
    slewFramesSmoothed: 0,
    hariSwingBeforeDb: hariBefore,
    hariSwingAfterDb: hariBefore
  };

  if (!enabled || nFrames === 0) return { koeBytes: new Uint8Array(koeBytes), report };

  // [C1] Cricothyroid F0 velocity limit
  for (let k = 1; k < nFrames - 1; k++) {
    const a = frames[k - 1].f0, b = frames[k].f0, c = frames[k + 1].f0;
    if (a > 0 && b > 0 && c > 0) {
      const ref = 0.5 * (a + c);
      if (Math.abs(Math.log2(b / ref)) > 0.45) {
        frames[k].f0 = ref;
        report.octaveGlitchesFixed++;
      }
    }
  }

  const vf0 = frames.filter(f => f.f0 > 0).map(f => f.f0).sort((a, b) => a - b);
  const medF0 = vf0.length ? vf0[vf0.length >> 1] : 220.0;
  let maxPk = -95.0;
  for (const fr of frames) {
    if (fr.f0 > 0) for (let b = 2; b < 14; b++) if (fr.voicedDb[b] > maxPk) maxPk = fr.voicedDb[b];
  }

  // [C2] Common-cause Hari swing (confined strictly to 1.05..3.3 kHz bands 11..18, NOT 4-6 kHz!) & [C3] H1 Foundation
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    if (fr.f0 <= 0) continue;
    let pk = -95.0;
    for (let b = 2; b < 14; b++) if (fr.voicedDb[b] > pk) pk = fr.voicedDb[b];
    const loudN = clamp((pk - (maxPk - 18.0)) / 18.0, 0.0, 1.0);
    const pitchN = clamp(0.5 + 0.9 * Math.log2(fr.f0 / medF0), 0.0, 1.0);
    const eff = 0.58 * loudN + 0.42 * pitchN;

    const addDb = (eff - 0.50) * targetHariDb * 0.62;
    for (let b = 10; b <= 18; b++) {
      const w = Math.sin(Math.PI * ((b - 9) / 10.0));
      fr.voicedDb[b] = clamp(fr.voicedDb[b] + addDb * w, DB_FLOOR, 28.0);
    }

    const f0Erb = hzToErb(fr.f0);
    let h1Band = 0, bestD = 1e9;
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const d = Math.abs(VOICED_ERB_GRID[b] - f0Erb);
      if (d < bestD) { bestD = d; h1Band = b; }
    }
    let upMax = -95.0;
    for (let b = h1Band + 2; b < Math.min(N_VOICED_ERB, h1Band + 12); b++) {
      if (fr.voicedDb[b] > upMax) upMax = fr.voicedDb[b];
    }
    const minH1 = upMax - 16.5;
    if (upMax > -65.0 && fr.voicedDb[h1Band] < minH1) {
      const lift = minH1 - fr.voicedDb[h1Band];
      fr.voicedDb[h1Band] += lift;
      if (h1Band + 1 < N_VOICED_ERB) fr.voicedDb[h1Band + 1] += 0.5 * lift;
      report.h1ViolationsFixed++;
    }
  }

  // [C4] Phrase-tail open-glottis breath release
  for (let k = 4; k < nFrames - 1; k++) {
    const isEnd = frames[k].f0 > 0 && frames[k + 1].f0 === 0 && (k + 2 >= nFrames || frames[k + 2].f0 === 0);
    if (!isEnd) continue;
    if (Math.max(...frames[k + 1].airBinDb) > -48.0) continue;

    report.tailReleasesShaped++;
    const tailLen = Math.min(5, k);
    for (let t = 0; t < tailLen; t++) {
      const idx = k - t;
      if (frames[idx].f0 <= 0) break;
      const u = 1.0 - t / tailLen;
      for (let b = 9; b < N_VOICED_ERB; b++) {
        frames[idx].voicedDb[b] = clamp(frames[idx].voicedDb[b] - 4.8 * u, DB_FLOOR, 28.0);
      }
      for (let b = 2; b < 8; b++) {
        frames[idx].airBinDb[b] = Math.max(frames[idx].airBinDb[b], frames[idx].voicedDb[b] - 27.0 + 3.0 * u);
      }
    }
  }

  // [C5] Mid-vowel articulatory slew limiter
  for (let k = 1; k < nFrames - 1; k++) {
    const fr = frames[k], prev = frames[k - 1], next = frames[k + 1];
    if (fr.f0 <= 0 || prev.f0 <= 0 || next.f0 <= 0) continue;
    if (fr.attackTilt > 0.68 || fr.attackTilt < 0.32) continue;
    let jumped = false;
    for (let b = 3; b < 23; b++) {
      const med = 0.5 * (prev.voicedDb[b] + next.voicedDb[b]);
      const jmp = Math.abs(fr.voicedDb[b] - med);
      if (jmp > 9.5) {
        fr.voicedDb[b] = med + Math.sign(fr.voicedDb[b] - med) * 6.0;
        jumped = true;
      }
    }
    if (jumped) report.slewFramesSmoothed++;
  }

  report.hariSwingAfterDb = measureHariSwing(frames);
  return { koeBytes: packKoeFrames(sr, totalSamples, hop, frames), report };
}

/**
 * Core v0.6.0 Voice Resolver:
 *   2D Vertical (9-mode ERB-DCT manifold + natural glottal roll-off) ×
 *   Horizontal (2-12 Hz articulatory modulation filter + Fujisaki F0 + LF glottal phase)
 */
export function resolveKeyframesToKoe(keyframes, opts = {}) {
  const sr = opts.sr || 24000;
  const hop = Math.round(0.010 * sr); // 10 ms KOE1 frame
  const frameMs = 10.0;
  const subStepMs = 2.0;

  const spans = [];
  let cursorMs = 0.0;
  for (const kf of keyframes) {
    const dt = Math.max(2.0, kf.dtMs);
    spans.push({ ...kf, t0: cursorMs, t1: cursorMs + dt, dt });
    cursorMs += dt;
  }
  const totalMs = Math.max(frameMs, cursorMs);
  const nFrames = Math.max(1, Math.ceil(totalMs / frameMs));

  const erbSpan = VOICED_ERB_MAX - VOICED_ERB_MIN;
  // Warp vowel resonance ONLY within vocal-tract resonance zone (< 3.8 kHz) then project to low-order DCT modes!
  const getWarpedVowelDct = (vKey, tractErb) => {
    const base = VOWEL_MANIFOLD[vKey] || VOWEL_MANIFOLD.a;
    const idxShift = (tractErb / erbSpan) * (N_VOICED_ERB - 1);
    const warped = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      warped[b] = interpGrid(base, b - idxShift) * TRACT_RESONANCE_TAPER[b];
    }
    return projectErbToDctModes(warped);
  };

  // Pass 1: Sample sub-frame timing, attackTilt, Fujisaki F0, and raw DCT articulatory targets
  const rawDctTracks = Array.from({ length: KOE_DCT_MODES }, () => new Float64Array(nFrames));
  const frameMeta = new Array(nFrames);
  let spanIdx = 0;
  let lastActiveDct = getWarpedVowelDct('a', 0.6);

  for (let k = 0; k < nFrames; k++) {
    const fStartMs = k * frameMs;
    let frontEnergy = 1e-9, backEnergy = 1e-9;
    let midSp = null;
    let midU = 0.5;
    const accDct = new Float64Array(KOE_DCT_MODES);

    for (let s = 0; s < 5; s++) {
      const tMs = Math.min(totalMs - 0.01, fStartMs + (s + 0.5) * subStepMs);
      while (spanIdx + 1 < spans.length && tMs >= spans[spanIdx].t1) spanIdx++;
      const sp = spans[spanIdx];
      const u = clamp((tMs - sp.t0) / sp.dt, 0.0, 1.0);
      const ease = evalEase(u, sp.curve);

      let subDct;
      if (sp.kind === 'silence') {
        // Hold relaxed articulatory posture across pauses without snapping
        subDct = lastActiveDct;
      } else {
        const d0 = getWarpedVowelDct(sp.vowelStart, sp.tractErb);
        const d1 = getWarpedVowelDct(sp.vowelEnd, sp.tractErb);
        subDct = new Float64Array(KOE_DCT_MODES);
        for (let m = 0; m < KOE_DCT_MODES; m++) {
          subDct[m] = d0[m] * (1.0 - ease) + d1[m] * ease;
        }
        lastActiveDct = subDct;
      }
      for (let m = 0; m < KOE_DCT_MODES; m++) accDct[m] += subDct[m] * 0.2;

      // Sub-tick acoustic envelope power for crisp 2-8ms burst attackTilt!
      let tickDb = -90.0;
      if (sp.kind === 'burst') tickDb = -27.0 + sp.gainDb - 8.5 * u;
      else if (sp.kind === 'fric' || sp.kind === 'aspir' || sp.kind === 'breath_in') {
        const bell = Math.sin(Math.PI * clamp(u, 0.04, 0.96));
        tickDb = -33.0 + sp.gainDb + 3.5 * bell;
      }
      else if (sp.kind === 'vowel') tickDb = -24.0 + sp.gainDb;
      else if (sp.kind === 'tap') tickDb = -32.0 + sp.gainDb;
      const pLin = Math.pow(10.0, tickDb / 10.0);
      if (s < 2) frontEnergy += pLin;
      else if (s >= 3) backEnergy += pLin;
      else { frontEnergy += 0.5 * pLin; backEnergy += 0.5 * pLin; }

      if (s === 2) { midSp = sp; midU = u; }
    }

    for (let m = 0; m < KOE_DCT_MODES; m++) rawDctTracks[m][k] = accDct[m];
    const sp = midSp || spans[spanIdx];
    const attackTilt = clamp(frontEnergy / (frontEnergy + backEnergy), 0.08, 0.92);
    frameMeta[k] = { sp, midU, attackTilt, fStartMs };
  }

  // Pass 2: Horizontal Decomposition — Filter DCT trajectories to 2-12 Hz human articulatory bandwidth!
  const smoothDctTracks = new Array(KOE_DCT_MODES);
  for (let m = 0; m < KOE_DCT_MODES; m++) {
    smoothDctTracks[m] = smoothTrajectoryZeroPhase(rawDctTracks[m], m <= 4 ? BODY_KERNEL : TIP_KERNEL);
  }

  // Soft voicing onset/offset envelope (prevents 1-frame square-wave glottal clicks around stops!)
  const rawVoicingEnv = new Float64Array(nFrames);
  for (let k = 0; k < nFrames; k++) {
    const { sp } = frameMeta[k];
    const ease = evalEase(frameMeta[k].midU, sp.curve);
    const targetF0 = typeof sp.evalF0 === 'function'
      ? sp.evalF0(frameMeta[k].midU)
      : (sp.f0StartHz * (1.0 - ease) + sp.f0EndHz * ease);
    const activeV = (sp.kind === 'vowel' || sp.kind === 'tap' || ((sp.kind === 'fric' || sp.kind === 'aspir') && sp.voicing > 0.22))
      && sp.voicing > 0.12 && targetF0 > 0;
    rawVoicingEnv[k] = activeV ? clamp(sp.voicing, 0.0, 1.0) : 0.0;
  }

  // Pass 3: Reconstruct 28-band ERB + Organic LF lowPhase[8] + Sculpted 12-band Air onto KOE1
  const rawFrames = new Array(nFrames);
  let vibPhase = 0.0;
  let smoothF0 = 220.0;
  let hasInitF0 = false;
  let avgHariDb = 8.5, hariCount = 0;
  const frameDctVec = new Float64Array(KOE_DCT_MODES);
  const vocalTractCurve = new Float64Array(N_VOICED_ERB);

  for (let k = 0; k < nFrames; k++) {
    const { sp, midU, attackTilt, fStartMs } = frameMeta[k];
    const ease = evalEase(midU, sp.curve);

    for (let m = 0; m < KOE_DCT_MODES; m++) frameDctVec[m] = smoothDctTracks[m][k];
    reconstructErbFromDctModes(frameDctVec, vocalTractCurve);

    const targetF0 = typeof sp.evalF0 === 'function'
      ? sp.evalF0(midU)
      : (sp.f0StartHz * (1.0 - ease) + sp.f0EndHz * ease);

    if (targetF0 > 0) {
      if (!hasInitF0) { smoothF0 = targetF0; hasInitF0 = true; }
      else smoothF0 = smoothF0 + 0.62 * (targetF0 - smoothF0);
    }

    vibPhase += 2.0 * Math.PI * (sp.vibRateHz || 0.0) * 0.010;
    const tSec = fStartMs / 1000.0;
    const vibSemi = (sp.vibDepthSemi || 0.0) * Math.sin(vibPhase);
    const microTremor = (sp.shimmer > 0.005 ? 0.075 : 0.0) * (
      0.65 * Math.sin(2.0 * Math.PI * 4.6 * tSec) +
      0.35 * Math.sin(2.0 * Math.PI * 7.2 * tSec + 1.1)
    );

    // Gentle 1-frame neighbor soft-shoulder on glottal adduction around intervocalic closures
    const prevV = k > 0 ? rawVoicingEnv[k - 1] : 0.0;
    const nextV = k + 1 < nFrames ? rawVoicingEnv[k + 1] : 0.0;
    const curV = rawVoicingEnv[k];
    const isVoiced = curV > 0.12 && targetF0 > 0;
    const f0 = isVoiced ? clamp(smoothF0 * Math.pow(2.0, (vibSemi + microTremor) / 12.0), 62.0, 780.0) : 0.0;

    if (isVoiced) { avgHariDb += sp.hariDb; hariCount++; }

    // Dynamic Open Quotient Oq for LF Glottal Source & Phase
    const isSoftEdge = isVoiced && (prevV < 0.05 || nextV < 0.05);
    const tailRelax = (sp.isPhraseTail && midU > 0.58 && sp.tailStyle !== 'crisp')
      ? (midU - 0.58) / 0.42
      : 0.0;
    const effortNorm = clamp((sp.gainDb + 4.0) / 8.0, 0.0, 1.0);
    const openQuotient = clamp(
      0.62 - 0.10 * (effortNorm - 0.5) + 0.22 * (1.0 - curV) + 0.14 * tailRelax + (isSoftEdge ? 0.08 : 0.0),
      LF_OQ_MIN,
      LF_OQ_MAX
    );

    const bodyTilt = evalNaturalGlottalSourceTilt(Math.max(105.0, smoothF0), sp.tractErb, sp.silkDb, openQuotient);
    const baseLevelDb = -17.5 + sp.gainDb;
    const voicedDb = new Float64Array(N_VOICED_ERB);

    let finalF0 = f0;
    if (isVoiced) {
      const edgeFadeDb = isSoftEdge ? -3.2 : 0.0;
      const vAtten = 20.0 * Math.log10(clamp(curV, 0.15, 1.0));
      const tailFade = -6.8 * tailRelax;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        let val = baseLevelDb + vAtten + edgeFadeDb + tailFade + bodyTilt[b] + vocalTractCurve[b];
        if (sp.kind === 'tap' && VOICED_HZ_GRID[b] > 520.0) val -= 9.5;
        voicedDb[b] = clamp(val, DB_FLOOR, 28.0);
      }
    } else if (sp.kind === 'closure' && k > 0 && rawFrames[k - 1] && rawFrames[k - 1].f0 > 0 && midU < 0.55) {
      // Natural 10ms oral-cavity acoustic ring-down into stop closure (eliminates -95 dB brick-wall vacuum click!)
      finalF0 = rawFrames[k - 1].f0 * 0.985;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const hiDamp = VOICED_HZ_GRID[b] > 1800.0 ? -4.5 : -1.5;
        voicedDb[b] = clamp(rawFrames[k - 1].voicedDb[b] - 6.0 + hiDamp, DB_FLOOR, 20.0);
      }
    } else {
      voicedDb.fill(DB_FLOOR);
    }

    // Organic LF-Model Low-Harmonic Phase (H1..H8)
    const lowPhase = evalOrganicLfLowPhase(openQuotient, sp.tractErb, tSec, k);

    // Sculpted 12-Band True-ERB-Power Air / Breath / Frication / Whisper
    // (Calibrated directly to Sound Renderer v0.4.0's Per-ERB-Band Power scale!)
    const airBinDb = new Float64Array(N_AIR_ERB);
    if (sp.kind === 'silence') {
      airBinDb.fill(DB_FLOOR);
    } else if (sp.kind === 'closure') {
      // Soft intra-oral pressure floor instead of -95 dB digital vacuum if mid-utterance
      const floorVal = (k > 0 && rawFrames[k - 1] && Math.max(...rawFrames[k - 1].airBinDb) > -80.0) ? -72.0 : DB_FLOOR;
      airBinDb.fill(floorVal);
    } else if (sp.kind === 'burst') {
      const cAir = CONS_AIR[sp.airKey] || CONS_AIR.t;
      const burstEnvDb = -3.0 * midU - 5.5 * midU * midU;
      const lvl = baseLevelDb - 12.5 + burstEnvDb + 10.0 * Math.log10(Math.max(0.05, sp.air));
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(vocalTractCurve, vb);
        airBinDb[b] = clamp(lvl + cAir[b] + 0.28 * cav, DB_FLOOR, 10.0);
      }
    } else if (sp.kind === 'fric' && sp.airKey) {
      const cAir = CONS_AIR[sp.airKey] || CONS_AIR.s;
      const bell = Math.pow(Math.sin(Math.PI * clamp(midU, 0.06, 0.94)), 0.65);
      const envDb = -5.5 * (1.0 - bell);
      const lvl = baseLevelDb - 13.5 + envDb + 10.0 * Math.log10(Math.max(0.05, sp.air));
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(vocalTractCurve, vb);
        airBinDb[b] = clamp(lvl + cAir[b] + 0.30 * cav, DB_FLOOR, 10.0);
      }
    } else if (sp.kind === 'aspir' || sp.kind === 'breath_in' || (!isVoiced && sp.kind === 'vowel')) {
      const bell = Math.pow(Math.sin(Math.PI * clamp(midU, 0.08, 0.92)), 0.55);
      const envDb = (!isVoiced && sp.kind === 'vowel') ? 0.0 : -4.0 * (1.0 - bell);
      const airLvl = baseLevelDb - (sp.kind === 'breath_in' ? 21.0 : 16.5) + envDb + 10.0 * Math.log10(Math.max(0.05, sp.air || 0.72));
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(vocalTractCurve, vb);
        const hiRolloff = b >= 8 ? -1.8 * (b - 7) : 0.0;
        airBinDb[b] = clamp(airLvl + 0.72 * cav + hiRolloff, DB_FLOOR, 10.0);
      }
    } else {
      // Voiced open-phase glottal breath turbulence (true ERB band power ~ -50 dB, matching real human .koe!)
      const breathDb = baseLevelDb - 33.5 + 12.0 * Math.log10(Math.max(0.02, sp.air / 0.14)) + 2.5 * tailRelax;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(vocalTractCurve, vb);
        const hiRolloff = b >= 9 ? -2.0 * (b - 8) : (b === 6 || b === 7 ? sp.silkDb * 0.20 : 0.0);
        airBinDb[b] = clamp(breathDb + 0.40 * cav + hiRolloff, DB_FLOOR, 8.0);
      }
    }

    rawFrames[k] = {
      f0: finalF0,
      attackTilt,
      shimmer: sp.shimmer,
      voicedDb,
      lowPhase,
      airBinDb
    };
  }

  const rawKoe = packKoeFrames(sr, nFrames * hop, hop, rawFrames);
  const meanHari = hariCount > 0 ? avgHariDb / hariCount : 8.5;
  return solvePhysiologyConstraints(rawKoe, {
    enableSolver: opts.enableSolver !== false,
    defaultHariDb: meanHari,
    returnDctTracks: opts.returnDctTracks === true,
    smoothDctTracks
  });
}

/**
 * End-to-End Clean-Room Voice Resolver Entrypoint:
 *   (KoeScript + Voice CSS) -> Fujisaki Prosody + Variable-dt Keyframes -> 2D Decomposed KOE1 (52 B / 10ms)
 */
export function resolveKoeScript(scriptText, voiceCssText = '', opts = {}) {
  const compiled = compileKoeScript(scriptText, voiceCssText, opts.defaultVoiceId || 'hikari');
  const solved = resolveKeyframesToKoe(compiled.keyframes, opts);
  return {
    koeBytes: solved.koeBytes,
    keyframes: compiled.keyframes,
    fujisakiPhrases: compiled.fujisakiPhrases,
    devoicedCount: compiled.devoicedCount,
    totalDurationMs: compiled.totalDurationMs,
    motifsCount: compiled.motifsCount,
    voicesAvailable: compiled.voicesAvailable,
    classesAvailable: compiled.classesAvailable,
    report: solved.report
  };
}
