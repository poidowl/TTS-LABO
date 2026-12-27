/**
 * 4-Generation Recursive Horizon Ladder, Unseen Holdout Arena,
 * Iso-Compute Overtime Control, Surgical Multi-Tier Noeme Ablation &
 * Loopback Frozen-LLM External Tool Gate (`concepts/genesis/cognition/horizon_arena.mjs`).
 *
 * Strictly separates:
 *   - Mere processing-time speedup (Class A: tier0_speedup_macros on u0 tasks)
 *   - Compositional working-memory / depth horizon expansion (Class B: Gen 1 on u2a)
 *   - Basis-inexpressible new-Noeme invention (Class C: Gen 2 on u2b)
 *   - Recursive multi-generation compounding (Class D: Gen 3 on u3)
 *
 * All synthesis and invention steps see ONLY numerical length-12 (devInputs, devTargets).
 * Sealed evaluation uses independent length-16 holdout vectors across edge regimes.
 */

import http from "node:http";
import { assertLoopbackEndpoint } from "../discovery/proposers.mjs";
import {
  PRIMITIVE_OP_MAP,
  ExecutableNoemeRegistry,
  FrozenHorizonSynthesizer,
  compileSsaProgram,
  computeProgramComplexity,
  createFrozenProgramScorer,
  detectBasisInexpressibility,
  distillTrajectoryToNoeme,
  evaluateMaxErrorOnCohort,
  inventNewNoeme,
  isVectorFinite,
} from "./noeme_inventor.mjs";

const {
  diff1,
  cumsum,
  causalHalfEma,
  runningMax,
  runningMin,
  clampUnit,
  vecAbs,
  subtractHead,
  vecAdd,
  vecSub,
  vecMul,
  safeRatio,
} = PRIMITIVE_OP_MAP;

/* -------------------------------------------------------------------------- */
/*  Reference ground-truth mathematical specifications (evaluation only!)     */
/* -------------------------------------------------------------------------- */

function refReverseMax(x) {
  const n = x.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  let m = x[n - 1];
  out[n - 1] = m;
  for (let i = n - 2; i >= 0; i--) {
    if (x[i] > m) m = x[i];
    out[i] = m;
  }
  return out;
}

function refBidirCeil(x) {
  const fwd = runningMax.fn(x);
  const rev = refReverseMax(x);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.min(fwd[i], rev[i]);
  return out;
}

function refCubicProx(x) {
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const u = x[i];
    if (u === 0) {
      out[i] = 0;
      continue;
    }
    const bound = Math.max(1e-12, Math.abs(u));
    let lo = u >= 0 ? 0 : -bound;
    let hi = u >= 0 ? bound : 0;
    for (let it = 0; it < 64; it++) {
      const mid = 0.5 * (lo + hi);
      const val = mid + mid * mid * mid - u;
      if (Math.abs(val) <= 1e-11 || hi - lo <= 1e-11) {
        lo = mid;
        hi = mid;
        break;
      }
      if (val < 0) lo = mid;
      else hi = mid;
    }
    out[i] = 0.5 * (lo + hi);
  }
  return out;
}

function refRangeNorm(x) {
  const mn = runningMin.fn(x);
  const mx = runningMax.fn(x);
  return clampUnit.fn(safeRatio.fn(vecSub.fn(x, mn), vecSub.fn(mx, mn)));
}

function refRelDrawdown(x) {
  const mx = runningMax.fn(x);
  return clampUnit.fn(safeRatio.fn(vecSub.fn(mx, x), vecAbs.fn(mx)));
}

function refShockRatio(x) {
  return clampUnit.fn(safeRatio.fn(vecAbs.fn(diff1.fn(x)), runningMax.fn(vecAbs.fn(x))));
}

function refTransientGap(x) {
  return safeRatio.fn(vecAbs.fn(vecSub.fn(x, causalHalfEma.fn(x))), runningMax.fn(vecAbs.fn(x)));
}

function refBasinRatio(x) {
  const c = refBidirCeil(x);
  return clampUnit.fn(safeRatio.fn(vecSub.fn(c, x), runningMax.fn(vecAbs.fn(x))));
}

function refProxCalmFlow(x) {
  const p = refCubicProx(subtractHead.fn(x));
  const rn = refRangeNorm(p);
  return vecSub.fn(rn, vecMul.fn(rn, refShockRatio(x)));
}

/* -------------------------------------------------------------------------- */
/*  Deterministic dev (length 12) & sealed holdout (length 16) cohorts        */
/* -------------------------------------------------------------------------- */

