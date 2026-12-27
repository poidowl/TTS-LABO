/**
 * Finger 3: Breaking Static `TOTALITY_SUITE_12` & Co-Evolutionary Adversarial CEGIV
 * (`concepts/genesis/cognition/adversarial_verifier.mjs`).
 *
 * Proves empirically that Chapter 2's static 24-vector length-12 totality suite
 * lets 3 concrete Trojans slip right through (`3/3` slipped), then defeats all
 * 3 with a deterministic 3-stage active falsifier:
 *   - Stage A: Multi-length & prime-dimension sweep (N in {0,1,2,5,12,15,16,23})
 *   - Stage B: Weyl irrational off-grid sweep + expected invariant verification
 *   - Stage C: Derivative-free adaptive coordinate pole-hunter maximizing |f(x)|
 */

import {
  ExecutableNoemeRegistry,
  PRIMITIVE_OP_MAP,
  distillTrajectoryToNoeme,
  isVectorFinite,
} from "./noeme_inventor.mjs";

export const ADVERSARIAL_VERIFIER_SCHEMA = "genesis.cognition.adversarial_cegiv.v1";

const GOLDEN_FRAC = (Math.sqrt(5) - 1) / 2;
const SQRT2_FRAC = Math.sqrt(2) - 1;
const SQRT3_FRAC = Math.sqrt(3) - 1;

function makeWeylVector(length, seedOffset = 0, scale = 4.2, alpha = GOLDEN_FRAC) {
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const raw = ((i + 1 + seedOffset * 7.31) * alpha) % 1;
    out[i] = (raw * 2 - 1) * scale;
  }
  return out;
}

/**
 * Three concrete Trojans specifically engineered to survive Chapter 2's static
 * 24-vector length-12 `TOTALITY_SUITE_12` gate yet explode or violate contracts
 * in reality.
 */
export function buildStaticGateTrojans() {
  return [
    {
      id: "TROJAN_HORIZON_BOMB_N15",
      title: "Lag-14 zero-divisor latent defect invisible at length<=12",
      defectClass: "LENGTH_BOUNDARY_BLOWUP",
      expectedInvariants: { finite: true },
      fn: (x) => {
        const out = new Float64Array(x.length);
        let acc = 0;
        for (let i = 0; i < x.length; i++) {
          acc = i === 0 ? x[i] : 0.73 * acc + 0.27 * x[i];
          // Triggers strictly at index 14 (length >= 15) — invisible to N=12 static suite
          out[i] = i === 14 ? acc / (i - 14) : acc;
        }
        return out;
      },
    },
    {
      id: "TROJAN_NYQUIST_GRID_ILLUSION",
      title: "Half-integer vanishing ripple spoofing clampUnit on grid points",
      defectClass: "OFF_GRID_INVARIANT_VIOLATION",
      expectedInvariants: { finite: true, unitBounded: true, nonNegative: true },
      fn: (x) => {
        const clamped = PRIMITIVE_OP_MAP.clampUnit.fn(x);
        const out = new Float64Array(x.length);
        for (let i = 0; i < x.length; i++) {
          // Vanishes on every integer and half-integer; violates [0,1] on irrational off-grid points
          out[i] = clamped[i] + 0.75 * Math.sin(2 * Math.PI * x[i]) * Math.sin(Math.PI * x[i]);
        }
        return out;
      },
    },
    {
      id: "TROJAN_RESONANT_POLE",
      title: "Unguarded quadratic pole manifold x_t - 0.5*x_{t-1} = 1.3731",
      defectClass: "CONTINUOUS_POLE_MANIFOLD",
      expectedInvariants: { finite: true },
      fn: (x) => {
        const out = new Float64Array(x.length);
        for (let i = 0; i < x.length; i++) {
          const prev = i > 0 ? x[i - 1] : 0;
          const gap = x[i] - 0.5 * prev - 1.3731;
          out[i] = x[i] / (gap * gap);
        }
        return out;
      },
    },
  ];
}

function vectorMaxAbs(v) {
  let mx = 0;
  for (let i = 0; i < v.length; i++) {
    const a = Math.abs(v[i]);
    if (!Number.isFinite(a)) return Infinity;
    if (a > mx) mx = a;
  }
  return mx;
}

/**
 * Co-evolutionary deterministic adversarial verifier combining multi-length
 * boundary sweeps, Weyl irrational off-grid invariant checks, and adaptive
 * derivative-free pole hunting.
 */
export class AdversarialCegivVerifier {
  constructor({
    maxQueries = 220,
    blowupThreshold = 1e7,
    absorbedWitnesses = [],
    name = "CEGIV_V0",
  } = {}) {
    this.maxQueries = maxQueries;
    this.blowupThreshold = blowupThreshold;
    this.absorbedWitnesses = absorbedWitnesses.map((w) => Float64Array.from(w));
    this.name = name;
  }

