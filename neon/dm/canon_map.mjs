/**
 * neon/dm/canon_map.mjs — Canonical Speaker-Neutral Map Phi_canon: DM (12 B) -> VocalState
 *
 * Maps speaker-neutral 12 B physiological frames (lambda = 1.0, base F0 = 220 Hz)
 * into exact analytic Genesis `VocalState` objects via `FrameOp` on `VACUUM`.
 *
 * Crystal All-Pole Vocal Tract Cascade (F1..F5) + Exact Fant (1960) Higher-Pole Correction:
 *   - True Hawks & Miller (1995) U-shaped wall-damped F1 bandwidth kills closed-vowel H1 bass mud.
 *   - 5 pure vocal-tract poles + 5 fixed neutral-tube inverse poles preserve Fant's 35+ dB
 *     inter-vowel contrast AND exact <1e-12 VesselOp invertibility with zero high-frequency cliff.
 *   - Realistic net glottal + lip-radiation slope (alphaModal = 1.9 + +6 dB lip shelf @ 420 Hz)
 *     paired with clean post-F3 silk rolloff (4300 Hz, -22 dB) keeps 0.5-4.3 kHz crystal clear.
 *   - Voiceless obstruents use true anterior-dipole upward radiation (alpha = -1.8, zero bass thump)
 *     and balanced nasal coupling (zero 280 Hz boom).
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
  [500, 520],
  [1500, 680],
  [2500, 820],
  [3500, 960],
  [4500, 1120],
]);

// Canonical physiological constants (17.5 cm neutral vocal tract, lambda = 1.0)
const CANON = Object.freeze({
  levelRefDb: -13.5,
  silencePower: 1e-8,
  oqModal: 0.45,
  oqRollStart: 0.48,
  alphaModal: 1.85,
  alphaOqSlope: 3.2,
  aspAlpha: 1.2,
  unvSlope: -1.9,
  lipScaleDrop: 0.1,
  lipRadHz: 320,
  lipRadBwHz: 120,
  lipRadGainDb: 5,
  faModalHz: 2800,
  faMinHz: 850,
  faMaxHz: 5000,
  lfRollMaxDb: -20,
  piriformHz: 2700,
  piriformBwHz: 460,
  silkRollHz: 3000,
  silkRollBwHz: 1050,
  silkRollDb: -18,
  airRollHz: 10000,
  airRollBwHz: 1800,
  airRollDb: -5,
  f4CanonHz: 3550,
  f5CanonHz: 4550,
  nasalPoleHz: 270,
  nasalZeroHz: 1000,
  aspGain: 0.012,
  turbGain: 0.075,
  minSigma: 0.0005,
});

/**
 * Hawks & Miller (1995) physiological formant bandwidth (Hz).
 * U-shaped wall compliance damps low-F1 closed vowels (/i, u/) preventing H1 boom.
 */
function formantBandwidth(fc, oq, idx) {
  if (idx === 1) {
    const wallDamp = 135 * Math.exp(-(((fc - 240) / 115) ** 2));
    return 72 + 0.04 * fc + wallDamp + 90 * Math.max(0, oq - CANON.oqModal);
  }
  if (idx === 2) return 96 + 0.055 * fc;
  return 155 + 0.08 * fc;
}

/**
 * Continuous front-cavity turbulence resonance center frequency from constriction place [0..1].
 */