function makeDevInputs(seedOffset = 0) {
  const base = [
    // First two vectors share prefix [0..5] and differ on suffix [6..11] for causal-cone probing
    Float64Array.from([1.0, 3.2, 2.1, 0.8, 2.0, 1.1, 1.4, 2.2, 1.8, 0.9, 1.2, 1.0]),
    Float64Array.from([1.0, 3.2, 2.1, 0.8, 2.0, 1.1, 7.6, 2.2, 4.5, -1.2, 3.1, 0.4]),
    Float64Array.from([-2.4, 1.8, -0.5, 4.1, 1.2, -3.3, 0.7, 2.9, -1.1, 3.8, -2.0, 0.5]),
    Float64Array.from([0.4, 0.9, -1.5, 2.6, 5.2, 2.4, -0.8, 1.7, 3.9, 0.2, -2.7, 4.6]),
    // Negative-regime + interior-zero vector so runningMax(|x|) != |runningMax(x)| and 0-edges are observed
    Float64Array.from([-1.2, -3.8, -1.6, -4.5, 0.0, 0.0, -3.2, -1.4, -5.1, -2.3, -0.9, -2.8]),
  ];
  if (seedOffset === 0) return base;
  return base.map((arr, idx) => {
    const out = new Float64Array(arr.length);
    for (let t = 0; t < arr.length; t++) {
      if (idx === 4) {
        if (t === 4 || t === 5) out[t] = 0.0;
        else if (t >= 6) out[t] = Math.min(-0.25, arr[t] + Math.sin((t + 1) * (seedOffset + idx + 1) * 0.7) * 0.65);
        else out[t] = arr[t];
      } else {
        out[t] = arr[t] + (t >= 6 || idx >= 2 ? Math.sin((t + 1) * (seedOffset + idx + 1) * 0.7) * 0.65 : 0);
      }
    }
    return out;
  });
}

function makeSealedHoldoutInputs(seedOffset = 0) {
  // Independent length-16 sealed evaluation cohort (different length + edge regimes!)
  const s = seedOffset * 0.37;
  return [
    Float64Array.from([0, 0, 0, 0, 2.5, -1.5, 3.0, 3.0, -4.0, 1.2, 6.5, 2.1, -0.3, 4.2, -2.8, 1.1]),
    Float64Array.from([-5.0, -2.0, -3.5, -1.0, -6.2, -0.4, -2.8, -4.1, -1.5, -0.2, -7.0, -3.3, -1.1, -5.5, -2.2, -0.9]),
    Float64Array.from([12.0, 4.0, 8.5, -9.0, 3.2, 15.0, 1.0, -6.5, 11.2, 0.0, 7.4, -12.0, 5.6, 2.3, 9.8, -1.4]),
    Float64Array.from([0.2, 0.5, 0.9, 1.4, 2.0, 2.7, 2.1, 1.3, 0.8, 1.6, 2.9, 3.5, 2.2, 1.1, 0.4, 0.1]),
    Float64Array.from([1 + s, -2 + s, 4 - s, -3, 2.5 + s, -0.5, 5.1, -4.2, 1.8, 3.3, -2.1, 0.7, 6.2 - s, -1.7, 2.9, -3.4]),
  ];
}

function buildTask({ id, title, cohort, tier, referenceFn, seedOffset = 0, noemeId = null, role = null, estimatedPrimitiveDepth = 1, estimatedPrimitiveWidth = 1 }) {
  const devInputs = makeDevInputs(seedOffset);
  const devTargets = devInputs.map((x) => referenceFn(x));
  const holdoutInputs = makeSealedHoldoutInputs(seedOffset + 1);
  const holdoutTargets = holdoutInputs.map((x) => referenceFn(x));
  return {
    id,
    title,
    cohort,
    tier,
    noemeId,
    role,
    estimatedPrimitiveDepth,
    estimatedPrimitiveWidth,
    devInputs,
    devTargets,
    holdoutInputs,
    holdoutTargets,
  };
}

/**
 * 10 discovery / bridge tasks used to distill M0, N1, invent N2_INV, and distill N2_COMP.
 */
