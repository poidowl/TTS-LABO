/**
 * Public exports for TTS — Thinking Theory Synthesis / 思考理論合成
 * (`concepts/genesis/cognition`). Extends Genesis from acoustic vocalization
 * laws to non-commutative problem-solving thought laws discovered from human
 * + multi-LLM struggle records.
 */

export {
  NOEME_IDS,
  CONSTRUCTIVE_NOEMES,
  PATHOLOGICAL_NOEMES,
  NOEME_INDEX,
  NOEME_SPECS,
  getNoemeSpec,
  formatNoemeSequence,
  noemeArticulatoryVector,
  scrubHygieneText,
  hasHygieneViolation,
} from "./noemes.mjs";

export {
  COGNITIVE_VESSEL_SCHEMA,
  SYNDROME_KEYS,
  GATE_KEYS,
  EPISTEMIC_FEATURE_NAMES,
  EpistemicState,
  EpistemicOperator,
  epistemicCommutator,
  goodhartCurvature,
  detectGoodhartDivergence,
  CognitiveVessel,
  auditCognitiveVessel,
  BUILT_IN_COGNITIVE_VESSELS,
} from "./epistemic_algebra.mjs";

export { mineTtsLaboCorpus } from "./corpus_miner.mjs";

export {
  THOUGHT_LAWBOOK_SCHEMA,
  MAX_THOUGHT_RULES,
  MAX_THOUGHT_BYTES,
  auditThoughtLawBook,
  ThoughtRule,
  ThoughtLawBook,
  induceNaiveImitationLaws,
  discoverThoughtLaws,
} from "./law_inducer.mjs";

export {
  transitionToVector,
  NeuralNoemePolicy,
  verifyNeuralGradientsFiniteDiff,
  trainNeuralNoemePolicy,
} from "./neural_policy.mjs";

export { createCodingChallenges } from "./coding_arena.mjs";
export { GenesisCodingAgent } from "./coding_agent.mjs";
export {
  buildAcousticGenesisCritique,
  runCognitiveFeasibilityStudy,
} from "./ablation_lab.mjs";

export {
  normalizeModulePath,
  parseModuleImports,
  instrumentJsModuleSource,
  compileInstrumentedWorkspace,
  analyzeWorkspaceExecutionPaths,
} from "./trace_calculus.mjs";

export {
  createUnfamiliarMultiFileWorkspaces,
  buildWitnessRegressionTest,
  synthesizeWorkspaceRepair,
  UnificationCodingAgent,
  runExecutionPathUnificationStudy,
} from "./unfamiliar_ug_arena.mjs";

export {
  buildThoughtLawSystemPrompt,
  LawGuidedLlmCodingAgent,
} from "./llm_bridge.mjs";

export {
  DEFAULT_CLEAN_CONTROL_SYNDROMES,
  witnessToTransitions,
  evolveLawBookFromWitnesses,
} from "./witness_evolver.mjs";

export {
  HISTORICAL_GIT_SPECIMENS,
  runPrequentialGitTimeMachineStudy,
  auditExternalRepository,
} from "./git_time_machine.mjs";

export {
  stripCommentsAndStrings,
  isIdempotentTeardownTry,
  auditSourceContent,
} from "./polyglot_auditor.mjs";

export {
  healSingleSpineSource,
  createSingleSpineHealingBenchmarks,
  runSingleSpineHealingStudy,
  runThreeVolleySalvo,
} from "./single_spine_surgeon.mjs";

export {
  EXECUTABLE_NOEME_SCHEMA,
  PRIMITIVE_OPERATOR_BASIS,
  PRIMITIVE_OP_MAP,
  buildTotalityFalsifierSuite,
  isVectorFinite,
  maxAbsDiffVectors,
  evaluateMaxErrorOnCohort,
  canonicalizeSsaSteps,
  compileSsaProgram,
  computeProgramComplexity,
  profileOperatorInvariants,
  ExecutableNoemeRegistry,
  buildTargetContext,
  extractCandidateFeatures,
  FrozenProgramScorer,
  createFrozenProgramScorer,
  FrozenHorizonSynthesizer,
  distillTrajectoryToNoeme,
  detectBasisInexpressibility,
  inventNewNoeme,
} from "./noeme_inventor.mjs";

export {
  createDiscoveryCurriculum,
  createUnseenHorizonBenchmarks,
  buildRecursiveNoemeGenerations,
  runRecursiveHorizonStudy,
  runSurgicalNoemeAblation,
  FrozenLlmHorizonAgent,
} from "./horizon_arena.mjs";

export {
  computeTheoreticalHorizonGain,
  runBranchingDilutionFalsifier,
  runLeakyAbstractionCompoundingFalsifier,
  runIncompressibilityWallFalsifier,
  runChapter2FalsificationSuite,
  runGenesisCognitionChapter2,
} from "./collapse_falsifier.mjs";

export {
  NOEME_VM_SCHEMA,
  NOEME_VM_OPCODES,
  evalScalarBytecode,
  formatScalarBytecode,
  compileFoldScanVm,
  compileBidirReduceVm,
  isStrictlyMonotonePsi,
  compileMonotoneRootVm,
  matchingFoldPrograms,
  synthesizeFromRawBytecode,
  refQuadDragRootExact,
  refBellmanHorizonRegret,
  runRawBytecodeGenesisStudy,
} from "./noeme_vm.mjs";

export {
  DYCK_AUDITOR_SCHEMA,
  stripCommentsAndStringsV2,
  computeDyckBraceSpans,
  auditSourceWithDyckNoemes,
  auditRepositoryWithDyckNoemes,
  auditOwnCognitionPalm,
  runChomskyDyckCodeStudy,
} from "./dyck_code_noemes.mjs";

