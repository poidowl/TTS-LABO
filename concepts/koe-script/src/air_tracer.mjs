/**
 * air_tracer.mjs — エアトレーサ (Air Tracer v0.2.0: Multi-Tier Biomechanical & CT/TA Laryngeal Waveguide Engine)
 *
 * 100% Clean-Room Pure JavaScript, Zero Dependencies, 0 KB External Audio, 0 KB Neural Weights.
 * Zero Formant-Hz Tables & Zero 10ms Frame Slicing:
 *   - 24-cell Power-Normalized Kelly-Lochbaum Oral Waveguide (exact 2x2 orthogonal rotations)
 *   - 3-cell Piriform Fossa Pocket (exact 3x3 Householder junction at k=1 -> ~3.5 kHz ring & ~4.7 kHz zero)
 *   - 12-cell Nasal Cavity Waveguide (exact 3x3 Householder velopharyngeal port at k=9 + nostril radiation)
 *   - Lagrangian Physical-Time Waveguide Stepping (dt = L_eff(t) / (N_ORAL * c)) with anti-aliased resampling
 *   - Titze CT/TA Two-Muscle Laryngeal Register Coordination (Chest <-> Mix <-> Head <-> Falsetto)
 *   - Two-Mass Mucosal Vertical Phase Wave + Phrase-Internal Adduction Dynamics (1.1-3.3 kHz / H1 swing)
 *   - Multi-Tier Articulatory Phonology (Independent Lips, Tongue Tip/Blade, Tongue Dorsum, Velum, Glottis)
 *   - Shadle Incisor Obstacle Baffle + 2-Pole Strouhal Vortex Turbulence & Intra-Oral Pressure ODE (dP_oral/dt)
 */

import {
  applyMasteringSoftLimiter,
  encodeWavToKoe,
  parseKoeBytes,
  renderKoeToWav,
  fftRadix2
} from './koe_codec.mjs';
import { encodeRiffWav16 } from './wav_io.mjs';

export const AIR_TRACER_VERSION = '0.3.0';
export const C_SOUND_CM_S = 35300.0; // Warm humid air at 37°C (cm/s)
export const N_ORAL_CELLS = 24;
export const N_NASAL_CELLS = 12;
export const N_PIRI_CELLS = 3;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Deterministic xorshift32 PRNG for reproducible clean-room turbulence & mucosal micro-flutter
 */
export function createDeterministicRng(seed = 0x517cc1b7) {
  let s = (seed >>> 0) || 0x12345678;
  return function nextGaussianApprox() {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const u1 = ((s >>> 0) / 4294967296.0) - 0.5;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const u2 = ((s >>> 0) / 4294967296.0) - 0.5;
    return (u1 + u2) * 2.44948974;
  };
}

/**
 * Titze Two-Muscle Laryngeal Register Solver (CT: Cricothyroid stretch vs TA: Thyroarytenoid medial body)
 * Automatically unloads heavy chest TA collision above anatomical passaggio so high notes shift smoothly
 * from Chest -> Mix -> luminous Head Voice without throat-tearing strain!
 */
export function solveLaryngealRegister(f0Hz, baseTractCm = 15.0, baseTension = 0.56, accentDrive = 0.0, registerMode = 'auto') {
  const fPassaggio = 305.0 * (15.0 / clamp(baseTractCm, 11.5, 21.5));
  const aCT = clamp(1.0 / (1.0 + Math.exp(-(f0Hz - fPassaggio) / 72.0)), 0.03, 0.98);

  let aTA = baseTension;
  let breathDelta = 0.0;
  let epilarynxArea = 0.56;

  if (registerMode === 'chest') {
    aTA = clamp(baseTension + 0.16 + 0.14 * accentDrive, 0.44, 0.93);
    epilarynxArea = 0.50;
  } else if (registerMode === 'head') {
    aTA = clamp(baseTension * 0.50 + 0.09 * accentDrive, 0.18, 0.50);
    breathDelta = 0.008;
    epilarynxArea = 0.54;
  } else if (registerMode === 'falsetto') {
    aTA = clamp(baseTension * 0.28 + 0.04 * accentDrive, 0.10, 0.30);
    breathDelta = 0.034;
    epilarynxArea = 0.66;
  } else {
    // 'auto': physiological CT/TA coordination + phrase-internal accent adduction swing
    const unload = 1.0 - 0.55 * aCT;
    const phraseAdduction = 0.17 * accentDrive * (1.0 - 0.35 * aCT);
    aTA = clamp(baseTension * unload + phraseAdduction, 0.15, 0.88);
    // Gentle breath release on weak phrase tails (accentDrive < 0) and airy sheen in upper head register
    breathDelta = Math.max(0.0, -accentDrive * 0.018) + 0.008 * aCT;
    // Singer/speaker epilaryngeal collar narrows slightly on accented focus (~3.5 kHz ring) and relaxes on tails
    epilarynxArea = clamp(0.56 - 0.06 * accentDrive + 0.05 * aCT, 0.44, 0.68);
  }

  // Open Quotient Oq & Two-Mass vertical mucosal phase lag (Ishizaka-Flanagan lower-upper margin delay)
  const openQuotient = clamp(0.76 - 0.34 * aTA + 0.08 * aCT, 0.38, 0.85);
  const mucosalLag = 0.035 + 0.095 * aTA; // Larger vertical phase lag on thick TA chest folds!
  const registerLabel = registerMode === 'chest'
    ? 'chest'
    : registerMode === 'falsetto'
      ? 'falsetto'
      : aCT > 0.70
        ? (aTA < 0.22 ? 'falsetto' : 'head')
        : aCT > 0.36
          ? 'mix'
          : 'chest';

  return {
    fPassaggio,
    aCT,
    aTA,
    openQuotient,
    mucosalLag,
    breathDelta,
    epilarynxArea,
    registerLabel
  };
}

/**
 * Anatomical Vowel Substrate Targets (Cross-sectional tube geometry parameters, ZERO formant Hz!)
 */
export const VOWEL_TUBE_TARGETS = {
  a: { bodyPos: 6.1,  bodyArea: 0.50, bodySigma: 3.1, pharArea: 1.05, oralArea: 6.9, lipArea: 5.20, protrudeCm: -0.10, velumArea: 0.001 },
  i: { bodyPos: 15.9, bodyArea: 0.30, bodySigma: 3.4, pharArea: 6.80, oralArea: 1.15, lipArea: 2.35, protrudeCm: -0.28, velumArea: 0.001 },
  u: { bodyPos: 12.1, bodyArea: 0.48, bodySigma: 3.2, pharArea: 5.30, oralArea: 3.30, lipArea: 0.62, protrudeCm:  0.50, velumArea: 0.001 },
  e: { bodyPos: 14.7, bodyArea: 0.86, bodySigma: 3.6, pharArea: 4.50, oralArea: 3.00, lipArea: 3.65, protrudeCm: -0.12, velumArea: 0.001 },
  o: { bodyPos: 7.4,  bodyArea: 0.52, bodySigma: 3.2, pharArea: 1.70, oralArea: 6.30, lipArea: 0.48, protrudeCm:  0.82, velumArea: 0.001 },
  N: { bodyPos: 11.2, bodyArea: 0.55, bodySigma: 3.7, pharArea: 3.90, oralArea: 2.50, lipArea: 0.95, protrudeCm:  0.10, velumArea: 1.120 }
};

const NASAL_AREA_PROFILE = new Float64Array([
  1.10, 1.65, 2.35, 2.85, 3.05, 2.95, 2.65, 2.25, 1.85, 1.45, 1.12, 0.88
]);
const NASAL_R = new Float64Array(N_NASAL_CELLS - 1);
const NASAL_T = new Float64Array(N_NASAL_CELLS - 1);
for (let m = 0; m < N_NASAL_CELLS - 1; m++) {
  const r = (NASAL_AREA_PROFILE[m] - NASAL_AREA_PROFILE[m + 1]) / (NASAL_AREA_PROFILE[m] + NASAL_AREA_PROFILE[m + 1]);
  NASAL_R[m] = r;
  NASAL_T[m] = Math.sqrt(Math.max(0.0, 1.0 - r * r));
}

const PIRI_AREA_PROFILE = new Float64Array([0.55, 0.38, 0.22]); // 3 cells (~1.88 cm) -> ~4.65 kHz human piriform zero!
const PIRI_R0 = (PIRI_AREA_PROFILE[0] - PIRI_AREA_PROFILE[1]) / (PIRI_AREA_PROFILE[0] + PIRI_AREA_PROFILE[1]);
const PIRI_T0 = Math.sqrt(Math.max(0.0, 1.0 - PIRI_R0 * PIRI_R0));
const PIRI_R1 = (PIRI_AREA_PROFILE[1] - PIRI_AREA_PROFILE[2]) / (PIRI_AREA_PROFILE[1] + PIRI_AREA_PROFILE[2]);
const PIRI_T1 = Math.sqrt(Math.max(0.0, 1.0 - PIRI_R1 * PIRI_R1));

/**
 * Multi-Tier Consonant Constriction Gesture Definitions (Articulatory Phonology: lip / tip / body / glottis)
 */