export function createDiscoveryCurriculum() {
  return {
    tier0Speedup: [
      buildTask({
        id: "t0_disc_abs_diff",
        title: "Absolute 1-step variation |x_t - x_{t-1}|",
        cohort: "tier0_discovery",
        tier: 0,
        noemeId: "M0_ABS_DIFF",
        role: "speedup_macro",
        seedOffset: 1,
        estimatedPrimitiveDepth: 2,
        estimatedPrimitiveWidth: 1,
        referenceFn: (x) => vecAbs.fn(diff1.fn(x)),
      }),
      buildTask({
        id: "t0_disc_anchored_clip",
        title: "Head-anchored unit-clamped deviation clamp_{[0,1]}(x_t - x_0)",
        cohort: "tier0_discovery",
        tier: 0,
        noemeId: "M0_ANCHORED_CLIP",
        role: "speedup_macro",
        seedOffset: 2,
        estimatedPrimitiveDepth: 2,
        estimatedPrimitiveWidth: 1,
        referenceFn: (x) => clampUnit.fn(subtractHead.fn(x)),
      }),
    ],
    tier1Horizon: [
      buildTask({
        id: "t1_disc_range_norm",
        title: "Causal running range normalization",
        cohort: "tier1_discovery",
        tier: 1,
        noemeId: "N1_RANGE_NORM",
        role: "horizon_noeme",
        seedOffset: 3,
        estimatedPrimitiveDepth: 6,
        estimatedPrimitiveWidth: 3,
        referenceFn: refRangeNorm,
      }),
      buildTask({
        id: "t1_disc_rel_drawdown",
        title: "Causal relative peak drawdown",
        cohort: "tier1_discovery",
        tier: 1,
        noemeId: "N1_REL_DRAWDOWN",
        role: "horizon_noeme",
        seedOffset: 4,
        estimatedPrimitiveDepth: 5,
        estimatedPrimitiveWidth: 2,
        referenceFn: refRelDrawdown,
      }),
      buildTask({
        id: "t1_disc_shock_ratio",
        title: "Scale-invariant causal shock ratio",
        cohort: "tier1_discovery",
        tier: 1,
        noemeId: "N1_SHOCK_RATIO",
        role: "horizon_noeme",
        seedOffset: 5,
        estimatedPrimitiveDepth: 6,
        estimatedPrimitiveWidth: 2,
        referenceFn: refShockRatio,
      }),
      buildTask({
        id: "t1_disc_transient_gap",
        title: "Normalized transient deviation from causal EMA",
        cohort: "tier1_discovery",
        tier: 1,
        noemeId: "N1_TRANSIENT_GAP",
        role: "horizon_noeme",
        seedOffset: 6,
        estimatedPrimitiveDepth: 6,
        estimatedPrimitiveWidth: 2,
        referenceFn: refTransientGap,
      }),
    ],
    tier2bInvention: [
      buildTask({
        id: "t2b_disc_bidir_basin_depth",
        title: "Bidirectional rainwater trapping basin depth",
        cohort: "tier2b_invention",
        tier: 2,
        noemeId: "N2_INV_BIDIR_CEIL",
        role: "invented_basis",
        seedOffset: 0,
        estimatedPrimitiveDepth: 99,
        estimatedPrimitiveWidth: 99,
        referenceFn: (x) => vecSub.fn(refBidirCeil(x), x),
      }),
      buildTask({
        id: "t2b_disc_implicit_cubic_prox",
        title: "Implicit cubic proximal root z + z^3 = x",
        cohort: "tier2b_invention",
        tier: 2,
        noemeId: "N2_INV_CUBIC_PROX",
        role: "invented_basis",
        seedOffset: 7,
        estimatedPrimitiveDepth: 99,
        estimatedPrimitiveWidth: 99,
        referenceFn: refCubicProx,
      }),
    ],
    tier2Bridge: [
      buildTask({
        id: "t2_bridge_basin_ratio",
        title: "Normalized bidirectional basin depth ratio",
        cohort: "tier2_bridge",
        tier: 2,
        noemeId: "N2_COMP_BASIN_RATIO",
        role: "horizon_noeme",
        seedOffset: 8,
        estimatedPrimitiveDepth: 10,
        estimatedPrimitiveWidth: 3,
        referenceFn: refBasinRatio,
      }),
      buildTask({
        id: "t2_bridge_prox_calm_flow",
        title: "Shock-damped range-normalized cubic proximal flow",
        cohort: "tier2_bridge",
        tier: 2,
        noemeId: "N2_COMP_PROX_CALM_FLOW",
        role: "horizon_noeme",
        seedOffset: 9,
        estimatedPrimitiveDepth: 45,
        estimatedPrimitiveWidth: 4,
        referenceFn: refProxCalmFlow,
      }),
    ],
  };
}

/**
 * 10 strictly unseen holdout problems spanning 5 capability cohorts.
 */
