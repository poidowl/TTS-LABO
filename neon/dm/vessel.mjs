/**
 * neon/dm/vessel.mjs — DM06 Exact Invertible 31-DOF Lie Group VesselOp & VesselFlowOp
 *
 * Self-contained port of poidowl/genesis@16d86f7 (`operators/vessel.mjs` + `vessel_flow.mjs`),
 * connected directly to `Phi_canon` WITHOUT any `quickstart/speech.mjs` safety dampers
 * (no `cavityCos * 0.45`, no `dAlpha * 0.65`, no `Math.pow(s, 0.55)`, no `endingFeatherDb * 0.35`).
 *
 * Exact algebraic invertibility:
 *   applyVesselExact(applyVesselExact(states, v), v.inverse()) === states  (< 1e-11)
 *
 * Zero audio recordings. Zero biometric spectral templates. Zero neural weights.
 */

import { CAVITY_OMEGA0, FrameOp, toGenesisFrame } from "./algebra.mjs";

export const VESSEL_SCHEMA = "genesis.vessel.v1";
export const VESSEL_FLOW_SCHEMA = "genesis.vessel_flow.v1";
export const N_CAVITY_MODES = 4;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const freezeArr = (a) => Object.freeze(Array.from(a, Number));

const ADDITIVE_KEYS = [
  "levelShiftDb",
  "endingFeatherDb",
  "logSpeed",
  "vowelTilt",
  "pauseScale",
  "finalLengthening",
  "coarticulationLogit",
  "releaseGainDb",
  "endingBreathLogit",
];
const PITCH_AFFINE_KEYS = ["pitchMeanSt", "slopeSt", "bowSt", "endingSt"];
const PITCH_TANGENT_KEYS = ["uPitchMean", "uSlope", "uBow", "uEnding"];
const ADDITIVE_TANGENT_KEYS = [
  "uLevelShift",
  "uEndingFeather",
  "uLogSpeed",
  "uVowelTilt",
  "uPauseScale",
  "uFinalLengthening",
  "uCoarticulation",
  "uReleaseGain",
  "uEndingBreath",
];
const FORBIDDEN_PRIVACY_KEYS = new Set([
  "env129", "timbre129", "targets", "samples", "pcm", "wav", "frames", "laws",
]);

export function contourP1(tau) {
  return (12 * tau - 6) / 10;
}

export function contourP2(tau) {
  const x = 12 * tau - 6;
  return (14 - x * x) / 25;
}

export function endingTailBasis(tau) {
  if (tau <= 0.72) return 0;
  const u = (tau - 0.72) / 0.28;
  return u * u;
}

export function auditVesselPrivacy(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, dofCount: 0, byteLength: 0, errors: ["Document must be a JSON object"] };
  }
  if (doc.schema !== VESSEL_SCHEMA && doc.schema !== VESSEL_FLOW_SCHEMA) {
    errors.push(`Unexpected schema "${doc.schema}"`);
  }
  let dofCount = 0;
  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) errors.push(`Non-finite number at ${path}`);
      dofCount++;
      return;
    }
    if (Array.isArray(node)) {
      if (node.length > 8) errors.push(`Array at ${path} exceeds privacy cap (len=${node.length} > 8)`);
      for (let i = 0; i < node.length; i++) walk(node[i], `${path}[${i}]`);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_PRIVACY_KEYS.has(k.toLowerCase())) {
          errors.push(`Forbidden biometric/recording key "${k}" at ${path}`);
        }
        walk(v, path ? `${path}.${k}` : k);
      }
    }
  }
  walk(doc, "");
  const byteLength = Buffer.byteLength(JSON.stringify(doc), "utf8");
  if (byteLength > 4096) errors.push(`Serialized vessel exceeds 4096 B privacy ceiling (${byteLength} B)`);
  return { ok: errors.length === 0, dofCount, byteLength, errors };
}

/**
 * 31-DOF Connected Lie Group `VesselOp` ("個性のうつわ").
 */
