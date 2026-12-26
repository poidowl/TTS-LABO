/**
 * Spatio-Temporal Persona Vessel Lie Group (`VesselOp`, "個性のうつわ").
 *
 * A 30-parameter connected Lie group G_vessel acting simultaneously across:
 *   - S (Spatial Body & Glottis): lambda, dAlpha, c0 (Heisenberg gauge),
 *       4 complex log-Fourier cavity modes (cavityCos[4], cavitySin[4]),
 *       5-band sigmaScale[5], Sparkless depthScale
 *   - P (Prosodic Contour & Phrase-Ending): pitchRangeScale, pitchMeanSt,
 *       slopeSt, bowSt, endingSt, levelShiftDb, endingFeatherDb
 *   - U (Temporal & Mora Elasticity, log coords): logSpeed, vowelTilt,
 *       pauseScale, finalLengthening
 *   - A (Articulatory & Mucosal Dynamics): coarticulationLogit,
 *       releaseGainDb, endingBreathLogit
 *
 * Zero audio recordings. Zero per-phoneme raw FFT templates. Zero neural weights.
 * Every serialized `genesis.vessel.v1` JSON stays compact (~500-700 B) and passes
 * `auditVesselPrivacy()`.
 */

import {
  BIN_HZ,
  CAVITY_OMEGA0,
  CAVITY_REF_HZ,
  DEFAULT_VOICED_SIGMA,
  FrameOp,
  N_ENV,
  VACUUM,
  evaluateEnv129,
  sampleBinHz,
  tiltBasisPos,
} from "./algebra.mjs";
import { CANONICAL_GESTURES, TrajectoryOp } from "./utterance.mjs";
import {
  extractSpeakerProfile,
  fitTiltAndGauge129,
  invertWaveformToOperators,
} from "./inverse.mjs";
import { projectFs01_132, renderSparkless132 } from "./projections.mjs";

export const VESSEL_SCHEMA = "genesis.vessel.v1";
export const N_CAVITY_MODES = 4;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const freezeArr = (a) => Object.freeze(Array.from(a, Number));

const FORBIDDEN_PRIVACY_KEYS = new Set([
  "env129",
  "timbre129",
  "targets",
  "samples",
  "pcm",
  "wav",
  "frames",
  "laws",
]);

/**
 * Exact additive logit shift on probability p in [0, 1]:
 *   logitShift(logitShift(p, a), b) === logitShift(p, a + b)
 */
export function logitShift(p, delta) {
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;
  const d = clamp(delta, -40.0, 40.0);
  const ez = Math.exp(d);
  return (p * ez) / (1.0 - p + p * ez);
}

/**
 * Exact AKINA / Kokoro 13-knot dual linear slope basis on tau in [0, 1].
 */
export function contourP1(tau) {
  return (12.0 * tau - 6.0) / 10.0;
}

/**
 * Exact AKINA / Kokoro 13-knot dual quadratic bow basis on tau in [0, 1].
 */
export function contourP2(tau) {
  const x = 12.0 * tau - 6.0;
  return (14.0 - x * x) / 25.0;
}

/**
 * C^1-smooth phrase-final tail basis active across the last 28% of a phrase.
 */
export function endingTailBasis(tau) {
  if (tau <= 0.72) return 0.0;
  const u = (tau - 0.72) / 0.28;
  return u * u;
}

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

function median(values) {
  if (!values.length) return 0.0;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length & 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function quantile(values, q) {
  if (!values.length) return 0.0;
  const s = values.slice().sort((a, b) => a - b);
  const pos = clamp(q * (s.length - 1), 0.0, s.length - 1);
  const i = Math.floor(pos);
  return s[i] + (pos - i) * ((s[i + 1] ?? s[i]) - s[i]);
}

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-14) continue;
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Audit a serialized vessel document to guarantee zero raw audio or
 * high-dimensional biometric spectral templates.
 */
export function auditVesselPrivacy(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, dofCount: 0, byteLength: 0, errors: ["Document must be a JSON object"] };
  }
  if (doc.schema !== VESSEL_SCHEMA) {
    errors.push(`Expected schema "${VESSEL_SCHEMA}", got "${doc.schema}"`);
  }

  let dofCount = 0;
  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        errors.push(`Non-finite number at ${path}`);
      }
      dofCount++;
      return;
    }
    if (Array.isArray(node)) {
      if (node.length > 8) {
        errors.push(`Array at ${path} exceeds privacy cap (len=${node.length} > 8)`);
      }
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

  if (dofCount > 32) {
    errors.push(`Numeric degrees of freedom exceed cap (${dofCount} > 32)`);
  }
  const serialized = JSON.stringify(doc);
  const byteLength =
    typeof Buffer !== "undefined"
      ? Buffer.byteLength(serialized, "utf8")
      : new TextEncoder().encode(serialized).length;
  if (byteLength > 2048) {
    errors.push(`Serialized size exceeds privacy cap (${byteLength} B > 2048 B)`);
  }

  return {
    ok: errors.length === 0,
    dofCount,
    byteLength,
    errors,
  };
}

/**
 * 30-parameter finite-dimensional Lie group `VesselOp` spanning:
 *   S (16 params: lambda, dAlpha, c0, cavityCos[4], cavitySin[4], sigmaScale[5], depthScale)
 *   Wait: c0 is the 16th Heisenberg central gauge scalar ->
 *   S (17): lambda(1), dAlpha(1), c0(1), cavityCos(4), cavitySin(4), sigmaScale(5), depthScale(1) = 17
 *   P (7): pitchRangeScale(1), pitchMeanSt(1), slopeSt(1), bowSt(1), endingSt(1), levelShiftDb(1), endingFeatherDb(1) = 7
 *   U (4): logSpeed(1), vowelTilt(1), pauseScale(1), finalLengthening(1) = 4
 *   A (3): coarticulationLogit(1), releaseGainDb(1), endingBreathLogit(1) = 3
 *   Total: 30 independent persona coords + 1 Heisenberg gauge c0 (31 scalars, <= 32 cap).
 */