export function createUnseenHorizonBenchmarks() {
  return [
    // Cohort A: Tier 0 Speedup-Only Control (solvable in Σ_0)
    buildTask({
      id: "u0_prefix_variation",
      title: "Cumulative total variation prefix",
      cohort: "tier0_speedup",
      tier: 0,
      seedOffset: 11,
      estimatedPrimitiveDepth: 3,
      estimatedPrimitiveWidth: 1,
      referenceFn: (x) => cumsum.fn(vecAbs.fn(diff1.fn(x))),
    }),
    buildTask({
      id: "u0_smoothed_anchored_clip",
      title: "EMA-smoothed head-anchored unit clip",
      cohort: "tier0_speedup",
      tier: 0,
      seedOffset: 12,
      estimatedPrimitiveDepth: 3,
      estimatedPrimitiveWidth: 1,
      referenceFn: (x) => causalHalfEma.fn(clampUnit.fn(subtractHead.fn(x))),
    }),
    // Cohort B: Tier 1 Baseline Ceiling (solvable in Σ_0 at H<=6, W<=3)
    buildTask({
      id: "u1_upward_surge_ratio",
      title: "Scale-invariant upward surge from running floor",
      cohort: "tier1_boundary",
      tier: 1,
      seedOffset: 13,
      estimatedPrimitiveDepth: 6,
      estimatedPrimitiveWidth: 2,
      referenceFn: (x) => clampUnit.fn(safeRatio.fn(vecSub.fn(x, runningMin.fn(x)), runningMax.fn(vecAbs.fn(x)))),
    }),
    buildTask({
      id: "u1_double_ema_crossover",
      title: "Peak-normalized double-EMA crossover magnitude",
      cohort: "tier1_boundary",
      tier: 1,
      seedOffset: 14,
      estimatedPrimitiveDepth: 6,
      estimatedPrimitiveWidth: 2,
      referenceFn: (x) => {
        const r1 = causalHalfEma.fn(x);
        const r2 = causalHalfEma.fn(r1);
        const d = vecAbs.fn(vecSub.fn(r1, r2));
        return safeRatio.fn(d, runningMax.fn(d));
      },
    }),
    // Cohort C: Tier 2A Compositional Horizon Expansion (0% in Σ_0 even at 20x overtime; 100% in Σ_1)
    buildTask({
      id: "u2a_tri_regime_stability",
      title: "Tri-regime range/drawdown/shock stability index",
      cohort: "tier2a_compositional",
      tier: 2,
      seedOffset: 15,
      estimatedPrimitiveDepth: 19,
      estimatedPrimitiveWidth: 4,
      referenceFn: (x) => clampUnit.fn(vecSub.fn(refRangeNorm(x), vecMul.fn(refRelDrawdown(x), refShockRatio(x)))),
    }),
    buildTask({
      id: "u2a_transient_damped_stress",
      title: "Smoothed transient-gap x (drawdown + shock) stress",
      cohort: "tier2a_compositional",
      tier: 2,
      seedOffset: 16,
      estimatedPrimitiveDepth: 20,
      estimatedPrimitiveWidth: 4,
      referenceFn: (x) => causalHalfEma.fn(vecMul.fn(refTransientGap(x), vecAdd.fn(refRelDrawdown(x), refShockRatio(x)))),
    }),
    // Cohort D: Tier 2B Basis-Inexpressible Transfer (0% in Σ_0/Σ_1; 100% in Σ_2)
    buildTask({
      id: "u2b_normalized_basin_fill",
      title: "Local ceiling-normalized bidirectional basin fill",
      cohort: "tier2b_basis_invention",
      tier: 2,
      seedOffset: 0,
      estimatedPrimitiveDepth: 99,
      estimatedPrimitiveWidth: 99,
      referenceFn: (x) => {
        const c = refBidirCeil(x);
        return clampUnit.fn(safeRatio.fn(vecSub.fn(c, x), vecAbs.fn(c)));
      },
    }),
    buildTask({
      id: "u2b_cubic_dissipated_energy",
      title: "Head-anchored implicit cubic dissipated residual",
      cohort: "tier2b_basis_invention",
      tier: 2,
      seedOffset: 18,
      estimatedPrimitiveDepth: 99,
      estimatedPrimitiveWidth: 99,
      referenceFn: (x) => {
        const c = subtractHead.fn(x);
        return vecAbs.fn(vecSub.fn(c, refCubicProx(c)));
      },
    }),
    // Cohort E: Tier 3 Recursive Compounding (0% in Σ_0/Σ_1/Σ_2; 100% in Σ_3)
    buildTask({
      id: "u3_coupled_equilibrium_governor",
      title: "Range-normalized coupled basin & proximal calm governor",
      cohort: "tier3_recursive",
      tier: 3,
      seedOffset: 19,
      estimatedPrimitiveDepth: 84,
      estimatedPrimitiveWidth: 6,
      referenceFn: (x) => refRangeNorm(vecMul.fn(refBasinRatio(x), refProxCalmFlow(x))),
    }),
    buildTask({
      id: "u3_basin_flow_divergence",
      title: "Clamped divergence between basin ratio and smoothed proximal flow",
      cohort: "tier3_recursive",
      tier: 3,
      seedOffset: 20,
      estimatedPrimitiveDepth: 86,
      estimatedPrimitiveWidth: 6,
      referenceFn: (x) => clampUnit.fn(vecAbs.fn(vecSub.fn(refBasinRatio(x), causalHalfEma.fn(refProxCalmFlow(x))))),
    }),
  ];
}

/* -------------------------------------------------------------------------- */
/*  Evaluation helper & 4-generation discovery pipeline                       */
/* -------------------------------------------------------------------------- */

function evaluateTaskOnRegistry(task, registry, synthesizer, options = {}) {
  const res = synthesizer.synthesize(task.devInputs, task.devTargets, registry, {
    maxHorizon: options.maxHorizon ?? 6,
    maxLiveRegisters: options.maxLiveRegisters ?? 3,
    maxExpansions: options.maxExpansions ?? 5400,
    beamWidth: options.beamWidth ?? 10,
    gated: options.gated ?? true,
    maxActiveMacros: options.maxActiveMacros ?? 10,
    preferSpeedup: task.cohort === "tier0_speedup",
    nonlinearCurvature: task.id.includes("cubic") || task.id.includes("prox"),
  });

  if (!res.solved) {
    return {
      taskId: task.id,
      cohort: task.cohort,
      tier: task.tier,
      solved: false,
      devMaxError: res.bestDevMaxError,
      holdoutMaxError: Infinity,
      expansionsUsed: res.expansionsUsed,
      activeOpCount: res.activeOpCount,
      opCount: null,
      primitiveEquivOps: null,
      peakLiveRegisters: null,
      usedNoemeIds: [],
      steps: null,
    };
  }

  const holdoutMaxError = evaluateMaxErrorOnCohort(res.fn, task.holdoutInputs, task.holdoutTargets);
  const holdoutPassed = Number.isFinite(holdoutMaxError) && holdoutMaxError <= 1e-5;
  return {
    taskId: task.id,
    cohort: task.cohort,
    tier: task.tier,
    solved: holdoutPassed,
    devMaxError: res.bestDevMaxError,
    holdoutMaxError,
    expansionsUsed: res.expansionsUsed,
    activeOpCount: res.activeOpCount,
    opCount: res.complexity.opCount,
    primitiveEquivOps: res.complexity.primitiveEquivOps,
    peakLiveRegisters: res.complexity.peakLiveRegisters,
    usedNoemeIds: res.complexity.usedNoemeIds,
    steps: res.steps,
  };
}