export const CONSONANT_GESTURES = {
  p:  { tier: 'lip',     manner: 'stop',  place: 22.4, sigma: 1.25, minArea: 0.0012, voiced: false, abd: 0.68, velum: 0.001, holdMs: 38, relMs: 13, teethJet: 0.25 },
  py: { tier: 'lip',     manner: 'stop',  place: 22.4, sigma: 1.25, minArea: 0.0012, voiced: false, abd: 0.70, velum: 0.001, holdMs: 38, relMs: 14, teethJet: 0.30, palatalize: true },
  b:  { tier: 'lip',     manner: 'stop',  place: 22.4, sigma: 1.25, minArea: 0.0018, voiced: true,  abd: 0.04, velum: 0.001, holdMs: 28, relMs: 11, teethJet: 0.18 },
  by: { tier: 'lip',     manner: 'stop',  place: 22.4, sigma: 1.25, minArea: 0.0018, voiced: true,  abd: 0.04, velum: 0.001, holdMs: 28, relMs: 12, teethJet: 0.20, palatalize: true },
  t:  { tier: 'tip',     manner: 'stop',  place: 19.6, sigma: 1.12, minArea: 0.0012, voiced: false, abd: 0.68, velum: 0.001, holdMs: 36, relMs: 13, teethJet: 1.05, incisorArea: 0.42 },
  d:  { tier: 'tip',     manner: 'stop',  place: 19.6, sigma: 1.12, minArea: 0.0020, voiced: true,  abd: 0.04, velum: 0.001, holdMs: 25, relMs: 10, teethJet: 0.58, incisorArea: 0.48 },
  k:  { tier: 'body',    manner: 'stop',  place: 11.4, sigma: 1.95, minArea: 0.0014, voiced: false, abd: 0.70, velum: 0.001, holdMs: 38, relMs: 16, teethJet: 0.45, coarticVelar: true },
  ky: { tier: 'body',    manner: 'stop',  place: 14.2, sigma: 1.75, minArea: 0.0014, voiced: false, abd: 0.72, velum: 0.001, holdMs: 38, relMs: 17, teethJet: 0.65, palatalize: true },
  g:  { tier: 'body',    manner: 'stop',  place: 11.4, sigma: 1.95, minArea: 0.0024, voiced: true,  abd: 0.05, velum: 0.001, holdMs: 26, relMs: 13, teethJet: 0.30, coarticVelar: true },
  gy: { tier: 'body',    manner: 'stop',  place: 14.2, sigma: 1.75, minArea: 0.0024, voiced: true,  abd: 0.05, velum: 0.001, holdMs: 26, relMs: 14, teethJet: 0.38, palatalize: true },
  s:  { tier: 'tip',     manner: 'fric',  place: 20.5, sigma: 0.90, minArea: 0.0460, voiced: false, abd: 0.90, velum: 0.001, holdMs: 60, relMs: 20, teethJet: 1.85, incisorArea: 0.18, edgeDipole: 0.95 },
  z:  { tier: 'tip',     manner: 'fric',  place: 20.2, sigma: 0.95, minArea: 0.0660, voiced: true,  abd: 0.20, velum: 0.001, holdMs: 44, relMs: 16, teethJet: 1.45, incisorArea: 0.26, edgeDipole: 0.85 },
  sh: { tier: 'tip',     manner: 'fric',  place: 16.5, sigma: 1.55, minArea: 0.0880, voiced: false, abd: 0.90, velum: 0.001, holdMs: 62, relMs: 22, teethJet: 1.35, sublingualCavity: 1.75, incisorArea: 0.54, edgeDipole: 0.24, palatalize: true },
  j:  { tier: 'tip',     manner: 'affr',  place: 16.9, sigma: 1.45, minArea: 0.0028, fricArea: 0.076, voiced: true,  abd: 0.18, velum: 0.001, holdMs: 20, fricMs: 30, relMs: 16, teethJet: 1.30, sublingualCavity: 1.40, incisorArea: 0.60, edgeDipole: 0.38, palatalize: true },
  ts: { tier: 'tip',     manner: 'affr',  place: 20.1, sigma: 0.95, minArea: 0.0014, fricArea: 0.056, voiced: false, abd: 0.88, velum: 0.001, holdMs: 24, fricMs: 38, relMs: 16, teethJet: 1.78, incisorArea: 0.22, edgeDipole: 0.90 },
  ch: { tier: 'tip',     manner: 'affr',  place: 16.9, sigma: 1.40, minArea: 0.0014, fricArea: 0.070, voiced: false, abd: 0.88, velum: 0.001, holdMs: 24, fricMs: 40, relMs: 18, teethJet: 1.45, sublingualCavity: 1.45, incisorArea: 0.58, edgeDipole: 0.42, palatalize: true },
  h:  { tier: 'glottis', manner: 'aspir', place: 1.2,  sigma: 1.80, minArea: 0.4400, voiced: false, abd: 0.90, velum: 0.001, holdMs: 44, relMs: 20, teethJet: 0.30, edgeDipole: 0.12 },
  hy: { tier: 'body',    manner: 'fric',  place: 15.6, sigma: 1.80, minArea: 0.1100, voiced: false, abd: 0.88, velum: 0.001, holdMs: 52, relMs: 20, teethJet: 0.95, edgeDipole: 0.45, palatalize: true },
  f:  { tier: 'lip',     manner: 'fric',  place: 22.5, sigma: 1.15, minArea: 0.0950, voiced: false, abd: 0.86, velum: 0.001, holdMs: 50, relMs: 20, teethJet: 0.80, edgeDipole: 0.38 },
  m:  { tier: 'lip',     manner: 'nasal', place: 22.4, sigma: 1.30, minArea: 0.0015, voiced: true,  abd: 0.00, velum: 1.150, holdMs: 44, relMs: 15, teethJet: 0.04 },
  my: { tier: 'lip',     manner: 'nasal', place: 22.4, sigma: 1.30, minArea: 0.0015, voiced: true,  abd: 0.00, velum: 1.150, holdMs: 44, relMs: 15, teethJet: 0.04, palatalize: true },
  n:  { tier: 'tip',     manner: 'nasal', place: 19.6, sigma: 1.20, minArea: 0.0015, voiced: true,  abd: 0.00, velum: 1.120, holdMs: 42, relMs: 14, teethJet: 0.04 },
  ny: { tier: 'tip',     manner: 'nasal', place: 16.8, sigma: 1.50, minArea: 0.0015, voiced: true,  abd: 0.00, velum: 1.120, holdMs: 44, relMs: 16, teethJet: 0.04, palatalize: true },
  r:  { tier: 'tip',     manner: 'tap',   place: 19.4, sigma: 0.98, minArea: 0.0320, voiced: true,  abd: 0.01, velum: 0.001, holdMs: 15, relMs: 10, teethJet: 0.16 },
  ry: { tier: 'tip',     manner: 'tap',   place: 18.8, sigma: 1.08, minArea: 0.0320, voiced: true,  abd: 0.01, velum: 0.001, holdMs: 16, relMs: 11, teethJet: 0.18, palatalize: true },
  y:  { tier: 'body',    manner: 'glide', place: 15.8, sigma: 2.80, minArea: 0.3400, voiced: true,  abd: 0.00, velum: 0.001, holdMs: 36, relMs: 24, teethJet: 0.04, palatalize: true },
  w:  { tier: 'lip',     manner: 'glide', place: 22.3, sigma: 1.65, minArea: 0.4400, voiced: true,  abd: 0.00, velum: 0.001, holdMs: 36, relMs: 24, teethJet: 0.04, backRound: true }
};

function applyLocalConstriction(outAreas, weight, place, sigma, minArea) {
  if (weight <= 1e-4) return;
  const wClamp = clamp(weight, 0, 1);
  const invCs = 1.0 / Math.max(0.82, sigma);
  const cMin = Math.max(0.001, minArea);
  for (let k = 2; k < N_ORAL_CELLS; k++) {
    const dist = (k - place) * invCs;
    const d2 = dist * dist;
    if (d2 < 14.0) {
      const spatial = Math.exp(-0.5 * d2);
      const w = wClamp * spatial;
      const logV = Math.log(outAreas[k]);
      const logC = Math.log(cMin + (1.0 - spatial) * 0.32);
      outAreas[k] = Math.exp(logV * (1.0 - w) + (logC < logV ? logC : logV) * w);
    }
  }
}

/**
 * Compute 24-cell oral cross-sectional areas A[0..23] (cm^2) from instantaneous multi-tier articulatory state.
 */
export function computeVocalTractAreas(state, outAreas = new Float64Array(N_ORAL_CELLS)) {
  const epilarynx = state.epilarynxArea ?? 0.56;
  const f0Hz = state.f0Hz ?? 220;

  // Sundberg jaw-opening reflex above 330 Hz: raises Helmholtz F1 organically with F0
  const sopranoReflex = f0Hz > 330 ? clamp((f0Hz - 330) / 450, 0, 0.95) : 0;
  const bodyArea = state.bodyArea + sopranoReflex * 1.15;
  const lipArea = state.lipArea + sopranoReflex * 1.65;
  const oralArea = state.oralArea + sopranoReflex * 1.10;
  const invSigma = 1.0 / Math.max(1.2, state.bodySigma);

  for (let k = 0; k < N_ORAL_CELLS; k++) {
    if (k === 0) { outAreas[k] = epilarynx; continue; }
    if (k === 1) { outAreas[k] = epilarynx * 1.35; continue; }
    const side = 1.0 / (1.0 + Math.exp(-(k - state.bodyPos) * 0.65));
    const cav = (1.0 - side) * state.pharArea + side * oralArea;
    const d = (k - state.bodyPos) * invSigma;
    const g = Math.exp(-0.5 * d * d);
    let area = cav * (1.0 - g) + bodyArea * g;

    if (k >= 21) {
      const w = (k - 20) * 0.3333333;
      area = area * (1.0 - w) + lipArea * w;
    }
    outAreas[k] = area < 0.02 ? 0.02 : area;
  }

  // Legacy single-constriction compatibility + Multi-Tier independent constrictions (body + tip + lip!)
  if ((state.constrWeight ?? 0) > 1e-4) {
    applyLocalConstriction(outAreas, state.constrWeight, state.constrPlace, state.constrSigma, state.constrMinArea);
  }
  if (state.tiers) {
    const { body, tip, lip } = state.tiers;
    if (body && body.w > 1e-4) applyLocalConstriction(outAreas, body.w, body.place, body.sigma, body.minArea);
    if (tip  && tip.w  > 1e-4) applyLocalConstriction(outAreas, tip.w,  tip.place,  tip.sigma,  tip.minArea);
    if (lip  && lip.w  > 1e-4) applyLocalConstriction(outAreas, lip.w,  lip.place,  lip.sigma,  lip.minArea);
  }

  const activeW = Math.max(
    state.constrWeight ?? 0,
    state.tiers?.tip?.w ?? 0,
    state.tiers?.body?.w ?? 0,
    state.tiers?.lip?.w ?? 0
  );
  if (activeW > 1e-4) {
    const wClamp = clamp(activeW, 0, 1);
    if (state.sublingualCavity > 0) {
      for (let k = 18; k <= 20; k++) {
        outAreas[k] = outAreas[k] * (1.0 - 0.82 * wClamp) + state.sublingualCavity * (0.82 * wClamp);
      }
    }
    if (state.incisorArea > 0) {
      for (let k = 21; k < N_ORAL_CELLS; k++) {
        const iw = wClamp * (k === 21 ? 0.92 : 0.76);
        const targetI = k === 21 ? state.incisorArea : state.incisorArea * 1.35;
        outAreas[k] = outAreas[k] * (1.0 - iw) + Math.min(outAreas[k], targetI) * iw;
      }
    }
  }

  return outAreas;
}

function evalSingleMarginOpening(phi, openQuotient, aTA) {
  let p = phi - Math.floor(phi);
  if (p < 0) p += 1.0;
  if (p >= openQuotient) return 0.0;
  const u = p / openQuotient;
  const tp = 0.62 + 0.14 * (1.0 - aTA);
  if (u < tp) {
    const s = u / tp;
    return s * s * (3.0 - 2.0 * s);
  }
  const s = (u - tp) / (1.0 - tp);
  const c = 1.0 - s * s;
  return c * (aTA * c + (1.0 - aTA));
}

/**
 * Exact 1D Power-Normalized Acoustic Waveguide Engine (AirTracerTube v0.2.0)
 */
export class AirTracerTube {
  constructor(opts = {}) {
    this.baseTractCm = clamp(opts.baseTractCm ?? 15.0, 11.5, 21.5);
    this.piriformScale = clamp(opts.piriformScale ?? 1.0, 0.0, 2.0);
    this.breathiness = clamp(opts.breathiness ?? 0.018, 0.0, 0.65);
    this.tension = clamp(opts.tension ?? 0.56, 0.1, 0.95);
    this.registerMode = opts.registerMode || 'auto';
    this.mucosalPolish = Boolean(opts.mucosalPolish);
    this.rng = createDeterministicRng(opts.seed ?? 0x6b6f6532);

    this.fOral = new Float64Array(N_ORAL_CELLS);
    this.bOral = new Float64Array(N_ORAL_CELLS);
    this.fNext = new Float64Array(N_ORAL_CELLS);
    this.bNext = new Float64Array(N_ORAL_CELLS);

    this.fNasal = new Float64Array(N_NASAL_CELLS);
    this.bNasal = new Float64Array(N_NASAL_CELLS);
    this.fnNext = new Float64Array(N_NASAL_CELLS);
    this.bnNext = new Float64Array(N_NASAL_CELLS);

    this.fPiri = new Float64Array(N_PIRI_CELLS);
    this.bPiri = new Float64Array(N_PIRI_CELLS);

    this.areas = new Float64Array(N_ORAL_CELLS).fill(2.0);
    this.rOral = new Float64Array(N_ORAL_CELLS - 1);
    this.tOral = new Float64Array(N_ORAL_CELLS - 1).fill(1.0);
    this.wallLoss = new Float64Array(N_ORAL_CELLS).fill(0.996);
    this.pressureProfile = new Float64Array(N_ORAL_CELLS);

    this.uPiri = new Float64Array([0.58, 0.65, 0.49]);
    this.uVelum = new Float64Array([0.707, 0.707, 0.02]);
    this.alphaLip = 0.62;
    this.alphaNos = 0.72;
    this.sqrtA0 = 0.75;
    this.effTractCm = this.baseTractCm;
    this.fSim = (N_ORAL_CELLS * C_SOUND_CM_S) / this.baseTractCm;
    this.dt = 1.0 / this.fSim;
    this.stepCounter = 0;

    // Cached CT/TA register state
    this.regState = solveLaryngealRegister(220, this.baseTractCm, this.tension, 0.0, this.registerMode);

    this.lipLp = 0.0;
    this.nostrilLp = 0.0;
    this.glotPhase = 0.0;
    this.prevGlotFlow = 0.0;
    this.jitterState = 0.0;
    this.shimmerState = 0.0;
    this.pOral = 0.0;
    this.prevVentFlow = 0.0;
    this.turbLp1 = 0.0;
    this.turbLp2 = 0.0;
    this.glotLp1 = 0.0;
    this.glotLp2 = 0.0;
    this.smoothMinArea = 2.0;
    this.alphaAa = 0.30;
    this.alphaGlotTurb = 0.82;
    this.alphaJetTurb = 0.55;
    this.lastReynolds = 0.0;
    this.lastGlotFlow = 0.0;
    this.lastMinArea = 2.0;
    this.lastMinCell = 12;
  }