export class VesselOp {
  constructor({
    // Chamber S: Spatial Body & Glottis
    lambda = 1.0,
    dAlpha = 0.0,
    c0 = 0.0,
    cavityCos = [0.0, 0.0, 0.0, 0.0],
    cavitySin = [0.0, 0.0, 0.0, 0.0],
    sigmaScale = [1.0, 1.0, 1.0, 1.0, 1.0],
    depthScale = 1.0,
    // Chamber P: Prosodic Contour & Phrase-Ending
    pitchRangeScale = 1.0,
    pitchMeanSt = 0.0,
    slopeSt = 0.0,
    bowSt = 0.0,
    endingSt = 0.0,
    levelShiftDb = 0.0,
    endingFeatherDb = 0.0,
    // Chamber U: Temporal & Mora Elasticity (log coordinates)
    logSpeed = 0.0,
    vowelTilt = 0.0,
    pauseScale = 0.0,
    finalLengthening = 0.0,
    // Chamber A: Articulatory & Mucosal Dynamics
    coarticulationLogit = 0.0,
    releaseGainDb = 0.0,
    endingBreathLogit = 0.0,
    // Metadata
    name = "Neutral",
    description = "",
  } = {}) {
    if (!Number.isFinite(lambda) || lambda < 0.35 || lambda > 2.85) {
      throw new RangeError(`VesselOp lambda must lie in [0.35, 2.85], got ${lambda}`);
    }
    if (!Number.isFinite(depthScale) || depthScale <= 0) {
      throw new RangeError(`VesselOp depthScale must be finite and > 0, got ${depthScale}`);
    }
    if (!Number.isFinite(pitchRangeScale) || pitchRangeScale <= 0) {
      throw new RangeError(
        `VesselOp pitchRangeScale must be finite and > 0, got ${pitchRangeScale}`,
      );
    }

    const cCos = freezeArr(cavityCos);
    const cSin = freezeArr(cavitySin);
    const sSc = freezeArr(sigmaScale);
    if (cCos.length !== N_CAVITY_MODES || cSin.length !== N_CAVITY_MODES) {
      throw new RangeError(`cavityCos and cavitySin must have length ${N_CAVITY_MODES}`);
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

  /**
   * Exact Lie group multiplication `this.then(right)` (apply `this`, then `right`).
   */
  then(right) {
    const lambda = this.lambda * right.lambda;
    const dAlpha = this.dAlpha + right.dAlpha;
    const c0 = this.c0 + right.c0 + 10.0 * this.dAlpha * Math.log10(right.lambda);
    const logLamR = Math.log(right.lambda);

    const cavityCos = new Array(N_CAVITY_MODES);
    const cavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const m = idx + 1;
      const theta = m * CAVITY_OMEGA0 * logLamR;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      cavityCos[idx] = this.cavityCos[idx] * ct - this.cavitySin[idx] * st + right.cavityCos[idx];
      cavitySin[idx] = this.cavityCos[idx] * st + this.cavitySin[idx] * ct + right.cavitySin[idx];
    }

    const sigmaScale = this.sigmaScale.map((v, j) => v * right.sigmaScale[j]);
    const depthScale = this.depthScale * right.depthScale;
    const pitchRangeScale = right.pitchRangeScale * this.pitchRangeScale;

    const props = {
      lambda,
      dAlpha,
      c0,
      cavityCos,
      cavitySin,
      sigmaScale,
      depthScale,
      pitchRangeScale,
      name:
        this.name && right.name
          ? `${this.name} ▷ ${right.name}`
          : this.name || right.name,
    };
    for (const k of PITCH_AFFINE_KEYS) {
      props[k] = right.pitchRangeScale * this[k] + right[k];
    }
    for (const k of ADDITIVE_KEYS) {
      props[k] = this[k] + right[k];
    }
    return new VesselOp(props);
  }

  /**
   * Exact analytic 1-parameter Lie subgroup `exp(t * log(this))` for any real `t`.
   * Satisfies `v.scale(s).then(v.scale(t)) === v.scale(s + t)` identically!
   */
  scale(t) {
    const tt = Number(t);
    const lambdaT = Math.pow(this.lambda, tt);
    const dAlphaT = tt * this.dAlpha;
    const c0T =
      tt * this.c0 + 0.5 * tt * (tt - 1.0) * 10.0 * this.dAlpha * Math.log10(this.lambda);
    const logLam = Math.log(this.lambda);

    const cavityCos = new Array(N_CAVITY_MODES);
    const cavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const m = idx + 1;
      const phi = m * CAVITY_OMEGA0 * logLam;
      let muRe;
      let muIm;
      if (Math.abs(phi) <= 1e-8 || Math.abs(Math.sin(0.5 * phi)) <= 1e-10) {
        muRe = tt;
        muIm = 0.5 * tt * (tt - 1.0) * phi;
      } else {
        const ratio = Math.sin(0.5 * tt * phi) / Math.sin(0.5 * phi);
        const ang = 0.5 * (tt - 1.0) * phi;
        muRe = ratio * Math.cos(ang);
        muIm = ratio * Math.sin(ang);
      }
      cavityCos[idx] = this.cavityCos[idx] * muRe - this.cavitySin[idx] * muIm;
      cavitySin[idx] = this.cavityCos[idx] * muIm + this.cavitySin[idx] * muRe;
    }

    const sigmaScale = this.sigmaScale.map((v) => Math.pow(v, tt));
    const depthScale = Math.pow(this.depthScale, tt);
    const pitchRangeScale = Math.pow(this.pitchRangeScale, tt);
    const dp = this.pitchRangeScale - 1.0;
    const kFactor =
      Math.abs(dp) <= 1e-8
        ? tt * (1.0 + 0.5 * (tt - 1.0) * dp)
        : (Math.pow(this.pitchRangeScale, tt) - 1.0) / dp;

    const props = {
      lambda: lambdaT,
      dAlpha: dAlphaT,
      c0: c0T,
      cavityCos,
      cavitySin,
      sigmaScale,
      depthScale,
      pitchRangeScale,
      name: tt === -1.0 ? `(${this.name})⁻¹` : `${this.name}^${tt.toFixed(2)}`,
    };
    for (const k of PITCH_AFFINE_KEYS) {
      props[k] = kFactor * this[k];
    }
    for (const k of ADDITIVE_KEYS) {
      props[k] = tt * this[k];
    }
    return new VesselOp(props);
  }

