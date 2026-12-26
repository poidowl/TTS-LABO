/**
 * Lie Algebra Tangent Space (`VesselTangent`, g_vessel) & Time-Varying Expressive
 * Persona Flows (`VesselFlowOp`, `genesis.vessel_flow.v1`).
 *
 * Extends the 31-DOF Lie group `VesselOp` ("個性のうつわ") with:
 *   1. Exact closed-form `log: G_vessel -> g_vessel` and `exp: g_vessel -> G_vessel`
 *   2. Exact Lie bracket `[X, Y]` on all three semidirect/central extensions:
 *        - Heisenberg gauge cocycle: [dAlpha, log lambda] = (10 / ln 10) c0
 *        - SO(2) log-Fourier cavity rotation by dilations
 *        - Affine pitch scaling action on pitchMean/slope/bow/ending
 *   3. 3rd-order Baker-Campbell-Hausdorff formula `bch(X, Y)`
 *   4. Pointwise-invertible smooth curves `VesselFlowOp(tau)` on tau in [0, 1]
 *   5. Blind raw-waveform tangent flow extractor `extractVesselFlow(samples, sr)`
 *
 * Zero external dependencies. Zero recorded audio. Zero neural weights.
 */

import { CAVITY_OMEGA0, SR } from "./algebra.mjs";
import { invertWaveformToOperators, resampleTo48k } from "./inverse.mjs";
import { N_CAVITY_MODES, VesselOp, auditVesselPrivacy } from "./vessel.mjs";

export const VESSEL_FLOW_SCHEMA = "genesis.vessel_flow.v1";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const freezeArr = (a) => Object.freeze(Array.from(a, Number));

