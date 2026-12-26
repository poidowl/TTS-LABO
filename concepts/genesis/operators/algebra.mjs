/**
 * Core Frame Operator Semidirect Algebra for Vocalization.
 *
 * Transformations (`FrameOp`), not static waveforms, are the primary objects.
 * White (alpha=0), Pink (alpha=1, -3.01 dB/oct), and Brown (alpha=2, -6.02 dB/oct)
 * noise are the orbit of a single Vacuum State (`VACUUM`) under the spectral tilt
 * group `FrameOp.tilt(alpha)`. Vocal-tract resonance, scale dilation, voicing
 * condensation, whispering/devoicing, and prosody all compose inside the same
 * associative semidirect algebra.
 *
 * Zero external dependencies. Zero recorded audio. Zero neural weights.
 */

export const SR = 48000;
export const HOP = 480; // 10 ms @ 48 kHz
export const N_ENV = 129;
export const BIN_HZ = 93.75; // 12000 / 128 Hz
export const DC_CORNER_HZ = 46.875; // half-bin positive floor for DC sampling
export const TILT_REF_HZ = 1000.0;
export const CAVITY_REF_HZ = 1000.0;
export const CAVITY_LOG_PERIOD = Math.log(100.0); // 2 decades (e.g. 120..12000 Hz)
export const CAVITY_OMEGA0 = (2.0 * Math.PI) / CAVITY_LOG_PERIOD;
export const AP_HZ = Object.freeze([0, 3000, 6000, 9000, 12000]);
export const REF_F0_HZ = 220.0;
export const DEFAULT_VOICED_SIGMA = Object.freeze([0.005, 0.015, 0.06, 0.18, 0.35]);
export const DEFAULT_VOCAL_LEVEL_DB = -28.0;

export const ENV_HZ = Object.freeze(
  Array.from({ length: N_ENV }, (_, k) => k * BIN_HZ),
);

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const freezeArr = (a) => Object.freeze(Array.from(a, Number));

/**
 * Unclamped positive-frequency tilt basis (dB):
 *   tau(f) = -10 * log10(f / 1000)   for f > 0.
 *
 * Satisfies the exact scaling identity for ALL f > 0 and ALL lambda > 0:
 *   tau(f / lambda) === tau(f) + 10 * log10(lambda)
 *
 * When evaluating bin k = 0 (DC), `evaluateEnv129` passes `DC_CORNER_HZ` so
 * composition agrees to machine epsilon at every bin k = 0..128 including DC.
 */
export function tiltBasisPos(fHz) {
  return -10.0 * Math.log10(fHz / TILT_REF_HZ);
}

/**
 * Canonical frequency sampled for envelope bin `k` in `0..128`.
 */
export function sampleBinHz(k) {
  return k === 0 ? DC_CORNER_HZ : k * BIN_HZ;
}

/**
 * Second-order digital resonator (or anti-resonator) magnitude response in dB.
 * Peak-referenced so a pole lifts gain positively near `fc` and rolls off outside,
 * while a zero (`sign = -1`) carves an anti-resonance notch near `fc`.
 */
function evalResonatorSpec(spec, fRaw) {
  const f = clamp(fRaw, 0.0, SR * 0.5);
  const fc = clamp(spec.fc, 20.0, SR * 0.48);
  const bw = Math.max(10.0, spec.bw);
  const r = Math.exp((-Math.PI * bw) / SR);
  const theta0 = (2.0 * Math.PI * fc) / SR;
  const omega = (2.0 * Math.PI * f) / SR;
  const a1 = -2.0 * r * Math.cos(theta0);
  const a2 = r * r;
  // Denominator |1 + a1 e^-iw + a2 e^-2iw|
  const re = 1.0 + a1 * Math.cos(omega) + a2 * Math.cos(2.0 * omega);
  const im = -a1 * Math.sin(omega) - a2 * Math.sin(2.0 * omega);
  const denom = Math.hypot(re, im);
  // DC-normalized numerator (1 + a1 + a2), matching standard cascade resonator
  const numer = 1.0 + a1 + a2;
  const mag = Math.max(1e-6, numer / Math.max(1e-9, denom));
  return spec.sign * 20.0 * Math.log10(mag);
}