  /**
   * Exact closed-form Lie group inverse.
   */
  inverse() {
    return this.scale(-1.0);
  }

  /**
   * Project this vessel onto the exact `FrameOp` acting at invariant Lagrangian
   * phrase coordinate `tau in [0, 1]` and segment `role` (`"nucleus"|"obstruent"|"sonorant"`).
   */
  frameOpAt(tau = 0.5, role = "nucleus") {
    const terms = [];
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const order = idx + 1;
      terms.push({
        scale: 1.0,
        weight: this.cavityCos[idx],
        spec: { kind: "logfourier", order, trig: "cos" },
      });
      terms.push({
        scale: 1.0,
        weight: this.cavitySin[idx],
        spec: { kind: "logfourier", order, trig: "sin" },
      });
    }
    const tail = endingTailBasis(tau);
    const airMul = Math.exp(this.endingBreathLogit * tail);
    return new FrameOp({
      lambda: this.lambda,
      kEnv: 1.0,
      alpha: this.dAlpha,
      c0: this.c0,
      terms,
      kSigma: this.sigmaScale.map((q) => q * airMul),
      dSigma: [0.0, 0.0, 0.0, 0.0, 0.0],
      kBody: [this.lambda, this.lambda, this.lambda, 1.0, 1.0, 1.0],
      dBody: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
      kSt: this.pitchRangeScale,
      dSt:
        this.pitchMeanSt +
        this.slopeSt * contourP1(tau) +
        this.bowSt * contourP2(tau) +
        this.endingSt * tail,
      kLevel: 1.0,
      dLevel:
        this.levelShiftDb +
        this.endingFeatherDb * tail +
        (role === "obstruent" ? this.releaseGainDb : 0.0),
      kDepth: this.depthScale,
      dDepth: 0.0,
      label: `Vessel(${this.name})`,
    });
  }

  /**
   * Neutral midpoint `FrameOp` snapshot (tau = 0.5, nucleus role).
   */
  toFrameOp() {
    return this.frameOpAt(0.5, "nucleus");
  }

  /**
   * Multiplicative duration scaling factor for chamber U.
   */
  durationScale({
    role = "nucleus",
    isFinalNucleus = false,
    isPause = false,
    isEdgePad = false,
  } = {}) {
    if (isEdgePad) return 1.0;
    if (isPause) return Math.exp(this.pauseScale);
    const roleCoeff = role === "nucleus" ? 1.0 : role === "obstruent" ? -0.5 : 0.25;
    const finalCoeff = isFinalNucleus ? 1.0 : 0.0;
    return Math.exp(-this.logSpeed + roleCoeff * this.vowelTilt + finalCoeff * this.finalLengthening);
  }

  /**
   * Functorially pour a `TrajectoryOp` through this vessel.
   */
  pour(trajectory) {
    return trajectory.through(this);
  }

  /**
   * Serialize to compact privacy-audited `genesis.vessel.v1` JSON object.
   */
  toJSON() {
    const r = (v, d = 5) => Number(v.toFixed(d));
    return {
      schema: VESSEL_SCHEMA,
      name: this.name,
      description: this.description,
      S: {
        lambda: r(this.lambda, 5),
        dAlpha: r(this.dAlpha, 5),
        c0: r(this.c0, 5),
        cavityCos: this.cavityCos.map((v) => r(v, 4)),
        cavitySin: this.cavitySin.map((v) => r(v, 4)),
        sigmaScale: this.sigmaScale.map((v) => r(v, 4)),
        depthScale: r(this.depthScale, 4),
      },
      P: {
        pitchRangeScale: r(this.pitchRangeScale, 5),
        pitchMeanSt: r(this.pitchMeanSt, 4),
        slopeSt: r(this.slopeSt, 4),
        bowSt: r(this.bowSt, 4),
        endingSt: r(this.endingSt, 4),
        levelShiftDb: r(this.levelShiftDb, 4),
        endingFeatherDb: r(this.endingFeatherDb, 4),
      },
      U: {
        logSpeed: r(this.logSpeed, 5),
        vowelTilt: r(this.vowelTilt, 5),
        pauseScale: r(this.pauseScale, 5),
        finalLengthening: r(this.finalLengthening, 5),
      },
      A: {
        coarticulationLogit: r(this.coarticulationLogit, 5),
        releaseGainDb: r(this.releaseGainDb, 4),
        endingBreathLogit: r(this.endingBreathLogit, 5),
      },
    };
  }

  /**
   * Parse and privacy-audit a `genesis.vessel.v1` JSON document.
   */
  static fromJSON(doc) {
    const audit = auditVesselPrivacy(doc);
    if (!audit.ok) {
      throw new Error(`Vessel privacy audit failed: ${audit.errors.join("; ")}`);
    }
    const S = doc.S ?? {};
    const P = doc.P ?? {};
    const U = doc.U ?? {};
    const A = doc.A ?? {};
    return new VesselOp({
      ...S,
      ...P,
      ...U,
      ...A,
      name: doc.name ?? "Custom",
      description: doc.description ?? "",
    });
  }

  static neutral() {
    return NEUTRAL_VESSEL;
  }

  /**
   * Closed-form relative persona morphism V_{A->B} = V_A^{-1} ▷ V_B.
   */
  static relative(vA, vB) {
    const rel = vA.inverse().then(vB);
    return new VesselOp({
      ...rel,
      name: `${vA.name}→${vB.name}`,
      description: `Relative morphism from ${vA.name} to ${vB.name}`,
    });
  }

  /**
   * Geodesic interpolation on G_vessel: V_A ▷ (V_A^{-1} ▷ V_B)^t.
   */
  static morph(vA, vB, t) {
    const res = vA.then(vA.inverse().then(vB).scale(t));
    return new VesselOp({
      ...res,
      name: `${vA.name}:${(1 - t).toFixed(2)}+${vB.name}:${t.toFixed(2)}`,
      description: `Geodesic morph (t=${t.toFixed(2)}) between ${vA.name} and ${vB.name}`,
    });
  }
}