function placeTurbulenceHz(place, f2) {
  const alvBell = Math.exp(-((place - 0.46) ** 2) / 0.045);
  const postBell = Math.exp(-((place - 0.72) ** 2) / 0.032);
  const velWeight = smoothstep(place, 0.75, 1);
  const base = 1750 + 4450 * alvBell + 1650 * postBell;
  return base * (1 - velWeight) + Math.max(1600, f2) * velWeight;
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

  // Single parent aerodynamic energy partition: nasal-vented oralGate & sub-critical pause cutoff
  const dpGlottis = Math.max(0, pSub - 0.85 * pOral);
  const dpJet = Math.max(0, dpGlottis - 0.16);
  const closureEff = clamp((0.92 - oq) / 0.67, 0, 1);
  const ac = (1 - constr) * (1 - constr);
  const oralGate = (1 - 0.65 * constr * constr * (1 - 0.85 * velum)) * (1 - 0.25 * velum);
  const eVoice = voiced ? dpGlottis * dpGlottis * closureEff * oralGate : 0;
  const eAsp = CANON.aspGain * dpJet * dpJet * oq * oq * oq * ac;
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

  const voiceShare = eVoice / eTotal;
  const turbShare = eTurb / eTotal;
  const aspShare = eAsp / eTotal;
  const unvObstruent = voiced ? turbShare : clamp(turbShare + 0.35 * constr, 0, 1);
  const tractWeight = 1 - unvObstruent;

  // Periodic glottal slope vs smooth open-glottis aspiration jet & upward anterior-dipole obstruents
  const oqExcess = Math.max(0, oq - CANON.oqRollStart);
  const glottalAlpha = CANON.alphaModal + CANON.alphaOqSlope * (oq - CANON.oqModal) + 0.35 * lip;
  const tractAlpha = glottalAlpha * voiceShare + CANON.aspAlpha * (1 - voiceShare);
  const alpha = tractAlpha * tractWeight + CANON.unvSlope * unvObstruent;
  const faHz = clamp(CANON.faModalHz * ((CANON.oqModal / oq) ** 1.8), CANON.faMinHz, CANON.faMaxHz);
  const lfRollDb = CANON.lfRollMaxDb * Math.min(1, oqExcess * 2.2);

  // Vocal tract: lip radiation + True All-Pole F1..F5 + Exact Fant (1960) HPC + Fant post-F2/F3 silk rolloff
  // (Gentle -5 dB @ 10 kHz taper replaces the -12 dB @ 9.4 kHz brick wall -> open broadband 8-12 kHz air!)
  const terms = [];
  if (tractWeight > 0.005) {
    terms.push(
      { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: CANON.lipRadHz * lipMul, widthHz: CANON.lipRadBwHz * lipMul, gainDb: CANON.lipRadGainDb } },
      { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f1, bw: formantBandwidth(f1, oq, 1), sign: 1 } },
      { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f2, bw: formantBandwidth(f2, oq, 2), sign: 1 } },
      { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f3, bw: formantBandwidth(f3, oq, 3), sign: 1 } },
      { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f4, bw: 400, sign: 1 } },
      { scale: 1, weight: tractWeight, spec: { kind: "resonator", fc: f5, bw: 520, sign: 1 } },
    );
    for (let i = 0; i < FANT_HPC_POLES.length; i++) {
      const [fc, bw] = FANT_HPC_POLES[i];
      terms.push({ scale: 1, weight: tractWeight, spec: { kind: "resonator", fc, bw, sign: -1 } });
    }
    terms.push(
      { scale: 1, weight: 0.42 * tractWeight, spec: { kind: "resonator", fc: CANON.piriformHz * lipMul, bw: CANON.piriformBwHz * lipMul, sign: -1 } },
      { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: faHz, widthHz: 0.45 * faHz, gainDb: lfRollDb } },
      { scale: 1, weight: tractWeight, spec: { kind: "highshelf", cornerHz: CANON.silkRollHz * lipMul, widthHz: CANON.silkRollBwHz * lipMul, gainDb: CANON.silkRollDb } },
    );
  }
  terms.push({ scale: 1, weight: 1, spec: { kind: "highshelf", cornerHz: CANON.airRollHz * lipMul, widthHz: CANON.airRollBwHz * lipMul, gainDb: CANON.airRollDb } });

  // Balanced velopharyngeal nasal pole & oral anti-resonance zero (zero 280 Hz boom)
  if (velum > 0.005 && tractWeight > 0.005) {
    terms.push(
      { scale: 1, weight: 0.32 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalPoleHz, bw: 165, sign: 1 } },
      { scale: 1, weight: 0.45 * velum * tractWeight, spec: { kind: "resonator", fc: CANON.nasalZeroHz, bw: 240, sign: -1 } },
    );
  }

  // Front-cavity unvoiced turbulence pole + anterior radiation (Stevens 1998)
  if (unvObstruent > 0.005) {
    const fcTurb = placeTurbulenceHz(place, f2);
    terms.push(
      { scale: 1, weight: 0.85 * unvObstruent, spec: { kind: "resonator", fc: fcTurb, bw: 320 + 0.24 * fcTurb, sign: 1 } },
      { scale: 1, weight: unvObstruent, spec: { kind: "highshelf", cornerHz: 0.55 * fcTurb, widthHz: 0.22 * fcTurb, gainDb: 9 } },
    );
  }

  // Crystal-pure voiced harmonics below 4 kHz, smooth broadband air entering gently above (zero 4.8 kHz razor cliff)
  const tailBreath = clamp((oq - 0.48) / 0.42, 0, 1);
  const xStart = 4000 - 1200 * tailBreath;
  const xEnd = 7800 - 1800 * tailBreath;
  const sigma = new Array(5);
  for (let j = 0; j < 5; j++) {
    const xover = smoothstep(AP_HZ[j], xStart, xEnd);
    const sVoice = CANON.minSigma + 0.86 * xover + 0.08 * smoothstep(AP_HZ[j], 2200, 4800);
    const sNoise = aspShare * (0.01 + 0.99 * xover) + turbShare;
    sigma[j] = voiced ? clamp(voiceShare * sVoice + sNoise, CANON.minSigma, 1) : 1;
  }

  const st = voiced ? row.dPitchSt : carryPitchSt;
  const levelDb = CANON.levelRefDb + 10 * Math.log10(eTotal) - 9 * unvObstruent;
  const depth = voiced ? clamp(0.52 * voiceShare, 0, 0.62) : 0;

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