function evalHighShelfSpec(spec, fRaw) {
  const x = clamp((fRaw - spec.cornerHz) / Math.max(1.0, spec.widthHz), -40.0, 40.0);
  return spec.gainDb / (1.0 + Math.exp(-x));
}

function evalKnots129Spec(spec, fRaw) {
  const vals = spec.values;
  if (fRaw <= DC_CORNER_HZ) return vals[0];
  const pos = clamp(fRaw / BIN_HZ, 0.0, N_ENV - 1);
  const i = Math.min(N_ENV - 2, Math.floor(pos));
  const u = pos - i;
  return vals[i] + u * (vals[i + 1] - vals[i]);
}

function evalLogFourierSpec(spec, fRaw) {
  const f = Math.max(1e-9, fRaw);
  const phase = spec.order * CAVITY_OMEGA0 * Math.log(f / CAVITY_REF_HZ);
  return spec.trig === "sin" ? Math.sin(phase) : Math.cos(phase);
}

function evalSpec(spec, fRaw) {
  if (spec.kind === "resonator") return evalResonatorSpec(spec, fRaw);
  if (spec.kind === "highshelf") return evalHighShelfSpec(spec, fRaw);
  if (spec.kind === "knots129") return evalKnots129Spec(spec, fRaw);
  if (spec.kind === "logfourier") return evalLogFourierSpec(spec, fRaw);
  throw new TypeError(`Unknown spectral term kind: ${spec.kind}`);
}

function evalTerm(term, fPos) {
  return term.weight * evalSpec(term.spec, fPos / term.scale);
}

function freezeTerm(scale, weight, spec) {
  const frozenSpec =
    spec.kind === "knots129"
      ? Object.freeze({ kind: "knots129", values: freezeArr(spec.values) })
      : Object.freeze({ ...spec });
  return Object.freeze({ scale: Number(scale), weight: Number(weight), spec: frozenSpec });
}

function makeEnvProfile(alpha, c0, terms) {
  const frozenTerms = Object.freeze(terms.slice());
  return Object.freeze({
    alpha: Number(alpha),
    c0: Number(c0),
    terms: frozenTerms,
    evalPos(fPos) {
      let y = this.alpha * tiltBasisPos(fPos) + this.c0;
      for (let i = 0; i < this.terms.length; i++) y += evalTerm(this.terms[i], fPos);
      return y;
    },
  });
}

function makeVocalState({ envProfile, sigma, body, st, levelDb, depth }) {
  return Object.freeze({
    envProfile,
    sigma: freezeArr(sigma),
    body: freezeArr(body),
    st: Number(st),
    levelDb: Number(levelDb),
    depth: Number(depth),
  });
}

/**
 * Canonical Vacuum Ground State (Omega_0).
 * Flat 0 dB/oct relative spectrum, 100% stochastic innovation (sigma = 1),
 * neutral 17.5 cm uniform open tube geometry [500, 1500, 2500, 0, 0, 0.5],
 * latent 220 Hz carrier clock (st = 0, inactive while sigma = 1).
 */
export const VACUUM = makeVocalState({
  envProfile: makeEnvProfile(0.0, 0.0, []),
  sigma: [1.0, 1.0, 1.0, 1.0, 1.0],
  body: [500.0, 1500.0, 2500.0, 0.0, 0.0, 0.5],
  st: 0.0,
  levelDb: DEFAULT_VOCAL_LEVEL_DB,
  depth: 0.0,
});

/**
 * Evaluate a VocalState's continuous envelope onto the 129-point Genesis grid.
 */
export function evaluateEnv129(state) {
  const out = new Float64Array(N_ENV);
  for (let k = 0; k < N_ENV; k++) {
    out[k] = state.envProfile.evalPos(sampleBinHz(k));
  }
  return out;
}

/**
 * Convert a VocalState (or null rest) into a 141-lane Genesis/AKINA frame.
 */