const NEUTRAL_VESSEL = new VesselOp({
  name: "neutral",
  description: "Ω-Neutral identity vessel (0 KB base vocal coordinates)",
});

/**
 * Six built-in, zero-recording Persona Vessels sculpted directly on G_vessel.
 */
export const BUILT_IN_VESSELS = Object.freeze({
  neutral: NEUTRAL_VESSEL,
  akina_mc: new VesselOp({
    name: "akina_mc",
    description: "明菜・局アナ — crisp, balanced studio announcer cadence",
    lambda: 1.04,
    dAlpha: -0.10,
    cavityCos: [0.40, -0.50, 0.30, -0.10],
    cavitySin: [0.20, 0.30, -0.20, 0.0],
    sigmaScale: [0.85, 0.85, 0.90, 0.95, 1.00],
    depthScale: 1.05,
    pitchRangeScale: 0.92,
    pitchMeanSt: 2.2,
    slopeSt: -0.6,
    bowSt: 0.5,
    endingSt: -0.4,
    endingFeatherDb: -1.8,
    logSpeed: 0.06,
    vowelTilt: -0.08,
    pauseScale: -0.08,
    finalLengthening: 0.06,
    coarticulationLogit: -0.25,
    releaseGainDb: -0.5,
    endingBreathLogit: 0.10,
  }),
  hidamari: new VesselOp({
    name: "hidamari",
    description: "陽だまり — warm, smiling, lifted breathy phrase arch",
    lambda: 1.09,
    dAlpha: 0.12,
    cavityCos: [0.70, 0.20, -0.20, 0.10],
    cavitySin: [-0.30, 0.50, 0.10, -0.10],
    sigmaScale: [1.35, 1.30, 1.25, 1.15, 1.10],
    depthScale: 0.90,
    pitchRangeScale: 1.22,
    pitchMeanSt: 3.6,
    slopeSt: 0.4,
    bowSt: 1.4,
    endingSt: 0.8,
    endingFeatherDb: -1.2,
    logSpeed: -0.03,
    vowelTilt: 0.12,
    pauseScale: 0.10,
    finalLengthening: 0.16,
    coarticulationLogit: 0.35,
    releaseGainDb: -1.5,
    endingBreathLogit: 0.45,
  }),
  yorukaze: new VesselOp({
    name: "yorukaze",
    description: "夜風・深夜便 — intimate, airy, unhurried late-night delivery",
    lambda: 0.94,
    dAlpha: 0.28,
    cavityCos: [-0.40, 0.30, -0.30, 0.0],
    cavitySin: [-0.50, -0.20, 0.20, 0.0],
    sigmaScale: [1.85, 1.75, 1.55, 1.35, 1.20],
    depthScale: 0.78,
    pitchRangeScale: 0.76,
    pitchMeanSt: -2.4,
    slopeSt: -1.0,
    bowSt: 0.2,
    endingSt: -0.8,
    endingFeatherDb: -3.2,
    logSpeed: -0.16,
    vowelTilt: 0.18,
    pauseScale: 0.28,
    finalLengthening: 0.22,
    coarticulationLogit: 0.55,
    releaseGainDb: -2.0,
    endingBreathLogit: 0.65,
  }),
  haku_baritone: new VesselOp({
    name: "haku_baritone",
    description: "珀・バリトン — deep long vocal tract, steady articulated resonance",
    lambda: 0.82,
    dAlpha: 0.32,
    cavityCos: [0.80, -0.40, -0.40, 0.20],
    cavitySin: [-0.60, -0.30, 0.20, -0.10],
    sigmaScale: [0.75, 0.80, 0.85, 0.90, 0.95],
    depthScale: 1.15,
    pitchRangeScale: 0.85,
    pitchMeanSt: -9.8,
    slopeSt: -1.1,
    bowSt: -0.2,
    endingSt: -0.6,
    endingFeatherDb: -2.0,
    logSpeed: -0.06,
    vowelTilt: -0.05,
    pauseScale: 0.15,
    finalLengthening: 0.08,
    coarticulationLogit: -0.30,
    releaseGainDb: -2.6,
    endingBreathLogit: 0.05,
  }),
  suzume_bright: new VesselOp({
    name: "suzume_bright",
    description: "雀・軽快 — nimble, bright, brisk short-tract articulation",
    lambda: 1.16,
    dAlpha: -0.24,
    cavityCos: [-0.50, 0.60, 0.40, -0.20],
    cavitySin: [0.60, 0.20, -0.30, 0.10],
    sigmaScale: [0.95, 1.00, 1.05, 1.10, 1.15],
    depthScale: 1.02,
    pitchRangeScale: 1.32,
    pitchMeanSt: 4.8,
    slopeSt: 0.7,
    bowSt: 1.1,
    endingSt: 1.2,
    endingFeatherDb: -0.8,
    logSpeed: 0.16,
    vowelTilt: -0.14,
    pauseScale: -0.22,
    finalLengthening: -0.05,
    coarticulationLogit: -0.15,
    releaseGainDb: -0.6,
    endingBreathLogit: 0.15,
  }),
});

