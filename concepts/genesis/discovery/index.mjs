/**
 * Public exports for Genesis Generalized Law Discovery & Operator Execution
 * (`concepts/genesis/discovery`, schema `genesis.lawbook.v1`).
 */

export {
  MAX_EXPR_LENGTH,
  MAX_AST_NODES,
  MAX_CONST_ABS,
  parseLawExpr,
  parsePredicateExpr,
} from "./expr.mjs";

export {
  LAWBOOK_SCHEMA,
  MAX_LAWBOOK_RULES,
  MAX_LAWBOOK_BYTES,
  auditLawBook,
  defineDomain,
  LawRule,
  LawBook,
  GenesisDiscoveryEngine,
} from "./core.mjs";

export {
  assertLoopbackEndpoint,
  AlgebraicProposer,
  LoopbackLlmProposer,
} from "./proposers.mjs";

export {
  VOCAL_FEATURES,
  VOCAL_GENERATORS,
  DEFAULT_EAR_TRAIN_KANA,
  DEFAULT_EAR_HOLDOUT_KANA,
  parseKanaSegments,
  executeVocalLawBook,
  synthesizeWithVocalLawBook,
  buildObservationEpisode,
  createVocalLawDomain,
} from "./vocal_domain.mjs";

import {
  DEFAULT_EAR_HOLDOUT_KANA,
  DEFAULT_EAR_TRAIN_KANA,
  createVocalLawDomain,
} from "./vocal_domain.mjs";
import {
  COUPLED_DYNAMICS_FEATURES,
  COUPLED_DYNAMICS_GENERATORS,
  DEFAULT_DYNAMICS_HOLDOUT_EPISODES,
  DEFAULT_DYNAMICS_TRAIN_EPISODES,
  IDENTITY_DYNAMICS_OP,
  createCoupledOscillatorDomain,
  executeCoupledDynamicsLawBook,
} from "./dynamics_domain.mjs";

export {
  COUPLED_DYNAMICS_FEATURES,
  COUPLED_DYNAMICS_GENERATORS,
  IDENTITY_DYNAMICS_OP,
  DEFAULT_DYNAMICS_TRAIN_EPISODES,
  DEFAULT_DYNAMICS_HOLDOUT_EPISODES,
  createCoupledOscillatorDomain,
  executeCoupledDynamicsLawBook,
};

export {
  GBC_SCHEMA,
  GBC_MAGIC,
  GBC_MAX_INSNS,
  GBC_MAX_CONSTS,
  GBC_GUARD,
  GBC_OP,
  packInsn,
  unpackInsn,
  createGbcProgram,
  serializeGbcProgram,
  deserializeGbcProgram,
  createGbcVmState,
  resetGbcVmState,
  createGbcDualVmState,
  resetGbcDualVmState,
  execGbcStep,
  execGbcStepDual,
  disassembleGbc,
  decompileGuardWhen,
  decompileGbcRule,
  decompileGbcToLawBook,
  compileSimpleRuleToGbc,
  crossoverGbcPrograms,
  computeCoupledEpisodeDualGradient,
  discoverBytecodeLaws,
} from "./bytecode.mjs";

export {
  OPERATOR_ALGEBRA_SCHEMA,
  MAX_ALGEBRA_BYTES,
  UNIT_AXES,
  DIMENSIONLESS,
  EGraph,
  defineUnitDim,
  isDimensionless,
  dimsEqual,
  formatUnitDim,
  inferExprDimension,
  checkDimensionalConsistency,
  canonicalizeLawExpr,
  canonicalizePredicateExpr,
  simplifyLawBook,
  proveOperatorAxioms,
  auditOperatorAlgebra,
  inventMacroOperators,
} from "./algebra_forge.mjs";

export const DISCOVERY_DOMAINS = Object.freeze(["vocal_operators", "coupled_oscillator"]);

export function listDiscoveryDomains() {
  return [
    {
      name: "vocal_operators",
      description: "Japanese vocal operator algebra (prosody, rhythm, coarticulation, breath) with MIMI 0.1 & causal prefix falsifiers",
      modes: ["ear", "observation"],
    },
    {
      name: "coupled_oscillator",
      description: "Non-vocal 2-DOF nonlinear carriage + suspended payload pendulum control with energy, chatter, sway, and causality falsifiers",
      modes: ["default"],
    },
  ];
}

export function createDiscoveryDomain(domainName = "vocal_operators", opts = {}) {
  const name = String(domainName || "vocal_operators").trim();
  if (name === "vocal_operators") return createVocalLawDomain(opts);
  if (name === "coupled_oscillator") return createCoupledOscillatorDomain(opts);
  throw new Error(`Unknown discovery domain "${name}". Available: ${DISCOVERY_DOMAINS.join(", ")}`);
}

export function defaultEpisodesForDomain(domainName = "vocal_operators") {
  const name = String(domainName || "vocal_operators").trim();
  if (name === "vocal_operators") {
    return {
      train: DEFAULT_EAR_TRAIN_KANA.map((kana, i) => ({ id: `t${i}`, kana })),
      holdout: DEFAULT_EAR_HOLDOUT_KANA.map((kana, i) => ({ id: `h${i}`, kana })),
    };
  }
  if (name === "coupled_oscillator") {
    return {
      train: DEFAULT_DYNAMICS_TRAIN_EPISODES.map((ep) => ({ ...ep })),
      holdout: DEFAULT_DYNAMICS_HOLDOUT_EPISODES.map((ep) => ({ ...ep })),
    };
  }
  throw new Error(`Unknown discovery domain "${name}". Available: ${DISCOVERY_DOMAINS.join(", ")}`);
}