export function toGenesisFrame(state) {
  if (state === null) return null;
  const env = evaluateEnv129(state);
  const row = new Array(141);
  for (let k = 0; k < N_ENV; k++) row[k] = env[k];
  for (let j = 0; j < 5; j++) row[129 + j] = Math.sqrt(clamp(state.sigma[j], 0.0, 1.0));
  for (let j = 0; j < 6; j++) row[134 + j] = state.body[j];
  row[140] = state.levelDb;
  const hz = REF_F0_HZ * Math.pow(2.0, state.st / 12.0);
  return { row, hz, depth: clamp(state.depth, 0.0, 1.0) };
}

/**
 * Return a plain JSON-serializable summary of a VocalState.
 */
export function describeState(state) {
  return {
    alpha: state.envProfile.alpha,
    c0: state.envProfile.c0,
    termCount: state.envProfile.terms.length,
    sigma: state.sigma.slice(),
    body: state.body.slice(),
    st: state.st,
    hz: REF_F0_HZ * Math.pow(2.0, state.st / 12.0),
    levelDb: state.levelDb,
    depth: state.depth,
  };
}

/**
 * First-class endomorphism acting on VocalState via an exact semidirect product.
 *
 * Spectral action on continuous positive-frequency profile E(f):
 *   (F E)(f) = kEnv * E(f / lambda) + alpha * tau(f) + c0 + sum_m term_m(f)
 *
 * Aperiodicity share affine action:
 *   sigma_j -> kSigma_j * sigma_j + dSigma_j
 *
 * Vocal-tract body coordinates affine action:
 *   body_j  -> kBody_j  * body_j  + dBody_j
 *
 * Prosody & Sparkless cycle modulation affine actions:
 *   st      -> kSt    * st      + dSt
 *   levelDb -> kLevel * levelDb + dLevel
 *   depth   -> kDepth * depth   + dDepth
 */
export class FrameOp {
  constructor({
    lambda = 1.0,
    kEnv = 1.0,
    alpha = 0.0,
    c0 = 0.0,
    terms = [],
    kSigma = [1, 1, 1, 1, 1],
    dSigma = [0, 0, 0, 0, 0],
    kBody = [1, 1, 1, 1, 1, 1],
    dBody = [0, 0, 0, 0, 0, 0],
    kSt = 1.0,
    dSt = 0.0,
    kLevel = 1.0,
    dLevel = 0.0,
    kDepth = 1.0,
    dDepth = 0.0,
    label = "",
  } = {}) {
    if (!Number.isFinite(lambda) || lambda <= 0) {
      throw new RangeError(`FrameOp lambda must be finite and > 0, got ${lambda}`);
    }
    this.lambda = Number(lambda);
    this.kEnv = Number(kEnv);
    this.alpha = Number(alpha);
    this.c0 = Number(c0);
    this.terms = Object.freeze(
      terms.map((t) => freezeTerm(t.scale, t.weight, t.spec)),
    );
    this.kSigma = freezeArr(kSigma);
    this.dSigma = freezeArr(dSigma);
    this.kBody = freezeArr(kBody);
    this.dBody = freezeArr(dBody);
    this.kSt = Number(kSt);
    this.dSt = Number(dSt);
    this.kLevel = Number(kLevel);
    this.dLevel = Number(dLevel);
    this.kDepth = Number(kDepth);
    this.dDepth = Number(dDepth);
    this.label = String(label);
    if (this.kSigma.length !== 5 || this.dSigma.length !== 5) {
      throw new RangeError("kSigma and dSigma must have length 5");
    }
    if (this.kBody.length !== 6 || this.dBody.length !== 6) {
      throw new RangeError("kBody and dBody must have length 6");
    }
    Object.freeze(this);
  }