  updateGeometry(ctrl) {
    const f0Base = clamp(ctrl.f0Hz ?? 220.0, 45.0, 1400.0);
    const accentDrive = clamp(ctrl.accentDrive ?? 0.0, -0.6, 1.2);
    this.regState = solveLaryngealRegister(
      f0Base,
      this.baseTractCm,
      this.tension,
      accentDrive,
      ctrl.registerMode || this.registerMode
    );
    if (ctrl.epilarynxArea == null) {
      ctrl.epilarynxArea = this.regState.epilarynxArea;
    }

    let areas;
    if (ctrl.customAreas && ctrl.customAreas.length === N_ORAL_CELLS) {
      areas = this.areas;
      const sopRef = f0Base > 350 ? clamp((f0Base - 350) / 520, 0, 0.75) : 0;
      for (let k = 0; k < N_ORAL_CELLS; k++) {
        const baseA = ctrl.customAreas[k];
        areas[k] = clamp(baseA + (k >= 2 ? sopRef * 0.45 : 0), 0.0012, 10.5);
      }
      areas[0] = clamp(ctrl.epilarynxArea ?? areas[0], 0.35, 1.40);
    } else {
      areas = computeVocalTractAreas(ctrl, this.areas);
    }
    // Slight laryngeal raising with CT stretch (-0.25 cm at full head voice) adds natural high-note brightness
    const larynxLiftCm = -0.22 * this.regState.aCT;
    const protrudeCm = (ctrl.protrudeCm ?? 0.0) + larynxLiftCm;
    const effTractCm = clamp(this.baseTractCm + protrudeCm, 10.5, 23.0);
    const fSim = (N_ORAL_CELLS * C_SOUND_CM_S) / effTractCm;
    this.effTractCm = effTractCm;
    this.fSim = fSim;
    this.dt = 1.0 / fSim;
    this.sqrtA0 = Math.sqrt(areas[0]);

    let minArea = 99.0;
    let minCell = 12;
    for (let k = 0; k < N_ORAL_CELLS; k++) {
      if (k >= 2 && areas[k] < minArea) {
        minArea = areas[k];
        minCell = k;
      }
      this.wallLoss[k] = 1.0 - 0.0042 / Math.sqrt(areas[k] > 0.06 ? areas[k] : 0.06);
      if (k < N_ORAL_CELLS - 1) {
        const r = (areas[k] - areas[k + 1]) / (areas[k] + areas[k + 1]);
        this.rOral[k] = r;
        this.tOral[k] = Math.sqrt(Math.max(0.0, 1.0 - r * r));
      }
    }
    this.lastMinArea = minArea;
    this.lastMinCell = minCell;

    if (this.piriformScale > 0.02) {
      const p0 = PIRI_AREA_PROFILE[0] * this.piriformScale;
      const Gp = areas[1] + areas[2] + p0;
      this.uPiri[0] = Math.sqrt(areas[1] / Gp);
      this.uPiri[1] = Math.sqrt(areas[2] / Gp);
      this.uPiri[2] = Math.sqrt(p0 / Gp);
    }

    const velumArea = clamp(ctrl.velumArea ?? 0.001, 0.0005, 1.65);
    const Gv = areas[9] + areas[10] + velumArea;
    this.uVelum[0] = Math.sqrt(areas[9] / Gv);
    this.uVelum[1] = Math.sqrt(areas[10] / Gv);
    this.uVelum[2] = Math.sqrt(velumArea / Gv);

    const lipRadius = Math.sqrt(areas[N_ORAL_CELLS - 1] / Math.PI);
    const fcLip = (3.0 * C_SOUND_CM_S) / (16.0 * Math.max(0.16, lipRadius));
    this.alphaLip = Math.exp((-2.0 * Math.PI * Math.min(0.44 * fSim, fcLip)) / fSim);

    const nosRadius = Math.sqrt(NASAL_AREA_PROFILE[N_NASAL_CELLS - 1] / Math.PI);
    const fcNos = (3.0 * C_SOUND_CM_S) / (16.0 * nosRadius);
    this.alphaNos = Math.exp((-2.0 * Math.PI * Math.min(0.44 * fSim, fcNos)) / fSim);

    this.alphaAa = Math.exp(-2.0 * Math.PI * 10800.0 * this.dt);
    const fGlotVortex = 1550.0 + 2350.0 * clamp(ctrl.glottalAbduction ?? 0.0, 0.0, 1.0);
    this.alphaGlotTurb = Math.exp(-2.0 * Math.PI * fGlotVortex * this.dt);
    const fStrouhal = minCell >= 20
      ? clamp(1280.0 / Math.sqrt(Math.max(0.042, minArea)), 1850.0, 3850.0)
      : clamp(960.0 / Math.sqrt(Math.max(0.042, minArea)), 1350.0, 3100.0);
    this.alphaJetTurb = Math.exp(-2.0 * Math.PI * fStrouhal * this.dt);
  }

  step(ctrl, refreshGeometry = true) {
    if (refreshGeometry || this.stepCounter === 0) {
      this.updateGeometry(ctrl);
    }
    this.stepCounter++;

    const dt = this.dt;
    const fSim = this.fSim;
    this.smoothMinArea += (this.lastMinArea - this.smoothMinArea) * 0.065;
    const minArea = this.smoothMinArea;
    const minCell = this.lastMinCell;

    const pSub = clamp(ctrl.subglottalPressure ?? 0.75, 0.0, 1.35);
    const abd = clamp(ctrl.glottalAbduction ?? 0.0, 0.0, 1.0);
    const velumArea = clamp(ctrl.velumArea ?? 0.001, 0.0005, 1.65);
    const f0Base = clamp(ctrl.f0Hz ?? 220.0, 45.0, 1400.0);
    const reg = this.regState;

    const white = this.rng();
    this.jitterState += (-this.jitterState * 16.0 + white * 3.0) * dt;
    this.shimmerState += (-this.shimmerState * 11.0 + white * 1.9) * dt;

    const f0Inst = f0Base * (1.0 + 0.0017 * clamp(this.jitterState, -2.0, 2.0)) + 8.0 * (pSub - 0.72);

    // Quasi-static Intra-Oral Pressure ODE
    const glotDcCond = 0.14 + 0.75 * abd;
    const ratioA = minArea * 4.0;
    const oralMinCond = minArea < 0.25 ? (ratioA * Math.sqrt(ratioA)) * 0.85 : 0.85 + 0.65 * (minArea - 0.25);
    const nasalCond = velumArea > 0.02 ? velumArea * 1.15 : 0.0;
    const netInflow = glotDcCond * (pSub - this.pOral) - (oralMinCond + nasalCond) * this.pOral;
    this.pOral = clamp(this.pOral + (netInflow * 117.6) * dt, 0.0, pSub);

    const dpTrans = Math.max(0.0, pSub - 0.88 * this.pOral);

    // Two-Mass Mucosal Glottal Valve driven by CT/TA register state
    const phonationDrive = clamp(1.0 - abd * 1.47, 0.0, 1.0) * clamp((dpTrans - 0.03) * 5.55, 0.0, 1.25);
    this.glotPhase += f0Inst * dt;
    if (this.glotPhase >= 1.0) this.glotPhase -= 1.0;

    const aTA = clamp(reg.aTA + 0.14 * (dpTrans - 0.68) - 0.24 * abd, 0.10, 0.92);
    const oq = clamp(reg.openQuotient - 0.10 * (dpTrans - 0.68), 0.36, 0.86);

    let glotPulse = 0.0;
    let isGlotOpen = false;
    if (phonationDrive > 1e-4) {
      const lowerM = evalSingleMarginOpening(this.glotPhase, oq + 0.03, aTA);
      const upperM = evalSingleMarginOpening(this.glotPhase - reg.mucosalLag, oq + 0.03, aTA);
      if (this.mucosalPolish) {
        const avgM = 0.5 * (lowerM + upperM);
        const halfDiff = 0.5 * (lowerM - upperM);
        glotPulse = Math.max(0.0, avgM - Math.sqrt(halfDiff * halfDiff + 0.0018) + 0.0424);
        if (lowerM <= 1e-6 || upperM <= 1e-6) glotPulse *= Math.min(lowerM, upperM) / 0.045;
        glotPulse = clamp(glotPulse, 0.0, 1.0);
      } else {
        glotPulse = lowerM < upperM ? lowerM : upperM;
      }
      isGlotOpen = glotPulse > 1e-5;
    }

    const shimmerGain = 1.0 + 0.013 * clamp(this.shimmerState, -2.2, 2.2);
    const glotFlow = glotPulse * phonationDrive * dpTrans * shimmerGain;
    const silkGain = ctrl.silkDb != null ? Math.pow(10.0, clamp(ctrl.silkDb - 2.0, -12.0, 8.0) / 16.0) : 1.0;
    let glotFlowDeriv;
    if (this.mucosalPolish) {
      const accBite = 1.0 + 0.34 * clamp(ctrl.accentDrive ?? 0.0, -0.45, 1.25);
      const derivScale = (0.000092 + 0.000130 * aTA) * silkGain * accBite;
      const rawDeriv = (glotFlow - this.prevGlotFlow) * fSim * derivScale;
      const aDerivLp = 1.0 - Math.exp(-2.0 * Math.PI * 2700.0 * dt);
      this.smoothGlotDeriv1 = (this.smoothGlotDeriv1 ?? 0.0) + aDerivLp * (rawDeriv - (this.smoothGlotDeriv1 ?? 0.0));
      this.smoothGlotDeriv = (this.smoothGlotDeriv ?? 0.0) + aDerivLp * (this.smoothGlotDeriv1 - (this.smoothGlotDeriv ?? 0.0));
      glotFlowDeriv = this.smoothGlotDeriv;
    } else {
      const derivScale = (0.00010 + 0.00015 * aTA) * silkGain;
      glotFlowDeriv = (glotFlow - this.prevGlotFlow) * fSim * derivScale;
    }
    this.prevGlotFlow = glotFlow;
    this.lastGlotFlow = glotFlow;

    // 2-Pole Strouhal Vortex Turbulence
    const aG = this.alphaGlotTurb;
    this.glotLp1 = (1.0 - aG) * white + aG * this.glotLp1;
    this.glotLp2 = (1.0 - aG) * this.glotLp1 + aG * this.glotLp2;

    const aJ = this.alphaJetTurb;
    this.turbLp1 = (1.0 - aJ) * white + aJ * this.turbLp1;
    this.turbLp2 = (1.0 - aJ) * this.turbLp1 + aJ * this.turbLp2;
    const jetVortex = this.turbLp2 - (this.mucosalPolish ? 0.32 : 0.72) * this.glotLp2;

    const effBreath = clamp(this.breathiness + reg.breathDelta, 0.003, 0.65);
    const chinkOpening = effBreath * (0.28 + 0.72 * glotPulse) + abd * 0.92;
    const glotNoise = this.glotLp2 * chinkOpening * dpTrans * (this.mucosalPolish ? 0.042 : 0.034);
    const rGlot = clamp((this.mucosalPolish ? 0.88 : 0.93) - 0.24 * (isGlotOpen ? glotPulse : 0.0) - 0.26 * abd, 0.48, 0.94);

    const ventFlow = oralMinCond * this.pOral;
    const dVentDt = (ventFlow - this.prevVentFlow) * fSim;
    this.prevVentFlow = ventFlow;
    const rawBurst = dVentDt > 0 ? clamp(dVentDt * (this.mucosalPolish ? 0.00040 : 0.00055), 0.0, 0.038) : 0.0;

    const localJetFlow = ventFlow + 0.35 * glotFlow * clamp(minArea * 2.0, 0.0, 1.0);
    const reynolds = localJetFlow / (0.085 + Math.sqrt(minArea));
    this.lastReynolds = reynolds;
    let rawTurb = 0.0;
    if (reynolds > 0.48 && minArea < 0.42) {
      const excess = Math.min(2.4, reynolds - 0.48);
      const teethGain = ctrl.teethJet ?? (minCell >= 16 && minCell <= 21 ? (this.mucosalPolish ? 1.02 : 1.35) : 0.45);
      const edgeMix = ctrl.edgeDipole ?? (minCell >= 19 ? (this.mucosalPolish ? 0.36 : 0.80) : minCell >= 16 ? (this.mucosalPolish ? 0.20 : 0.40) : 0.12);
      const shapedEddy = this.mucosalPolish
        ? jetVortex * (0.20 + 0.38 * edgeMix) + this.turbLp2 * (0.80 - 0.24 * edgeMix) + 0.38 * this.glotLp2
        : jetVortex * (0.45 + 0.85 * edgeMix) + this.turbLp2 * (0.55 - 0.35 * edgeMix);
      rawTurb = shapedEddy * excess * teethGain * (this.mucosalPolish ? 0.042 : 0.058);
    }
    let burstImpulse = rawBurst;
    let supraglottalTurb = rawTurb;
    if (this.mucosalPolish) {
      const aMoistLp = 1.0 - Math.exp(-2.0 * Math.PI * 1920.0 * dt);
      this.moistTurb1 = (this.moistTurb1 ?? 0.0) + aMoistLp * ((rawTurb + rawBurst) - (this.moistTurb1 ?? 0.0));
      this.moistTurb2 = (this.moistTurb2 ?? 0.0) + aMoistLp * (this.moistTurb1 - (this.moistTurb2 ?? 0.0));
      burstImpulse = 0.0;
      supraglottalTurb = this.moistTurb2;
    }

    const f = this.fOral, b = this.bOral, fN = this.fNext, bN = this.bNext;
    const fn = this.fNasal, bn = this.bNasal, fnN = this.fnNext, bnN = this.bnNext;

    const gFlowW = this.mucosalPolish ? 0.34 : 0.24;
    const gDerivW = this.mucosalPolish ? 0.41 : 0.42;
    fN[0] = (glotFlow * gFlowW + glotFlowDeriv * gDerivW + glotNoise) * this.sqrtA0 + rGlot * b[0];

    const hasPiri = this.piriformScale > 0.02;
    const rArr = this.rOral, tArr = this.tOral;

    for (let k = 0; k < N_ORAL_CELLS - 1; k++) {
      if (k === 1 && hasPiri) {
        const u1 = this.uPiri[0], u2 = this.uPiri[1], u3 = this.uPiri[2];
        const w1 = f[1], w2 = b[2], w3 = this.bPiri[0];
        const dot2 = 2.0 * (u1 * w1 + u2 * w2 + u3 * w3);
        bN[1] = dot2 * u1 - w1;
        fN[2] = dot2 * u2 - w2;
        const fp0N = dot2 * u3 - w3;

        const bp0N = PIRI_R0 * this.fPiri[0] + PIRI_T0 * this.bPiri[1];
        const fp1N = PIRI_T0 * this.fPiri[0] - PIRI_R0 * this.bPiri[1];
        const bp1N = PIRI_R1 * this.fPiri[1] + PIRI_T1 * this.bPiri[2];
        const fp2N = PIRI_T1 * this.fPiri[1] - PIRI_R1 * this.bPiri[2];
        const bp2N = 0.95 * this.fPiri[2];
        this.fPiri[0] = 0.988 * fp0N; this.bPiri[0] = 0.988 * bp0N;
        this.fPiri[1] = 0.988 * fp1N; this.bPiri[1] = 0.988 * bp1N;
        this.fPiri[2] = 0.988 * fp2N; this.bPiri[2] = 0.988 * bp2N;
        continue;
      }

      if (k === 9) {
        const u1 = this.uVelum[0], u2 = this.uVelum[1], u3 = this.uVelum[2];
        const w1 = f[9], w2 = b[10], w3 = bn[0];
        const dot2 = 2.0 * (u1 * w1 + u2 * w2 + u3 * w3);
        bN[9] = dot2 * u1 - w1;
        fN[10] = dot2 * u2 - w2;
        fnN[0] = dot2 * u3 - w3;
        continue;
      }

      const r = rArr[k], t = tArr[k];
      bN[k] = r * f[k] + t * b[k + 1];
      fN[k + 1] = t * f[k] - r * b[k + 1];
    }

    if (burstImpulse !== 0.0 || supraglottalTurb !== 0.0) {
      const jetCell = Math.min(N_ORAL_CELLS - 1, minCell + 1);
      const jetCell2 = Math.min(N_ORAL_CELLS - 1, minCell + 2);
      const src = burstImpulse + supraglottalTurb;
      const scale = Math.sqrt(Math.max(0.08, this.areas[jetCell2]));
      fN[jetCell2] += src * 0.78 * scale;
      bN[jetCell]  -= src * 0.42 * scale;
    }

    for (let m = 0; m < N_NASAL_CELLS - 1; m++) {
      const r = NASAL_R[m], t = NASAL_T[m];
      bnN[m] = r * fn[m] + t * bn[m + 1];
      fnN[m + 1] = t * fn[m] - r * bn[m + 1];
    }

    const fLip = f[N_ORAL_CELLS - 1];
    this.lipLp = (1.0 - this.alphaLip) * fLip + this.alphaLip * this.lipLp;
    bN[N_ORAL_CELLS - 1] = -0.988 * this.lipLp;
    const oralRad = fLip + bN[N_ORAL_CELLS - 1];

    const fNos = fn[N_NASAL_CELLS - 1];
    this.nostrilLp = (1.0 - this.alphaNos) * fNos + this.alphaNos * this.nostrilLp;
    bnN[N_NASAL_CELLS - 1] = -0.985 * this.nostrilLp;
    const nasalRad = fNos + bnN[N_NASAL_CELLS - 1];

    const wallRad = (f[4] + b[4]) * 0.018;

    const wl = this.wallLoss;
    for (let k = 0; k < N_ORAL_CELLS; k++) {
      const l = wl[k];
      f[k] = l * fN[k];
      b[k] = l * bN[k];
    }
    for (let m = 0; m < N_NASAL_CELLS; m++) {
      fn[m] = 0.988 * fnN[m];
      bn[m] = 0.988 * bnN[m];
    }

    return {
      sample: (oralRad + 0.92 * nasalRad + wallRad) * 1.45,
      dt,
      effTractCm: this.effTractCm
    };
  }