export class VesselOp {
  constructor({
    lambda = 1,
    dAlpha = 0,
    c0 = 0,
    cavityCos = [0, 0, 0, 0],
    cavitySin = [0, 0, 0, 0],
    sigmaScale = [1, 1, 1, 1, 1],
    depthScale = 1,
    pitchRangeScale = 1,
    pitchMeanSt = 0,
    slopeSt = 0,
    bowSt = 0,
    endingSt = 0,
    levelShiftDb = 0,
    endingFeatherDb = 0,
    logSpeed = 0,
    vowelTilt = 0,
    pauseScale = 0,
    finalLengthening = 0,
    coarticulationLogit = 0,
    releaseGainDb = 0,
    endingBreathLogit = 0,
    name = "Neutral",
    description = "",
  } = {}) {
    if (!Number.isFinite(lambda) || lambda < 0.35 || lambda > 2.85) {
      throw new RangeError(`VesselOp lambda must lie in [0.35, 2.85], got ${lambda}`);
    }
    if (!Number.isFinite(depthScale) || depthScale <= 0) {
      throw new RangeError(`VesselOp depthScale must be > 0, got ${depthScale}`);
    }
    if (!Number.isFinite(pitchRangeScale) || pitchRangeScale <= 0) {
      throw new RangeError(`VesselOp pitchRangeScale must be > 0, got ${pitchRangeScale}`);
    }
    const cCos = freezeArr(cavityCos);
    const cSin = freezeArr(cavitySin);
    const sSc = freezeArr(sigmaScale);
    if (cCos.length !== N_CAVITY_MODES || cSin.length !== N_CAVITY_MODES) {
      throw new RangeError(`cavityCos/Sin must have length ${N_CAVITY_MODES}`);
    }
    if (sSc.length !== 5 || sSc.some((v) => !Number.isFinite(v) || v <= 0)) {
      throw new RangeError("sigmaScale must have 5 finite positive numbers");
    }

    this.lambda = Number(lambda);
    this.dAlpha = Number(dAlpha);
    this.c0 = Number(c0);
    this.cavityCos = cCos;
    this.cavitySin = cSin;
    this.sigmaScale = sSc;
    this.depthScale = Number(depthScale);
    this.pitchRangeScale = Number(pitchRangeScale);
    this.pitchMeanSt = Number(pitchMeanSt);
    this.slopeSt = Number(slopeSt);
    this.bowSt = Number(bowSt);
    this.endingSt = Number(endingSt);
    this.levelShiftDb = Number(levelShiftDb);
    this.endingFeatherDb = Number(endingFeatherDb);
    this.logSpeed = Number(logSpeed);
    this.vowelTilt = Number(vowelTilt);
    this.pauseScale = Number(pauseScale);
    this.finalLengthening = Number(finalLengthening);
    this.coarticulationLogit = Number(coarticulationLogit);
    this.releaseGainDb = Number(releaseGainDb);
    this.endingBreathLogit = Number(endingBreathLogit);
    this.name = String(name);
    this.description = String(description);
    Object.freeze(this);
  }

  then(right) {
    const lambda = this.lambda * right.lambda;
    const dAlpha = this.dAlpha + right.dAlpha;
    const c0 = this.c0 + right.c0 + 10 * this.dAlpha * Math.log10(right.lambda);
    const logLamR = Math.log(right.lambda);

    const cavityCos = new Array(N_CAVITY_MODES);
    const cavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const theta = (idx + 1) * CAVITY_OMEGA0 * logLamR;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      cavityCos[idx] = this.cavityCos[idx] * ct - this.cavitySin[idx] * st + right.cavityCos[idx];
      cavitySin[idx] = this.cavityCos[idx] * st + this.cavitySin[idx] * ct + right.cavitySin[idx];
    }