  /**
   * Apply this operator to a VocalState.
   * For exact algebra laws, continuous coordinates are never prematurely clamped.
   */
  apply(state = VACUUM) {
    const src = state.envProfile;
    const newAlpha = this.kEnv * src.alpha + this.alpha;
    const newC0 =
      this.kEnv * src.c0 +
      this.c0 +
      10.0 * this.kEnv * src.alpha * Math.log10(this.lambda);
    const newTerms =
      this.kEnv === 0.0
        ? this.terms
        : src.terms
            .map((t) => freezeTerm(t.scale * this.lambda, t.weight * this.kEnv, t.spec))
            .concat(this.terms);

    const sigma = new Array(5);
    for (let j = 0; j < 5; j++) {
      sigma[j] = this.kSigma[j] * state.sigma[j] + this.dSigma[j];
    }
    const body = new Array(6);
    for (let j = 0; j < 6; j++) {
      body[j] = this.kBody[j] * state.body[j] + this.dBody[j];
    }
    return makeVocalState({
      envProfile: makeEnvProfile(newAlpha, newC0, newTerms),
      sigma,
      body,
      st: this.kSt * state.st + this.dSt,
      levelDb: this.kLevel * state.levelDb + this.dLevel,
      depth: this.kDepth * state.depth + this.dDepth,
    });
  }

  /**
   * Semidirect composition `this.then(right)` (apply `this`, then `right`).
   * Satisfies `(a.then(b)).apply(s) === b.apply(a.apply(s))` identically.
   */
  then(right) {
    const lambda = this.lambda * right.lambda;
    const kEnv = right.kEnv * this.kEnv;
    const alpha = right.kEnv * this.alpha + right.alpha;
    const c0 =
      right.kEnv * this.c0 +
      right.c0 +
      10.0 * right.kEnv * this.alpha * Math.log10(right.lambda);
    const terms =
      right.kEnv === 0.0
        ? right.terms
        : this.terms
            .map((t) => freezeTerm(t.scale * right.lambda, t.weight * right.kEnv, t.spec))
            .concat(right.terms);

    const kSigma = new Array(5);
    const dSigma = new Array(5);
    for (let j = 0; j < 5; j++) {
      kSigma[j] = right.kSigma[j] * this.kSigma[j];
      dSigma[j] = right.kSigma[j] * this.dSigma[j] + right.dSigma[j];
    }
    const kBody = new Array(6);
    const dBody = new Array(6);
    for (let j = 0; j < 6; j++) {
      kBody[j] = right.kBody[j] * this.kBody[j];
      dBody[j] = right.kBody[j] * this.dBody[j] + right.dBody[j];
    }
    const label =
      this.label && right.label
        ? `${this.label} ▷ ${right.label}`
        : this.label || right.label;
    return new FrameOp({
      lambda,
      kEnv,
      alpha,
      c0,
      terms,
      kSigma,
      dSigma,
      kBody,
      dBody,
      kSt: right.kSt * this.kSt,
      dSt: right.kSt * this.dSt + right.dSt,
      kLevel: right.kLevel * this.kLevel,
      dLevel: right.kLevel * this.dLevel + right.dLevel,
      kDepth: right.kDepth * this.kDepth,
      dDepth: right.kDepth * this.dDepth + right.dDepth,
      label,
    });
  }

  /**
   * Exact group inverse for invertible elements (nonzero scaling factors).
   * Supports arbitrary additive spectral terms (pole/zero/highshelf/knots129)
   * by negating & unscaling them so `op.then(op.inverse()) === identity`!
   */
  inverse() {
    if (
      this.kEnv === 0 ||
      this.kSigma.some((v) => v === 0) ||
      this.kBody.some((v) => v === 0) ||
      this.kSt === 0 ||
      this.kLevel === 0 ||
      this.kDepth === 0
    ) {
      throw new Error("Non-invertible FrameOp (contains zero contraction factor)");
    }
    const invLam = 1.0 / this.lambda;
    const invKEnv = 1.0 / this.kEnv;
    const invAlpha = -invKEnv * this.alpha;
    const invC0 = -invKEnv * (this.c0 + 10.0 * this.alpha * Math.log10(invLam));
    const invTerms = this.terms.map((t) =>
      freezeTerm(t.scale * invLam, -invKEnv * t.weight, t.spec),
    );
    const kSigma = this.kSigma.map((v) => 1.0 / v);
    const dSigma = this.dSigma.map((d, j) => -d / this.kSigma[j]);
    const kBody = this.kBody.map((v) => 1.0 / v);
    const dBody = this.dBody.map((d, j) => -d / this.kBody[j]);
    return new FrameOp({
      lambda: invLam,
      kEnv: invKEnv,
      alpha: invAlpha,
      c0: invC0,
      terms: invTerms,
      kSigma,
      dSigma,
      kBody,
      dBody,
      kSt: 1.0 / this.kSt,
      dSt: -this.dSt / this.kSt,
      kLevel: 1.0 / this.kLevel,
      dLevel: -this.dLevel / this.kLevel,
      kDepth: 1.0 / this.kDepth,
      dDepth: -this.dDepth / this.kDepth,
      label: this.label ? `(${this.label})⁻¹` : "inv",
    });
  }