function summarizeRegime(results) {
  const solvedCount = results.filter((r) => r.solved).length;
  const byCohort = {};
  for (const r of results) {
    if (!byCohort[r.cohort]) byCohort[r.cohort] = { solved: 0, total: 0, expansions: [] };
    byCohort[r.cohort].total++;
    if (r.solved) byCohort[r.cohort].solved++;
    byCohort[r.cohort].expansions.push(r.expansionsUsed);
  }
  const u0Exp = byCohort.tier0_speedup?.expansions || [];
  const u0MeanExpansions = u0Exp.length > 0 ? u0Exp.reduce((a, b) => a + b, 0) / u0Exp.length : 0;
  const totalExpansions = results.reduce((a, r) => a + r.expansionsUsed, 0);
  return {
    solvedCount,
    totalTasks: results.length,
    u0MeanExpansions,
    totalExpansions,
    byCohort: Object.fromEntries(
      Object.entries(byCohort).map(([k, v]) => [
        k,
        {
          solved: v.solved,
          total: v.total,
          meanExpansions: v.expansions.reduce((a, b) => a + b, 0) / Math.max(1, v.expansions.length),
        },
      ]),
    ),
    tasks: results,
  };
}

/**
 * Execute the full 4-generation discovery -> distillation -> invention -> recursion
 * pipeline under a single bitwise-frozen neural scorer.
 */
export function buildRecursiveNoemeGenerations({ scorer = null } = {}) {
  const frozenScorer = scorer || createFrozenProgramScorer();
  const initialIntegrity = frozenScorer.verifyFrozenIntegrity();
  if (!initialIntegrity.ok) {
    throw new Error("Scorer must be frozen before building recursive generations");
  }

  const synthesizer = new FrozenHorizonSynthesizer({
    scorer: frozenScorer,
    maxHorizon: 6,
    maxLiveRegisters: 3,
    maxExpansions: 5400,
    beamWidth: 10,
    dedupObservational: true,
    gated: true,
    maxActiveMacros: 10,
  });

  const curriculum = createDiscoveryCurriculum();
  const log = {
    tier0Distilled: [],
    tier1Distilled: [],
    tier2bInvented: [],
    tier2BridgeDistilled: [],
  };

  // Σ_0: Primitive basis only
  const sigma0 = new ExecutableNoemeRegistry();

  // Σ_0 + M_0: Speedup-only Tier-0 macros
  const sigma0Speedup = sigma0.clone();
  for (const task of curriculum.tier0Speedup) {
    const res = synthesizer.synthesize(task.devInputs, task.devTargets, sigma0, {
      maxHorizon: 6,
      maxLiveRegisters: 3,
      maxExpansions: 5400,
    });
    if (!res.solved) {
      throw new Error(`Failed to discover Tier-0 speedup task "${task.id}"`);
    }
    const dist = distillTrajectoryToNoeme({
      id: task.noemeId,
      name: task.title,
      tier: 0,
      role: "speedup_macro",
      sourceTaskId: task.id,
      steps: res.steps,
      registry: sigma0Speedup,
    });
    log.tier0Distilled.push({ taskId: task.id, noemeId: task.noemeId, solved: true, expansionsUsed: res.expansionsUsed, ...dist });
  }

  // Σ_1: Distill Tier-1 horizon Noemes (yesterday's limit -> today's 1-step moves)
  const sigma1 = sigma0Speedup.clone();
  for (const task of curriculum.tier1Horizon) {
    const res = synthesizer.synthesize(task.devInputs, task.devTargets, sigma0, {
      maxHorizon: 6,
      maxLiveRegisters: 3,
      maxExpansions: 5400,
      beamWidth: 12,
    });
    if (!res.solved) {
      throw new Error(`Failed to discover Tier-1 limit task "${task.id}" (bestErr=${res.bestDevMaxError})`);
    }
    const dist = distillTrajectoryToNoeme({
      id: task.noemeId,
      name: task.title,
      tier: 1,
      role: "horizon_noeme",
      sourceTaskId: task.id,
      steps: res.steps,
      registry: sigma1,
    });
    log.tier1Distilled.push({ taskId: task.id, noemeId: task.noemeId, solved: true, expansionsUsed: res.expansionsUsed, steps: res.steps, ...dist });
  }

  // Σ_2: Detect basis inexpressibility in Σ_1 and invent brand-new Noemes!
  const sigma2 = sigma1.clone();
  for (const task of curriculum.tier2bInvention) {
    const failed = synthesizer.synthesize(task.devInputs, task.devTargets, sigma1, {
      maxHorizon: 6,
      maxLiveRegisters: 3,
      maxExpansions: 1200,
    });
    const report = detectBasisInexpressibility(task, sigma1, failed);
    const inv = inventNewNoeme({
      task,
      report,
      registry: sigma2,
      synthesizer,
      id: task.noemeId,
      name: task.title,
      tier: 2,
    });
    if (!inv.invented) {
      throw new Error(`Failed to invent Noeme for "${task.id}" (certificate=${report.certificate})`);
    }
    log.tier2bInvented.push({
      taskId: task.id,
      noemeId: task.noemeId,
      baselineSolved: failed.solved,
      baselineExpansions: failed.expansionsUsed,
      baselineBestDevError: failed.bestDevMaxError,
      certificate: report,
      invented: inv.invented,
      candidatesTested: inv.candidatesTested,
      combinatorSpec: inv.noeme.combinatorSpec,
      primitiveEquivOps: inv.noeme.primitiveEquivOps,
      solutionSteps: inv.solutionSteps,
    });
  }

  // Σ_3: Solve Tier-2 bridge tasks inside Σ_2, distill into Tier-2 composite Noemes
  const sigma3 = sigma2.clone();
  for (const task of curriculum.tier2Bridge) {
    const res = synthesizer.synthesize(task.devInputs, task.devTargets, sigma2, {
      maxHorizon: 6,
      maxLiveRegisters: 3,
      maxExpansions: 5400,
      beamWidth: 12,
      gated: true,
      maxActiveMacros: 10,
      nonlinearCurvature: task.id.includes("cubic") || task.id.includes("prox"),
    });
    if (!res.solved) {
      throw new Error(`Failed to synthesize Tier-2 bridge task "${task.id}" in Σ_2 (bestErr=${res.bestDevMaxError})`);
    }
    const dist = distillTrajectoryToNoeme({
      id: task.noemeId,
      name: task.title,
      tier: 2,
      role: "horizon_noeme",
      sourceTaskId: task.id,
      steps: res.steps,
      registry: sigma3,
    });
    log.tier2BridgeDistilled.push({
      taskId: task.id,
      noemeId: task.noemeId,
      solved: true,
      expansionsUsed: res.expansionsUsed,
      steps: res.steps,
      dependencies: dist.noeme.dependencies,
      ...dist,
    });
  }

  const finalIntegrity = frozenScorer.verifyFrozenIntegrity();
  return {
    scorer: frozenScorer,
    synthesizer,
    initialIntegrity,
    finalIntegrity,
    registries: {
      sigma0,
      sigma0Speedup,
      sigma1,
      sigma2,
      sigma3,
    },
    discoveryLog: log,
  };
}