const PITCH_TANGENT_KEYS = [
  "uPitchMean",
  "uSlope",
  "uBow",
  "uEnding",
];
const PITCH_GROUP_KEYS = [
  "pitchMeanSt",
  "slopeSt",
  "bowSt",
  "endingSt",
];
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
const ADDITIVE_GROUP_KEYS = [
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

const FORBIDDEN_FLOW_KEYS = new Set([
  "env129",
  "timbre129",
  "targets",
  "samples",
  "pcm",
  "wav",
  "frames",
  "laws",
]);

// psi(phi) = (exp(i*phi) - 1) / (i*phi)
function psiComplex(phi) {
  if (Math.abs(phi) < 1e-5) {
    const p2 = phi * phi;
    const p3 = p2 * phi;
    return [1.0 - p2 / 6.0, 0.5 * phi - p3 / 24.0];
  }
  return [Math.sin(phi) / phi, (1.0 - Math.cos(phi)) / phi];
}

// psi^{-1}(phi) = (i*phi) / (exp(i*phi) - 1)
function psiInvComplex(phi) {
  if (Math.abs(phi) < 1e-5) {
    const p2 = phi * phi;
    const p4 = p2 * p2;
    return [1.0 - p2 / 12.0 - p4 / 720.0, -0.5 * phi];
  }
  const half = 0.5 * phi;
  const k = half / Math.sin(half);
  return [k * Math.cos(half), -k * Math.sin(half)];
}

// phi_exp(u) = (exp(u) - 1) / u
function phiRealExp(u) {
  if (Math.abs(u) < 1e-5) {
    const u2 = u * u;
    const u3 = u2 * u;
    return 1.0 + 0.5 * u + u2 / 6.0 + u3 / 24.0;
  }
  return Math.expm1(u) / u;
}

// phi_log(u) = u / (exp(u) - 1)
function phiRealLog(u) {
  if (Math.abs(u) < 1e-5) {
    const u2 = u * u;
    const u4 = u2 * u2;
    return 1.0 - 0.5 * u + u2 / 12.0 - u4 / 720.0;
  }
  return u / Math.expm1(u);
}

/**
 * 31-DOF element of the Lie algebra g_vessel = T_e(G_vessel).
 */
export class VesselTangent {
  constructor({
    uLambda = 0.0,
    uAlpha = 0.0,
    uC0 = 0.0,
    uCavityCos = [0.0, 0.0, 0.0, 0.0],
    uCavitySin = [0.0, 0.0, 0.0, 0.0],
    uSigma = [0.0, 0.0, 0.0, 0.0, 0.0],
    uDepth = 0.0,
    uPitchRange = 0.0,
    uPitchMean = 0.0,
    uSlope = 0.0,
    uBow = 0.0,
    uEnding = 0.0,
    uLevelShift = 0.0,
    uEndingFeather = 0.0,
    uLogSpeed = 0.0,
    uVowelTilt = 0.0,
    uPauseScale = 0.0,
    uFinalLengthening = 0.0,
    uCoarticulation = 0.0,
    uReleaseGain = 0.0,
    uEndingBreath = 0.0,
    name = "tangent",
  } = {}) {
    this.uLambda = Number(uLambda);
    this.uAlpha = Number(uAlpha);
    this.uC0 = Number(uC0);
    this.uCavityCos = freezeArr(uCavityCos.length === N_CAVITY_MODES ? uCavityCos : [0, 0, 0, 0]);
    this.uCavitySin = freezeArr(uCavitySin.length === N_CAVITY_MODES ? uCavitySin : [0, 0, 0, 0]);
    this.uSigma = freezeArr(uSigma.length === 5 ? uSigma : [0, 0, 0, 0, 0]);
    this.uDepth = Number(uDepth);
    this.uPitchRange = Number(uPitchRange);
    this.uPitchMean = Number(uPitchMean);
    this.uSlope = Number(uSlope);
    this.uBow = Number(uBow);
    this.uEnding = Number(uEnding);
    this.uLevelShift = Number(uLevelShift);
    this.uEndingFeather = Number(uEndingFeather);
    this.uLogSpeed = Number(uLogSpeed);
    this.uVowelTilt = Number(uVowelTilt);
    this.uPauseScale = Number(uPauseScale);
    this.uFinalLengthening = Number(uFinalLengthening);
    this.uCoarticulation = Number(uCoarticulation);
    this.uReleaseGain = Number(uReleaseGain);
    this.uEndingBreath = Number(uEndingBreath);
    this.name = String(name);
    Object.freeze(this);
  }

  static zero() {
    return ZERO_TANGENT;
  }

  /**
   * Exact closed-form logarithm `log: G_vessel -> g_vessel`.
   */
  static log(vessel) {
    const v = vessel instanceof VesselOp ? vessel : VesselOp.fromJSON(vessel);
    const uLambda = Math.log(v.lambda);
    const uAlpha = v.dAlpha;
    const uC0 = v.c0 - 5.0 * v.dAlpha * Math.log10(v.lambda);

    const uCavityCos = new Array(N_CAVITY_MODES);
    const uCavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const m = idx + 1;
      const phi = m * CAVITY_OMEGA0 * uLambda;
      const [pr, pi] = psiInvComplex(phi);
      const vc = v.cavityCos[idx];
      const vs = v.cavitySin[idx];
      uCavityCos[idx] = vc * pr - vs * pi;
      uCavitySin[idx] = vc * pi + vs * pr;
    }

    const uSigma = v.sigmaScale.map((s) => Math.log(Math.max(1e-12, s)));
    const uDepth = Math.log(Math.max(1e-12, v.depthScale));
    const uPitchRange = Math.log(Math.max(1e-12, v.pitchRangeScale));
    const kLog = phiRealLog(uPitchRange);

    const props = {
      uLambda,
      uAlpha,
      uC0,
      uCavityCos,
      uCavitySin,
      uSigma,
      uDepth,
      uPitchRange,
      name: `log(${v.name})`,
    };
    for (let i = 0; i < PITCH_TANGENT_KEYS.length; i++) {
      props[PITCH_TANGENT_KEYS[i]] = kLog * v[PITCH_GROUP_KEYS[i]];
    }
    for (let i = 0; i < ADDITIVE_TANGENT_KEYS.length; i++) {
      props[ADDITIVE_TANGENT_KEYS[i]] = v[ADDITIVE_GROUP_KEYS[i]];
    }
    return new VesselTangent(props);
  }

  /**
   * Exact closed-form exponential `exp: g_vessel -> G_vessel`.
   */
  exp(name = null) {
    const rawLam = Math.exp(this.uLambda);
    const safeULam =
      rawLam >= 0.351 && rawLam <= 2.849
        ? this.uLambda
        : clamp(this.uLambda, -1.04, 1.04);
    const lambda = Math.exp(safeULam);
    const dAlpha = this.uAlpha;
    const c0 = this.uC0 + (5.0 / Math.LN10) * this.uAlpha * safeULam;

    const cavityCos = new Array(N_CAVITY_MODES);
    const cavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const m = idx + 1;
      const phi = m * CAVITY_OMEGA0 * safeULam;
      const [pr, pi] = psiComplex(phi);
      const uc = this.uCavityCos[idx];
      const us = this.uCavitySin[idx];
      cavityCos[idx] = uc * pr - us * pi;
      cavitySin[idx] = uc * pi + us * pr;
    }

    const sigmaScale = this.uSigma.map((s) => Math.exp(clamp(s, -6.0, 6.0)));
    const depthScale = Math.exp(clamp(this.uDepth, -4.0, 4.0));
    const uKap = clamp(this.uPitchRange, -4.0, 4.0);
    const pitchRangeScale = Math.exp(uKap);
    const kExp = phiRealExp(uKap);

    const props = {
      lambda,
      dAlpha,
      c0,
      cavityCos,
      cavitySin,
      sigmaScale,
      depthScale,
      pitchRangeScale,
      name: name ?? `exp(${this.name})`,
    };
    for (let i = 0; i < PITCH_GROUP_KEYS.length; i++) {
      props[PITCH_GROUP_KEYS[i]] = kExp * this[PITCH_TANGENT_KEYS[i]];
    }
    for (let i = 0; i < ADDITIVE_GROUP_KEYS.length; i++) {
      props[ADDITIVE_GROUP_KEYS[i]] = this[ADDITIVE_TANGENT_KEYS[i]];
    }
    return new VesselOp(props);
  }

  add(other) {
    const props = {
      uLambda: this.uLambda + other.uLambda,
      uAlpha: this.uAlpha + other.uAlpha,
      uC0: this.uC0 + other.uC0,
      uCavityCos: this.uCavityCos.map((v, i) => v + other.uCavityCos[i]),
      uCavitySin: this.uCavitySin.map((v, i) => v + other.uCavitySin[i]),
      uSigma: this.uSigma.map((v, i) => v + other.uSigma[i]),
      uDepth: this.uDepth + other.uDepth,
      uPitchRange: this.uPitchRange + other.uPitchRange,
      name: `${this.name}+${other.name}`,
    };
    for (const k of PITCH_TANGENT_KEYS) props[k] = this[k] + other[k];
    for (const k of ADDITIVE_TANGENT_KEYS) props[k] = this[k] + other[k];
    return new VesselTangent(props);
  }

  sub(other) {
    return this.add(other.scale(-1.0));
  }

  scale(c) {
    const k = Number(c);
    const props = {
      uLambda: k * this.uLambda,
      uAlpha: k * this.uAlpha,
      uC0: k * this.uC0,
      uCavityCos: this.uCavityCos.map((v) => k * v),
      uCavitySin: this.uCavitySin.map((v) => k * v),
      uSigma: this.uSigma.map((v) => k * v),
      uDepth: k * this.uDepth,
      uPitchRange: k * this.uPitchRange,
      name: `${k.toFixed(2)}*${this.name}`,
    };
    for (const key of PITCH_TANGENT_KEYS) props[key] = k * this[key];
    for (const key of ADDITIVE_TANGENT_KEYS) props[key] = k * this[key];
    return new VesselTangent(props);
  }

  norm() {
    let s =
      this.uLambda * this.uLambda +
      this.uAlpha * this.uAlpha +
      this.uC0 * this.uC0 +
      this.uDepth * this.uDepth +
      this.uPitchRange * this.uPitchRange;
    for (let i = 0; i < N_CAVITY_MODES; i++) {
      s += this.uCavityCos[i] * this.uCavityCos[i] + this.uCavitySin[i] * this.uCavitySin[i];
    }
    for (let i = 0; i < 5; i++) s += this.uSigma[i] * this.uSigma[i];
    for (const k of PITCH_TANGENT_KEYS) s += this[k] * this[k];
    for (const k of ADDITIVE_TANGENT_KEYS) s += this[k] * this[k];
    return Math.sqrt(s);
  }

  /**
   * Exact Lie bracket `[X, Y]` on g_vessel.
   *
   * Matches the group multiplication convention `this.then(right)`:
   *   exp(t X) ▷ exp(t Y) ▷ exp(-t X) ▷ exp(-t Y) = exp(t^2 [X, Y] + O(t^3)).
   */
  static bracket(X, Y) {
    const uC0 = (10.0 / Math.LN10) * (X.uAlpha * Y.uLambda - Y.uAlpha * X.uLambda);
    const uCavityCos = new Array(N_CAVITY_MODES);
    const uCavitySin = new Array(N_CAVITY_MODES);
    for (let idx = 0; idx < N_CAVITY_MODES; idx++) {
      const omegaM = (idx + 1) * CAVITY_OMEGA0;
      uCavityCos[idx] = -omegaM * (Y.uLambda * X.uCavitySin[idx] - X.uLambda * Y.uCavitySin[idx]);
      uCavitySin[idx] = omegaM * (Y.uLambda * X.uCavityCos[idx] - X.uLambda * Y.uCavityCos[idx]);
    }
    const props = {
      uC0,
      uCavityCos,
      uCavitySin,
      name: `[${X.name},${Y.name}]`,
    };
    for (const k of PITCH_TANGENT_KEYS) {
      props[k] = Y.uPitchRange * X[k] - X.uPitchRange * Y[k];
    }
    return new VesselTangent(props);
  }

  /**
   * 3rd-order Baker-Campbell-Hausdorff approximation:
   *   log(exp(X) ▷ exp(Y)) = X + Y + 1/2 [X, Y] + 1/12 ([X, [X, Y]] + [Y, [Y, X]]) + O(4).
   */
  static bch(X, Y) {
    const xy = VesselTangent.bracket(X, Y);
    const xxy = VesselTangent.bracket(X, xy);
    const yyx = VesselTangent.bracket(Y, xy.scale(-1.0));
    return X.add(Y).add(xy.scale(0.5)).add(xxy.add(yyx).scale(1.0 / 12.0));
  }

  toJSON() {
    const r = (v, d = 5) => {
      const x = Number(v.toFixed(d));
      return Object.is(x, -0) ? 0 : x;
    };
    const out = {};
    if (Math.abs(this.uLambda) > 1e-8) out.uLambda = r(this.uLambda);
    if (Math.abs(this.uAlpha) > 1e-8) out.uAlpha = r(this.uAlpha);
    if (Math.abs(this.uC0) > 1e-8) out.uC0 = r(this.uC0);
    if (this.uCavityCos.some((v) => Math.abs(v) > 1e-8)) out.uCavityCos = this.uCavityCos.map((v) => r(v, 4));
    if (this.uCavitySin.some((v) => Math.abs(v) > 1e-8)) out.uCavitySin = this.uCavitySin.map((v) => r(v, 4));
    if (this.uSigma.some((v) => Math.abs(v) > 1e-8)) out.uSigma = this.uSigma.map((v) => r(v, 4));
    if (Math.abs(this.uDepth) > 1e-8) out.uDepth = r(this.uDepth, 4);
    if (Math.abs(this.uPitchRange) > 1e-8) out.uPitchRange = r(this.uPitchRange);
    for (const k of PITCH_TANGENT_KEYS) {
      if (Math.abs(this[k]) > 1e-8) out[k] = r(this[k], 4);
    }
    for (const k of ADDITIVE_TANGENT_KEYS) {
      if (Math.abs(this[k]) > 1e-8) out[k] = r(this[k], 4);
    }
    return out;
  }

  static fromJSON(doc, name = "tangent") {
    if (!doc || typeof doc !== "object") return ZERO_TANGENT;
    return new VesselTangent({ ...doc, name });
  }
}