  /**
   * Normal-form algebraic coordinates for inspection and UI display.
   */
  normalForm() {
    return {
      lambda: this.lambda,
      kEnv: this.kEnv,
      alpha: this.alpha,
      c0: this.c0,
      termCount: this.terms.length,
      kSigma: this.kSigma.slice(),
      dSigma: this.dSigma.slice(),
      kBody: this.kBody.slice(),
      dBody: this.dBody.slice(),
      kSt: this.kSt,
      dSt: this.dSt,
      kLevel: this.kLevel,
      dLevel: this.dLevel,
      kDepth: this.kDepth,
      dDepth: this.dDepth,
      label: this.label,
    };
  }

  // --- Elementary Generators ---

  static identity() {
    return IDENTITY_OP;
  }

  /**
   * Pure spectral gauge offset (+c dB across all frequencies).
   * Lies in the kernel of both FS01 (normalized by frame budget) and DM02.
   */
  static gauge(cDb) {
    return new FrameOp({ c0: cDb, label: `Gauge(${cDb >= 0 ? "+" : ""}${cDb}dB)` });
  }

  /**
   * Spectral tilt group T_alpha: adds alpha * tau(f) (-3.0103 * alpha dB/oct).
   *   alpha = 0 -> White noise
   *   alpha = 1 -> Pink noise (1/f, -3.01 dB/oct)
   *   alpha = 2 -> Brown noise (1/f^2, -6.02 dB/oct)
   */
  static tilt(alpha, label = null) {
    return new FrameOp({
      alpha,
      label: label ?? `Tilt(${alpha})`,
    });
  }

  static white() {
    return FrameOp.tilt(0.0, "White(α=0)");
  }

  static pink() {
    return FrameOp.tilt(1.0, "Pink(α=1)");
  }

  static brown() {
    return FrameOp.tilt(2.0, "Brown(α=2)");
  }

  /**
   * Frequency / vocal-tract length dilation D_lambda:
   *   E(f) -> E(f / lambda),  (F1, F2, F3) -> (lambda*F1, lambda*F2, lambda*F3).
   * Commutes with Tilt(alpha) modulo Gauge!
   */
  static dilate(lambda) {
    return new FrameOp({
      lambda,
      kBody: [lambda, lambda, lambda, 1.0, 1.0, 1.0],
      label: `Dilate(λ=${lambda})`,
    });
  }

  /**
   * Second-order vocal-tract resonance pole (formant) operator.
   */
  static pole(fc, bw, weight = 1.0, label = null) {
    return new FrameOp({
      terms: [{ scale: 1.0, weight, spec: { kind: "resonator", sign: 1, fc, bw } }],
      label: label ?? `Pole(${fc}Hz)`,
    });
  }

  /**
   * Second-order vocal-tract anti-resonance zero (nasal / piriform notch).
   */
  static zero(fc, bw, weight = 1.0, label = null) {
    return new FrameOp({
      terms: [{ scale: 1.0, weight, spec: { kind: "resonator", sign: -1, fc, bw } }],
      label: label ?? `Zero(${fc}Hz)`,
    });
  }

  /**
   * Smooth high-frequency turbulence shelf (fricatives / sibilants).
   */
  static turbulenceShelf(cornerHz, widthHz, gainDb) {
    return new FrameOp({
      terms: [{ scale: 1.0, weight: 1.0, spec: { kind: "highshelf", cornerHz, widthHz, gainDb } }],
      label: `TurbShelf(${cornerHz}Hz,${gainDb}dB)`,
    });
  }