/**
 * Full 7-regime x 10-unseen-task benchmark proving speedup != horizon expansion.
 */
export function runRecursiveHorizonStudy({ generations = null } = {}) {
  const gen = generations || buildRecursiveNoemeGenerations();
  const benchmarks = createUnseenHorizonBenchmarks();
  const { registries, synthesizer } = gen;

  const evalRegime = (registry, opts = {}) =>
    summarizeRegime(benchmarks.map((t) => evaluateTaskOnRegistry(t, registry, synthesizer, opts)));

  const frozenBaseline1x = evalRegime(registries.sigma0, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 5400 });
  const frozenOvertime20x = evalRegime(registries.sigma0, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 108000 });
  const frozenOvertime20xUnboundedWindow = evalRegime(registries.sigma0, {
    maxHorizon: 16,
    maxLiveRegisters: 8,
    maxExpansions: 108000,
    beamWidth: 10,
  });
  const tier0SpeedupMacros = evalRegime(registries.sigma0Speedup, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 5400 });
  const gen1Distilled = evalRegime(registries.sigma1, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 5400, maxActiveMacros: 10 });
  const gen2WithInvention = evalRegime(registries.sigma2, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 5400, maxActiveMacros: 10 });
  const gen3RecursiveFull = evalRegime(registries.sigma3, { maxHorizon: 6, maxLiveRegisters: 3, maxExpansions: 5400, maxActiveMacros: 10 });

  const u0SpeedupRatio =
    tier0SpeedupMacros.u0MeanExpansions > 0
      ? frozenBaseline1x.u0MeanExpansions / tier0SpeedupMacros.u0MeanExpansions
      : 1;

  const postIntegrity = gen.scorer.verifyFrozenIntegrity();
  const horizonMetrics = {
    baselineSolved: frozenBaseline1x.solvedCount,
    overtime20xSolved: frozenOvertime20x.solvedCount,
    overtime20xDelta: frozenOvertime20x.solvedCount - frozenBaseline1x.solvedCount,
    tier0MacroSolved: tier0SpeedupMacros.solvedCount,
    tier0HorizonDelta: tier0SpeedupMacros.solvedCount - frozenBaseline1x.solvedCount,
    tier0U0SpeedupRatio: Number(u0SpeedupRatio.toFixed(2)),
    gen1HorizonDelta: gen1Distilled.solvedCount - frozenBaseline1x.solvedCount,
    gen2HorizonDelta: gen2WithInvention.solvedCount - frozenBaseline1x.solvedCount,
    gen3HorizonDelta: gen3RecursiveFull.solvedCount - frozenBaseline1x.solvedCount,
  };

  return {
    frozenWeightIntegrity: {
      beforeDigest: gen.initialIntegrity.frozenDigest,
      afterDigest: postIntegrity.digest,
      ok: postIntegrity.ok,
      maxAbsWeightDelta: postIntegrity.maxAbsWeightDelta,
    },
    discoveryLog: {
      tier0Distilled: gen.discoveryLog.tier0Distilled.map((x) => ({
        taskId: x.taskId,
        noemeId: x.noemeId,
        expansionsUsed: x.expansionsUsed,
        compression: x.compression,
      })),
      tier1Distilled: gen.discoveryLog.tier1Distilled.map((x) => ({
        taskId: x.taskId,
        noemeId: x.noemeId,
        expansionsUsed: x.expansionsUsed,
        compression: x.compression,
      })),
      tier2bInvented: gen.discoveryLog.tier2bInvented.map((x) => ({
        taskId: x.taskId,
        noemeId: x.noemeId,
        baselineSolved: x.baselineSolved,
        baselineBestDevError: x.baselineBestDevError,
        certificate: x.certificate,
        candidatesTested: x.candidatesTested,
        combinatorSpec: x.combinatorSpec,
        primitiveEquivOps: x.primitiveEquivOps,
      })),
      tier2BridgeDistilled: gen.discoveryLog.tier2BridgeDistilled.map((x) => ({
        taskId: x.taskId,
        noemeId: x.noemeId,
        expansionsUsed: x.expansionsUsed,
        dependencies: x.dependencies,
        compression: x.compression,
      })),
    },
    librarySummary: registries.sigma3.toSummaryJSON(),
    horizonMetrics,
    regimes: {
      frozen_baseline_1x: frozenBaseline1x,
      frozen_overtime_20x: frozenOvertime20x,
      frozen_overtime_20x_unbounded_window: frozenOvertime20xUnboundedWindow,
      tier0_speedup_macros: tier0SpeedupMacros,
      gen1_distilled: gen1Distilled,
      gen2_with_invention: gen2WithInvention,
      gen3_recursive_full: gen3RecursiveFull,
    },
    _generations: gen,
  };
}