const ZERO_TANGENT = new VesselTangent({ name: "0" });

const FLOW_ENVELOPES = Object.freeze({
  const: () => 1.0,
  ramp: (tau) => clamp(tau, 0.0, 1.0),
  arch: (tau) => Math.sin(Math.PI * clamp(tau, 0.0, 1.0)),
  attack: (tau) => {
    const t = clamp(tau, 0.0, 1.0);
    return Math.exp(-5.0 * t);
  },
  tail: (tau) => {
    const t = clamp(tau, 0.0, 1.0);
    return t <= 0.6 ? 0.0 : ((t - 0.6) / 0.4) ** 2;
  },
  swell: (tau) => {
    const t = clamp(tau, 0.0, 1.0);
    return 0.5 - 0.5 * Math.cos(Math.PI * t);
  },
  vibrato: (tau, cycles = 4.0) => {
    const t = clamp(tau, 0.0, 1.0);
    return Math.sin(2.0 * Math.PI * cycles * t) * Math.sin(Math.PI * t);
  },
});

export function evalFlowEnvelope(name, tau, cycles = 4.0) {
  const fn = FLOW_ENVELOPES[name];
  if (!fn) throw new Error(`Unknown flow envelope "${name}"`);
  return fn(tau, cycles);
}

/**
 * Audit a serialized `genesis.vessel_flow.v1` JSON document.
 */
