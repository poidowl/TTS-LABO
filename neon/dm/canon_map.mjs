/**
 * neon/dm/canon_map.mjs — Canonical Speaker-Neutral Map Phi_canon: DM (12 B) -> VocalState
 *
 * Maps speaker-neutral 12 B physiological frames (lambda = 1.0, base F0 = 220 Hz)
 * into exact analytic Genesis `VocalState` objects via `FrameOp` on `VACUUM`.
 *
 * True All-Pole Vocal Tract Cascade (F1..F5) + Exact Fant (1960) Higher-Pole Correction:
 *   - 5 pure vocal-tract poles Res(F_k, bw_k, +1) preserve Fant's full 35 dB inter-vowel
 *     all-pole spectral coupling (/a/ vs /i/ vs /o/), unlike shallow pole-zero bumps.
 *   - 5 fixed broad neutral-tube inverse poles (500, 1500, 2500, 3500, 4500 Hz) cancel
 *     the asymptotic rolloff while preserving exact lambda-equivariance (< 1e-12 VesselOp
 *     invertibility) and zero high-frequency cliff.
 *   - Warm LF glottal spectral tilt + O_q return-phase corner f_a(O_q) + piriform (2700 Hz)
 *     & epilaryngeal (6350 Hz) natural zeros + uniform viscous lip rolloff (9400 Hz).
 *
 * Zero post-hoc EQ tables, zero staircase envelope patches, zero phoneme if-else branches.
 */

import { AP_HZ, FrameOp, VACUUM } from "./algebra.mjs";
import { computeTurbulenceDrive } from "./dynamics.mjs";
import { decodeDm12 } from "./format12.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (x, lo, hi) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// Exact Fant (1960) neutral 17.5 cm uniform-tube inverse poles for higher-pole correction
const FANT_HPC_POLES = Object.freeze([
  [500, 560],
  [1500, 760],
  [2500, 920],
  [3500, 1080],
  [4500, 1240],
]);

// Canonical physiological constants (17.5 cm neutral vocal tract, lambda = 1.0)
const CANON = Object.freeze({
  levelRefDb: -13.5,
  silencePower: 1e-8,
  oqModal: 0.45,
  oqRollStart: 0.48,
  alphaModal: 3.15,
  alphaOqSlope: 3.6,
  lipScaleDrop: 0.1,
  lipRadHz: 210,
  lipRadBwHz: 65,
  lipRadGainDb: 6,
  faModalHz: 2700,
  faMinHz: 850,
  faMaxHz: 4800,
  lfRollMaxDb: -19,
  piriformHz: 2700,
  piriformBwHz: 440,
  epiZeroHz: 6350,
  epiZeroBwHz: 1050,
  airRollHz: 9400,
  airRollBwHz: 1100,
  airRollDb: -12,
  f4CanonHz: 3550,
  f5CanonHz: 4550,
  nasalPoleHz: 270,
  nasalZeroHz: 980,
  aspGain: 0.036,
  turbGain: 0.08,
  minSigma: 0.002,
});

/**
 * Continuous Hawks & Miller physiological formant bandwidth (Hz).
 * Open glottis (high O_q) smoothly widens F1 damping.
 */
function formantBandwidth(fc, oq, idx) {
  if (idx === 1) return 68 + 0.055 * fc + 95 * Math.max(0, oq - CANON.oqModal);
  if (idx === 2) return 108 + 0.065 * fc;
  return 145 + 0.065 * fc;
}

/**
 * Continuous front-cavity turbulence resonance center frequency from constriction place [0..1].
 */
function placeTurbulenceHz(place, f2) {
  const alvBell = Math.exp(-((place - 0.46) ** 2) / 0.045);
  const postBell = Math.exp(-((place - 0.72) ** 2) / 0.032);
  const velWeight = smoothstep(place, 0.75, 1);
  const base = 1750 + 4450 * alvBell + 1650 * postBell;
  return base * (1 - velWeight) + Math.max(1500, f2) * velWeight;
}