  /**
   * Log-Fourier cavity harmonic mode pair (order m >= 1):
   *   cosDb * cos(m * omega0 * ln(f / 1000)) + sinDb * sin(m * omega0 * ln(f / 1000)).
   * Rotates by an exact SO(2) angle theta = m * omega0 * ln(lambda) under Dilate(lambda).
   */
  static cavityMode(order, cosDb = 0.0, sinDb = 0.0, label = null) {
    const m = Math.max(1, Math.round(order));
    const terms = [];
    if (cosDb !== 0.0) {
      terms.push({ scale: 1.0, weight: cosDb, spec: { kind: "logfourier", order: m, trig: "cos" } });
    }
    if (sinDb !== 0.0) {
      terms.push({ scale: 1.0, weight: sinDb, spec: { kind: "logfourier", order: m, trig: "sin" } });
    }
    return new FrameOp({
      terms,
      label: label ?? `CavityMode(m=${m},${cosDb.toFixed(2)},${sinDb.toFixed(2)})`,
    });
  }

  /**
   * Physical vocal-tract resonance operator built from anatomical gesture
   * coordinates `{ f1, f2, f3, nasal, constr, place }`.
   * Breaks the scale-invariance of colored noise by pinning speaker formants.
   */
  static tract(gesture, opts = {}) {
    const {
      f1 = 500,
      f2 = 1500,
      f3 = 2500,
      nasal = 0.0,
      constr = 0.0,
      place = 0.5,
    } = gesture;
    const retention = clamp(opts.retention ?? 0.0, 0.0, 1.0);
    const kBody = new Array(6).fill(retention);
    const gVec = [f1, f2, f3, nasal, constr, place];
    const dBody = gVec.map((v) => (1.0 - retention) * v);

    const bw1 = 70 + 0.055 * f1 + 40 * constr;
    const bw2 = 90 + 0.045 * f2 + 60 * constr;
    const bw3 = 130 + 0.04 * f3 + 80 * constr;
    const fricMode = opts.frication ?? false;
    const wForm = fricMode ? 0.55 : 1.0;

    const terms = [
      { scale: 1.0, weight: wForm, spec: { kind: "resonator", sign: 1, fc: f1, bw: bw1 } },
      { scale: 1.0, weight: wForm, spec: { kind: "resonator", sign: 1, fc: f2, bw: bw2 } },
      { scale: 1.0, weight: wForm * 0.9, spec: { kind: "resonator", sign: 1, fc: f3, bw: bw3 } },
      // Higher anatomical poles (upper tract space)
      { scale: 1.0, weight: 0.72, spec: { kind: "resonator", sign: 1, fc: 3950, bw: 260 } },
      { scale: 1.0, weight: 0.55, spec: { kind: "resonator", sign: 1, fc: 4750, bw: 340 } },
    ];
    if (nasal > 0.05) {
      // Velopharyngeal coupling: low nasal murmur pole + mid anti-resonance zero
      terms.push({
        scale: 1.0,
        weight: 0.95 * nasal,
        spec: { kind: "resonator", sign: 1, fc: 280, bw: 90 },
      });
      terms.push({
        scale: 1.0,
        weight: 0.65 * nasal,
        spec: { kind: "resonator", sign: -1, fc: 1150 + 450 * place, bw: 210 },
      });
    }
    if (fricMode || constr >= 0.55) {
      // Anterior cavity jet turbulence shelf controlled by place of articulation
      const corner = 1500 + 3600 * clamp(place, 0, 1);
      const gainDb = fricMode ? 20.0 * clamp(opts.turbGain ?? 1.0, 0.2, 1.5) : 10.0 * (constr - 0.45);
      terms.push({
        scale: 1.0,
        weight: 1.0,
        spec: { kind: "highshelf", cornerHz: corner, widthHz: 480, gainDb },
      });
    }
    return new FrameOp({
      kEnv: opts.kEnv ?? 1.0,
      terms,
      kBody,
      dBody,
      label: opts.label ?? `Tract(${Math.round(f1)},${Math.round(f2)},${Math.round(f3)})`,
    });
  }

