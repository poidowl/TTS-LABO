/**
 * neon/dm/canon_map.mjs — Canonical Speaker-Neutral Map Phi_canon: DM (12 B) -> VocalState
 *
 * Maps speaker-neutral 12 B physiological frames (lambda = 1.0, base F0 = 220 Hz)
 * into exact analytic Genesis `VocalState` objects via `FrameOp` on `VACUUM`.
 *
 * Calibrated to true human velvet-silk acoustics (`demon-54.9s.wav`, 48 kHz):
 *   - Warm open-quotient LF glottal tilt (`alphaModal = 2.85`, H1-H2 ~ 8-10 dB) with
 *     gentle sub-F0 lip radiation (`220 Hz`, +10 dB) keeping H1 round and 120 Hz clean.
 *   - Zero-asymptote pole-zero formant bandpasses (`Res(+1) + Res(-1)`) preserving
 *     exact `VesselOp` lambda-equivariance and crystal vowel clarity with zero cliff.
 *   - Piriform fossa canyon (`~2550 Hz` neutral) + soft `3.6-5.4 kHz` silk ring +
 *     wet mucosal wall damping (`6000 Hz`) + harmonic-to-silk crossover (`1.6-4.6 kHz`).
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

// Canonical physiological constants (17.5 cm neutral vocal tract, lambda = 1.0)
const CANON = Object.freeze({
  levelRefDb: -16,
  silencePower: 1e-8,
  oqModal: 0.48,
  alphaModal: 2.6,
  alphaOqSlope: 2.5,
  lipScaleDrop: 0.1,
  lipRadHz: 195,
  lipRadBwHz: 60,
  lipRadGainDb: 5.5,
  faModalHz: 2600,
  faMinHz: 900,
  faMaxHz: 4600,
  lfRollMaxDb: -20,
  epiZeroHz: 7200,
  epiZeroBwHz: 1200,
  airRollHz: 9200,
  airRollDb: -14,
  piriformHz: 2650,
  piriformBwHz: 440,
  f4CanonHz: 3550,
  f5CanonHz: 4650,
  nasalPoleHz: 270,
  nasalZeroHz: 950,
  aspGain: 0.032,
  turbGain: 0.065,
  bwSlope: 0.06,
  minSigma: 0.002,
});

/**
 * Continuous Hawks & Miller physiological formant bandwidth (Hz).
 * Open glottis (high O_q) smoothly widens F1 damping.
 */
function formantBandwidth(fc, oq, isF1) {
  const base = (isF1 ? 72 : 96) + CANON.bwSlope * fc;
  return isF1 ? base + 95 * Math.max(0, oq - CANON.oqModal) : base;
}

/**
 * Zero-asymptote pole-zero vocal-tract formant resonance:
 *   0 dB at DC, +20*log10(skirtMul) dB peak at fc, 0 dB/oct high-frequency asymptote.
 */
function pushPoleZeroFormant(terms, weight, fc, bw, skirtMul) {
  terms.push(
    { scale: 1, weight, spec: { kind: "resonator", fc, bw, sign: 1 } },
    { scale: 1, weight, spec: { kind: "resonator", fc, bw: bw * skirtMul, sign: -1 } },
  );
}

/**
 * Continuous front-cavity turbulence resonance center frequency from constriction place [0..1].
 */