  snapshotPressureProfile() {
    for (let k = 0; k < N_ORAL_CELLS; k++) {
      this.pressureProfile[k] = (this.fOral[k] + this.bOral[k]) / Math.sqrt(Math.max(0.04, this.areas[k]));
    }
    return this.pressureProfile;
  }
}

// ============================================================================
// Clean-Room Japanese Text -> Multi-Tier Gesture Field & Register-Aware Prosody
// ============================================================================

const DIGRAPH_MAP = {
  'きゃ': ['ky', 'a'], 'きゅ': ['ky', 'u'], 'きょ': ['ky', 'o'],
  'ぎゃ': ['gy', 'a'], 'ぎゅ': ['gy', 'u'], 'ぎょ': ['gy', 'o'],
  'しゃ': ['sh', 'a'], 'しゅ': ['sh', 'u'], 'しょ': ['sh', 'o'], 'しぇ': ['sh', 'e'],
  'じゃ': ['j',  'a'], 'じゅ': ['j',  'u'], 'じょ': ['j',  'o'], 'じぇ': ['j',  'e'],
  'ちゃ': ['ch', 'a'], 'ちゅ': ['ch', 'u'], 'ちょ': ['ch', 'o'], 'ちぇ': ['ch', 'e'],
  'にゃ': ['ny', 'a'], 'にゅ': ['ny', 'u'], 'にょ': ['ny', 'o'],
  'ひゃ': ['hy', 'a'], 'ひゅ': ['hy', 'u'], 'ひょ': ['hy', 'o'],
  'びゃ': ['by', 'a'], 'びゅ': ['by', 'u'], 'びょ': ['by', 'o'],
  'ぴゃ': ['py', 'a'], 'ぴゅ': ['py', 'u'], 'ぴょ': ['py', 'o'],
  'みゃ': ['my', 'a'], 'みゅ': ['my', 'u'], 'みょ': ['my', 'o'],
  'りゃ': ['ry', 'a'], 'りゅ': ['ry', 'u'], 'りょ': ['ry', 'o'],
  'ふぁ': ['f',  'a'], 'ふぃ': ['f',  'i'], 'ふぇ': ['f',  'e'], 'ふぉ': ['f',  'o'],
  'てぃ': ['t',  'i'], 'でぃ': ['d',  'i'], 'とぅ': ['t',  'u'], 'どぅ': ['d',  'u'],
  'うぃ': ['w',  'i'], 'うぇ': ['w',  'e'], 'うぉ': ['w',  'o'],
  'つぁ': ['ts', 'a'], 'つぃ': ['ts', 'i'], 'つぇ': ['ts', 'e'], 'つぉ': ['ts', 'o']
};

const MONO_MAP = {
  'あ': ['', 'a'], 'い': ['', 'i'], 'う': ['', 'u'], 'え': ['', 'e'], 'お': ['', 'o'],
  'ぁ': ['', 'a'], 'ぃ': ['', 'i'], 'ぅ': ['', 'u'], 'ぇ': ['', 'e'], 'ぉ': ['', 'o'],
  'か': ['k', 'a'], 'き': ['ky', 'i'], 'く': ['k', 'u'], 'け': ['k', 'e'], 'こ': ['k', 'o'],
  'が': ['g', 'a'], 'ぎ': ['gy', 'i'], 'ぐ': ['g', 'u'], 'げ': ['g', 'e'], 'ご': ['g', 'o'],
  'さ': ['s', 'a'], 'し': ['sh', 'i'], 'す': ['s', 'u'], 'せ': ['s', 'e'], 'そ': ['s', 'o'],
  'ざ': ['z', 'a'], 'じ': ['j',  'i'], 'ず': ['z', 'u'], 'ぜ': ['z', 'e'], 'ぞ': ['z', 'o'],
  'た': ['t', 'a'], 'ち': ['ch', 'i'], 'つ': ['ts', 'u'], 'て': ['t', 'e'], 'と': ['t', 'o'],
  'だ': ['d', 'a'], 'ぢ': ['j',  'i'], 'づ': ['z', 'u'], 'で': ['d', 'e'], 'ど': ['d', 'o'],
  'な': ['n', 'a'], 'に': ['ny', 'i'], 'ぬ': ['n', 'u'], 'ね': ['n', 'e'], 'の': ['n', 'o'],
  'は': ['h', 'a'], 'ひ': ['hy', 'i'], 'ふ': ['f', 'u'], 'へ': ['h', 'e'], 'ほ': ['h', 'o'],
  'ば': ['b', 'a'], 'び': ['by', 'i'], 'ぶ': ['b', 'u'], 'べ': ['b', 'e'], 'ぼ': ['b', 'o'],
  'ぱ': ['p', 'a'], 'ぴ': ['py', 'i'], 'ぷ': ['p', 'u'], 'ぺ': ['p', 'e'], 'ぽ': ['p', 'o'],
  'ま': ['m', 'a'], 'み': ['my', 'i'], 'む': ['m', 'u'], 'め': ['m', 'e'], 'も': ['m', 'o'],
  'や': ['y', 'a'], 'ゆ': ['y', 'u'], 'よ': ['y', 'o'],
  'ゃ': ['y', 'a'], 'ゅ': ['y', 'u'], 'ょ': ['y', 'o'],
  'ら': ['r', 'a'], 'り': ['ry', 'i'], 'る': ['r', 'u'], 'れ': ['r', 'e'], 'ろ': ['r', 'o'],
  'わ': ['w', 'a'], 'を': ['', 'o'], 'ゔ': ['b', 'u']
};

const VOICELESS_CONS = new Set(['k', 'ky', 's', 'sh', 't', 'ch', 'ts', 'h', 'hy', 'f', 'p', 'py']);

const CLEAN_KANJI_LEXICON = [
  ['おはようございます', 'おはようございます'],
  ['ありがとうございます', 'ありがとうございます'],
  ['よろしくお願いします', 'よろしくおねがいします'],
  ['大丈夫', 'だいじょうぶ'], ['一生懸命', 'いっしょうけんめい'], ['不思議', 'ふしぎ'],
  ['空気', 'くうき'], ['声道', 'せいどう'], ['声帯', 'せいたい'], ['呼吸', 'こきゅう'],
  ['裏声', 'うらごえ'], ['地声', 'じごえ'], ['頭声', 'とうせい'], ['高音', 'こうおん'],
  ['今日', 'きょう'], ['明日', 'あした'], ['昨日', 'きのう'], ['毎日', 'まいにち'],
  ['天気', 'てんき'], ['元気', 'げんき'], ['気持ち', 'きもち'], ['本当', 'ほんとう'],
  ['時間', 'じかん'], ['瞬間', 'しゅんかん'], ['空間', 'くうかん'], ['人間', 'にんげん'],
  ['世界', 'せかい'], ['未来', 'みらい'], ['自然', 'しぜん'], ['言葉', 'ことば'],
  ['音楽', 'おんがく'], ['歌声', 'うたごえ'], ['音声', 'おんせい'], ['発音', 'はつおん'],
  ['母音', 'ぼいん'], ['子音', 'しいん'], ['実験', 'じっけん'], ['成功', 'せいこう'],
  ['単体試験', 'たんたいしけん'], ['試験', 'しけん'], ['物理', 'ぶつり'], ['波動', 'はどう'],
  ['船長', 'せんちょう'], ['判断', 'はんだん'], ['進歩', 'しんぽ'], ['大陸', 'たいりく'],
  ['私', 'わたし'], ['僕', 'ぼく'], ['君', 'きみ'], ['皆', 'みんな'],
  ['空', 'そら'], ['海', 'うみ'], ['風', 'かぜ'], ['光', 'ひかり'], ['花', 'はな'],
  ['声', 'こえ'], ['音', 'おと'], ['歌', 'うた'], ['心', 'こころ'], ['息', 'いき']
].sort((a, b) => b[0].length - a[0].length);