  /**
   * Exact Genesis coarticulation contraction `E -> k * E + (1 - k) * target129`.
   * Matches `concepts/genesis/algebra/algebra.py:Affine.toward`.
   */
  static toward(targetEnv129, retention) {
    if (!(retention >= 0 && retention <= 1)) {
      throw new RangeError(`retention must lie in [0, 1], got ${retention}`);
    }
    return new FrameOp({
      kEnv: retention,
      terms: [
        {
          scale: 1.0,
          weight: 1.0 - retention,
          spec: { kind: "knots129", values: targetEnv129 },
        },
      ],
      label: `Toward(k=${retention})`,
    });
  }

  /**
   * Replace the envelope with a continuous 129-point knot profile (retention = 0).
   */
  static setEnv129(env129, label = "Env129") {
    return new FrameOp({
      kEnv: 0.0,
      terms: [{ scale: 1.0, weight: 1.0, spec: { kind: "knots129", values: env129 } }],
      label,
    });
  }

  /**
   * Power-conserving voicing condensation operator C_{s, st, depth}.
   * Continuously contracts stochastic power share `sigma` from its current value
   * toward `voicedSigma5` by fraction `s in [0, 1]`, transferring energy directly
   * onto the harmonic lattice without changing the frame power budget `levelDb`.
   */
  static condense({
    s = 1.0,
    st = undefined,
    depth = undefined,
    voicedSigma5 = DEFAULT_VOICED_SIGMA,
  } = {}) {
    const ss = clamp(s, 0.0, 1.0);
    const kSigma = new Array(5).fill(1.0 - ss);
    const dSigma = voicedSigma5.map((v) => ss * v);
    const targetDepth = depth === undefined ? 0.58 : clamp(depth, 0.0, 1.0);
    return new FrameOp({
      kSigma,
      dSigma,
      kSt: st === undefined ? 1.0 : 0.0,
      dSt: st === undefined ? 0.0 : st,
      kDepth: 1.0 - ss,
      dDepth: ss * targetDepth,
      label: `Condense(s=${ss})`,
    });
  }

  /**
   * Continuous voicing -> whisper energy transfer (`mix = 0` unchanged, `mix = 1` pure breath).
   */
  static whisper(mix = 1.0) {
    const m = clamp(mix, 0.0, 1.0);
    return new FrameOp({
      kSigma: new Array(5).fill(1.0 - m),
      dSigma: new Array(5).fill(m),
      kDepth: 1.0 - m,
      dDepth: 0.0,
      label: `Whisper(${m})`,
    });
  }

  static devoice() {
    return FrameOp.whisper(1.0);
  }

  /**
   * Prosody translation in log-pitch (semitones) and frame power (dB).
   */
  static prosodyShift(stDelta = 0.0, dbDelta = 0.0) {
    return new FrameOp({
      dSt: stDelta,
      dLevel: dbDelta,
      label: `Shift(${stDelta}st,${dbDelta}dB)`,
    });
  }

  /**
   * Prosody scaling around an anchor `[st0, db0]`.
   * Matches `concepts/genesis/algebra/algebra.py:Prosody.scale`.
   */
  static prosodyScale(pitchScale = 1.0, levelScale = 1.0, around = [0.0, DEFAULT_VOCAL_LEVEL_DB]) {
    return new FrameOp({
      kSt: pitchScale,
      dSt: (1.0 - pitchScale) * around[0],
      kLevel: levelScale,
      dLevel: (1.0 - levelScale) * around[1],
      label: `Scale(${pitchScale},${levelScale})`,
    });
  }

  /**
   * Set absolute frame level (dB), independent of previous level.
   */
  static setLevel(levelDb) {
    return new FrameOp({
      kLevel: 0.0,
      dLevel: levelDb,
      label: `Level(${levelDb}dB)`,
    });
  }

  /**
   * Set pitch in Hz (converted to semitones relative to REF_F0_HZ = 220 Hz).
   */
  static setF0(hz) {
    const st = 12.0 * Math.log2(Math.max(1.0, hz) / REF_F0_HZ);
    return new FrameOp({
      kSt: 0.0,
      dSt: st,
      label: `F0(${Math.round(hz)}Hz)`,
    });
  }
}

const IDENTITY_OP = new FrameOp({ label: "Id" });

export function composeOps(...ops) {
  let acc = IDENTITY_OP;
  for (const op of ops) acc = acc.then(op);
  return acc;
}
