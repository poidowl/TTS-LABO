/**
 * neon/dm/canon_map.mjs — Canonical Speaker-Neutral Map Phi_canon: DM (12 B) -> VocalState
 *
 * Maps speaker-neutral 12 B physiological frames (lambda = 1.0, base F0 = 220 Hz)
 * into exact analytic Genesis `VocalState` objects via `FrameOp` on `VACUUM`.
 *
 * Zero post-hoc EQ, zero staircase ATTACK_DB/RELEASE_DB, zero manual PAUSE_FLOOR,
 * zero phoneme if-else branches. Core float density stays <= 12 / 100 lines.
 */

import { AP_HZ, FrameOp, VACUUM } from "./algebra.mjs";
import { computeTurbulenceDrive } from "./dynamics.mjs";
import { decodeDm12 } from "./format12.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (x, lo, hi) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// Canonical physiological constants (17.5 cm neutral tract, lambda = 1.0)
// Note: 5 cascade 2nd-order digital resonators naturally contribute vocal-tract
// high-frequency rolloff, so source tilt alpha sits near 0 at modal O_q = 0.45
// and steepens smoothly as O_q opens toward breathy/phrase-ending relaxation.
const CANON = Object.freeze({
  levelRefDb: -21,
  silencePower: 1e-8,
  oqModal: 0.45,
  alphaModal: 0.25,
  alphaOqSlope: 1.85,
  lipScaleDrop: 0.11,
  faModalHz: 3200,
  faMinHz: 550,
  faMaxHz: 4800,
  lfRollMaxDb: -18,
  hpcCornerHz: 2550,
  hpcWidthHz: 750,
  hpcGainDb: 28,
  f4CanonHz: 3850,
  f5CanonHz: 4850,
  nasalPoleHz: 270,
  nasalZeroHz: 950,
  aspGain: 0.065,
  turbGain: 0.28,
  bwSlope: 0.065,
  minSigma: 0.004,
});

/**
 * Continuous Hawks & Miller physiological formant bandwidth (Hz).
 * Open glottis (high O_q) smoothly widens F1 damping.
 */
function formantBandwidth(fc, oq, isF1) {
  const base = 52 + CANON.bwSlope * fc;
  return isF1 ? base + 85 * Math.max(0, oq - CANON.oqModal) : base;
}

/**
 * Continuous front-cavity turbulence resonance center frequency from constriction place [0..1].
 *   0.05 bilabial -> ~1.75 kHz | 0.45 alveolar /s/ -> ~6.0 kHz
 *   0.70 postalveolar /sh/ -> ~3.3 kHz | 0.90 velar/glottal -> coupled to f2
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

  // Single parent aerodynamic energy partition: voice + oral-gated glottal aspiration + oral turbulence
  const dpGlottis = Math.max(0, pSub - 0.85 * pOral);
  const closureEff = clamp(1 - (oq - 0.25), 0.1, 1);
  const ac = (1 - constr) * (1 - constr);
  const oralGate = 1 - 0.75 * constr * constr;
  const eVoice = voiced ? dpGlottis * dpGlottis * closureEff * oralGate : 0;
  const eAsp = CANON.aspGain * (dpGlottis ** 1.5) * (oq ** 3) * ac;
  const eTurb = CANON.turbGain * computeTurbulenceDrive(pOral, constr);
  const eTotal = eVoice + eAsp + eTurb;

  if (eTotal <= CANON.silencePower) {
    return { state: null, role: "rest", nextPitchSt: carryPitchSt };
  }

  // Lip rounding smoothly lengthens the anterior tube and softens upper radiation
  const lipMul = 1 - CANON.lipScaleDrop * lip;
  const f1 = row.f1 * (1 - 0.5 * CANON.lipScaleDrop * lip);
  const f2 = row.f2 * lipMul;
  const f3 = row.f3 * lipMul;
  const f4 = CANON.f4CanonHz * lipMul;
  const f5 = CANON.f5CanonHz * lipMul;

  // LF glottal spectral tilt + Fant (1960) Higher-Pole Correction + O_q return-phase corner f_a(O_q)
  // Anterior oral turbulence (turbShare) radiates from the front cavity without glottal tilt or back-cavity F1.
  const oqExcess = Math.max(0, oq - CANON.oqModal);
  const turbShare = eTurb / eTotal;
  const aspShare = eAsp / eTotal;
  const voiceShare = eVoice / eTotal;
  const tractWeight = 1 - turbShare;
  const glottalAlpha = CANON.alphaModal + CANON.alphaOqSlope * (oq - CANON.oqModal) + 0.3 * lip;
  const alpha = glottalAlpha * tractWeight;
  const faHz = clamp(CANON.faModalHz * ((CANON.oqModal / oq) ** 2.4), CANON.faMinHz, CANON.faMaxHz);
  const lfRollDb = CANON.lfRollMaxDb * Math.min(1, oqExcess * 2);

  const terms = [
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f1, bw: formantBandwidth(f1, oq, true), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f2, bw: formantBandwidth(f2, oq, false), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f3, bw: formantBandwidth(f3, oq, false), sign: 1 } },
    { scale: 1, weight: 0.75 * tractWeight, spec: { kind: "resonator", fc: f4, bw: formantBandwidth(f4, oq, false), sign: 1 } },
    { scale: 1, weight: 0.55 * tractWeight, spec: { kind: "resonator", fc: f5, bw: formantBandwidth(f5, oq, false), sign: 1 } },
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: CANON.hpcCornerHz * lipMul, widthHz: CANON.hpcWidthHz * lipMul, gainDb: CANON.hpcGainDb } },
    { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: faHz, widthHz: 0.4 * faHz, gainDb: lfRollDb } },
  ];

  // Continuous velopharyngeal nasal pole & oral anti-resonance zero
  if (velum > CANON.minSigma) {
    terms.push(
      { scale: 1, weight: 0.7 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalPoleHz, bw: 115, sign: 1 } },
      { scale: 1, weight: 0.75 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalZeroHz, bw: 150, sign: -1 } },
    );
  }

  // Continuous front-cavity turbulence pole + anterior high-pass radiation (Stevens 1998)
  if (turbShare > CANON.minSigma) {
    const fcTurb = placeTurbulenceHz(place, f2);
    terms.push(
      { scale: 1, weight: 1.25 * turbShare, spec: { kind: "resonator", fc: fcTurb, bw: 240 + 0.16 * fcTurb, sign: 1 } },
      { scale: 1, weight: turbShare, spec: { kind: "highshelf", cornerHz: 0.6 * fcTurb, widthHz: 0.15 * fcTurb, gainDb: 24 } },
    );
  }

  // 5-band stochastic power share sigma[0..4] across [0, 3000, 6000, 9000, 12000] Hz
  const sigma = new Array(5);
  for (let j = 0; j < 5; j++) {
    const hiWeight = smoothstep(AP_HZ[j], 1200, 5800);
    const noiseBand = aspShare * (0.15 + 0.85 * hiWeight) + turbShare * (0.2 + 0.8 * hiWeight);
    const harmonicBand = voiceShare * (1 - 0.5 * hiWeight);
    const rawS = voiced ? noiseBand / Math.max(1e-9, harmonicBand + noiseBand) : 1;
    sigma[j] = clamp(rawS, CANON.minSigma, 1);
  }

  const st = voiced ? row.dPitchSt : carryPitchSt;
  const levelDb = CANON.levelRefDb + 10 * Math.log10(eTotal);
  const depth = voiced ? clamp(0.55 * voiceShare, 0, 0.65) : 0;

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