    const props = {
      lambda,
      dAlpha,
      c0,
      cavityCos,
      cavitySin,
      sigmaScale: this.sigmaScale.map((v, j) => v * right.sigmaScale[j]),
      depthScale: this.depthScale * right.depthScale,
      pitchRangeScale: right.pitchRangeScale * this.pitchRangeScale,
      name: this.name && right.name ? `${this.name} ▷ ${right.name}` : this.name || right.name,
    };
    for (const k of PITCH_AFFINE_KEYS) props[k] = right.pitchRangeScale * this[k] + right[k];
    for (const k of ADDITIVE_KEYS) props[k] = this[k] + right[k];
    return new VesselOp(props);
  }

  scale(t) {
    const tt = Number(t);
    const lambdaT = this.lambda ** tt;
    const dAlphaT = tt * this.dAlpha;
    const c0T = tt * this.c0 + 0.5 * tt * (tt - 1) * 10 * this.dAlpha * Math.log10(this.lambda);
    const logLam = Math.log(this.lambda);

    const cavityCos = new Array(N_CAVITY_MODES);
    const cavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const phi = (idx + 1) * CAVITY_OMEGA0 * logLam;
      let muRe;
      let muIm;
      if (Math.abs(phi) <= 1e-8 || Math.abs(Math.sin(0.5 * phi)) <= 1e-10) {
        muRe = tt;
        muIm = 0.5 * tt * (tt - 1) * phi;
      } else {
        const ratio = Math.sin(0.5 * tt * phi) / Math.sin(0.5 * phi);
        const ang = 0.5 * (tt - 1) * phi;
        muRe = ratio * Math.cos(ang);
        muIm = ratio * Math.sin(ang);
      }
      cavityCos[idx] = this.cavityCos[idx] * muRe - this.cavitySin[idx] * muIm;
      cavitySin[idx] = this.cavityCos[idx] * muIm + this.cavitySin[idx] * muRe;
    }

    const dp = this.pitchRangeScale - 1;
    const kFactor =
      Math.abs(dp) <= 1e-8
        ? tt * (1 + 0.5 * (tt - 1) * dp)
        : (this.pitchRangeScale ** tt - 1) / dp;

    const props = {
      lambda: lambdaT,
      dAlpha: dAlphaT,
      c0: c0T,
      cavityCos,
      cavitySin,
      sigmaScale: this.sigmaScale.map((v) => v ** tt),
      depthScale: this.depthScale ** tt,
      pitchRangeScale: this.pitchRangeScale ** tt,
      name: tt === -1 ? `(${this.name})⁻¹` : `${this.name}^${tt.toFixed(2)}`,
    };
    for (const k of PITCH_AFFINE_KEYS) props[k] = kFactor * this[k];
    for (const k of ADDITIVE_KEYS) props[k] = tt * this[k];
    return new VesselOp(props);
  }

  inverse() {
    return this.scale(-1);
  }

  /**
   * Exact damper-free `FrameOp` projection at phrase coordinate `tau` and `role`.
   * Satisfies `v.frameOpAt(tau, role).then(v.inverse().frameOpAt(tau, role)) === Id`.
   */
  frameOpAt(tau = 0.5, role = "nucleus") {
    const terms = [];
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const order = idx + 1;
      terms.push(
        { scale: 1, weight: this.cavityCos[idx], spec: { kind: "logfourier", order, trig: "cos" } },
        { scale: 1, weight: this.cavitySin[idx], spec: { kind: "logfourier", order, trig: "sin" } },
      );
    }
    const tail = endingTailBasis(tau);
    const airMul = Math.exp(this.endingBreathLogit * tail);
    return new FrameOp({
      lambda: this.lambda,
      kEnv: 1,
      alpha: this.dAlpha,
      c0: this.c0,
      terms,
      kSigma: this.sigmaScale.map((q) => q * airMul),
      dSigma: [0, 0, 0, 0, 0],
      kBody: [this.lambda, this.lambda, this.lambda, 1, 1, 1],
      dBody: [0, 0, 0, 0, 0, 0],
      kSt: this.pitchRangeScale,
      dSt:
        this.pitchMeanSt +
        this.slopeSt * contourP1(tau) +
        this.bowSt * contourP2(tau) +
        this.endingSt * tail,
      kLevel: 1,
      dLevel:
        this.levelShiftDb +
        this.endingFeatherDb * tail +
        (role === "obstruent" ? this.releaseGainDb : 0),
      kDepth: this.depthScale,
      dDepth: 0,
      label: `Vessel(${this.name})`,
    });
  }

  toJSON() {
    return {
      schema: VESSEL_SCHEMA,
      name: this.name,
      description: this.description,
      S: {
        lambda: this.lambda,
        dAlpha: this.dAlpha,
        c0: this.c0,
        cavityCos: this.cavityCos.slice(),
        cavitySin: this.cavitySin.slice(),
        sigmaScale: this.sigmaScale.slice(),
        depthScale: this.depthScale,
      },
      P: {
        pitchRangeScale: this.pitchRangeScale,
        pitchMeanSt: this.pitchMeanSt,
        slopeSt: this.slopeSt,
        bowSt: this.bowSt,
        endingSt: this.endingSt,
        levelShiftDb: this.levelShiftDb,
        endingFeatherDb: this.endingFeatherDb,
      },
      U: {
        logSpeed: this.logSpeed,
        vowelTilt: this.vowelTilt,
        pauseScale: this.pauseScale,
        finalLengthening: this.finalLengthening,
      },
      A: {
        coarticulationLogit: this.coarticulationLogit,
        releaseGainDb: this.releaseGainDb,
        endingBreathLogit: this.endingBreathLogit,
      },
    };
  }

  static fromJSON(doc) {
    if (!doc || typeof doc !== "object") throw new TypeError("VesselOp.fromJSON expects an object");
    const S = doc.S ?? doc;
    const P = doc.P ?? doc;
    const U = doc.U ?? doc;
    const A = doc.A ?? doc;
    return new VesselOp({
      name: doc.name ?? "custom",
      description: doc.description ?? "",
      lambda: S.lambda ?? 1,
      dAlpha: S.dAlpha ?? 0,
      c0: S.c0 ?? 0,
      cavityCos: S.cavityCos ?? [0, 0, 0, 0],
      cavitySin: S.cavitySin ?? [0, 0, 0, 0],
      sigmaScale: S.sigmaScale ?? [1, 1, 1, 1, 1],
      depthScale: S.depthScale ?? 1,
      pitchRangeScale: P.pitchRangeScale ?? 1,
      pitchMeanSt: P.pitchMeanSt ?? 0,
      slopeSt: P.slopeSt ?? 0,
      bowSt: P.bowSt ?? 0,
      endingSt: P.endingSt ?? 0,
      levelShiftDb: P.levelShiftDb ?? 0,
      endingFeatherDb: P.endingFeatherDb ?? 0,
      logSpeed: U.logSpeed ?? 0,
      vowelTilt: U.vowelTilt ?? 0,
      pauseScale: U.pauseScale ?? 0,
      finalLengthening: U.finalLengthening ?? 0,
      coarticulationLogit: A.coarticulationLogit ?? 0,
      releaseGainDb: A.releaseGainDb ?? 0,
      endingBreathLogit: A.endingBreathLogit ?? 0,
    });
  }

  static morph(vA, vB, t) {
    const delta = vA.inverse().then(vB);
    const out = vA.then(delta.scale(t));
    return new VesselOp({ ...out, name: `${vA.name}:${(1 - t).toFixed(2)}+${vB.name}:${t.toFixed(2)}` });
  }
}