export {
  ADVERSARIAL_VERIFIER_SCHEMA,
  buildStaticGateTrojans,
  AdversarialCegivVerifier,
  runTrojanVsCegivStudy,
} from "./adversarial_verifier.mjs";

export {
  CHAPTER3_SCHEMA,
  WUKONG_INSCRIPTION,
  forgeWukongFingerMark,
  runGodelFingerDiagonalizationTower,
  discoverVerifiedAlgebraicQuotientLaws,
  runMetaDistilledTier4Study,
  runGenesisCognitionChapter3,
} from "./godel_finger_lab.mjs";

export { distinguish, inferScanCandidates, runHodokuStudy } from "./hodoku.mjs";
export { auditHistorySplits, crossHistorySplits } from "./hodoku_history.mjs";
export { compileYamato, runYamato, YAMATO } from "./yamato.mjs";
export { voiceOrView, fudaTrial, fudaSource, fudaSign, fudaWord, fudaScene, auditFuda } from "./yamato_cases.mjs";
export { nareri } from "./nareri.mjs";
export { runHoshi, learnQuestions, generateQuestions, ask, hear } from "./hoshi.mjs";
export { makeTsugeruTrial, tsugeru } from "./tsugeru.mjs";
export { runHibiki, prepareHibiki } from "./hibiki.mjs";
export { studyHibiki } from "./hibiki_study.mjs";
export { planTameshi, runTameshi, tameshiTasks } from "./tameshi.mjs";
export { reviewTameshi } from "./tameshi_review.mjs";
export { kuniumi, tellShinwa, joinsEvidence } from "./shinwa.mjs";
export { compareGreek, askRho, readVerbs } from "./socrates.mjs";

export {
  GEN1_VOLATILE_SCHEMA,
  CONTINGENCY_SPECS,
  ACTION_NAMES_A,
  ACTION_NAMES_B,
  getGen1ParamCount,
  simulateVolatileEpisode,
  trainGen1VolatilePairs,
  extractGen1EmergentRecords,
  runGen1RegisterSweep,
  alignGen1WithYamatoPostHoc,
} from "./volatile_air_gen1.mjs";

export {
  DEKITA_ACOUSTICS_SCHEMA,
  REGIME_IDS,
  REGIME_JA,
  DOMAIN_IDS,
  BLIND_FEATURE_NAMES,
  loadOrphanVoiceModel,
  buildSecondaryVoiceModels,
  getPhysioRegimeSpecs,
  buildDekitaBlindCorpus,
  jacobiEigenSymmetric,
  computeEffectiveDimension,
  observeWaveformBlind,
  analyzeDimensionalityAndCoupling,
} from "./dekita_blind_acoustics.mjs";

export {
  DEKITA_DISCOVERY_SCHEMA,
  NOEME_PROSODY_IDS,
  READABLE_NOEME_SPECS,
  verifyProsodyAutoencoderGradients,
  trainUnsupervisedProsodyAutoencoder,
  projectToReadableNoemes,
  discoverReadableProsodyRules,
  classifyWithReadableNoemes,
  evaluateYamatoProsodyHypotheses,
} from "./dekita_rule_discovery.mjs";

export {
  DEKITA_REEXEC_SCHEMA,
  READABLE_REGIME_CODES,
  BROAD_MOVEMENT_TARGETS,
  applyReadableNoemeOperators,
  compareAkinaBaselines,
  runProsodyTransferSuite,
  runProsodyAblationSuite,
} from "./dekita_akina_reexec.mjs";

export {
  SECOND_EXPEDITION_SCHEMA,
  runSecondGalacticExpedition,
  formatSecondExpeditionSummary,
  renderSecondExpeditionHtml,
} from "./dekita_expedition.mjs";

export {
  MANZAI_THROAT_SCHEMA,
  MANZAI_NOEME_IDS,
  DUO_SEAT_SPECS,
  normalizeManzaiKana,
  buildManzaiDuoVessels,
  generateKeihanFrames,
  applyDuoVesselToFrames,
  buildNoriPivotFlow,
  applyManzaiNoemeOperators,
  buildKkr1ClockAndMouths,
  synthesizeManzaiTurn,
  compareFs01VsDm02OnSeat,
  renderManzaiExchange48k,
} from "./manzai_duo_throat.mjs";

export {
  MANZAI_DISCOVERY_SCHEMA,
  MANZAI_DOMAIN_IDS,
  MANZAI_ACT_IDS,
  MANZAI_ACT_JA,
  MANZAI_FEATURE_NAMES,
  READABLE_MANZAI_CODES,
  READABLE_MANZAI_NOEME_SPECS,
  projectToReadableManzaiNoemes,
  NOVEL_MANZAI_PREDICTIONS,
  generateBlindManzaiCorpus,
  observeManzaiTurnPairBlind,
  analyzeManzaiDimensionalityAndCoupling,
  verifyManzaiAutoencoderGradients,
  classifyManzaiWithBlindModel,
  discoverManzaiNoemes,
  classifyLegacyKeywordAct,
  inferManzaiNoemesFromDiscourse,
  auditManzaiWithYamatoPostHoc,
} from "./manzai_blind_discovery.mjs";

export {
  MANZAI_EXPEDITION_SCHEMA,
  MANZAI_SKITS,
  encodeFs01ZeroRleBase64,
  decodeFs01ZeroRleBase64,
  runManzaiDuoGenesisStudy,
  buildManzaiAuditionBundle,
  formatManzaiDuoSummary,
} from "./manzai_expedition.mjs";

