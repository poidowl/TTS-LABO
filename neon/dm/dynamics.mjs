/**
 * neon/dm/dynamics.mjs — Three Branch-Free Continuous Governing Equations (DM09 / DM08 / DM07)
 *
 * Strictly causal sub-hop integration (dt = 1 ms, 10 substeps per 10 ms DM frame).
 * Zero lookahead. Zero phoneme if-else patches. Zero utterance-global statistics.
 *
 *   Eq. 4.1 (DM09): Asymmetric respiratory subglottal pressure P_sub(t) (16 ms onset / 48 ms release),
 *                   pressure-coupled glottal open quotient O_q(t), aerodynamic pitch coupling,
 *                   and causal Ornstein-Uhlenbeck neuromuscular micro-flutter.
 *   Eq. 4.2 (DM08): Exact critically-damped 2nd-order articulatory task dynamics
 *                   with organ-specific natural frequencies (body, lip, tip, velum).
 *   Eq. 4.3 (DM07): Supraglottal oral pressure charge/bleed ODE P_oral(t)
 *                   and continuous nozzle-shear Reynolds turbulence law E_turb(t).
 */

import {
  DM12_OQ_MIN,
  DM12_OQ_MAX,
  encodeDm12,
  hzToErbRate,
  erbRateToHz,
} from "./format12.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -40, 40)));

// Deterministic causal PRNG for physiological neuromuscular micro-tremor (zero lookahead)
function nextRand(state) {
  let s = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [s, ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1];
}

// Physical constants of the 3 governing equations
export const DYNAMICS_PARAMS = Object.freeze({
  substeps: 10,
  dtSec: 0.001,
  // Eq. 4.1: Respiratory & glottal aerodynamics (silky low-jitter flutter & crisp glottal gating)
  tauOnSec: 0.024,
  tauOffSec: 0.036,
  kappaRelax: 0.5,
  gammaRelax: 3,
  betaPitchP: 0.9,
  betaPitchVel: 0.03,
  ouPitchTauSec: 0.09,
  ouPitchAmpSt: 0.045,
  ouPressAmp: 0.015,
  // Eq. 4.2: Critically-damped 2nd-order organ natural frequencies (rad/s)
  omegaBody: 96,
  omegaLip: 108,
  omegaTip: 145,
  omegaVelum: 58,
  omegaPitch: 56,
  omegaGlottis: 170,
  // Eq. 4.3: Supraglottal charge/bleed & nozzle-shear Reynolds turbulence
  alphaCharge: 150,
  alphaBleed: 400,
  reCrit: 0.018,
  reWidth: 0.0025,
  gTurb: 2,
});

/**
 * Exact closed-form critically-damped 2nd-order ODE step over dt:
 *   x'' + 2*w*x' + w^2*x = w^2*target
 */
export function stepCritDamped(x, v, target, omega, dt) {
  const e0 = x - target;
  const wd = omega * dt;
  const ex = Math.exp(-wd);
  return [
    target + ex * (e0 * (1 + wd) + v * dt),
    ex * (v * (1 - wd) - omega * wd * e0),
  ];
}

/**
 * Eq. 4.3 Reynolds turbulence acoustic drive from supraglottal pressure P_oral
 * and oral constriction degree c in [0, 1].
 * Dipole jet shear scales with both open orifice area A_c = (1 - c)^2 and nozzle
 * constriction c^2, automatically producing:
 *   - silent stop closure (c -> 1 => A_c -> 0),
 *   - crisp bounded stop release burst (high P_oral discharging through c ~ 0.5..0.7),
 *   - steady frication (equilibrium P_oral at c ~ 0.65..0.75),
 *   - quiet open vowel (c -> 0 and P_oral -> 0 => E_turb -> 0).
 */
export function computeTurbulenceDrive(pOral, constr, params = DYNAMICS_PARAMS) {
  const dp = Math.max(0, pOral);
  const c = clamp(constr, 0, 1);
  const ac = (1 - c) * (1 - c);
  const re = Math.sqrt(dp) * ac;
  const gate = sigmoid((re - params.reCrit) / params.reWidth);
  return params.gTurb * Math.pow(dp, 1.5) * c * c * ac * gate;
}

/**
 * Integrate a strictly causal sequence of 10 ms physiological target commands
 * through Equations 4.1, 4.2, and 4.3 into speaker-neutral 12 B DM rows.
 */