/**
 * Resolve a `VesselOp` from an instance, built-in ID, JSON object, or
 * geodesic blend string such as `"hidamari:0.6+yorukaze:0.4"`.
 */
export function resolveVessel(spec) {
  if (spec instanceof VesselOp) return spec;
  if (spec && typeof spec === "object") return VesselOp.fromJSON(spec);
  if (typeof spec !== "string" || !spec.trim()) {
    throw new TypeError("resolveVessel expects a VesselOp, vessel JSON, or ID/blend string");
  }
  const s = spec.trim();
  if (Object.hasOwn(BUILT_IN_VESSELS, s)) return BUILT_IN_VESSELS[s];
  if (s.includes("+") || s.includes(":")) {
    const terms = s.split("+").map((part) => {
      const [id, wStr] = part.trim().split(":");
      const v = BUILT_IN_VESSELS[id?.trim()];
      if (!v) throw new Error(`Unknown built-in vessel "${id}" in blend "${spec}"`);
      const w = wStr === undefined ? 1.0 : Number(wStr);
      if (!Number.isFinite(w)) throw new RangeError(`Invalid blend weight "${wStr}"`);
      return { v, w };
    });
    const wSum = terms.reduce((a, x) => a + x.w, 0.0);
    const norm = Math.abs(wSum) > 1e-9 ? wSum : 1.0;
    // Sequential Lie geodesic fold starting from first vessel
    let acc = terms[0].v;
    let cumW = terms[0].w / norm;
    for (let i = 1; i < terms.length; i++) {
      const wi = terms[i].w / norm;
      const denom = cumW + wi;
      const t = Math.abs(denom) > 1e-9 ? wi / denom : 0.0;
      acc = VesselOp.morph(acc, terms[i].v, t);
      cumW = denom;
    }
    return new VesselOp({
      ...acc,
      name: s,
      description: `Geodesic blend: ${s}`,
    });
  }
  throw new Error(`Unknown built-in vessel "${s}"`);
}

// --- Blind Spatio-Temporal Vessel Extraction & Left-Invariant Distance ---

const REF_CALIB_KANA = "さくらがさく、かぜがふく。あさひがひかり、こえがとどく。";
const REF_CACHE = { frames: null, pcm: null };

function evalLinear129(arr, hz) {
  const pos = clamp(hz / BIN_HZ, 0.0, N_ENV - 1);
  const i = Math.min(N_ENV - 2, Math.floor(pos));
  return arr[i] + (pos - i) * (arr[i + 1] - arr[i]);
}

function fitLogFourierCavityModes(diffEnv129, ridge = 0.30) {
  const nParams = 2 * N_CAVITY_MODES;
  const freqs = [];
  const ys = [];
  for (let k = 1; k < N_ENV; k++) {
    const f = sampleBinHz(k);
    if (f >= 220.0 && f <= 4600.0) {
      freqs.push(f);
      ys.push(diffEnv129[k]);
    }
  }
  const n = freqs.length;
  const phiRows = freqs.map((f) => {
    const logR = Math.log(f / CAVITY_REF_HZ);
    const row = new Array(nParams);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const ph = (idx + 1) * CAVITY_OMEGA0 * logR;
      row[2 * idx] = Math.cos(ph);
      row[2 * idx + 1] = Math.sin(ph);
    }
    return row;
  });

  const XtX = Array.from({ length: nParams }, () => new Array(nParams).fill(0.0));
  const XtY = new Array(nParams).fill(0.0);
  for (let i = 0; i < n; i++) {
    const r = phiRows[i];
    const y = ys[i];
    for (let a = 0; a < nParams; a++) {
      XtY[a] += r[a] * y;
      for (let b = 0; b < nParams; b++) XtX[a][b] += r[a] * r[b];
    }
  }
  for (let a = 0; a < nParams; a++) XtX[a][a] += ridge * n;
  const theta = solveLinearSystem(XtX, XtY);
  const cavityCos = [];
  const cavitySin = [];
  for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
    cavityCos.push(clamp(theta[2 * idx], -1.6, 1.6));
    cavitySin.push(clamp(theta[2 * idx + 1], -1.6, 1.6));
  }
  return { cavityCos, cavitySin };
}

function countSyllablePeaks(frames, lo, hi, activeThreshold) {
  const len = hi - lo;
  if (len < 5) return 1;
  const sm = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    let s = 0.0;
    let c = 0;
    for (let d = -1; d <= 1; d++) {
      const idx = clamp(lo + i + d, lo, hi - 1);
      s += frames[idx] ? frames[idx].row[140] : activeThreshold - 10.0;
      c++;
    }
    sm[i] = s / c;
  }
  let peaks = 0;
  let lastPk = -6;
  for (let i = 1; i < len - 1; i++) {
    if (sm[i] > activeThreshold + 2.5 && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1] && i - lastPk >= 4) {
      let dipL = sm[i];
      let dipR = sm[i];
      for (let k = Math.max(0, i - 6); k < i; k++) if (sm[k] < dipL) dipL = sm[k];
      for (let k = i + 1; k <= Math.min(len - 1, i + 6); k++) if (sm[k] < dipR) dipR = sm[k];
      if (Math.max(sm[i] - dipL, sm[i] - dipR) >= 0.8) {
        peaks++;
        lastPk = i;
      }
    }
  }
  return Math.max(1, peaks);
}