export function normalizeAirText(input) {
  let s = String(input || '').trim();
  s = s.replace(/([一-龯々〆ヵヶ])は(?!ず)/g, '$1わ');
  s = s.replace(/([一-龯々〆ヵヶ])へ/g, '$1え');
  for (const [kanji, kana] of CLEAN_KANJI_LEXICON) {
    if (s.includes(kanji)) s = s.split(kanji).join(kana);
  }
  let hira = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    hira += (code >= 0x30a1 && code <= 0x30f6) ? String.fromCharCode(code - 0x60) : s[i];
  }
  s = hira
    .replace(/こんにちは/g, 'こんにちわ')
    .replace(/こんばんは/g, 'こんばんわ')
    .replace(/(わたし|ぼく|きみ|みんな|これ|それ|あれ|ここ|そこ|きょう|あした|きのう|いま|てんき|こえ|おと)は/g, '$1わ')
    .replace(/(から|まで|より|で|に|と)は(?=[、。！？!?\s　]|$)/g, '$1わ')
    .replace(/(ここ|そこ|あそこ|どこ|みらい|そら|うみ|まえ|さき)へ/g, '$1え');
  return s;
}

export function fujisakiGp(t, alpha = 3.1) {
  if (t <= 0) return 0.0;
  const x = alpha * t;
  return alpha * x * Math.exp(-x);
}

export function fujisakiGa(t, beta = 20.0, gamma = 0.9) {
  if (t <= 0) return 0.0;
  const resp = 1.0 - (1.0 + beta * t) * Math.exp(-beta * t);
  return resp > gamma ? gamma : resp;
}

export function compileAirGesturePlan(text, opts = {}) {
  const norm = normalizeAirText(text);
  const baseMoraSec = clamp((opts.moraMs ?? 132) / 1000.0, 0.065, 0.360);
  const basePitchHz = clamp(opts.pitchHz ?? 235.0, 65.0, 880.0);
  const rawSwingSemi = clamp(opts.swingSemi ?? 5.5, 0.5, 16.0);
  // Nonlinear cricothyroid ligament stiffness compresses pitch swing at extreme soprano F0 (>310 Hz),
  // preventing spoken F5 (698 Hz) accents from screaming past 1,100 Hz!
  const ligamentCompression = 1.0 / (1.0 + Math.max(0.0, (basePitchHz - 310.0) / 235.0));
  const effSwingSemi = rawSwingSemi * ligamentCompression;

  const rawTokens = [];
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    if (ch === ' ' || ch === '　') { i++; continue; }
    if (ch === '、' || ch === ',') { rawTokens.push({ type: 'pause', durSec: baseMoraSec * 1.45, punct: ch }); i++; continue; }
    if (ch === '。' || ch === '.' || ch === '！' || ch === '!' || ch === '？' || ch === '?') {
      rawTokens.push({ type: 'pause', durSec: baseMoraSec * 2.1, punct: ch, question: (ch === '？' || ch === '?') });
      i++; continue;
    }
    if (ch === "'" || ch === '’') {
      if (rawTokens.length > 0) rawTokens[rawTokens.length - 1].accentKernel = true;
      i++; continue;
    }
    if (ch === 'ー' || ch === '〜' || ch === '~') {
      const prevMora = [...rawTokens].reverse().find(t => t.type === 'mora' && t.vowel && t.vowel !== 'N');
      if (prevMora) {
        // Coalesce long-vowel extension directly onto preceding mora so sustained vibrato & airflow stay seamless!
        prevMora.durMultiplier = (prevMora.durMultiplier || 1.0) + 0.96;
        prevMora.sustained = true;
      } else {
        rawTokens.push({ type: 'mora', cons: '', vowel: 'a', long: true, sustained: true });
      }
      i++; continue;
    }
    if (ch === 'っ') { rawTokens.push({ type: 'geminate' }); i++; continue; }
    if (ch === 'ん') { rawTokens.push({ type: 'mora', cons: '', vowel: 'N', nasalMora: true }); i++; continue; }

    const pair = norm.slice(i, i + 2);
    if (pair.length === 2 && DIGRAPH_MAP[pair]) {
      const [c, v] = DIGRAPH_MAP[pair];
      rawTokens.push({ type: 'mora', cons: c, vowel: v, kana: pair });
      i += 2; continue;
    }
    if (MONO_MAP[ch]) {
      const [c, v] = MONO_MAP[ch];
      const prev = rawTokens[rawTokens.length - 1];
      if (ch === 'う' && prev && prev.type === 'mora' && prev.vowel === 'o') {
        prev.durMultiplier = (prev.durMultiplier || 1.0) + 0.94;
        prev.sustained = true;
      } else {
        rawTokens.push({ type: 'mora', cons: c, vowel: v, kana: ch });
      }
      i++; continue;
    }
    i++;
  }

  let prevDevoiced = false;
  for (let idx = 0; idx < rawTokens.length; idx++) {
    const tk = rawTokens[idx];
    if (tk.type !== 'mora') { prevDevoiced = false; continue; }
    const next = rawTokens[idx + 1];
    const isHigh = (tk.vowel === 'i' || tk.vowel === 'u') && !tk.sustained;
    if (isHigh && VOICELESS_CONS.has(tk.cons) && !prevDevoiced) {
      const nextVoiceless = next && next.type === 'mora' && VOICELESS_CONS.has(next.cons);
      const prePauseCopula = (!next || next.type === 'pause') && (tk.kana === 'す' || tk.kana === 'し');
      if (nextVoiceless || prePauseCopula) {
        tk.devoiced = true;
        prevDevoiced = true;
        continue;
      }
    }
    prevDevoiced = false;
  }

  let tCursor = 0.045;
  const vowelEvents = [];
  const consEvents = [];
  const phraseSpans = [];
  let phraseStart = tCursor;
  let phraseMorae = [];

  const flushPhrase = (isQuestion = false) => {
    if (phraseMorae.length > 0) {
      phraseSpans.push({
        tStart: phraseStart,
        tEnd: tCursor,
        morae: phraseMorae,
        isQuestion
      });
      phraseMorae = [];
    }
  };

  for (let idx = 0; idx < rawTokens.length; idx++) {
    const tk = rawTokens[idx];
    if (tk.type === 'pause') {
      flushPhrase(Boolean(tk.question));
      vowelEvents.push({
        tStart: tCursor,
        tEnd: tCursor + tk.durSec,
        vowel: vowelEvents.length ? vowelEvents[vowelEvents.length - 1].vowel : 'a',
        silent: true
      });
      tCursor += tk.durSec;
      phraseStart = tCursor;
      continue;
    }

    if (tk.type === 'geminate') {
      const nextMora = rawTokens.slice(idx + 1).find(x => x.type === 'mora' && x.cons);
      const dur = baseMoraSec * 0.92;
      if (nextMora && CONSONANT_GESTURES[nextMora.cons]) {
        nextMora.geminatePreHoldSec = dur;
      }
      vowelEvents.push({
        tStart: tCursor,
        tEnd: tCursor + dur,
        vowel: nextMora ? nextMora.vowel : 'a',
        geminateSilence: true
      });
      tCursor += dur;
      continue;
    }

    const opennessScale = tk.vowel === 'a' ? 1.06 : (tk.vowel === 'i' || tk.vowel === 'u') ? 0.94 : 1.0;
    const devoicedScale = tk.devoiced ? 0.80 : 1.0;
    const nextTk = rawTokens[idx + 1];
    const boundaryScale = (!nextTk || nextTk.type === 'pause') ? 1.16 : 1.0;
    const mult = tk.durMultiplier || 1.0;
    const durSec = baseMoraSec * opennessScale * devoicedScale * boundaryScale * mult;

    const tMoraStart = tCursor;
    const tMoraEnd = tCursor + durSec;
    const isIntervocalic = phraseMorae.length > 0 && !tk.geminatePreHoldSec;
    const nextIsNasal = Boolean(nextTk && nextTk.type === 'mora' && (nextTk.vowel === 'N' || nextTk.cons === 'm' || nextTk.cons === 'n' || nextTk.cons === 'ny' || nextTk.cons === 'my'));

    vowelEvents.push({
      tStart: tMoraStart,
      tEnd: tMoraEnd,
      vowel: tk.vowel,
      kana: tk.kana || '',
      devoiced: Boolean(tk.devoiced),
      sustained: Boolean(tk.sustained || durSec >= 0.175),
      anticipateNasal: nextIsNasal
    });

    if (tk.cons && CONSONANT_GESTURES[tk.cons]) {
      const cg = CONSONANT_GESTURES[tk.cons];
      const preHold = tk.geminatePreHoldSec || 0.0;
      // Intervocalic voiced stops & taps soften slightly (~20% shorter hold) for fluid conversational rhythm!
      const lenitionScale = (isIntervocalic && cg.voiced && (cg.manner === 'stop' || cg.manner === 'tap')) ? 0.80 : 1.0;
      const holdSec = (cg.holdMs / 1000.0) * lenitionScale + preHold;
      const fricSec = (cg.fricMs || 0) / 1000.0;
      const relSec = (cg.relMs / 1000.0);
      // Japanese Mora P-Center Alignment: align consonant release right onto tMoraStart (+10ms)
      const leadSec = Math.min(0.036, holdSec * 0.62);
      const cStart = Math.max(0.010, tMoraStart - leadSec);
      consEvents.push({
        cons: tk.cons,
        tier: cg.tier || 'tip',
        spec: cg,
        tOnset: cStart,
        tHoldEnd: cStart + holdSec,
        tFricEnd: cStart + holdSec + fricSec,
        tReleaseEnd: cStart + holdSec + fricSec + relSec,
        nextVowel: tk.vowel,
        intervocalic: isIntervocalic,
        devoicedMora: Boolean(tk.devoiced)
      });
    }

    phraseMorae.push({
      tStart: tMoraStart,
      tEnd: tMoraEnd,
      accentKernel: Boolean(tk.accentKernel)
    });
    tCursor = tMoraEnd;
  }
  flushPhrase(false);

  const totalDurationSec = tCursor + 0.11;

  const phraseCmds = [];
  const accentCmds = [];
  const questionCmds = [];
  const swingScale = effSwingSemi / 5.5;

  for (let pIdx = 0; pIdx < phraseSpans.length; pIdx++) {
    const sp = phraseSpans[pIdx];
    phraseCmds.push({ t0: Math.max(0.0, sp.tStart - 0.065), ap: (pIdx === 0 ? 0.24 : 0.16) * swingScale });
    const explicitKernelIdx = sp.morae.findIndex(m => m.accentKernel);
    const kernelIdx = explicitKernelIdx >= 0
      ? explicitKernelIdx
      : Math.max(0, Math.min(sp.morae.length - 1, sp.morae.length <= 2 ? 0 : sp.morae.length - 2));
    const t1 = sp.morae.length > 1 ? sp.morae[0].tStart + 0.025 : sp.morae[0].tStart;
    const t2 = sp.morae[kernelIdx].tEnd;
    if (t2 > t1 + 0.02) {
      accentCmds.push({ t1, t2, aa: 0.22 * swingScale });
    }
    if (sp.isQuestion) {
      questionCmds.push({ t1: Math.max(sp.tStart, sp.tEnd - 0.13), t2: sp.tEnd + 0.08, aa: 0.34 * Math.max(0.55, ligamentCompression) });
    }
  }

  return {
    normalizedText: norm,
    totalDurationSec,
    basePitchHz,
    effSwingSemi: Number(effSwingSemi.toFixed(2)),
    ligamentCompression: Number(ligamentCompression.toFixed(3)),
    vowelEvents,
    consEvents,
    phraseSpans,
    phraseCmds,
    accentCmds,
    questionCmds
  };
}