export function integrateDmTrajectory(targets, opts = {}) {
  const P = { ...DYNAMICS_PARAMS, ...opts };
  const nFrames = targets.length;
  const rows = new Array(nFrames);
  if (nFrames === 0) return rows;

  const first = targets[0];
  let pSub = 0;
  let pMean = 0.5;
  let pOral = 0;
  let ouPitch = 0;
  let ouPress = 0;
  let rng = ((opts.seed ?? 108) >>> 0) || 1;

  let f1Erb = hzToErbRate(first.f1 ?? 500);
  let f2Erb = hzToErbRate(first.f2 ?? 1500);
  let f3Erb = hzToErbRate(first.f3 ?? 2500);
  let lip = first.lipRound ?? 0;
  let velum = first.velumNasal ?? 0;
  let constr = first.constrDeg ?? 0;
  let place = first.constrPlace ?? 0.5;
  let pitch = first.dPitchSt ?? 0;
  let oq0 = first.oqTarget ?? DM12_OQ_MAX;
  let vf1 = 0, vf2 = 0, vf3 = 0, vLip = 0, vVel = 0, vCon = 0, vPla = 0, vPit = 0, vOq = 0;

  const meanDecay = Math.exp(-P.dtSec / 0.25);
  const ouDecay = Math.exp(-0.01 / P.ouPitchTauSec);
  const ouGain = Math.sqrt(Math.max(0, 1 - ouDecay * ouDecay));

  for (let i = 0; i < nFrames; i++) {
    const t = targets[i];
    const uPhrase = clamp(t.uPhrase ?? 0, 0, 1);
    const pGoal = uPhrase * clamp(t.pTarget ?? 0.75, 0, 1);
    const oqGoal = clamp(t.oqTarget ?? (uPhrase > 0.1 ? 0.45 : DM12_OQ_MAX), DM12_OQ_MIN, DM12_OQ_MAX);
    const f1Goal = hzToErbRate(t.f1 ?? 500);
    const f2Goal = hzToErbRate(t.f2 ?? 1500);
    const f3Goal = hzToErbRate(t.f3 ?? 2500);
    const lipGoal = clamp(t.lipRound ?? 0, 0, 1);
    const velGoal = clamp(t.velumNasal ?? 0, 0, 1);
    const conGoal = clamp(t.constrDeg ?? 0, 0, 1);
    const plaGoal = clamp(t.constrPlace ?? 0.5, 0, 1);
    const pitGoal = Number.isFinite(t.dPitchSt) ? t.dPitchSt : pitch;
    const voiceCmd = clamp(t.voiced ?? uPhrase, 0, 1);

    // Causal OU neuromuscular micro-flutter (deterministic per frame index, zero lookahead)
    let w1, w2;
    [rng, w1] = nextRand(rng);
    [rng, w2] = nextRand(rng);
    ouPitch = ouDecay * ouPitch + ouGain * P.ouPitchAmpSt * w1;
    ouPress = ouDecay * ouPress + ouGain * P.ouPressAmp * w2;

    let pSubDot = 0;
    for (let s = 0; s < P.substeps; s++) {
      // Eq. 4.1: Asymmetric respiratory ODE (continuous tau blend, zero if-else)
      const tau = P.tauOffSec + (P.tauOnSec - P.tauOffSec) * uPhrase;
      const exP = Math.exp(-P.dtSec / tau);
      pSubDot = (pGoal - pSub) / tau;
      pSub = pGoal + (pSub - pGoal) * exP;
      pMean = meanDecay * pMean + (1 - meanDecay) * Math.max(pSub, 0.2 * uPhrase);

      // Eq. 4.2: Critically-damped 2nd-order task dynamics per organ
      [f1Erb, vf1] = stepCritDamped(f1Erb, vf1, f1Goal, P.omegaBody, P.dtSec);
      [f2Erb, vf2] = stepCritDamped(f2Erb, vf2, f2Goal, P.omegaBody, P.dtSec);
      [f3Erb, vf3] = stepCritDamped(f3Erb, vf3, f3Goal, P.omegaLip, P.dtSec);
      [lip, vLip] = stepCritDamped(lip, vLip, lipGoal, P.omegaLip, P.dtSec);
      [velum, vVel] = stepCritDamped(velum, vVel, velGoal, P.omegaVelum, P.dtSec);
      [constr, vCon] = stepCritDamped(constr, vCon, conGoal, P.omegaTip, P.dtSec);
      [place, vPla] = stepCritDamped(place, vPla, plaGoal, P.omegaTip, P.dtSec);
      [pitch, vPit] = stepCritDamped(pitch, vPit, pitGoal, P.omegaPitch, P.dtSec);
      [oq0, vOq] = stepCritDamped(oq0, vOq, oqGoal, P.omegaGlottis, P.dtSec);

      // Eq. 4.3: Supraglottal oral pressure charge/bleed ODE with velopharyngeal nasal venting
      const c = clamp(constr, 0, 1);
      const ac = (1 - c) * (1 - c);
      const chargeRate = P.alphaCharge * c * c * c;
      const bleedRate = P.alphaBleed * (ac + 2 * clamp(velum, 0, 1));
      const rate = chargeRate + bleedRate;
      const pEq = rate > 1e-9 ? (chargeRate * pSub) / rate : pOral;
      pOral = pEq + (pOral - pEq) * Math.exp(-rate * P.dtSec);
    }

    const pSubC = clamp(pSub * (1 + ouPress * uPhrase), 0, 1);
    const pOralC = clamp(pOral, 0, 1);
    const oq = clamp(oq0 + P.kappaRelax * Math.pow(1 - pSubC, P.gammaRelax), DM12_OQ_MIN, DM12_OQ_MAX);
    const dPitchAero = P.betaPitchP * (pSubC - pMean) - P.betaPitchVel * pSubDot + ouPitch;
    const transglottal = Math.max(0, pSubC - 0.85 * pOralC);
    // Active voiceless consonants stop glottal oscillation immediately; passive phrase tails coast cleanly to rest
    const isVoiced = transglottal > 0.05 && oq < 0.86 && (voiceCmd > 0.25 || (uPhrase < 0.5 && pSubC > 0.14));

    rows[i] = {
      dPitchSt: isVoiced ? pitch + dPitchAero : null,
      subglottal: pSubC,
      glottalOq: oq,
      f1: erbRateToHz(f1Erb),
      f2: erbRateToHz(f2Erb),
      f3: erbRateToHz(f3Erb),
      lipRound: clamp(lip, 0, 1),
      velumNasal: clamp(velum, 0, 1),
      constrDeg: clamp(constr, 0, 1),
      constrPlace: clamp(place, 0, 1),
      supraglottalP: pOralC,
    };
  }
  return rows;
}

/**
 * Convenience wrapper: integrate targets directly into a 12 B / 10 ms DM binary packet.
 */
export function simulateDmTrajectory(targets, opts = {}) {
  return encodeDm12(integrateDmTrajectory(targets, opts));
}