function measureTemporalAndProsodicStats(frames) {
  let peakDb = -Infinity;
  for (const fr of frames) {
    if (fr && fr.row[140] > peakDb) peakDb = fr.row[140];
  }
  const activeThreshold = Number.isFinite(peakDb) ? peakDb - 36.0 : -66.0;
  const isActive = (fr) => fr !== null && fr.row[140] > activeThreshold;
  const isVoiced = (fr) => {
    if (!isActive(fr)) return false;
    const lowSigma = 0.5 * (fr.row[129] ** 2 + fr.row[130] ** 2);
    return lowSigma < 0.28;
  };

  let firstActive = -1;
  let lastActive = -1;
  for (let i = 0; i < frames.length; i++) {
    if (isActive(frames[i])) {
      if (firstActive < 0) firstActive = i;
      lastActive = i;
    }
  }
  if (firstActive < 0) {
    throw new Error("Cannot extract Persona Vessel from an all-silent utterance");
  }

  // Group phrases (split on silent gaps >= 15 hops) & collect real phrase pauses (15..95 hops,
  // excluding voiceless stop/geminate closures <= 13 hops and inter-clip concat gaps > 95 hops).
  const phrases = [];
  const internalPauses = [];
  let i = firstActive;
  let curPhraseStart = firstActive;
  while (i <= lastActive) {
    if (!isActive(frames[i])) {
      let j = i;
      while (j <= lastActive && !isActive(frames[j])) j++;
      const gapLen = j - i;
      if (gapLen >= 15 && gapLen <= 95) internalPauses.push(gapLen);
      if (gapLen >= 15) {
        if (i > curPhraseStart) phrases.push([curPhraseStart, i]);
        curPhraseStart = j;
      }
      i = j;
    } else {
      i++;
    }
  }
  if (lastActive + 1 > curPhraseStart) phrases.push([curPhraseStart, lastActive + 1]);

  let totVoicedInt = 0;
  let totUnvoiced = 0;
  let totPeaks = 0;
  const interiorNucleusDurs = [];
  const finalNucleusDurs = [];
  const voicedLevels = [];
  const obstruentLevels = [];
  const stepDeltas = [];
  const rawSlopes = [];
  const rawBows = [];
  const featherDbs = [];
  const endingSts = [];
  const coreSts = [];

  for (const [lo, hi] of phrases) {
    const pLen = hi - lo;
    const vRuns = [];
    totPeaks += countSyllablePeaks(frames, lo, hi, activeThreshold);
    let k = lo;
    while (k < hi) {
      if (!isActive(frames[k])) {
        k++;
        continue;
      }
      const v = isVoiced(frames[k]);
      let rEnd = k + 1;
      while (rEnd < hi && isActive(frames[rEnd]) && isVoiced(frames[rEnd]) === v) rEnd++;
      const len = rEnd - k;
      if (v) {
        if (len >= 2) vRuns.push({ lo: k, hi: rEnd, len });
        else totVoicedInt += len;
      } else {
        totUnvoiced += len;
      }
      for (let t = k; t < rEnd; t++) {
        if (v) voicedLevels.push(frames[t].row[140]);
        else obstruentLevels.push(frames[t].row[140]);
      }
      if (v && len >= 3) {
        for (let t = k + 1; t < rEnd - 1; t++) {
          coreSts.push(12.0 * Math.log2(Math.max(40.0, frames[t].hz) / 220.0));
        }
        for (let t = k + 1; t < rEnd; t++) {
          let sq = 0.0;
          const prevEnv = frames[t - 1].row;
          const curEnv = frames[t].row;
          for (let b = 2; b <= 45; b++) {
            const d = curEnv[b] - prevEnv[b];
            sq += d * d;
          }
          stepDeltas.push(Math.sqrt(sq / 44.0));
        }
      }
      k = rEnd;
    }

    if (vRuns.length >= 2) {
      for (let idx = 0; idx < vRuns.length - 1; idx++) {
        interiorNucleusDurs.push(vRuns[idx].len);
        totVoicedInt += vRuns[idx].len;
      }
      const lastLen = vRuns[vRuns.length - 1].len;
      finalNucleusDurs.push(lastLen);
      totVoicedInt += Math.min(lastLen, median(interiorNucleusDurs) || lastLen);
    } else if (vRuns.length === 1) {
      interiorNucleusDurs.push(vRuns[0].len);
      totVoicedInt += vRuns[0].len;
    }

    // Phrase contour (13 knots) and ending metrics from interior voiced run frames
    const vPts = [];
    for (const run of vRuns) {
      const a = run.len >= 3 ? run.lo + 1 : run.lo;
      const b = run.len >= 3 ? run.hi - 1 : run.hi;
      for (let t = a; t < b; t++) {
        vPts.push({
          tau: (t + 0.5 - lo) / pLen,
          st: 12.0 * Math.log2(Math.max(40.0, frames[t].hz) / 220.0),
        });
      }
    }
    if (pLen >= 22 && vPts.length >= 8) {
      const knots = new Array(13);
      for (let m = 0; m < 13; m++) {
        const tau = m / 12.0;
        if (tau <= vPts[0].tau) {
          knots[m] = vPts[0].st;
        } else if (tau >= vPts[vPts.length - 1].tau) {
          knots[m] = vPts[vPts.length - 1].st;
        } else {
          let p = 0;
          while (p < vPts.length - 2 && vPts[p + 1].tau < tau) p++;
          const span = Math.max(1e-9, vPts[p + 1].tau - vPts[p].tau);
          const u = (tau - vPts[p].tau) / span;
          knots[m] = vPts[p].st + u * (vPts[p + 1].st - vPts[p].st);
        }
      }
      const startMean = (knots[0] + knots[1] + knots[2]) / 3.0;
      const midMean = (knots[5] + knots[6] + knots[7]) / 3.0;
      const endMean = (knots[10] + knots[11] + knots[12]) / 3.0;
      rawSlopes.push(endMean - startMean);
      rawBows.push(midMean - 0.5 * (startMean + endMean));
      endingSts.push(knots[12] - endMean);

      const midDbs = [];
      const tailDbs = [];
      for (let t = lo; t < hi; t++) {
        if (!isActive(frames[t])) continue;
        const tau = (t + 0.5 - lo) / pLen;
        if (tau >= 0.25 && tau <= 0.75) midDbs.push(frames[t].row[140]);
        else if (tau > 0.75) tailDbs.push(frames[t].row[140]);
      }
      if (midDbs.length && tailDbs.length) {
        const mAvg = midDbs.reduce((a, b) => a + b, 0) / midDbs.length;
        const tAvg = tailDbs.reduce((a, b) => a + b, 0) / tailDbs.length;
        featherDbs.push(tAvg - mAvg);
      }
    }
  }

  const dV = Math.max(1.0, totVoicedInt / Math.max(1, totPeaks));
  const dC = Math.max(0.5, totUnvoiced / Math.max(1, totPeaks));
  const vIntMed = median(interiorNucleusDurs) || 10.0;
  const vFinMed = median(finalNucleusDurs) || vIntMed;
  const pauseMed = internalPauses.length ? median(internalPauses) : null;
  const obsRelDb =
    obstruentLevels.length && voicedLevels.length
      ? median(obstruentLevels) - median(voicedLevels)
      : null;
  const robSd =
    coreSts.length >= 6
      ? Math.max(0.6, 0.7413 * (quantile(coreSts, 0.75) - quantile(coreSts, 0.25)))
      : 1.2;
  const robMean = coreSts.length ? median(coreSts) : null;

  return {
    dV,
    dC,
    finalRatio: vFinMed / Math.max(1.0, vIntMed),
    pauseMed,
    rawSlope: median(rawSlopes),
    rawBow: median(rawBows),
    endingSt: median(endingSts),
    featherDb: median(featherDbs),
    stepDelta: median(stepDeltas) || 1.0,
    obstruentRelDb: obsRelDb,
    robSd,
    robMean,
  };
}