// --- Lie Algebra g_vessel (Exact closed-form log / exp / bracket) ---
function psiComplex(phi) {
  if (Math.abs(phi) < 1e-5) {
    const p2 = phi * phi;
    return [1 - p2 / 6, 0.5 * phi - (p2 * phi) / 24];
  }
  return [Math.sin(phi) / phi, (1 - Math.cos(phi)) / phi];
}

function psiInvComplex(phi) {
  if (Math.abs(phi) < 1e-5) {
    const p2 = phi * phi;
    return [1 - p2 / 12 - (p2 * p2) / 720, -0.5 * phi];
  }
  const half = 0.5 * phi;
  const k = half / Math.sin(half);
  return [k * Math.cos(half), -k * Math.sin(half)];
}

function phiRealExp(u) {
  if (Math.abs(u) < 1e-5) return 1 + 0.5 * u + (u * u) / 6;
  return Math.expm1(u) / u;
}

function phiRealLog(u) {
  if (Math.abs(u) < 1e-5) return 1 - 0.5 * u + (u * u) / 12;
  return u / Math.expm1(u);
}

export function vesselLog(v) {
  const uLambda = Math.log(v.lambda);
  const uAlpha = v.dAlpha;
  const uC0 = v.c0 - 0.5 * (10 / Math.LN10) * uAlpha * uLambda;
  const uCavityCos = new Array(N_CAVITY_MODES);
  const uCavitySin = new Array(N_CAVITY_MODES);
  for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
    const [pr, pi] = psiInvComplex((idx + 1) * CAVITY_OMEGA0 * uLambda);
    uCavityCos[idx] = pr * v.cavityCos[idx] - pi * v.cavitySin[idx];
    uCavitySin[idx] = pr * v.cavitySin[idx] + pi * v.cavityCos[idx];
  }
  const uPitchRange = Math.log(v.pitchRangeScale);
  const kInv = phiRealLog(uPitchRange);
  const out = {
    uLambda,
    uAlpha,
    uC0,
    uCavityCos,
    uCavitySin,
    uSigma: v.sigmaScale.map(Math.log),
    uDepth: Math.log(v.depthScale),
    uPitchRange,
    name: `log(${v.name})`,
  };
  for (let i = 0; i < PITCH_TANGENT_KEYS.length; i++) out[PITCH_TANGENT_KEYS[i]] = kInv * v[PITCH_AFFINE_KEYS[i]];
  for (let i = 0; i < ADDITIVE_TANGENT_KEYS.length; i++) out[ADDITIVE_TANGENT_KEYS[i]] = v[ADDITIVE_KEYS[i]];
  return Object.freeze(out);
}