/**
 * Convert a single decoded 12 B DM row into a canonical analytic `VocalState` (or null rest).
 * Strictly causal: uses only the current row and last voiced pitch carry.
 */
export function dmRowToCanonicalState(row, carryPitchSt = 0) {
  const pSub = clamp(row.subglottal, 0, 1);
  const oq = clamp(row.glottalOq, 0.25, 0.95);
  const pOral = clamp(row.supraglottalP, 0, 1);
  const constr = clamp(row.constrDeg, 0, 1);
  const place = clamp(row.constrPlace, 0, 1);
  const lip = clamp(row.lipRound, 0, 1);
  const velum = clamp(row.velumNasal, 0, 1);
  const voiced = row.dPitchSt !== null && Number.isFinite(row.dPitchSt);

  // Single parent aerodynamic energy partition with continuous Titze oscillation-threshold closure
  const dpGlottis = Math.max(0, pSub - 0.85 * pOral);
  const closureEff = clamp((0.92 - oq) / 0.67, 0, 1);
  const ac = (1 - constr) * (1 - constr);
  const oralGate = 1 - 0.82 * constr * constr;
  const eVoice = voiced ? dpGlottis * dpGlottis * closureEff * oralGate : 0;
  const eAsp = CANON.aspGain * (dpGlottis ** 1.5) * (oq ** 2.6) * ac;
  const eTurb = CANON.turbGain * computeTurbulenceDrive(pOral, constr);
  const eTotal = eVoice + eAsp + eTurb;

  if (eTotal <= CANON.silencePower) {
    return { state: null, role: "rest", nextPitchSt: carryPitchSt };
  }

  // Lip rounding lengthens the anterior tube and softens upper radiation
  const lipMul = 1 - CANON.lipScaleDrop * lip;
  const f1 = row.f1 * (1 - 0.5 * CANON.lipScaleDrop * lip);
  const f2 = row.f2 * lipMul;
  const f3 = row.f3 * lipMul;
  const f4 = CANON.f4CanonHz * lipMul;
  const f5 = CANON.f5CanonHz * lipMul;

  // LF glottal spectral tilt + O_q return-phase corner f_a(O_q)
  const oqExcess = Math.max(0, oq - CANON.oqRollStart);
  const turbShare = eTurb / eTotal;
  const aspShare = eAsp / eTotal;
  const voiceShare = eVoice / eTotal;
  const tractWeight = 1 - turbShare;
  const glottalAlpha = CANON.alphaModal + CANON.alphaOqSlope * (oq - CANON.oqModal) + 0.4 * lip;
  const alpha = glottalAlpha * tractWeight;
  const faHz = clamp(CANON.faModalHz * ((CANON.oqModal / oq) ** 1.85), CANON.faMinHz, CANON.faMaxHz);
  const lfRollDb = CANON.lfRollMaxDb * Math.min(1, oqExcess * 2.15);

  // Sub-F0 lip radiation + True All-Pole Vocal Tract F1..F5 + Exact Fant (1960) HPC
  const terms = [
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: CANON.lipRadHz * lipMul, widthHz: CANON.lipRadBwHz * lipMul, gainDb: CANON.lipRadGainDb } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f1, bw: formantBandwidth(f1, oq, 1), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f2, bw: formantBandwidth(f2, oq, 2), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f3, bw: formantBandwidth(f3, oq, 3), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f4, bw: 360, sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f5, bw: 460, sign: 1 } },
  ];
  for (let i = 0; i < FANT_HPC_POLES.length; i++) {
    const [fc, bw] = FANT_HPC_POLES[i];
    terms.push({ scale: 1, weight: tractWeight, spec: { kind: "resonator", fc, bw, sign: -1 } });
  }
  terms.push(
    { scale: 1, weight: 0.48 * tractWeight, spec: { kind: "resonator", fc: CANON.piriformHz * lipMul, bw: CANON.piriformBwHz * lipMul, sign: -1 } },
    { scale: 1, weight: 0.85 * tractWeight, spec: { kind: "resonator", fc: CANON.epiZeroHz * lipMul, bw: CANON.epiZeroBwHz * lipMul, sign: -1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: faHz, widthHz: 0.45 * faHz, gainDb: lfRollDb } },
    { scale: 1, weight: 1, spec: { kind: "highshelf", cornerHz: CANON.airRollHz * lipMul, widthHz: CANON.airRollBwHz * lipMul, gainDb: CANON.airRollDb } },
  );

  // Continuous velopharyngeal nasal pole & oral anti-resonance zero
  if (velum > CANON.minSigma) {
    terms.push(
      { scale: 1, weight: 0.62 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalPoleHz, bw: 140, sign: 1 } },
      { scale: 1, weight: 0.82 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalZeroHz, bw: 170, sign: -1 } },
    );
  }

  // Continuous front-cavity turbulence pole + anterior radiation (Stevens 1998)
  if (turbShare > CANON.minSigma) {
    const fcTurb = placeTurbulenceHz(place, f2);
    terms.push(
      { scale: 1, weight: 1.05 * turbShare, spec: { kind: "resonator", fc: fcTurb, bw: 280 + 0.2 * fcTurb, sign: 1 } },
      { scale: 1, weight: turbShare, spec: { kind: "highshelf", cornerHz: 0.55 * fcTurb, widthHz: 0.18 * fcTurb, gainDb: 12 } },
    );
  }

  // O_q-coupled harmonic-to-silk-breath crossover
  const oqBreath = clamp((oq - 0.3) / 0.55, 0.08, 1);
  const xStart = 3000 - 1600 * oqBreath;
  const xEnd = 6400 - 2200 * oqBreath;
  const sigma = new Array(5);
  for (let j = 0; j < 5; j++) {
    const xover = smoothstep(AP_HZ[j], xStart, xEnd);
    const silkShare = 0.08 + 0.82 * oqBreath;
    const silkBreath = voiceShare * (CANON.minSigma + silkShare * xover);
    const noiseBand = aspShare * (0.04 + 0.96 * xover) + turbShare * (0.16 + 0.84 * xover) + silkBreath;
    const harmonicBand = voiceShare * (1 - silkShare * xover);
    const rawS = voiced ? noiseBand / Math.max(1e-9, harmonicBand + noiseBand) : 1;
    sigma[j] = clamp(rawS, CANON.minSigma, 1);
  }

  const st = voiced ? row.dPitchSt : carryPitchSt;
  const levelDb = CANON.levelRefDb + 10 * Math.log10(eTotal);
  const depth = voiced ? clamp(0.54 * voiceShare, 0, 0.62) : 0;

  const op = new FrameOp({
    kEnv: 0,
    alpha,
    c0: 0,
    terms,
    kSigma: [0, 0, 0, 0, 0],
    dSigma: sigma,
    kBody: [0, 0, 0, 0, 0, 0],
    dBody: [f1, f2, f3, lip, velum, constr],
    kSt: 0,
    dSt: st,
    kLevel: 0,
    dLevel: levelDb,
    kDepth: 0,
    dDepth: depth,
    label: "Phi_canon",
  });

  const role = voiceShare >= 0.35 ? "nucleus" : "obstruent";
  return { state: op.apply(VACUUM), role, nextPitchSt: st };
}

/**
 * Map a 12 B DM binary packet (or decoded rows) to canonical speaker-neutral `VocalState`s.
 */
export function dmToCanonicalStates(dmBufOrRows) {
  const rows = dmBufOrRows instanceof Uint8Array ? decodeDm12(dmBufOrRows).rows : dmBufOrRows;
  const states = new Array(rows.length);
  const roles = new Array(rows.length);
  let carryPitchSt = 0;
  for (let i = 0; i < rows.length; i++) {
    const out = dmRowToCanonicalState(rows[i], carryPitchSt);
    states[i] = out.state;
    roles[i] = out.role;
    carryPitchSt = out.nextPitchSt;
  }
  return { states, roles };
}
