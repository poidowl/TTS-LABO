/**
 * Public exports for the Genesis Operator Algebra of Vocalization.
 */
export {
  SR,
  HOP,
  N_ENV,
  BIN_HZ,
  DC_CORNER_HZ,
  TILT_REF_HZ,
  AP_HZ,
  REF_F0_HZ,
  ENV_HZ,
  DEFAULT_VOICED_SIGMA,
  DEFAULT_VOCAL_LEVEL_DB,
  VACUUM,
  FrameOp,
  tiltBasisPos,
  sampleBinHz,
  evaluateEnv129,
  toGenesisFrame,
  describeState,
  composeOps,
} from "./algebra.mjs";

export { CANONICAL_GESTURES, TrajectoryOp } from "./utterance.mjs";

export {
  partitionFramePower,
  auditEnergyConservation,
  projectFs01_132,
  renderSparkless132,
  projectFs01_52,
  renderSparkless52,
  projectAkinaDm02,
  renderAkinaNeon,
  sparklessCycleModulatorRms,
  estimateLogPsdSlopeDbPerOct,
  compareProjectionKernels,
  spectralCentroidHz,
} from "./projections.mjs";

export {
  REF_NEUTRAL_TILT,
  REF_NEUTRAL_ST_SD,
  resampleTo48k,
  fitTiltAndGauge129,
  estimateBodyFromResidual129,
  analyzeHopToOperator,
  invertWaveformToOperators,
  extractSpeakerProfile,
  speakerOperator,
  relativeSpeakerOperator,
  speakerProfileDistance,
} from "./inverse.mjs";

