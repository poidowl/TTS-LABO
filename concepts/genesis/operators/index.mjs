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
  CAVITY_REF_HZ,
  CAVITY_LOG_PERIOD,
  CAVITY_OMEGA0,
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

export { CANONICAL_GESTURES, TrajectoryOp, buildTrajectoryFromVesselPlan } from "./utterance.mjs";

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

export {
  VESSEL_SCHEMA,
  N_CAVITY_MODES,
  logitShift,
  contourP1,
  contourP2,
  endingTailBasis,
  VesselOp,
  BUILT_IN_VESSELS,
  resolveVessel,
  auditVesselPrivacy,
  extractPersonaVessel,
  vesselDistance,
} from "./vessel.mjs";

export {
  VESSEL_FLOW_SCHEMA,
  VesselTangent,
  VesselFlowOp,
  BUILT_IN_FLOWS,
  evalFlowEnvelope,
  auditVesselFlowPrivacy,
  resolveVesselFlow,
  extractVesselFlow,
} from "./vessel_flow.mjs";