export function evalProsodyAtTime(plan, t) {
  let phraseResp = 0.0;
  for (let i = 0; i < plan.phraseCmds.length; i++) {
    const pc = plan.phraseCmds[i];
    phraseResp += pc.ap * fujisakiGp(t - pc.t0, 3.1);
  }
  let accentResp = 0.0;
  for (let i = 0; i < plan.accentCmds.length; i++) {
    const ac = plan.accentCmds[i];
    accentResp += ac.aa * (fujisakiGa(t - ac.t1, 20.0) - fujisakiGa(t - ac.t2, 20.0));
  }
  let questResp = 0.0;
  for (let i = 0; i < plan.questionCmds.length; i++) {
    const qc = plan.questionCmds[i];
    questResp += qc.aa * (fujisakiGa(t - qc.t1, 24.0) - fujisakiGa(t - qc.t2, 24.0));
  }

  let f0Hz = plan.basePitchHz * Math.exp(phraseResp + accentResp + questResp - 0.08);

  // Blooming physiological vibrato (~5.3 Hz) on sustained vowels (>65ms after vowel onset), stronger in head voice!
  for (let k = 0; k < plan.vowelEvents.length; k++) {
    const ve = plan.vowelEvents[k];
    if (ve.sustained && !ve.silent && t >= ve.tStart + 0.055 && t <= ve.tEnd) {
      const bloom = clamp((t - (ve.tStart + 0.055)) / 0.095, 0.0, 1.0);
      const headBoost = plan.basePitchHz > 320 ? 1.55 : 1.0;
      const depth = 0.0085 * bloom * headBoost;
      f0Hz *= 1.0 + depth * Math.sin(2.0 * Math.PI * 5.3 * (t - ve.tStart));
      break;
    }
  }

  let pSub = 0.0;
  let accentDrive = 0.0;
  for (let i = 0; i < plan.phraseSpans.length; i++) {
    const sp = plan.phraseSpans[i];
    if (t >= sp.tStart - 0.035 && t <= sp.tEnd + 0.075) {
      const attack = clamp((t - (sp.tStart - 0.035)) / 0.038, 0.0, 1.0);
      const decay = clamp(((sp.tEnd + 0.075) - t) / 0.090, 0.0, 1.0);
      const prog = clamp((t - sp.tStart) / Math.max(0.2, sp.tEnd - sp.tStart), 0.0, 1.0);
      const declin = 1.0 - 0.14 * prog;
      // Phrase-internal adduction & subglottal effort swing: bloom on accent plateau, relax on phrase tail!
      const pitchRatio = clamp(f0Hz / Math.max(80.0, plan.basePitchHz), 0.78, 1.32);
      const normAcc = clamp((accentResp + 0.55 * phraseResp + 0.65 * questResp) / 0.22, -0.35, 1.20);
      const tailRelax = prog > 0.74 && questResp < 0.05 ? -0.38 * ((prog - 0.74) / 0.26) : 0.0;
      accentDrive = normAcc * 0.85 + tailRelax;
      const effortBoost = Math.pow(pitchRatio, 0.96) * (1.0 + 0.13 * normAcc + 0.11 * tailRelax);
      const env = 0.76 * effortBoost * Math.sin(0.5 * Math.PI * attack) * Math.sin(0.5 * Math.PI * decay) * declin;
      if (env > pSub) pSub = env;
    }
  }
  return { f0Hz, pSub, accentDrive };
}

/**
 * Run continuous sample-by-sample 1D Air Tracing with Multi-Tier Articulators & CT/TA Register Control
 */
export function traceGesturePlanToAudio(plan, opts = {}) {
  const sampleRate = opts.sampleRate ?? 24000;
  const totalSamples = Math.max(1, Math.round(plan.totalDurationSec * sampleRate));
  const pcm = new Float32Array(totalSamples);
  const registerMode = opts.registerMode || 'auto';

  const tube = new AirTracerTube({
    baseTractCm: opts.baseTractCm ?? 15.0,
    piriformScale: opts.piriformScale ?? 1.0,
    breathiness: opts.breathiness ?? 0.018,
    tension: opts.tension ?? 0.56,
    registerMode,
    mucosalPolish: opts.mucosalPolish ?? false,
    seed: opts.seed ?? 0x6b6f6532
  });

  const firstVowelKey = plan.vowelEvents.find(v => !v.silent)?.vowel || 'a';
  const initV = VOWEL_TUBE_TARGETS[firstVowelKey] || VOWEL_TUBE_TARGETS.a;
  const sPos = { x: initV.bodyPos, v: 0 };
  const sArea = { x: initV.bodyArea, v: 0 };
  const sSigma = { x: initV.bodySigma, v: 0 };
  const sPhar = { x: initV.pharArea, v: 0 };
  const sOral = { x: initV.oralArea, v: 0 };
  const sLip = { x: initV.lipArea, v: 0 };
  const sProt = { x: initV.protrudeCm, v: 0 };
  const sVelum = { x: initV.velumArea, v: 0 };
  const sAbd = { x: 0.35, v: 0 };

  const stepCritDamped = (st, target, tau, dt) => {
    const w = 1.0 / tau;
    const acc = w * w * (target - st.x) - 2.0 * w * st.v;
    st.v += acc * dt;
    st.x += st.v * dt;
  };

  const captureTelemetry = Boolean(opts.captureTelemetry);
  const telemetryStepSec = clamp(opts.telemetryStepSec ?? 0.008, 0.00025, 0.05);
  const telemetry = [];
  let nextTelemTime = 0.0;

  let simTime = 0.0;
  let prevSimTime = 0.0;
  let prevSample = 0.0;
  let aaSample = 0.0;
  let outIdx = 0;
  let subTick = 0;

  const tiers = {
    body: { w: 0, place: 12, sigma: 1.9, minArea: 1.0 },
    tip:  { w: 0, place: 19.6, sigma: 1.1, minArea: 1.0 },
    lip:  { w: 0, place: 22.4, sigma: 1.25, minArea: 1.0 }
  };

  const ctrl = {
    bodyPos: sPos.x,
    bodyArea: sArea.x,
    bodySigma: sSigma.x,
    pharArea: sPhar.x,
    oralArea: sOral.x,
    lipArea: sLip.x,
    protrudeCm: sProt.x,
    velumArea: sVelum.x,
    glottalAbduction: sAbd.x,
    subglottalPressure: 0.0,
    f0Hz: plan.basePitchHz,
    accentDrive: 0.0,
    registerMode,
    tiers,
    teethJet: 0.45,
    edgeDipole: 0.25,
    incisorArea: 0.0,
    sublingualCavity: 0.0
  };

  while (outIdx < totalSamples) {
    const refreshGeom = (subTick & 7) === 0;
    subTick++;

    if (refreshGeom) {
      const dtBlock = tube.dt * 8.0;
      const tLook = simTime + 0.022;
      let vTarget = initV;
      let isDevoicedVowel = false;
      let isGeminateHold = false;
      let anticipateNasal = false;
      for (let k = 0; k < plan.vowelEvents.length; k++) {
        const ve = plan.vowelEvents[k];
        if (tLook >= ve.tStart && tLook < ve.tEnd) {
          vTarget = VOWEL_TUBE_TARGETS[ve.vowel] || VOWEL_TUBE_TARGETS.a;
          isDevoicedVowel = Boolean(ve.devoiced) && (simTime >= ve.tStart && simTime < ve.tEnd);
          isGeminateHold = Boolean(ve.geminateSilence) && (simTime >= ve.tStart && simTime < ve.tEnd);
          anticipateNasal = Boolean(ve.anticipateNasal) && (simTime >= ve.tEnd - 0.038);
          break;
        }
      }

      // Reset per-tier independent constrictions
      tiers.body.w = 0.0;
      tiers.tip.w  = 0.0;
      tiers.lip.w  = 0.0;

      let dominantW = 0.0;
      let consVelum = -1.0;
      let consAbd = 0.0;
      let teethJet = 0.45;
      let edgeDipole = 0.25;
      let incisorArea = 0.0;
      let sublingualCavity = 0.0;
      let palatalPull = 0.0;
      let backRoundPull = 0.0;

      for (let c = 0; c < plan.consEvents.length; c++) {
        const ce = plan.consEvents[c];
        // Tier-specific onset speed: tongue tip (14ms) & lips (17ms) move faster than tongue dorsum (23ms)!
        const onsetLead = ce.tier === 'tip' ? 0.014 : ce.tier === 'lip' ? 0.017 : 0.023;
        if (simTime < ce.tOnset - onsetLead || simTime > ce.tReleaseEnd + 0.015) continue;
        const sp = ce.spec;

        let w = 0.0;
        let targetMinA = sp.minArea;
        if (simTime < ce.tOnset) {
          const u = clamp((simTime - (ce.tOnset - onsetLead)) / onsetLead, 0.0, 1.0);
          w = 0.5 * (1.0 - Math.cos(Math.PI * u));
        } else if (simTime <= ce.tHoldEnd) {
          w = 1.0;
        } else if (sp.manner === 'affr' && simTime <= ce.tFricEnd) {
          w = 1.0;
          const u = clamp((simTime - ce.tHoldEnd) / Math.max(0.006, ce.tFricEnd - ce.tHoldEnd), 0.0, 1.0);
          targetMinA = sp.minArea + (sp.fricArea - sp.minArea) * Math.pow(u, 0.45);
        } else {
          const tRelStart = sp.manner === 'affr' ? ce.tFricEnd : ce.tHoldEnd;
          const u = clamp((simTime - tRelStart) / Math.max(0.006, ce.tReleaseEnd - tRelStart), 0.0, 1.0);
          w = 0.5 * (1.0 + Math.cos(Math.PI * u));
          if (sp.manner === 'affr') targetMinA = sp.fricArea;
        }

        let place = sp.place;
        if (sp.coarticVelar) {
          const frontness = clamp((sPos.x - 10.5) / 5.5, -1.0, 1.0);
          place = 11.4 + 2.4 * frontness;
        }

        if (ce.tier !== 'glottis' && tiers[ce.tier] && w > tiers[ce.tier].w) {
          tiers[ce.tier].w = w;
          tiers[ce.tier].place = place;
          tiers[ce.tier].sigma = sp.sigma;
          tiers[ce.tier].minArea = targetMinA;
        }

        if (w > dominantW) {
          dominantW = w;
          teethJet = sp.teethJet;
          edgeDipole = sp.edgeDipole ?? 0.25;
          incisorArea = sp.incisorArea ?? 0.0;
          sublingualCavity = sp.sublingualCavity ?? 0.0;
        }
        if (sp.velum > 0.1 && w > 0.20) {
          consVelum = Math.max(consVelum, sp.velum * w);
        }
        // Native Japanese lightly-aspirated stops: abduction relaxes briskly right at stop release so vowel VOT is crisp!
        const abdEnv = (sp.manner === 'stop' && !sp.voiced && simTime > ce.tHoldEnd) ? w * 0.58 : w;
        consAbd = Math.max(consAbd, sp.abd * abdEnv);
        if (sp.palatalize) palatalPull = Math.max(palatalPull, 0.46 * w);
        if (sp.backRound) backRoundPull = Math.max(backRoundPull, 0.55 * w);
      }

      const { f0Hz, pSub, accentDrive } = evalProsodyAtTime(plan, simTime);
      const targetAbd = clamp(
        Math.max(consAbd, isDevoicedVowel ? 0.90 : 0.0, isGeminateHold ? 0.55 : 0.0, pSub < 0.05 ? 0.70 : 0.0),
        0.0,
        1.0
      );
      let targetVelum = consVelum >= 0 ? Math.max(vTarget.velumArea, consVelum) : vTarget.velumArea;
      if (anticipateNasal) targetVelum = Math.max(targetVelum, 0.28); // Natural anticipatory vowel nasalization!

      let tgtPos = vTarget.bodyPos * (1.0 - palatalPull) + VOWEL_TUBE_TARGETS.i.bodyPos * palatalPull;
      let tgtBodyA = vTarget.bodyArea * (1.0 - palatalPull) + 0.42 * palatalPull;
      let tgtPharA = vTarget.pharArea * (1.0 - palatalPull) + VOWEL_TUBE_TARGETS.i.pharArea * palatalPull;
      let tgtProt = vTarget.protrudeCm * (1.0 - backRoundPull) + 0.65 * backRoundPull;

      // Biomechanical tier time constants: lips (22ms) & velum (22ms) & glottis (9ms) faster than tongue body (36ms)
      stepCritDamped(sPos,   tgtPos,             0.036, dtBlock);
      stepCritDamped(sArea,  tgtBodyA,           0.032, dtBlock);
      stepCritDamped(sSigma, vTarget.bodySigma,  0.038, dtBlock);
      stepCritDamped(sPhar,  tgtPharA,           0.038, dtBlock);
      stepCritDamped(sOral,  vTarget.oralArea,   0.036, dtBlock);
      stepCritDamped(sLip,   vTarget.lipArea,    0.022, dtBlock);
      stepCritDamped(sProt,  tgtProt,            0.038, dtBlock);
      stepCritDamped(sVelum, targetVelum,        0.022, dtBlock);
      stepCritDamped(sAbd,   targetAbd,          0.009, dtBlock);

      ctrl.bodyPos = sPos.x;
      ctrl.bodyArea = sArea.x;
      ctrl.bodySigma = sSigma.x;
      ctrl.pharArea = sPhar.x;
      ctrl.oralArea = sOral.x;
      ctrl.lipArea = sLip.x;
      ctrl.protrudeCm = sProt.x;
      ctrl.velumArea = sVelum.x;
      ctrl.glottalAbduction = sAbd.x;
      ctrl.subglottalPressure = pSub;
      ctrl.f0Hz = f0Hz;
      ctrl.accentDrive = accentDrive;
      ctrl.epilarynxArea = undefined; // Let CT/TA register solver determine epilaryngeal collar
      ctrl.teethJet = teethJet;
      ctrl.edgeDipole = edgeDipole;
      ctrl.incisorArea = incisorArea;
      ctrl.sublingualCavity = sublingualCavity;
    }

    const res = tube.step(ctrl, refreshGeom);

    const alphaAa = tube.alphaAa;
    aaSample = (1.0 - alphaAa) * res.sample + alphaAa * aaSample;

    prevSimTime = simTime;
    simTime += res.dt;

    if (captureTelemetry && simTime >= nextTelemTime) {
      const pProf = tube.snapshotPressureProfile();
      telemetry.push({
        t: Number(simTime.toFixed(4)),
        sampleAbs: Math.round(simTime * sampleRate),
        f0Hz: Number(ctrl.f0Hz.toFixed(1)),
        pSub: Number(ctrl.subglottalPressure.toFixed(3)),
        pOral: Number(tube.pOral.toFixed(3)),
        reynolds: Number(tube.lastReynolds.toFixed(3)),
        glotFlow: Number(tube.lastGlotFlow.toFixed(3)),
        lipArea: Number(sLip.x.toFixed(3)),
        oralArea: Number(sOral.x.toFixed(3)),
        velumArea: Number(sVelum.x.toFixed(3)),
        effTractCm: Number(res.effTractCm.toFixed(2)),
        aCT: Number(tube.regState.aCT.toFixed(3)),
        aTA: Number(tube.regState.aTA.toFixed(3)),
        register: tube.regState.registerLabel,
        minCell: tube.lastMinCell,
        minArea: Number(tube.lastMinArea.toFixed(4)),
        areas: Array.from(tube.areas, v => Number(v.toFixed(3))),
        pressure: Array.from(pProf, v => Number(v.toFixed(4)))
      });
      nextTelemTime += telemetryStepSec;
    }

    while (outIdx < totalSamples) {
      const tOut = outIdx / sampleRate;
      if (tOut > simTime) break;
      const frac = simTime > prevSimTime ? (tOut - prevSimTime) / (simTime - prevSimTime) : 1.0;
      pcm[outIdx] = prevSample + (aaSample - prevSample) * clamp(frac, 0.0, 1.0);
      outIdx++;
    }
    prevSample = aaSample;
  }

  let dcX = 0.0, dcY = 0.0;
  const rDc = 1.0 - (2.0 * Math.PI * 22.0) / sampleRate;
  let peak = 1e-6;
  for (let i = 0; i < totalSamples; i++) {
    const x = pcm[i];
    const y = x - dcX + rDc * dcY;
    dcX = x;
    dcY = y;
    pcm[i] = y;
    const ay = Math.abs(y);
    if (ay > peak) peak = ay;
  }

  if (peak > 1e-4) {
    const targetGain = clamp(0.68 / peak, 0.15, 32.0);
    for (let i = 0; i < totalSamples; i++) pcm[i] *= targetGain;
  }
  applyMasteringSoftLimiter(pcm, sampleRate, 0.91);

  return {
    pcm,
    sampleRate,
    plan,
    telemetry
  };
}

