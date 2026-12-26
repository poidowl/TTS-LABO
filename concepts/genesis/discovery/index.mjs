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
