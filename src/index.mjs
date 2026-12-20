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
  synthCarbonKoe,
  renderKoeCarbon,
  wtwCarbon,
} from "./engines/carbon_koe.mjs";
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
  computeLagDiff,
  auditDiscrimination,
  formatDiscriminationMarkdown,
} from "./mirror_audit.mjs";
export { encodeWav, decodeWav, resampleTo, concatSamplesWithPause } from "./wav.mjs";
export { YATA_EAR_AXES_F79_F93, evaluateYataEarFalsifiers, exportYataEarPrecedentsJson } from "./yata_ear_bridge.mjs";
export {
  UNIFIED_GATE_DEFAULTS,
  evaluateUnifiedGate,
  evaluateCinderellaGate,
  evaluateFullEarGate,
  evaluateBroadcastAirGate,
  formatUnifiedGateReport,
} from "./unified_gate.mjs";
export {
  computeTimeAveragedBandMaeDb,
  auditRibFogAndBreathPop,
  auditBarcodeVacuum,
  auditPitchAwareMoraTiming,
  auditWaveformSparksAndSobriety,
  auditRayleighSpeckleTrap,
  auditCommonFateStreamLock,
  auditGlottalModulationLock,
  auditSubharmonicAndSyllabicLock,
  auditHarmonicPhaseDispersion,
  auditSpeakerIdentityAndElasticity,
  auditColloquialLandmarksAndPuddingTrap,
  auditBlindPhoneticIntelligibility,
  falsifiedEarBlindspotVariants,
  decimate48kTo24kAir,
  auditOnAir24kSurvival,
  auditOctaveYodelAndBoxChimera,
  measureActiveSpeechKWeightedLoudness,
  auditDialogueLoudnessDynamics,
  auditSpectralApparition1D,
  createSameMaeDecoyPair,
  evaluateCoreBlindspots,
} from "./core_blindspots.mjs";
export {
  textToExpectedPhoneticTokens,
  extractBlindCochlearFrames,
  decodeBlindPhoneticTokens,
  falsifiedBlindAsrVariants,
  computeLevenshteinPhoneticScore,
  evaluateBlindPhoneticAsr,
} from "./blind_phoneme_asr.mjs";
export {
  analyzeAuditoryFrontend,
  computeBasalModulationModel,
  computeProsodyAndSyllabicModel,
  computeHarmonicPhaseDispersionModel,
  computeSpeakerIdentityQuotient,
  computeAcousticLandmarkModel,
  computeFiveModels,
  inspectSingle,
  inspectPair,
  loadTo48kMono,
} from "../concepts/cinderella/ear/glassbox_ear.mjs";
export {
  classifyPairReport,
  triageBatch,
  buildSyntheticDemoBatch,
} from "../concepts/cinderella/ear/batch_triage.mjs";
export {
  makeLinkwitzRiley4,
  coupleParsevalGlottalSilk48k,
  renderKoeSynergy48k,
} from "../concepts/cinderella/ear/silk_coupler.mjs";
export {
  analyzeKoePhoneticRuns,
  warpKoePhoneticElastic,
  renderKoeElasticSynergy48k,
  falsifiedElasticVariants,
} from "../concepts/cinderella/ear/elastic_koe.mjs";
export {
  inspectColloquialKoeLandmarks,
  applyColloquialPhonologyKoe,
  falsifiedColloquialVariants,
} from "../concepts/cinderella/ear/colloquial_koe.mjs";
export {
  findPhonemicGeminateSpansKoe,
  prepareFullEarKoeScore,
  renderKoeFullEar48k,
  falsifiedCoreRendererVariants,
} from "../concepts/cinderella/ear/full_ear_koe.mjs";
export {
  inferCvSplitFromMaxiRows,
  inferPhraseAccentAndBoundary,
  reconstructUtterancesFromMaxiShards,
  trainGenesisProsodyModel,
  parseTextToAccentSkeleton,
  predictGenesisProsodyLine,
  falsifiedGenesisProsodyLearners,
} from "../concepts/cinderella/ear/genesis_prosody_learner.mjs";
export {
  parseMachineStatusMarkdown,
  pollRepositoryBus,
} from "./autonomy/repo_bus.mjs";
export {
  AUTOPILOT_CORPUS,
  AUTOPILOT_SPEEDS,
  applyFastSpeechCoarticulationKoe,
  BUILTIN_AUTOPILOT_PROPOSALS,
  generateParametricProposals,
  evaluateCorpusFullEar10Gates,
  evaluateFullEar10GateProposals,
  evaluateAutopilotProposals,
  runAutopilotCycle,
} from "./autonomy/core_autopilot.mjs";
export {
  computeLedgerEntryHash,
  runConstitutionalGuard,
} from "../tools/constitutional_guard.mjs";
export {
  HANABI_SR,
  HANABI_PRESETS,
  renderHanabi,
} from "../concepts/hanabi/hanabi_renderer.mjs";
export {
  HUSKY_V3_SR,
  HUSKY_V3_PRESETS,
  renderHuskyV3,
  renderHuskyV4,
} from "../concepts/hanabi/husky_v3.mjs";
export { parseKoeForHanabi } from "../concepts/hanabi/koe_v1_v2_bridge.mjs";
export {
  measurePredictabilityProfile,
  sculptVoiceWithAnc,
} from "../concepts/noise/anti_artifact.mjs";
export {
  FS01_SR,
  FS01_HOP,
  FS01_WIN,
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  buildFs01Bytes,
  parseFs01Bytes,
  encodeFs01,
  decodeFs01,
} from "../neon/fs01/fs01_codec.mjs";
export {
  DEMON_FS01_DEFAULTS,
  resolveDemonFs01,
  renderDemonFs01,
  synthesizeDemonFs01,
} from "../neon/demon/demon_fs01_resolver.mjs";
export { synthChimera01 };
export { synthSolo02, SOLO02_SR } from "./engines/solo02.mjs";
export { synthGrok, GROK_ENGINES, resolveGrokEngine, formatGrokEngines } from "./grok.mjs";