export function vesselExp(X, name = "exp") {
  const lambda = Math.exp(X.uLambda);
  const dAlpha = X.uAlpha;
  const c0 = X.uC0 + 0.5 * (10 / Math.LN10) * X.uAlpha * X.uLambda;
  const cavityCos = new Array(N_CAVITY_MODES);
  const cavitySin = new Array(N_CAVITY_MODES);
  for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
    const [pr, pi] = psiComplex((idx + 1) * CAVITY_OMEGA0 * X.uLambda);
    cavityCos[idx] = pr * X.uCavityCos[idx] - pi * X.uCavitySin[idx];
    cavitySin[idx] = pr * X.uCavitySin[idx] + pi * X.uCavityCos[idx];
  }
  const kExp = phiRealExp(X.uPitchRange);
  const props = {
    lambda,
    dAlpha,
    c0,
    cavityCos,
    cavitySin,
    sigmaScale: X.uSigma.map(Math.exp),
    depthScale: Math.exp(X.uDepth),
    pitchRangeScale: Math.exp(X.uPitchRange),
    name,
  };
  for (let i = 0; i < PITCH_AFFINE_KEYS.length; i++) props[PITCH_AFFINE_KEYS[i]] = kExp * X[PITCH_TANGENT_KEYS[i]];
  for (let i = 0; i < ADDITIVE_KEYS.length; i++) props[ADDITIVE_KEYS[i]] = X[ADDITIVE_TANGENT_KEYS[i]];
  return new VesselOp(props);
}