export function auditVesselFlowPrivacy(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, modeCount: 0, byteLength: 0, errors: ["Flow must be a JSON object"] };
  }
  if (doc.schema !== VESSEL_FLOW_SCHEMA) {
    errors.push(`Expected schema "${VESSEL_FLOW_SCHEMA}", got "${doc.schema}"`);
  }
  if (doc.base) {
    const baseAudit = auditVesselPrivacy(doc.base);
    if (!baseAudit.ok) {
      for (const e of baseAudit.errors) errors.push(`base: ${e}`);
    }
  }
  if (!Array.isArray(doc.modes)) {
    errors.push("Flow modes must be an array");
  } else if (doc.modes.length > 4) {
    errors.push(`Flow exceeds mode cap (${doc.modes.length} > 4)`);
  } else {
    for (let i = 0; i < doc.modes.length; i++) {
      const m = doc.modes[i];
      if (!m || !Object.hasOwn(FLOW_ENVELOPES, m.envelope)) {
        errors.push(`modes[${i}]: unknown envelope "${m?.envelope}"`);
      }
      if (!Number.isFinite(Number(m?.weight ?? 1))) {
        errors.push(`modes[${i}]: non-finite weight`);
      }
    }
  }

  function walk(node, path) {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) errors.push(`Non-finite number at ${path}`);
      return;
    }
    if (Array.isArray(node)) {
      if (node.length > 8) errors.push(`Array at ${path} exceeds cap (${node.length} > 8)`);
      for (let i = 0; i < node.length; i++) walk(node[i], `${path}[${i}]`);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_FLOW_KEYS.has(k.toLowerCase())) {
          errors.push(`Forbidden key "${k}" at ${path || "root"}`);
        }
        walk(v, path ? `${path}.${k}` : k);
      }
    }
  }
  walk(doc, "");

  const serialized = JSON.stringify(doc);
  const byteLength =
    typeof Buffer !== "undefined"
      ? Buffer.byteLength(serialized, "utf8")
      : new TextEncoder().encode(serialized).length;
  if (byteLength > 4096) {
    errors.push(`Serialized flow exceeds cap (${byteLength} B > 4096 B)`);
  }

  return {
    ok: errors.length === 0,
    modeCount: Array.isArray(doc.modes) ? doc.modes.length : 0,
    byteLength,
    errors,
  };
}