function getNeutralReference(forPcm = true) {
  const key = forPcm ? "pcm" : "frames";
  if (!REF_CACHE[key]) {
    const preFrames = TrajectoryOp.fromKana(REF_CALIB_KANA).toGenesisFrames().frames;
    const frames = forPcm
      ? invertWaveformToOperators(
          renderSparkless132(projectFs01_132(preFrames), { seed: 108 }),
        ).trajectory.toGenesisFrames().frames
      : preFrames;
    const prof = extractSpeakerProfile(frames, { name: forPcm ? "NeutralRefPCM" : "NeutralRefFrames" });
    const stats = measureTemporalAndProsodicStats(frames);
    const fullEnv129 = Float64Array.from(
      { length: N_ENV },
      (_, k) => prof.meanAlpha * tiltBasisPos(sampleBinHz(k)) + prof.timbre129[k],
    );
    REF_CACHE[key] = {
      lambda: prof.lambda,
      meanAlpha: prof.meanAlpha,
      meanSt: prof.meanSt,
      sdSt: Math.max(1.4, prof.sdSt),
      meanSigma: prof.meanSigma,
      timbre129: prof.timbre129,
      fullEnv129,
      ...stats,
      pauseMed: stats.pauseMed ?? 24.0,
      obstruentRelDb: stats.obstruentRelDb ?? -10.0,
    };
  }
  return REF_CACHE[key];
}

/**
 * Blindly extract a privacy-audited 30-parameter `VesselOp` from raw 1D PCM
 * waveforms, a `TrajectoryOp`, or Genesis `{ row, hz }` frames.
 */