export function traceSpeechToWav(text, opts = {}) {
  const speechOpts = { baseTractCm: 13.8, pitchHz: 226.0, mucosalPolish: true, ...opts };
  const plan = compileAirGesturePlan(text, speechOpts);
  const traced = traceGesturePlanToAudio(plan, speechOpts);
  const wavBytes = encodeRiffWav16(traced.pcm, traced.sampleRate);
  return {
    ...traced,
    wavBytes
  };
}

/**
 * Measure exact emergent vocal-tract resonance peaks (F1..F4 Hz) of a static articulatory configuration
 */
export function measureTubeResonances(articState, opts = {}) {
  const baseTractCm = opts.baseTractCm ?? 15.0;
  const areas = computeVocalTractAreas(articState);
  const effTractCm = clamp(baseTractCm + (articState.protrudeCm ?? 0.0), 10.5, 23.0);
  const fSim = (N_ORAL_CELLS * C_SOUND_CM_S) / effTractCm;
  const velumArea = clamp(articState.velumArea ?? 0.001, 0.0005, 1.65);

  const f = new Float64Array(N_ORAL_CELLS);
  const b = new Float64Array(N_ORAL_CELLS);
  const fn = new Float64Array(N_NASAL_CELLS);
  const bn = new Float64Array(N_NASAL_CELLS);
  const fp = new Float64Array(N_PIRI_CELLS);
  const bp = new Float64Array(N_PIRI_CELLS);
  const nSteps = 2048;
  const ir = new Float64Array(nSteps);

  let lipLp = 0.0, nosLp = 0.0, g1 = 0.0, g2 = 0.0;
  const lipRadius = Math.sqrt(areas[N_ORAL_CELLS - 1] / Math.PI);
  const fcLip = (3.0 * C_SOUND_CM_S) / (16.0 * Math.max(0.16, lipRadius));
  const alphaLip = Math.exp((-2.0 * Math.PI * Math.min(0.44 * fSim, fcLip)) / fSim);

  const nosRadius = Math.sqrt(NASAL_AREA_PROFILE[N_NASAL_CELLS - 1] / Math.PI);
  const fcNos = (3.0 * C_SOUND_CM_S) / (16.0 * nosRadius);
  const alphaNos = Math.exp((-2.0 * Math.PI * Math.min(0.44 * fSim, fcNos)) / fSim);
  const gPole = Math.exp((-2.0 * Math.PI * 190.0) / fSim);
  const piriScale = opts.piriformScale ?? 1.0;

  for (let n = 0; n < nSteps; n++) {
    const imp = n === 0 ? 1.0 : 0.0;
    g1 = (1.0 - gPole) * imp + gPole * g1;
    g2 = (1.0 - gPole) * g1 + gPole * g2;

    const fN = new Float64Array(N_ORAL_CELLS);
    const bN = new Float64Array(N_ORAL_CELLS);
    const fnN = new Float64Array(N_NASAL_CELLS);
    const bnN = new Float64Array(N_NASAL_CELLS);
    fN[0] = g2 * 40.0 + 0.90 * b[0];

    for (let k = 0; k < N_ORAL_CELLS - 1; k++) {
      if (k === 1 && piriScale > 0.02) {
        const p0 = PIRI_AREA_PROFILE[0] * piriScale;
        const G = areas[1] + areas[2] + p0;
        const u1 = Math.sqrt(areas[1] / G), u2 = Math.sqrt(areas[2] / G), u3 = Math.sqrt(p0 / G);
        const dot2 = 2.0 * (u1 * f[1] + u2 * b[2] + u3 * bp[0]);
        bN[1] = dot2 * u1 - f[1];
        fN[2] = dot2 * u2 - b[2];
        const fp0 = dot2 * u3 - bp[0];
        const bp0 = PIRI_R0 * fp[0] + PIRI_T0 * bp[1];
        const fp1 = PIRI_T0 * fp[0] - PIRI_R0 * bp[1];
        const bp1 = PIRI_R1 * fp[1] + PIRI_T1 * bp[2];
        const fp2 = PIRI_T1 * fp[1] - PIRI_R1 * bp[2];
        const bp2 = 0.95 * fp[2];
        fp[0] = 0.988 * fp0; bp[0] = 0.988 * bp0;
        fp[1] = 0.988 * fp1; bp[1] = 0.988 * bp1;
        fp[2] = 0.988 * fp2; bp[2] = 0.988 * bp2;
        continue;
      }
      if (k === 9) {
        const Gv = areas[9] + areas[10] + velumArea;
        const u1 = Math.sqrt(areas[9] / Gv), u2 = Math.sqrt(areas[10] / Gv), u3 = Math.sqrt(velumArea / Gv);
        const dot2 = 2.0 * (u1 * f[9] + u2 * b[10] + u3 * bn[0]);
        bN[9] = dot2 * u1 - f[9];
        fN[10] = dot2 * u2 - b[10];
        fnN[0] = dot2 * u3 - bn[0];
        continue;
      }
      const Ak = areas[k], Ak1 = areas[k + 1];
      const r = (Ak - Ak1) / (Ak + Ak1);
      const t = Math.sqrt(Math.max(0.0, 1.0 - r * r));
      bN[k] = r * f[k] + t * b[k + 1];
      fN[k + 1] = t * f[k] - r * b[k + 1];
    }

    for (let m = 0; m < N_NASAL_CELLS - 1; m++) {
      bnN[m] = NASAL_R[m] * fn[m] + NASAL_T[m] * bn[m + 1];
      fnN[m + 1] = NASAL_T[m] * fn[m] - NASAL_R[m] * bn[m + 1];
    }

    const fLip = f[N_ORAL_CELLS - 1];
    lipLp = (1.0 - alphaLip) * fLip + alphaLip * lipLp;
    bN[N_ORAL_CELLS - 1] = -0.988 * lipLp;
    const oralRad = fLip + bN[N_ORAL_CELLS - 1];

    const fNos = fn[N_NASAL_CELLS - 1];
    nosLp = (1.0 - alphaNos) * fNos + alphaNos * nosLp;
    bnN[N_NASAL_CELLS - 1] = -0.985 * nosLp;
    const nasalRad = fNos + bnN[N_NASAL_CELLS - 1];

    ir[n] = oralRad + 0.92 * nasalRad;

    for (let k = 0; k < N_ORAL_CELLS; k++) {
      const loss = 1.0 - 0.0042 / Math.sqrt(Math.max(0.06, areas[k]));
      f[k] = loss * fN[k];
      b[k] = loss * bN[k];
    }
    for (let m = 0; m < N_NASAL_CELLS; m++) {
      fn[m] = 0.988 * fnN[m];
      bn[m] = 0.988 * bnN[m];
    }
  }

  const spectrum = [];
  let maxDb = -120.0;
  for (let hz = 180; hz <= 5200; hz += 15) {
    let re = 0.0, im = 0.0;
    const w = (2.0 * Math.PI * hz) / fSim;
    for (let n = 0; n < nSteps; n++) {
      re += ir[n] * Math.cos(w * n);
      im -= ir[n] * Math.sin(w * n);
    }
    const db = 10.0 * Math.log10(re * re + im * im + 1e-18);
    if (db > maxDb) maxDb = db;
    spectrum.push({ hz, db });
  }

  const formants = [];
  for (let i = 2; i < spectrum.length - 2; i++) {
    const c = spectrum[i].db;
    if (
      c > spectrum[i - 1].db &&
      c > spectrum[i + 1].db &&
      c >= spectrum[i - 2].db &&
      c >= spectrum[i + 2].db &&
      c - maxDb > -38.0
    ) {
      formants.push({ hz: spectrum[i].hz, relDb: Number((c - maxDb).toFixed(1)) });
    }
  }

  return {
    effTractCm: Number(effTractCm.toFixed(2)),
    areas: Array.from(areas, x => Number(x.toFixed(3))),
    formants: formants.slice(0, 4),
    spectrum: spectrum.map(s => ({ hz: s.hz, relDb: Number((s.db - maxDb).toFixed(2)) }))
  };
}

/**
 * Comprehensive Standalone Acoustic, Adduction-Swing & KOE1-Bridge Diagnostic Suite
 */