/**
 * Smooth, pointwise-invertible curve `tau in [0, 1] -> VesselOp` generated in g_vessel.
 */
export class VesselFlowOp {
  constructor({
    base = VesselOp.neutral(),
    modes = [],
    name = "neutral_flow",
    description = "",
    _evalAt = null,
  } = {}) {
    this.base = base instanceof VesselOp ? base : VesselOp.fromJSON(base);
    this.modes = Object.freeze(
      modes.map((m, idx) =>
        Object.freeze({
          envelope: String(m.envelope || "arch"),
          weight: Number(m.weight ?? 1.0),
          cycles: Number(m.cycles ?? 4.0),
          tangent: m.tangent instanceof VesselTangent ? m.tangent : VesselTangent.fromJSON(m.tangent, `m${idx}`),
        }),
      ),
    );
    this.name = String(name);
    this.description = String(description);
    this._evalAt = _evalAt;
    Object.freeze(this);
  }

  /**
   * Evaluate the instantaneous `VesselOp` at normalized phrase coordinate `tau in [0, 1]`.
   */
  at(tau) {
    const t = clamp(Number(tau), 0.0, 1.0);
    if (this._evalAt) return this._evalAt(t);
    if (this.modes.length === 0) return this.base;
    let xi = ZERO_TANGENT;
    for (const m of this.modes) {
      const w = m.weight * evalFlowEnvelope(m.envelope, t, m.cycles);
      if (Math.abs(w) > 1e-12) xi = xi.add(m.tangent.scale(w));
    }
    return this.base.then(xi.exp(`${this.name}@${t.toFixed(2)}`));
  }