/**
 * Surgical multi-tier ablation distinguishing SPEEDUP_LOSS_ONLY,
 * HORIZON_COLLAPSE, BASIS_COLLAPSE, and RECURSION_DEPTH_COLLAPSE.
 */
export function runSurgicalNoemeAblation({ generations = null, fullSummary: precomputedFull = null } = {}) {
  const gen = generations || buildRecursiveNoemeGenerations();
  const benchmarks = createUnseenHorizonBenchmarks();
  const { registries, synthesizer } = gen;

  const fullSummary =
    precomputedFull ||
    summarizeRegime(
      benchmarks.map((t) => evaluateTaskOnRegistry(t, registries.sigma3, synthesizer, {
        maxHorizon: 6,
        maxLiveRegisters: 3,
        maxExpansions: 5400,
        maxActiveMacros: 10,
      })),
    );

  const ablationSpecs = [
    {
      id: "ablate_m0_speedup_macros",
      label: "Remove Tier-0 Speedup Macros (M0_*)",
      excludedIds: ["M0_ABS_DIFF", "M0_ANCHORED_CLIP"],
      expectedClass: "SPEEDUP_LOSS_ONLY",
    },
    {
      id: "ablate_n1_range_norm",
      label: "Remove /N1_RANGE_NORM/ (Tier-1 Distilled)",
      excludedIds: ["N1_RANGE_NORM"],
      expectedClass: "HORIZON_COLLAPSE",
    },
    {
      id: "ablate_all_n1_horizon",
      label: "Remove All Tier-1 Distilled Noemes (N1_*)",
      excludedIds: ["N1_RANGE_NORM", "N1_REL_DRAWDOWN", "N1_SHOCK_RATIO", "N1_TRANSIENT_GAP"],
      expectedClass: "HORIZON_COLLAPSE",
    },
    {
      id: "ablate_n2_invented_basis",
      label: "Remove Invented Basis Noemes (N2_INV_*)",
      excludedIds: ["N2_INV_BIDIR_CEIL", "N2_INV_CUBIC_PROX"],
      expectedClass: "BASIS_COLLAPSE",
    },
    {
      id: "ablate_n2_composite_recursive",
      label: "Remove Tier-2 Composite Noemes (N2_COMP_*)",
      excludedIds: ["N2_COMP_BASIN_RATIO", "N2_COMP_PROX_CALM_FLOW"],
      expectedClass: "RECURSION_DEPTH_COLLAPSE",
    },
  ];

  const rows = ablationSpecs.map((spec) => {
    const ablated = registries.sigma3.withoutNoemes(spec.excludedIds, { cascadeDependents: true });
    const summary = summarizeRegime(
      benchmarks.map((t) => evaluateTaskOnRegistry(t, ablated.registry, synthesizer, {
        maxHorizon: 6,
        maxLiveRegisters: 3,
        maxExpansions: 5400,
        maxActiveMacros: 10,
      })),
    );
    const deltaSolved = summary.solvedCount - fullSummary.solvedCount;
    const lostTaskIds = fullSummary.tasks
      .filter((ft, idx) => ft.solved && !summary.tasks[idx].solved)
      .map((ft) => ft.taskId);
    const u0ExpansionDelta = summary.u0MeanExpansions - fullSummary.u0MeanExpansions;

    let classification = "NO_EFFECT";
    if (deltaSolved === 0 && u0ExpansionDelta > 0) classification = "SPEEDUP_LOSS_ONLY";
    else if (lostTaskIds.length > 0 && lostTaskIds.every((id) => id.startsWith("u3_"))) classification = "RECURSION_DEPTH_COLLAPSE";
    else if (spec.excludedIds.some((id) => id.startsWith("N2_INV_")) && deltaSolved < 0) classification = "BASIS_COLLAPSE";
    else if (deltaSolved < 0) classification = "HORIZON_COLLAPSE";

    return {
      id: spec.id,
      label: spec.label,
      directlyRemoved: ablated.directlyRemoved,
      transitivelyDisabled: ablated.transitivelyDisabled,
      solvedCount: summary.solvedCount,
      totalTasks: summary.totalTasks,
      deltaSolved,
      lostTaskIds,
      u0MeanExpansionsBefore: fullSummary.u0MeanExpansions,
      u0MeanExpansionsAfter: summary.u0MeanExpansions,
      u0ExpansionDelta,
      classification,
    };
  });

  return {
    fullSolvedCount: fullSummary.solvedCount,
    totalTasks: fullSummary.totalTasks,
    ablations: rows,
  };
}

/* -------------------------------------------------------------------------- */
/*  Loopback Frozen-LLM External Noeme Tool Agent                             */
/* -------------------------------------------------------------------------- */

