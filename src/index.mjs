import { synthChimera01 } from "./engines/chimera01.mjs";
export { synthKuda, KUDA_PRESETS } from "./engines/kuda.mjs";
export { synthesize as synthHikkoshi, PRESETS as HIKKOSHI_PRESETS } from "./engines/hikkoshi.mjs";
export { makeHitofude as synthKusanagi, PRESETS as KUSANAGI_PRESETS, SR as KUSANAGI_SR } from "./engines/hitofude.mjs";
export {
  synthHaruko,
  HARUKO_PRESETS,
  HARUKO_SR,
  makeHarukoRng,
  normalizeJapaneseToHiragana,
} from "./engines/haruko.mjs";
export {
  synthAkina,
  AKINA_PRESETS,
  AKINA_SR,
  makeAkinaRng,
  normalizeAkinaTextToHiragana,
} from "./engines/akina.mjs";
export {
  evaluateAkinaHusky,
  measureChirimenVibrato,
  measureHuskyAirAndTailExhale,
  formatAkinaAuditMarkdown,
} from "./akina_husky_audit.mjs";
export {
  synthKarui,
  KARUI_PRESETS,
  KARUI_SR,
  toHiragana as karuiToHiragana,
} from "./engines/karui.mjs";
export {
  analyzeClearVoiceKoe,
  applyClearVoiceKoeShader,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
} from "./neon_clear_koe.mjs";
export { synthBioReference, makeBioRng } from "./bio_ref.mjs";
export { renderKoeCarbon, wtwCarbon, synthCarbonKoe } from "./engines/carbon_koe.mjs";
export { measureAirCaress1D } from "./air_caress.mjs";
export { evaluateMimi01 } from "./mimi_audit.mjs";
export { measureCrossBandLink1D, splitCrossBandLr4 } from "./cross_band_link.mjs";
export {
  FLIGHT_8_LINES,
  VOICED_ERB_GRID,
  VOICED_HZ_GRID,
  hzToErbFlight,
  erbToHzFlight,
  jacobiEigenSymmetric,
  computeSvdStatsFromShapeRows,
  computeWeight2DirSharePct,
  extractFlightShapeFromSamples,
  measureVowelSobriety,
  measureFlightVowelSvd,
  measureFlightFromKoeBytes,
  evaluateFlight8Corpus,
} from "./vowel_svd_flight.mjs";
export { PD_REF, evaluate10Axes, formatLabReport, fwhmMatch, downsample24k } from "./filter1d.mjs";
export { analyzeLagRgb, summarizeLagRgb, WORK_SR } from "./lag_rgb.mjs";
export {
  DEFAULT_PROTOCOL,
  extractZeroFftInvariants,
  evaluateMirror16,
  evaluatePreListeningGate,
  computeLagDiff,
  auditDiscrimination,
  formatDiscriminationMarkdown,
} from "./mirror_audit.mjs";
export { encodeWav, decodeWav, resampleTo, concatSamplesWithPause } from "./wav.mjs";
export { YATA_EAR_AXES_F79_F93, evaluateYataEarFalsifiers, exportYataEarPrecedentsJson } from "./yata_ear_bridge.mjs";
export { UNIFIED_GATE_DEFAULTS, evaluateUnifiedGate, formatUnifiedGateReport } from "./unified_gate.mjs";
export { synthChimera01 };
export { synthSolo02, SOLO02_SR } from "./engines/solo02.mjs";
export { synthGrok, GROK_ENGINES, resolveGrokEngine, formatGrokEngines } from "./grok.mjs";

export * from "./carbon_v070_index.mjs";

export * from "./koe2_coupled_phase_gestures.mjs";

export {
  compute960DftPower,
  measureTreblePeaks24k,
  traceTrebleCrossings24k,
  auditKoe2WithAstraPeaks,
  compareSub10msPhaseOffsetEffect,
} from "./astra_peaks_trace.mjs";

export {
  measureWindowErbSpectralMaeDb24k,
  synthSubPulseNoteGesture24k,
  runIdea30And31SubPulseNoteDelayExperiment,
  measureTrajectoryJerkAndBoundaryJumps,
  reconstructFrom10msKnots,
  runIdea32ArticulatoryJerkAndHermiteExperiment,
  encodeKoe1UnvoicedLookahead36B,
  decodeKoe1UnvoicedLookahead36B,
  renderKoeToWavWithUnvoicedLookahead,
  runIdea33UnvoicedLookaheadExperiment,
} from "./astra_backup_experiments.mjs";

export {
  KOE3_MAGIC,
  KOE3_VERSION,
  N_ERB64,
  N_PAR16,
  N_HARM24,
  N_PROG5,
  VOWEL_LABELS,
  buildErbGrid64,
  evalHarmonicTiltAtHz,
  decomposeFrequencyIntensityDiff64,
  evalConditionedVowelPhaseDiff,
  extractWavToKoe3,
  composeCycleTotalEnvelope64,
  renderKoe3ToWav,
  swapKoe3Layers,
  transplantKoe3Persona,
  encodeKoe3Binary,
  decodeKoe3Binary,
} from "./koe3_persona.mjs";

export {
  DEFAULT_CARBON_KOE3_STAGE,
  DEFAULT_NEON_AUDIT_STAGE,
  DEFAULT_ASTRA_RENDER_STAGE,
  auditKoe3SignalPair,
  runWorkbenchVoicePipeline,
  makeKoe3AdversarialSuite,
  runKoe3CommonBenchmark,
  formatKoe3CommonScorecardMarkdown,
} from "./koe3_common_bench.mjs";

export {
  JIDOU_SR,
  JIDOU_FRAME_SAMPLES,
  JIDOU_HOP_SAMPLES,
  JIDOU_N_FFT,
  JIDOU_N_BINS,
  JIDOU_N_ERB,
  JIDOU_F_MIN,
  JIDOU_F_MAX,
  JIDOU_PACKET_BYTES,
  JIDOU_PHYSICS,
  ERB_BANK,
  JIDOU_CANON_PHONES,
  hzToErbRate,
  erbRateToHz,
  stepCriticallyDamped,
  fftInPlace,
  resampleTo16k,
  estimateFrameHarmonicityAndF0,
  demodulateTrueSpectralEnvelope,
  projectLogSpectrumToErb24,
  centerErbPassband,
  synthCanonicalErbTemplate,
  warpErbRowFant,
  invertTwoAxisVessel,
  extractJidouFrontend,
  packJidou12B,
  unpackJidou12B,
  runJidouSemimarkovDp,
  phonesToHiragana,
  resynthesizeFromJidou12B,
  evaluateMimiJidou,
  synthJidouPhysiologicalUtterance,
  makeJidouNonSpeechSuite,
  runMimiJidouBenchmark,
  formatMimiJidouBenchmarkMarkdown,
  auditJidouBlindSpots,
  formatJidouBlindSpotOracleMarkdown,
} from "./mimi_jidou.mjs";