  /**
   * Exact pointwise group composition: `(f.then(g)).at(tau) === f.at(tau).then(g.at(tau))`.
   */
  then(other) {
    const self = this;
    return new VesselFlowOp({
      base: self.base.then(other.base),
      modes: [],
      name: `${self.name} ▷ ${other.name}`,
      description: `Composed flow (${self.name} then ${other.name})`,
      _evalAt: (tau) => self.at(tau).then(other.at(tau)),
    });
  }

  /**
   * Exact pointwise inverse: `f.then(f.inverse()).at(tau) === VesselOp.neutral()`.
   */
  inverse() {
    const self = this;
    return new VesselFlowOp({
      base: self.base.inverse(),
      modes: [],
      name: `(${self.name})⁻¹`,
      description: `Inverse of ${self.name}`,
      _evalAt: (tau) => self.at(tau).inverse(),
    });
  }

  /**
   * Linear tangent scaling of all modes around identity.
   */
  scale(k) {
    const kk = Number(k);
    if (!this._evalAt) {
      return new VesselFlowOp({
        base: this.base.scale(kk),
        modes: this.modes.map((m) => ({ ...m, weight: m.weight * kk })),
        name: `${this.name}^${kk.toFixed(2)}`,
        description: this.description,
      });
    }
    const self = this;
    return new VesselFlowOp({
      base: self.base.scale(kk),
      modes: [],
      name: `${self.name}^${kk.toFixed(2)}`,
      _evalAt: (tau) => VesselTangent.log(self.at(tau)).scale(kk).exp(),
    });
  }

  toJSON() {
    const r = (v, d = 5) => Number(Number(v).toFixed(d));
    return {
      schema: VESSEL_FLOW_SCHEMA,
      name: this.name,
      description: this.description,
      base: this.base.toJSON(),
      modes: this.modes.map((m) => {
        const entry = {
          envelope: m.envelope,
          weight: r(m.weight, 4),
          tangent: m.tangent.toJSON(),
        };
        if (m.envelope === "vibrato") entry.cycles = r(m.cycles, 3);
        return entry;
      }),
    };
  }

  static fromJSON(doc) {
    const audit = auditVesselFlowPrivacy(doc);
    if (!audit.ok) {
      throw new Error(`VesselFlow privacy audit failed: ${audit.errors.join("; ")}`);
    }
    return new VesselFlowOp({
      base: doc.base ? VesselOp.fromJSON(doc.base) : VesselOp.neutral(),
      modes: doc.modes,
      name: doc.name ?? "custom_flow",
      description: doc.description ?? "",
    });
  }

  static neutral() {
    return BUILT_IN_FLOWS.neutral;
  }
}