export function extractPersonaVessel(input, opts = {}) {
  const isPcm =
    ArrayBuffer.isView(input) ||
    (Array.isArray(input) && input.length > 0 && typeof input[0] === "number");
  let frames;
  if (input instanceof TrajectoryOp) {
    frames = input.toGenesisFrames().frames;
  } else if (isPcm) {
    frames = invertWaveformToOperators(input, opts).trajectory.toGenesisFrames().frames;
  } else if (Array.isArray(input)) {
    frames = input;
  } else {
    throw new TypeError("extractPersonaVessel expects TrajectoryOp, frames[], or PCM samples");
  }

  const ref = getNeutralReference(isPcm);
  const profile = extractSpeakerProfile(frames, { name: opts.name ?? "Extracted" });
  const stats = measureTemporalAndProsodicStats(frames);

  // Chamber S: Decouple tilt and cavity residual AFTER frequency-unwarping the full
  // voiced envelope by lambda so VTL dilation never leaks into dAlpha or cavity modes.
  const lambda = clamp(profile.lambda / Math.max(0.5, ref.lambda), 0.75, 1.38);
  const fullEnv = Float64Array.from(
    { length: N_ENV },
    (_, k) => profile.meanAlpha * tiltBasisPos(sampleBinHz(k)) + profile.timbre129[k],
  );
  const diffEnv = new Float64Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    diffEnv[k] = fullEnv[k] - evalLinear129(ref.fullEnv129, sampleBinHz(k) / lambda);
  }
  const { alpha: rawDAlpha, residual: detrendedDiff } = fitTiltAndGauge129(diffEnv, 220.0, 4600.0);
  const dAlpha = clamp(rawDAlpha, -1.2, 1.2);
  const { cavityCos, cavitySin } = fitLogFourierCavityModes(detrendedDiff, 0.30);
  const sigmaScale = profile.meanSigma.map((s, j) =>
    clamp(Math.pow(s / Math.max(1e-4, ref.meanSigma[j]), 0.65), 0.45, 2.0),
  );

  // Chamber P: Robust interior-voiced register, damped log-IQR range, and shrunk arch
  const obsMeanSt = stats.robMean ?? profile.meanSt;
  const refMeanSt = ref.robMean ?? ref.meanSt;
  const sdRatio = Math.max(0.25, stats.robSd / Math.max(0.6, ref.robSd));
  const pitchRangeScale = clamp(1.0 + 0.35 * Math.log(sdRatio), 0.72, 1.32);
  const pitchMeanSt = clamp(obsMeanSt - pitchRangeScale * refMeanSt, -16.0, 16.0);
  const slopeSt = clamp(0.65 * (stats.rawSlope - pitchRangeScale * ref.rawSlope), -1.5, 1.5);
  const bowSt = clamp(0.65 * (stats.rawBow - pitchRangeScale * ref.rawBow), -1.5, 1.5);
  const endingSt = clamp(0.65 * (stats.endingSt - pitchRangeScale * ref.endingSt), -1.0, 1.0);
  const endingFeatherDb = clamp(stats.featherDb - ref.featherDb, -5.0, 3.5);

  // Chamber U: Syllable-peak normalized speed, V/C tilt, pauses, and final lengthening
  const vowelTilt = clamp(
    (2.0 / 3.0) * Math.log((stats.dV / stats.dC) / Math.max(1e-6, ref.dV / ref.dC)),
    -0.45,
    0.45,
  );
  const speedRatio =
    (stats.dV * Math.exp(-vowelTilt) + stats.dC * Math.exp(0.5 * vowelTilt)) /
    Math.max(1e-6, ref.dV + ref.dC);
  const logSpeed = clamp(-Math.log(Math.max(1e-6, speedRatio)), -0.45, 0.45);
  const pauseScale =
    stats.pauseMed !== null
      ? clamp(Math.log(stats.pauseMed / Math.max(1.0, ref.pauseMed)), -0.5, 0.5)
      : 0.0;
  const finalLengthening = clamp(
    Math.log(stats.finalRatio / Math.max(1e-6, ref.finalRatio)),
    -0.4,
    0.4,
  );

  // Chamber A: Coarticulation carry smoothing & obstruent release gain
  const coarticulationLogit = clamp(
    0.75 * Math.log(Math.max(1e-6, ref.stepDelta) / Math.max(1e-6, stats.stepDelta)),
    -0.85,
    0.85,
  );
  const releaseGainDb =
    stats.obstruentRelDb !== null
      ? clamp(stats.obstruentRelDb - ref.obstruentRelDb, -3.5, 2.2)
      : 0.0;

  return new VesselOp({
    lambda,
    dAlpha,
    c0: 0.0,
    cavityCos,
    cavitySin,
    sigmaScale,
    depthScale: 1.0,
    pitchRangeScale,
    pitchMeanSt,
    slopeSt,
    bowSt,
    endingSt,
    levelShiftDb: 0.0,
    endingFeatherDb,
    logSpeed,
    vowelTilt,
    pauseScale,
    finalLengthening,
    coarticulationLogit,
    releaseGainDb,
    endingBreathLogit: 0.0,
    name: opts.name ?? "ExtractedVessel",
    description: opts.description ?? "Blindly extracted genesis.vessel.v1 (0 KB audio stored)",
  });
}

/**
 * Left-invariant Riemannian-style distance between two `VesselOp`s computed
 * strictly on their relative morphism `Delta = vA^{-1} ▷ vB`.
 * Guarantees `vesselDistance(v, v).total === 0`.
 */
export function vesselDistance(vA, vB) {
  const rel = vA.inverse().then(vB);
  let cavSq = 0.0;
  for (let i = 0; i < N_CAVITY_MODES; i++) {
    cavSq += rel.cavityCos[i] ** 2 + rel.cavitySin[i] ** 2;
  }
  const cavityRmsDb = Math.sqrt(cavSq / (2.0 * N_CAVITY_MODES));
  let sigSq = 0.0;
  for (let j = 0; j < 5; j++) sigSq += Math.log(rel.sigmaScale[j]) ** 2;
  const sigmaLogRms = Math.sqrt(sigSq / 5.0);

  const spatialDist =
    Math.abs(1200.0 * Math.log2(rel.lambda)) / 150.0 +
    Math.abs(rel.dAlpha) / 0.5 +
    cavityRmsDb / 2.0 +
    sigmaLogRms / 0.35;
  const prosodicDist =
    Math.abs(rel.pitchMeanSt) / 3.0 +
    Math.abs(Math.log(rel.pitchRangeScale)) / 0.25 +
    Math.abs(rel.slopeSt) / 1.8 +
    Math.abs(rel.bowSt) / 1.5 +
    Math.abs(rel.endingFeatherDb) / 3.0;
  const temporalDist =
    Math.abs(rel.logSpeed) / 0.15 +
    Math.abs(rel.vowelTilt) / 0.15 +
    Math.abs(rel.pauseScale) / 0.25 +
    Math.abs(rel.finalLengthening) / 0.20;
  const articulatoryDist =
    Math.abs(rel.coarticulationLogit) / 0.45 +
    Math.abs(rel.releaseGainDb) / 2.5 +
    Math.abs(rel.endingBreathLogit) / 0.45;

  return {
    spatialDist,
    prosodicDist,
    temporalDist,
    articulatoryDist,
    total: spatialDist + prosodicDist + temporalDist + articulatoryDist,
  };
}