export const BUILT_IN_VESSELS = Object.freeze({
  neutral: new VesselOp({ name: "neutral", description: "Speaker-neutral identity vessel (lambda=1.0, 220 Hz)" }),
  akina_mc: new VesselOp({
    name: "akina_mc",
    description: "明菜・局アナ — crisp, balanced studio announcer",
    lambda: 1.05, dAlpha: 0.05, cavityCos: [0.35, -0.35, 0.25, -0.08], cavitySin: [0.18, 0.22, -0.15, 0],
    sigmaScale: [0.75, 0.78, 0.85, 0.92, 1.00], depthScale: 1.05,
    pitchRangeScale: 0.94, pitchMeanSt: 2.6, slopeSt: -0.5, bowSt: 0.5, endingSt: -0.4, endingFeatherDb: -1.4,
    logSpeed: 0.06, vowelTilt: -0.08, pauseScale: -0.08, finalLengthening: 0.06,
    coarticulationLogit: -0.25, releaseGainDb: -0.5, endingBreathLogit: 0.10,
  }),
  hidamari: new VesselOp({
    name: "hidamari",
    description: "陽だまり — bright, smiling, high female voice",
    lambda: 1.11, dAlpha: 0.05, cavityCos: [0.45, 0.18, -0.16, 0.08], cavitySin: [-0.20, 0.32, 0.08, -0.08],
    sigmaScale: [0.90, 0.94, 1.02, 1.06, 1.08], depthScale: 0.95,
    pitchRangeScale: 1.18, pitchMeanSt: 4.8, slopeSt: 0.2, bowSt: 1.0, endingSt: 0.5, endingFeatherDb: -1.2,
    logSpeed: -0.02, vowelTilt: 0.10, pauseScale: 0.10, finalLengthening: 0.14,
    coarticulationLogit: 0.30, releaseGainDb: -0.8, endingBreathLogit: 0.25,
  }),
  yorukaze: new VesselOp({
    name: "yorukaze",
    description: "夜風・深夜便 — intimate, airy, unhurried late-night delivery",
    lambda: 0.96, dAlpha: 0.20, cavityCos: [-0.28, 0.20, -0.20, 0], cavitySin: [-0.32, -0.14, 0.14, 0],
    sigmaScale: [0.98, 1.04, 1.08, 1.06, 1.02], depthScale: 0.88,
    pitchRangeScale: 0.84, pitchMeanSt: -1.2, slopeSt: -0.8, bowSt: 0.2, endingSt: -0.6, endingFeatherDb: -2.0,
    logSpeed: -0.14, vowelTilt: 0.18, pauseScale: 0.25, finalLengthening: 0.22,
    coarticulationLogit: 0.50, releaseGainDb: -1.6, endingBreathLogit: 0.35,
  }),
  haku_baritone: new VesselOp({
    name: "haku_baritone",
    description: "珀・バリトン — deep long vocal tract baritone male",
    lambda: 0.83, dAlpha: -0.25, cavityCos: [0.55, -0.28, -0.26, 0.14], cavitySin: [-0.38, -0.20, 0.14, -0.08],
    sigmaScale: [0.68, 0.72, 0.78, 0.86, 0.92], depthScale: 1.12,
    pitchRangeScale: 0.85, pitchMeanSt: -8.6, slopeSt: -0.8, bowSt: -0.2, endingSt: -0.5, endingFeatherDb: -1.5,
    logSpeed: -0.05, vowelTilt: -0.05, pauseScale: 0.15, finalLengthening: 0.08,
    coarticulationLogit: -0.30, releaseGainDb: -2.0, endingBreathLogit: 0.05,
  }),
  suzume_bright: new VesselOp({
    name: "suzume_bright",
    description: "雀・軽快 — nimble, bright, short-tract voice",
    lambda: 1.16, dAlpha: -0.05, cavityCos: [-0.35, 0.40, 0.28, -0.12], cavitySin: [0.40, 0.16, -0.22, 0.08],
    sigmaScale: [0.85, 0.90, 0.98, 1.05, 1.10], depthScale: 1.02,
    pitchRangeScale: 1.24, pitchMeanSt: 6.0, slopeSt: 0.5, bowSt: 0.9, endingSt: 0.8, endingFeatherDb: -0.8,
    logSpeed: 0.14, vowelTilt: -0.12, pauseScale: -0.20, finalLengthening: -0.04,
    coarticulationLogit: -0.15, releaseGainDb: -0.7, endingBreathLogit: 0.15,
  }),
  demon: new VesselOp({
    name: "demon",
    description: "demon — linear-power 0.1-12 kHz true velvet-silk female vessel (lambda=1.24, ~290 Hz, dF0~0.12 st, open 8-12 kHz air, 0 B recordings)",
    lambda: 1.24, dAlpha: 0.99, cavityCos: [-2.19, 0.10, -2.20, 1.24], cavitySin: [-2.20, -2.01, 0.35, -1.09],
    sigmaScale: [0.9, 1.0, 1.1, 1.1, 1.05], depthScale: 0.65,
    pitchRangeScale: 1.05, pitchMeanSt: 4.85, slopeSt: -1.1, bowSt: -0.2, endingSt: 0.3, endingFeatherDb: -2.0,
    logSpeed: -0.14, vowelTilt: 0.14, pauseScale: 0.35, finalLengthening: 0.16,
    coarticulationLogit: 0.30, releaseGainDb: -6.0, endingBreathLogit: 0.35,
  }),
});