export const BUILT_IN_FLOWS = Object.freeze({
  neutral: new VesselFlowOp({
    name: "neutral",
    description: "Identity stationary flow (zero tangent perturbation)",
    modes: [],
  }),
  whisper_attack: new VesselFlowOp({
    name: "whisper_attack",
    description: "Silky breathy onset condensing smoothly into clear voicing",
    modes: [
      {
        envelope: "attack",
        weight: 1.0,
        tangent: new VesselTangent({
          uSigma: [0.35, 0.42, 0.55, 0.48, 0.35],
          uAlpha: 0.14,
          uLevelShift: -1.8,
          uPitchMean: -0.6,
          uEndingBreath: 0.15,
          name: "breath_onset",
        }),
      },
      {
        envelope: "tail",
        weight: 0.5,
        tangent: new VesselTangent({
          uEndingFeather: -1.6,
          uSigma: [0.1, 0.15, 0.25, 0.25, 0.2],
          name: "soft_tail",
        }),
      },
    ],
  }),
  warm_sigh: new VesselFlowOp({
    name: "warm_sigh",
    description: "Gentle warm arch lifting pitch mid-phrase and exhaling into a soft sigh",
    modes: [
      {
        envelope: "arch",
        weight: 1.0,
        tangent: new VesselTangent({
          uPitchMean: 1.1,
          uAlpha: 0.08,
          uDepth: -0.1,
          name: "warm_arch",
        }),
      },
      {
        envelope: "tail",
        weight: 1.0,
        tangent: new VesselTangent({
          uAlpha: 0.22,
          uSigma: [0.25, 0.3, 0.42, 0.4, 0.32],
          uEndingSt: -1.4,
          uEndingFeather: -2.4,
          uFinalLengthening: 0.12,
          name: "sigh_release",
        }),
      },
    ],
  }),
  excited_swell: new VesselFlowOp({
    name: "excited_swell",
    description: "Bright rising energy swell across the phrase with subtle upper vibrato",
    modes: [
      {
        envelope: "swell",
        weight: 1.0,
        tangent: new VesselTangent({
          uAlpha: -0.16,
          uPitchMean: 1.6,
          uPitchRange: 0.16,
          uLevelShift: 1.2,
          uLogSpeed: 0.08,
          name: "bright_swell",
        }),
      },
      {
        envelope: "vibrato",
        weight: 0.45,
        cycles: 4.5,
        tangent: new VesselTangent({
          uPitchMean: 0.35,
          name: "lively_vib",
        }),
      },
    ],
  }),
  calm_settle: new VesselFlowOp({
    name: "calm_settle",
    description: "Relaxed studio descent softening breathiness and energy smoothly toward cadence",
    modes: [
      {
        envelope: "ramp",
        weight: 1.0,
        tangent: new VesselTangent({
          uPitchMean: -1.0,
          uAlpha: 0.1,
          uLogSpeed: -0.06,
          uLevelShift: -1.0,
          uSigma: [-0.08, -0.05, 0.05, 0.1, 0.12],
          name: "calm_descent",
        }),
      },
    ],
  }),
});

export function resolveVesselFlow(spec = "neutral") {
  if (spec instanceof VesselFlowOp) return spec;
  if (spec && typeof spec === "object") return VesselFlowOp.fromJSON(spec);
  const s = String(spec ?? "neutral").trim();
  if (!s || s === "neutral" || s === "none") return BUILT_IN_FLOWS.neutral;
  if (Object.hasOwn(BUILT_IN_FLOWS, s)) return BUILT_IN_FLOWS[s];
  if (s.includes("+") || s.includes(":")) {
    const terms = s
      .split("+")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((part) => {
        const [rawId, rawW] = part.split(":").map((x) => x.trim());
        const flow = BUILT_IN_FLOWS[rawId];
        if (!flow) throw new Error(`Unknown flow preset "${rawId}" in "${s}"`);
        const w = rawW === undefined ? 1.0 : Number(rawW);
        if (!Number.isFinite(w)) throw new RangeError(`Invalid flow weight "${rawW}"`);
        return { flow, w };
      });
    const combinedModes = [];
    for (const { flow, w } of terms) {
      for (const m of flow.modes) {
        if (combinedModes.length < 4) {
          combinedModes.push({ ...m, weight: m.weight * w });
        }
      }
    }
    return new VesselFlowOp({
      base: VesselOp.neutral(),
      modes: combinedModes,
      name: s,
      description: `Blended tangent flow (${s})`,
    });
  }
  throw new Error(`Unknown vessel flow "${s}". Available: ${Object.keys(BUILT_IN_FLOWS).join(", ")}`);
}

// 4x4 ridge-regularized least squares solver for blind tangent mode regression
function solve4x4(A, b) {
  const n = 4;
  const M = A.map((row, i) => row.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    }
    if (piv !== c) {
      const tmp = M[c];
      M[c] = M[piv];
      M[piv] = tmp;
    }
    const d = M[c][c];
    if (Math.abs(d) < 1e-12) continue;
    for (let j = c; j <= n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row) => row[n]);
}