export function evaluateAirTraceDiagnostics(directPcm, sampleRate = 24000) {
  let peak = 0.0, sumSq = 0.0;
  for (let i = 0; i < directPcm.length; i++) {
    const a = Math.abs(directPcm[i]);
    if (a > peak) peak = a;
    sumSq += directPcm[i] * directPcm[i];
  }
  const rmsDirect = Math.sqrt(sumSq / Math.max(1, directPcm.length));

  const koeBytes = encodeWavToKoe(directPcm, sampleRate);
  const parsed = parseKoeBytes(koeBytes);
  const wtw = renderKoeToWav(koeBytes);
  const wtwWavBytes = encodeRiffWav16(wtw.pcm, wtw.sr);

  let wtwSq = 0.0;
  for (let i = 0; i < wtw.pcm.length; i++) wtwSq += wtw.pcm[i] * wtw.pcm[i];
  const rmsWtw = Math.sqrt(wtwSq / Math.max(1, wtw.pcm.length));
  const wtwRmsDiffDb = 20.0 * Math.log10((rmsWtw + 1e-12) / (rmsDirect + 1e-12));

  let sumShape = 0.0, nPairs = 0;
  let sum6to8 = 0.0, nVoiced = 0;
  const sinSum = new Float64Array(8);
  const cosSum = new Float64Array(8);

  // Also measure phrase-internal clarity swing: 1.1-3.3 kHz (voicedDb bands 11..18) minus low foundation (bands 0..5)
  const clarityRatios = [];

  for (let k = 0; k < parsed.frames.length; k++) {
    const cur = parsed.frames[k];
    if (cur.f0 > 50) {
      let pk = -99.0;
      for (let b = 0; b < 28; b++) if (cur.voicedDb[b] > pk) pk = cur.voicedDb[b];
      sum6to8 += ((cur.voicedDb[23] + cur.voicedDb[24] + cur.voicedDb[25]) / 3.0) - pk;
      for (let m = 0; m < 8; m++) {
        sinSum[m] += Math.sin(cur.lowPhase[m]);
        cosSum[m] += Math.cos(cur.lowPhase[m]);
      }
      let lowBand = -99.0, midBandSum = 0.0;
      for (let b = 0; b <= 6; b++) if (cur.voicedDb[b] > lowBand) lowBand = cur.voicedDb[b];
      for (let b = 11; b <= 18; b++) midBandSum += cur.voicedDb[b];
      clarityRatios.push((midBandSum / 8.0) - lowBand);
      nVoiced++;
    }
    if (k > 0 && parsed.frames[k - 1].f0 > 50 && cur.f0 > 50) {
      const prev = parsed.frames[k - 1];
      let mP = 0.0, mC = 0.0;
      for (let b = 0; b < 28; b++) { mP += prev.voicedDb[b]; mC += cur.voicedDb[b]; }
      mP /= 28.0; mC /= 28.0;
      let sq = 0.0;
      for (let b = 0; b < 28; b++) {
        const d = (cur.voicedDb[b] - mC) - (prev.voicedDb[b] - mP);
        sq += d * d;
      }
      sumShape += Math.sqrt(sq / 28.0);
      nPairs++;
    }
  }

  clarityRatios.sort((a, b) => a - b);
  const adductionSwingDb = clarityRatios.length >= 6
    ? clarityRatios[Math.floor(clarityRatios.length * 0.88)] - clarityRatios[Math.floor(clarityRatios.length * 0.12)]
    : 0.0;

  let phaseCircStdMean = 0.0;
  if (nVoiced > 1) {
    let stdAcc = 0.0;
    for (let m = 0; m < 8; m++) {
      const R = Math.min(0.999999, Math.hypot(sinSum[m], cosSum[m]) / nVoiced);
      stdAcc += Math.sqrt(-2.0 * Math.log(Math.max(1e-6, R)));
    }
    phaseCircStdMean = stdAcc / 8.0;
  }

  const winLen = Math.min(directPcm.length, Math.round(0.024 * sampleRate));
  const candidates = [];
  for (let k = 1; k < parsed.frames.length - 1; k++) {
    const fPrev = parsed.frames[k - 1], fr = parsed.frames[k], fNext = parsed.frames[k + 1];
    if (fr.f0 > 70 && fPrev.f0 > 70 && fNext.f0 > 70) {
      const slope = Math.abs(fNext.f0 - fPrev.f0) / fr.f0;
      const i0 = clamp(k * parsed.hop - (winLen >> 1), 0, Math.max(0, directPcm.length - winLen));
      let e = 0.0;
      for (let j = 0; j < winLen; j++) e += directPcm[i0 + j] * directPcm[i0 + j];
      candidates.push({ i0, f0: fr.f0, score: e / (1.0 + 18.0 * slope) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const checkList = candidates.length > 0 ? candidates.slice(0, 4) : [{ i0: 0, f0: 220 }];
  let maxR = 0.01;
  for (const cand of checkList) {
    const approxLag = Math.round(sampleRate / clamp(cand.f0, 75, 750));
    const minLag = Math.max(16, approxLag - 18);
    const maxLag = Math.min(winLen >> 1, approxLag + 18);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0.0, e0 = 0.0, e1 = 0.0;
      for (let j = 0; j < winLen - lag; j++) {
        const a = directPcm[cand.i0 + j];
        const b = directPcm[cand.i0 + j + lag];
        num += a * b; e0 += a * a; e1 += b * b;
      }
      const r = num / Math.sqrt(e0 * e1 + 1e-18);
      if (r > maxR) maxR = r;
    }
  }
  const rClamp = clamp(maxR, 0.02, 0.995);
  const hnrDb = 10.0 * Math.log10(rClamp / (1.0 - rClamp));

  return {
    durationSec: Number((directPcm.length / sampleRate).toFixed(3)),
    peakDbfs: Number((20.0 * Math.log10(peak + 1e-12)).toFixed(2)),
    rmsDbfs: Number((20.0 * Math.log10(rmsDirect + 1e-12)).toFixed(2)),
    hnrDb: Number(hnrDb.toFixed(2)),
    frameShapeRmsDb: Number((sumShape / Math.max(1, nPairs)).toFixed(2)),
    adductionSwingDb: Number(adductionSwingDb.toFixed(2)),
    voiced6to8RelPeakDb: Number((sum6to8 / Math.max(1, nVoiced)).toFixed(2)),
    phaseCircStdMean: Number(phaseCircStdMean.toFixed(3)),
    wtwRmsDiffDb: Number(wtwRmsDiffDb.toFixed(2)),
    koeBytes,
    koeFramesCount: parsed.frames.length,
    wtwPcm: wtw.pcm,
    wtwWavBytes
  };
}

export function measureWindowCentroidHz(pcm, sampleRate, tCenterSec, fftSize = 1024) {
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const start = clamp(Math.round(tCenterSec * sampleRate - fftSize / 2), 0, Math.max(0, pcm.length - fftSize));
  for (let n = 0; n < fftSize && start + n < pcm.length; n++) {
    const w = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * n) / fftSize));
    re[n] = pcm[start + n] * w;
  }
  fftRadix2(re, im, false);
  let num = 0.0, den = 0.0;
  for (let k = 6; k < (fftSize >> 1); k++) {
    const hz = (k * sampleRate) / fftSize;
    const p = re[k] * re[k] + im[k] * im[k];
    num += hz * p;
    den += p;
  }
  return den > 0 ? num / den : 0.0;
}

function interpTelemetryField(telemetry, tQuery, field) {
  if (!telemetry || telemetry.length === 0) return 0.0;
  if (tQuery <= telemetry[0].t) return telemetry[0][field] ?? 0.0;
  const last = telemetry[telemetry.length - 1];
  if (tQuery >= last.t) return last[field] ?? 0.0;
  let lo = 0;
  let hi = telemetry.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (telemetry[mid].t <= tQuery) lo = mid;
    else hi = mid;
  }
  const a = telemetry[lo];
  const b = telemetry[hi];
  const dt = b.t - a.t;
  const u = dt > 1e-9 ? (tQuery - a.t) / dt : 0.0;
  const va = a[field] ?? 0.0;
  const vb = b[field] ?? 0.0;
  return va + (vb - va) * u;
}

/**
 * Analyze 3-timestamp articulatory-to-acoustic lag (IDEAS #31) and 10 ms boundary
 * acceleration jumps Delta a_k = a(t_k^+) - a(t_k^-) (IDEAS #32) from AirTracer output.
 */
export function analyzeAirTracerBoundaryAndTiming(traced, opts = {}) {
  const pcm = traced?.pcm || new Float32Array(0);
  const sampleRate = traced?.sampleRate || 24000;
  const plan = traced?.plan || { consEvents: [], totalDurationSec: pcm.length / sampleRate };
  const telemetry = traced?.telemetry || [];

  const boundaryStepSec = clamp(opts.boundaryStepSec ?? 0.010, 0.002, 0.050);
  const inferredTelemDt = telemetry.length >= 2
    ? Math.max(0.0005, (telemetry[telemetry.length - 1].t - telemetry[0].t) / (telemetry.length - 1))
    : 0.008;
  const h = clamp(opts.accelStepSec ?? Math.max(0.001, inferredTelemDt), 0.0005, 0.010);

  // 1) 3-timestamp lag table (IDEAS #31)
  const timingTable = [];
  const winSamples = Math.max(12, Math.round(0.002 * sampleRate));
  const hopSamples = Math.max(4, Math.round(0.0005 * sampleRate));
  const windowRms = (tCenter) => {
    const start = clamp(Math.round(tCenter * sampleRate) - (winSamples >> 1), 0, Math.max(0, pcm.length - winSamples));
    if (pcm.length === 0) return 0.0;
    let sq = 0.0;
    const end = Math.min(pcm.length, start + winSamples);
    for (let i = start; i < end; i++) sq += pcm[i] * pcm[i];
    return Math.sqrt(sq / Math.max(1, end - start));
  };

  for (const ce of plan.consEvents || []) {
    const tCommanded = Number(ce.tOnset.toFixed(4));
    let tTractMoved = null;
    if (telemetry.length >= 2) {
      const baselineT = Math.max(telemetry[0].t, ce.tOnset - 0.028);
      const trackField = (ce.spec?.velum ?? 0) > 0.1
        ? 'velumArea'
        : ce.tier === 'lip'
          ? 'lipArea'
          : 'minArea';
      const baseVal = interpTelemetryField(telemetry, baselineT, trackField);
      const searchEnd = Math.min(telemetry[telemetry.length - 1].t, ce.tReleaseEnd + 0.010);
      for (const row of telemetry) {
        if (row.t < baselineT || row.t > searchEnd) continue;
        const val = row[trackField] ?? baseVal;
        const moved = trackField === 'velumArea'
          ? val > baseVal + 0.04
          : Math.abs(val - baseVal) > Math.max(0.03, Math.abs(baseVal) * 0.12);
        if (moved) {
          tTractMoved = Number(row.t.toFixed(4));
          break;
        }
      }
    }

    let tAcousticEmerged = null;
    if (pcm.length >= winSamples) {
      const manner = ce.spec?.manner || 'stop';
      const searchStart = (manner === 'stop' || manner === 'affr')
        ? Math.max(0.0, ce.tHoldEnd - 0.006)
        : Math.max(0.0, ce.tOnset - 0.010);
      const searchEnd = Math.min(pcm.length / sampleRate, ce.tReleaseEnd + 0.025);
      const preRms = windowRms(Math.max(0.0, searchStart - 0.004));
      let bestT = searchStart;
      let bestSlope = -Infinity;
      let prevR = preRms;
      const dtHop = hopSamples / sampleRate;
      for (let t = searchStart; t <= searchEnd; t += dtHop) {
        const r = windowRms(t);
        const slope = r - prevR;
        if (slope > bestSlope) {
          bestSlope = slope;
          bestT = t;
        }
        prevR = r;
      }
      if (bestSlope > 1e-4 || windowRms(bestT) > preRms * 1.25 + 1e-4) {
        tAcousticEmerged = Number(bestT.toFixed(4));
      }
    }

    timingTable.push({
      cons: ce.cons,
      tier: ce.tier,
      manner: ce.spec?.manner || '',
      tCommanded,
      tTractMoved,
      tAcousticEmerged,
      lagTractMs: tTractMoved != null ? Number(((tTractMoved - tCommanded) * 1000.0).toFixed(2)) : null,
      lagAcousticMs: tAcousticEmerged != null ? Number(((tAcousticEmerged - tCommanded) * 1000.0).toFixed(2)) : null
    });
  }

  // 2) 10 ms boundary acceleration jump Delta a_k = a(t_k^+) - a(t_k^-) (IDEAS #32)
  const boundaries = [];
  const fields = ['lipArea', 'velumArea', 'minArea'];
  const maxAbsJump = { lipArea: 0.0, velumArea: 0.0, minArea: 0.0 };
  if (telemetry.length >= 5) {
    const tMin = telemetry[0].t + 2.0 * h;
    const tMax = telemetry[telemetry.length - 1].t - 2.0 * h;
    const kStart = Math.max(1, Math.ceil(tMin / boundaryStepSec));
    const kEnd = Math.floor(tMax / boundaryStepSec);
    const invH2 = 1.0 / (h * h);
    for (let k = kStart; k <= kEnd; k++) {
      const tk = k * boundaryStepSec;
      const entry = { k, t: Number(tk.toFixed(4)) };
      for (const f of fields) {
        const xm2 = interpTelemetryField(telemetry, tk - 2.0 * h, f);
        const xm1 = interpTelemetryField(telemetry, tk - h, f);
        const x0 = interpTelemetryField(telemetry, tk, f);
        const xp1 = interpTelemetryField(telemetry, tk + h, f);
        const xp2 = interpTelemetryField(telemetry, tk + 2.0 * h, f);
        const aLeft = (x0 - 2.0 * xm1 + xm2) * invH2;
        const aRight = (xp2 - 2.0 * xp1 + x0) * invH2;
        const deltaA = aRight - aLeft;
        entry[f] = {
          aLeft: Number(aLeft.toFixed(2)),
          aRight: Number(aRight.toFixed(2)),
          deltaA: Number(deltaA.toFixed(2))
        };
        const absD = Math.abs(deltaA);
        if (absD > maxAbsJump[f]) maxAbsJump[f] = Number(absD.toFixed(2));
      }
      boundaries.push(entry);
    }
  }

  return {
    telemetryCount: telemetry.length,
    telemetryStepEstSec: Number(inferredTelemDt.toFixed(5)),
    accelStepSec: Number(h.toFixed(5)),
    boundaryStepSec,
    timingTable,
    boundaries,
    maxAbsJump
  };
}