function placeTurbulenceHz(place, f2) {
  const alvBell = Math.exp(-((place - 0.46) ** 2) / 0.045);
  const postBell = Math.exp(-((place - 0.72) ** 2) / 0.032);
  const velWeight = smoothstep(place, 0.75, 1);
  const base = 1750 + 4250 * alvBell + 1550 * postBell;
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
  const closureEff = clamp((0.9 - oq) / 0.65, 0, 1);
  const ac = (1 - constr) * (1 - constr);
  const oralGate = 1 - 0.8 * constr * constr;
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

  // Warm open-quotient LF glottal spectral tilt + O_q return-phase corner f_a(O_q)
  const oqExcess = Math.max(0, oq - CANON.oqModal);
  const turbShare = eTurb / eTotal;
  const aspShare = eAsp / eTotal;
  const voiceShare = eVoice / eTotal;
  const tractWeight = 1 - turbShare;
  const glottalAlpha = CANON.alphaModal + CANON.alphaOqSlope * (oq - CANON.oqModal) + 0.3 * lip;
  const alpha = glottalAlpha * tractWeight;
  const faHz = clamp(CANON.faModalHz * ((CANON.oqModal / oq) ** 1.7), CANON.faMinHz, CANON.faMaxHz);
  const lfRollDb = CANON.lfRollMaxDb * Math.min(1, oqExcess * 2.2);

  // Vocal-tract transfer: sub-F0 lip radiation + 5 pole-zero formants + piriform & epilaryngeal zeros + viscous lip rolloff
  const terms = [
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: CANON.lipRadHz * lipMul, widthHz: CANON.lipRadBwHz * lipMul, gainDb: CANON.lipRadGainDb } },
  ];
  pushPoleZeroFormant(terms, tractWeight, f1, formantBandwidth(f1, oq, true), 2.5);
  pushPoleZeroFormant(terms, tractWeight, f2, formantBandwidth(f2, oq, false), 2.8);
  pushPoleZeroFormant(terms, tractWeight, f3, formantBandwidth(f3, oq, false), 2.65);
  pushPoleZeroFormant(terms, 1.15 * tractWeight, f4, 260, 3.5);
  pushPoleZeroFormant(terms, 1.1 * tractWeight, f5, 340, 3.4);
  terms.push(
    { scale: 1, weight: 0.58 * tractWeight, spec: { kind: "resonator", fc: CANON.piriformHz * lipMul, bw: CANON.piriformBwHz * lipMul, sign: -1 } },
    { scale: 1, weight: 0.78 * tractWeight, spec: { kind: "resonator", fc: CANON.epiZeroHz * lipMul, bw: CANON.epiZeroBwHz * lipMul, sign: -1 } },
    { scale: 1, weight: 1, spec: { kind: "highshelf", cornerHz: CANON.airRollHz * lipMul, widthHz: 1100 * lipMul, gainDb: CANON.airRollDb } },
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: faHz, widthHz: 0.45 * faHz, gainDb: lfRollDb } },
  );

  // Continuous velopharyngeal nasal pole & oral anti-resonance zero
  if (velum > CANON.minSigma) {
    pushPoleZeroFormant(terms, 0.65 * velum * tractWeight, CANON.nasalPoleHz, 105, 2.5);
    terms.push(
      { scale: 1, weight: 0.7 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalZeroHz, bw: 150, sign: -1 } },
    );
  }

  // Continuous front-cavity turbulence pole + anterior radiation (Stevens 1998)
  if (turbShare > CANON.minSigma) {
    const fcTurb = placeTurbulenceHz(place, f2);
    terms.push(
      { scale: 1, weight: 1.0 * turbShare, spec: { kind: "resonator", fc: fcTurb, bw: 260 + 0.16 * fcTurb, sign: 1 } },
      { scale: 1, weight: turbShare, spec: { kind: "highshelf", cornerHz: 0.6 * fcTurb, widthHz: 0.18 * fcTurb, gainDb: 12 } },
    );
  }

  // 5-band stochastic share sigma[0..4]: pure velvet harmonics <1.5 kHz, smooth mouth-shaped silk breath >2 kHz
  const oqBreath = clamp((oq - 0.32) / 0.58, 0.16, 1);
  const sigma = new Array(5);
  for (let j = 0; j < 5; j++) {
    const xover = smoothstep(AP_HZ[j], 1500, 4800);
    const silkBreath = voiceShare * (0.006 + 0.58 * oqBreath * xover);
    const noiseBand = aspShare * (0.04 + 0.96 * xover) + turbShare * (0.16 + 0.84 * xover) + silkBreath;
    const harmonicBand = voiceShare * (1 - 0.58 * oqBreath * xover);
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