function fitBasis3(taus, ys, ridge = 0.08) {
  // Basis: [1, attack(tau), arch(tau), tail(tau)]
  const A = [
    [ridge, 0, 0, 0],
    [0, ridge, 0, 0],
    [0, 0, ridge, 0],
    [0, 0, 0, ridge],
  ];
  const b = [0, 0, 0, 0];
  for (let i = 0; i < taus.length; i++) {
    const t = taus[i];
    const y = ys[i];
    const phi = [1.0, FLOW_ENVELOPES.attack(t), FLOW_ENVELOPES.arch(t), FLOW_ENVELOPES.tail(t)];
    for (let r = 0; r < 4; r++) {
      b[r] += phi[r] * y;
      for (let c = 0; c < 4; c++) A[r][c] += phi[r] * phi[c];
    }
  }
  return solve4x4(A, b);
}

/**
 * Blindly extract a compact `VesselFlowOp` (`genesis.vessel_flow.v1`) directly
 * from a raw 1D PCM waveform (zero metadata, zero neural weights).
 */
export function extractVesselFlow(samples, sr = SR, { name = "extracted_flow" } = {}) {
  const pcm48 = resampleTo48k(samples, sr);
  const inv = invertWaveformToOperators(pcm48, { sr: SR });
  const hops = inv.hops || [];
  const active = [];
  for (let i = 0; i < hops.length; i++) {
    const h = hops[i];
    if (h && !h.isRest && h.metrics?.voiced && h.metrics.condensationS > 0.25 && Number.isFinite(h.state?.st)) {
      active.push(h);
    }
  }
  if (active.length < 6) {
    return new VesselFlowOp({
      base: VesselOp.neutral(),
      modes: [],
      name,
      description: "Insufficient voiced frames; returned neutral flow",
    });
  }

  const taus = [];
  const sts = [];
  const dbs = [];
  const alphas = [];
  const sigLogHi = [];
  for (let i = 0; i < active.length; i++) {
    const tau = (i + 0.5) / active.length;
    const h = active[i];
    taus.push(tau);
    sts.push(h.state.st);
    dbs.push(h.state.levelDb);
    alphas.push(h.metrics.alpha);
    const sHi = clamp(0.5 * ((h.metrics.sigma?.[2] ?? 0.06) + (h.metrics.sigma?.[3] ?? 0.18)), 1e-3, 1.0);
    sigLogHi.push(Math.log(sHi));
  }

  const stW = fitBasis3(taus, sts, 0.15);
  const dbW = fitBasis3(taus, dbs, 0.15);
  const alW = fitBasis3(taus, alphas, 0.25);
  const sgW = fitBasis3(taus, sigLogHi, 0.25);

  const modes = [
    {
      envelope: "attack",
      weight: 1.0,
      tangent: new VesselTangent({
        uPitchMean: clamp(stW[1], -8, 8),
        uLevelShift: clamp(dbW[1], -12, 12),
        uAlpha: clamp(alW[1], -1.2, 1.2),
        uSigma: [clamp(sgW[1] * 0.5, -2, 2), clamp(sgW[1] * 0.7, -2, 2), clamp(sgW[1], -2, 2), clamp(sgW[1], -2, 2), clamp(sgW[1] * 0.8, -2, 2)],
        name: "fit_attack",
      }),
    },
    {
      envelope: "arch",
      weight: 1.0,
      tangent: new VesselTangent({
        uPitchMean: clamp(stW[2], -8, 8),
        uLevelShift: clamp(dbW[2], -12, 12),
        uAlpha: clamp(alW[2], -1.2, 1.2),
        name: "fit_arch",
      }),
    },
    {
      envelope: "tail",
      weight: 1.0,
      tangent: new VesselTangent({
        uPitchMean: clamp(stW[3], -8, 8),
        uLevelShift: clamp(dbW[3], -12, 12),
        uAlpha: clamp(alW[3], -1.2, 1.2),
        uSigma: [clamp(sgW[3] * 0.5, -2, 2), clamp(sgW[3] * 0.7, -2, 2), clamp(sgW[3], -2, 2), clamp(sgW[3], -2, 2), clamp(sgW[3] * 0.8, -2, 2)],
        name: "fit_tail",
      }),
    },
  ];

  return new VesselFlowOp({
    base: VesselOp.neutral(),
    modes,
    name,
    description: `Blindly extracted Lie flow from ${active.length} voiced hops (0 B audio stored)`,
  });
}

// Attach Lie logarithm convenience method directly to VesselOp without circular init.
VesselOp.prototype.log = function () {
  return VesselTangent.log(this);
};