export function resolveVessel(spec = "neutral") {
  if (spec instanceof VesselOp) return spec;
  if (spec && typeof spec === "object") return VesselOp.fromJSON(spec);
  const s = String(spec ?? "neutral").trim();
  if (Object.hasOwn(BUILT_IN_VESSELS, s)) return BUILT_IN_VESSELS[s];
  if (s.includes("+") || s.includes(":")) {
    const terms = s.split("+").map((part) => {
      const [id, wStr] = part.trim().split(":");
      const v = BUILT_IN_VESSELS[id?.trim()];
      if (!v) throw new Error(`Unknown built-in vessel "${id}" in blend "${spec}"`);
      const w = wStr === undefined ? 1 : Number(wStr);
      if (!Number.isFinite(w)) throw new RangeError(`Invalid blend weight "${wStr}"`);
      return { v, w };
    });
    const wSum = terms.reduce((a, x) => a + x.w, 0) || 1;
    let acc = terms[0].v;
    let cumW = terms[0].w / wSum;
    for (let i = 1; i < terms.length; i++) {
      const wi = terms[i].w / wSum;
      const denom = cumW + wi;
      acc = VesselOp.morph(acc, terms[i].v, denom > 1e-9 ? wi / denom : 0);
      cumW = denom;
    }
    return new VesselOp({ ...acc, name: s, description: `Geodesic blend: ${s}` });
  }
  throw new Error(`Unknown built-in vessel "${s}"`);
}

/**
 * Exact damper-free VesselOp application across contiguous non-null phrases.
 * Satisfies `applyVesselExact(applyVesselExact(states, roles, v), roles, v.inverse()) === states`
 * to machine epsilon (< 1e-11) on every coordinate of every active frame!
 */
export function applyVesselExact(states, roles, vesselSpec = "neutral", opts = {}) {
  const vessel = resolveVessel(vesselSpec);
  const causalOnly = Boolean(opts.causalOnly);
  const out = new Array(states.length);
  let i = 0;
  while (i < states.length) {
    if (!states[i]) {
      out[i++] = null;
      continue;
    }
    let j = i;
    while (j < states.length && states[j]) j++;
    const pLen = j - i;
    for (let t = i; t < j; t++) {
      // In strictly causal mode, apply stationary midpoint vessel (tau = 0.5, zero future lookahead);
      // in phrase-arc mode, use Lagrangian tau in [0, 1] for full 31-DOF contour & tail shaping.
      const tau = causalOnly ? 0.5 : (t - i + 0.5) / pLen;
      const role = roles?.[t] ?? "nucleus";
      out[t] = vessel.frameOpAt(tau, role).apply(states[t]);
    }
    i = j;
  }
  return out;
}

/**
 * Convert transformed VocalState list to 141-lane Genesis frames ready for FS01/132.
 */
export function statesToGenesisFrames(states) {
  return states.map((s) => {
    if (!s) return null;
    const f = toGenesisFrame(s);
    f.hz = clamp(f.hz, 65, 880);
    return f;
  });
}