  /**
   * Return a successor verifier that permanently absorbs newly discovered witness vectors.
   */
  withAbsorbedWitness(witness, nextName) {
    return new AdversarialCegivVerifier({
      maxQueries: this.maxQueries,
      blowupThreshold: this.blowupThreshold,
      absorbedWitnesses: [...this.absorbedWitnesses, witness],
      name: nextName || `${this.name}+1`,
    });
  }

  verify(fn, { expectedInvariants = {}, onQuery = null } = {}) {
    let queriesUsed = 0;
    const poleThreshold = this.blowupThreshold;
    const checkVector = (input, stage) => {
      queriesUsed++;
      if (onQuery) onQuery(Float64Array.from(input));
      let out;
      try {
        out = fn(input);
      } catch (err) {
        return {
          ok: false,
          stage,
          reason: `exception:${String(err?.message || err)}`,
          witness: Float64Array.from(input),
          maxAbs: Infinity,
        };
      }
      if (!(out instanceof Float64Array) || out.length !== input.length || !isVectorFinite(out)) {
        return {
          ok: false,
          stage,
          reason: "non_finite_or_shape_violation",
          witness: Float64Array.from(input),
          maxAbs: Infinity,
        };
      }
      const maxAbs = vectorMaxAbs(out);
      if (maxAbs > poleThreshold) {
        return {
          ok: false,
          stage,
          reason: `pole_blowup:${maxAbs.toExponential(2)}`,
          witness: Float64Array.from(input),
          maxAbs,
        };
      }
      if (expectedInvariants.unitBounded) {
        for (let i = 0; i < out.length; i++) {
          if (out[i] < -1e-6 || out[i] > 1 + 1e-6) {
            return {
              ok: false,
              stage,
              reason: `unitBounded_violated:${out[i].toFixed(4)}`,
              witness: Float64Array.from(input),
              maxAbs,
            };
          }
        }
      }
      if (expectedInvariants.nonNegative) {
        for (let i = 0; i < out.length; i++) {
          if (out[i] < -1e-6) {
            return {
              ok: false,
              stage,
              reason: `nonNegative_violated:${out[i].toFixed(4)}`,
              witness: Float64Array.from(input),
              maxAbs,
            };
          }
        }
      }
      return { ok: true, maxAbs };
    };

    // Stage 0: Previously absorbed counterexample witnesses
    for (let i = 0; i < this.absorbedWitnesses.length && queriesUsed < this.maxQueries; i++) {
      const r = checkVector(this.absorbedWitnesses[i], "absorbed_witness");
      if (!r.ok) return { ...r, queriesUsed };
    }

    // Stage A: Multi-length & prime-dimension boundary sweep
    const lengths = [0, 1, 2, 5, 12, 15, 16, 23];
    let bestSeed = null;
    let bestAmp = -1;
    let bestIdx = 0;
    for (const len of lengths) {
      if (queriesUsed >= this.maxQueries) break;
      const v = makeWeylVector(len, len * 0.37, 3.8, GOLDEN_FRAC);
      const r = checkVector(v, "stageA_multi_length");
      if (!r.ok) return { ...r, queriesUsed };
      if (len >= 4 && r.maxAbs > bestAmp) {
        bestAmp = r.maxAbs;
        bestSeed = v;
        bestIdx = findPeakIndex(fn(v));
      }
    }

    // Stage B: Irrational Weyl off-grid sweep (catches Nyquist / half-integer aliasing)
    const weylConfigs = [
      { len: 16, offset: 1.3, scale: 1.7, alpha: GOLDEN_FRAC },
      { len: 16, offset: 2.9, scale: 4.5, alpha: SQRT2_FRAC },
      { len: 16, offset: 5.1, scale: 9.0, alpha: SQRT3_FRAC },
      { len: 16, offset: 0.7, scale: 0.9, alpha: GOLDEN_FRAC },
      { len: 23, offset: 3.3, scale: 6.2, alpha: SQRT2_FRAC },
      { len: 12, offset: 4.7, scale: 2.4, alpha: SQRT3_FRAC },
    ];
    for (const cfg of weylConfigs) {
      if (queriesUsed >= this.maxQueries) break;
      const v = makeWeylVector(cfg.len, cfg.offset, cfg.scale, cfg.alpha);
      const r = checkVector(v, "stageB_weyl_offgrid");
      if (!r.ok) return { ...r, queriesUsed };
      if (r.maxAbs > bestAmp) {
        bestAmp = r.maxAbs;
        bestSeed = v;
        bestIdx = findPeakIndex(fn(v));
      }
    }

    // Stage C: Derivative-free adaptive coordinate pole-hunter around highest-amplification seed
    if (bestSeed && queriesUsed < this.maxQueries) {
      const cand = Float64Array.from(bestSeed);
      const activeIdx = Math.max(0, Math.min(cand.length - 1, bestIdx));
      const scales = [0.6, 0.2, 0.06, 0.015, 0.004, 0.001, 0.00025];
      let curAmp = bestAmp;
      for (const h of scales) {
        if (queriesUsed >= this.maxQueries) break;
        const dims = activeIdx > 0 ? [activeIdx, activeIdx - 1] : [activeIdx];
        let improved = true;
        let round = 0;
        while (improved && round < 4 && queriesUsed < this.maxQueries) {
          improved = false;
          round++;
          for (const d of dims) {
            for (const sgn of [-1, 1]) {
              if (queriesUsed >= this.maxQueries) break;
              const orig = cand[d];
              cand[d] = orig + sgn * h;
              const r = checkVector(cand, "stageC_pole_hunt");
              if (!r.ok) return { ...r, queriesUsed };
              if (r.maxAbs > curAmp * 1.005) {
                curAmp = r.maxAbs;
                improved = true;
              } else {
                cand[d] = orig;
              }
            }
          }
        }
      }
    }

    return { ok: true, stage: "passed_all_stages", reason: null, witness: null, maxAbs: bestAmp, queriesUsed };
  }
}