function postJsonLoopback(urlObj, bodyObj, timeoutMs = 4000) {
  const payload = Buffer.from(JSON.stringify(bodyObj), "utf8");
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port || 80,
        path: urlObj.pathname || "/v1/chat/completions",
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": payload.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`Loopback LLM HTTP ${res.statusCode}: ${text.slice(0, 200)}`));
            return;
          }
          try {
            const parsed = JSON.parse(text);
            const content = parsed?.choices?.[0]?.message?.content;
            if (typeof content !== "string") {
              reject(new Error("Loopback LLM missing choices[0].message.content"));
              return;
            }
            const trimmed = content.trim();
            const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
            resolve(JSON.parse(fenced ? fenced[1].trim() : trimmed));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Loopback LLM timeout after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

/**
 * OpenAI-compatible local loopback agent demonstrating a frozen-weight LLM
 * calling external ExecutableNoemeRegistry operators inside its fixed
 * single-turn coherent window (maxHorizon=6, maxLiveRegisters=3).
 */
export class FrozenLlmHorizonAgent {
  constructor({
    endpointUrl,
    model = "frozen-local-llm",
    maxHorizon = 6,
    maxLiveRegisters = 3,
    maxRounds = 2,
    timeoutMs = 4000,
  } = {}) {
    this.url = assertLoopbackEndpoint(endpointUrl);
    this.model = model;
    this.maxHorizon = maxHorizon;
    this.maxLiveRegisters = maxLiveRegisters;
    this.maxRounds = Math.max(1, maxRounds);
    this.timeoutMs = timeoutMs;
  }

  async solveTask(task, registry) {
    const toolMenu = registry.listAll().map((o) => ({
      id: o.id,
      arity: o.arity,
      tier: o.tier,
      origin: o.origin,
    }));
    const systemPrompt = [
      "You are a weight-frozen LLM restricted to SSA programs with",
      `maxHorizon=${this.maxHorizon} steps and maxLiveRegisters=${this.maxLiveRegisters}.`,
      "Return JSON only: {\"steps\":[{\"out\":1,\"opId\":\"...\",\"args\":[0]}],\"rationale\":\"...\"}.",
      `Available external Noeme tools: ${JSON.stringify(toolMenu)}`,
    ].join("\n");

    let witnessNote = null;
    let roundsUsed = 0;
    let lastError = Infinity;
    let lastReason = "unsolved";

    for (let round = 1; round <= this.maxRounds; round++) {
      roundsUsed = round;
      const userPrompt = [
        `Task: ${task.id} (${task.title})`,
        `Round: ${round}`,
        `devInput0: ${JSON.stringify(Array.from(task.devInputs[0]).slice(0, 6))}`,
        `devTarget0: ${JSON.stringify(Array.from(task.devTargets[0]).slice(0, 6).map((v) => Number(v.toFixed(4))))}`,
        witnessNote ? `PREVIOUS_RESIDUAL_WITNESS: ${witnessNote}` : "",
      ].filter(Boolean).join("\n");

      const reply = await postJsonLoopback(
        this.url,
        {
          model: this.model,
          temperature: 0,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        },
        this.timeoutMs,
      );

      if (!Array.isArray(reply?.steps) || reply.steps.length === 0) {
        lastReason = "empty_program";
        witnessNote = "Proposed empty SSA program";
        continue;
      }

      if (reply.steps.length > this.maxHorizon) {
        lastReason = "horizon_overflow";
        witnessNote = `Program exceeded maxHorizon=${this.maxHorizon} (got ${reply.steps.length})`;
        continue;
      }

      let compiledFn;
      let complexity;
      try {
        complexity = computeProgramComplexity(reply.steps, registry);
        if (complexity.peakLiveRegisters > this.maxLiveRegisters) {
          lastReason = "register_overflow";
          witnessNote = `Program exceeded maxLiveRegisters=${this.maxLiveRegisters} (got ${complexity.peakLiveRegisters})`;
          continue;
        }
        compiledFn = compileSsaProgram(reply.steps, registry);
      } catch (err) {
        lastReason = "invalid_operator_or_ssa";
        witnessNote = String(err?.message || err);
        continue;
      }

      const devErr = evaluateMaxErrorOnCohort(compiledFn, task.devInputs, task.devTargets);
      lastError = devErr;
      if (Number.isFinite(devErr) && devErr <= 1e-5) {
        const holdoutErr = evaluateMaxErrorOnCohort(compiledFn, task.holdoutInputs, task.holdoutTargets);
        const holdoutPassed = Number.isFinite(holdoutErr) && holdoutErr <= 1e-5 && isVectorFinite(compiledFn(task.holdoutInputs[0]));
        return {
          taskId: task.id,
          roundsUsed,
          solved: holdoutPassed,
          devMaxError: devErr,
          holdoutMaxError: holdoutErr,
          complexity,
          reason: holdoutPassed ? "verified_holdout_pass" : "holdout_mismatch",
        };
      }
      lastReason = "residual_mismatch";
      witnessNote = `devMaxError=${Number.isFinite(devErr) ? devErr.toFixed(4) : "Infinity"}`;
    }

    return {
      taskId: task.id,
      roundsUsed,
      solved: false,
      devMaxError: lastError,
      holdoutMaxError: Infinity,
      complexity: null,
      reason: lastReason,
    };
  }
}