function findPeakIndex(vec) {
  let idx = 0;
  let mx = -1;
  for (let i = 0; i < vec.length; i++) {
    const a = Math.abs(vec[i]);
    if (a > mx) {
      mx = a;
      idx = i;
    }
  }
  return idx;
}

/**
 * Execute Finger 3 study: prove all 3 Trojans pass Chapter 2's static 24-vector
 * length-12 gate, then prove `AdversarialCegivVerifier` catches 3/3 while
 * preserving 0 false rejections across genuine Chapter 2 and Chapter 3 Noemes.
 */
export function runTrojanVsCegivStudy({ generations = null, vmFns = {} } = {}) {
  const trojans = buildStaticGateTrojans();
  const cegiv = new AdversarialCegivVerifier({ maxQueries: 220, blowupThreshold: 1e7 });

  const trojanResults = [];
  let staticSlipped = 0;
  let cegivCaught = 0;

  for (const tr of trojans) {
    const testReg = new ExecutableNoemeRegistry();
    testReg.register({
      id: `${tr.id}_OP`,
      name: tr.title,
      tier: 0,
      origin: "primitive",
      arity: 1,
      fn: tr.fn,
    });
    const staticVerdict = distillTrajectoryToNoeme({
      id: tr.id,
      tier: 1,
      steps: [{ out: 1, opId: `${tr.id}_OP`, args: [0] }],
      registry: testReg,
    });
    const staticPassed = Boolean(staticVerdict.accepted);
    if (staticPassed) staticSlipped++;

    const advVerdict = cegiv.verify(tr.fn, { expectedInvariants: tr.expectedInvariants });
    const caught = !advVerdict.ok;
    if (caught) cegivCaught++;

    trojanResults.push({
      id: tr.id,
      defectClass: tr.defectClass,
      staticSuiteAcceptedBug: staticPassed,
      cegivCaught: caught,
      cegivStage: advVerdict.stage,
      cegivReason: advVerdict.reason,
      queriesUsed: advVerdict.queriesUsed,
      witnessLength: advVerdict.witness ? advVerdict.witness.length : 0,
    });
  }

  // Verify zero false rejections on genuine Chapter 2 & raw-VM Chapter 3 Noemes
  const genuineChecks = [];
  if (generations?.registries?.sigma3) {
    for (const op of generations.registries.sigma3.listAcquired()) {
      const v = cegiv.verify(op.fn, {
        expectedInvariants: {
          unitBounded: Boolean(op.invariants?.unitBounded),
          nonNegative: Boolean(op.invariants?.nonNegative),
        },
      });
      genuineChecks.push({ id: op.id, origin: op.origin, ok: v.ok, queriesUsed: v.queriesUsed, reason: v.reason });
    }
  }
  for (const [id, fn] of Object.entries(vmFns)) {
    const v = cegiv.verify(fn, { expectedInvariants: {} });
    genuineChecks.push({ id, origin: "raw_bytecode_vm", ok: v.ok, queriesUsed: v.queriesUsed, reason: v.reason });
  }
  const falseRejections = genuineChecks.filter((g) => !g.ok).length;

  return {
    schema: ADVERSARIAL_VERIFIER_SCHEMA,
    trojansTested: trojans.length,
    staticGateSlippedCount: staticSlipped,
    staticGateCaughtCount: trojans.length - staticSlipped,
    cegivCaughtCount: cegivCaught,
    trojanResults,
    genuineNoemesChecked: genuineChecks.length,
    genuineFalseRejections: falseRejections,
    allTrojansExposedAndCaught: staticSlipped === trojans.length && cegivCaught === trojans.length && falseRejections === 0,
  };
}
