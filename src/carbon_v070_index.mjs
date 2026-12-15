/**
 * src/carbon_v070_index.mjs — TTS-LABO Carbon v0.7.0-carbon ("Bio-Acoustic, Musical & Formal Proofs Grand Orchestra")
 *
 * Re-exported from src/index.mjs. Note: the boom/drift/jitter sobriety meter of haruko_gap_audit.mjs is
 * exported as measureHarukoVowelSobriety so it does not collide with the Flight-SVD
 * measureVowelSobriety of vowel_svd_flight.mjs.
 */

import {
  areasToReflections,
  runRecurrentVocalTrax,
  evalWaveguideTransferExact,
  convolveWaveguideFrozenBlocks,
  synthAris22Pole2ZeroDecoder,
  measureGolfInterharmonicGap,
} from "./glassbox_pioneers_2026.mjs";

import {
  measureVowelSobriety as measureHarukoVowelSobriety,
  measureHarukoSobrietyAndGap,
} from "./haruko_gap_audit.mjs";

import {
  LEX_OPEN,
  LEX_CLOSE,
  KANJI_WORD_DICT,
  KANA_CONTENT_STEMS,
  annotateLexicalWords,
  splitCodeIdentifier,
  englishWordRuleG2P,
  englishCodeToPhoneticMorae,
  compileTextForKuda,
} from "./english_code_g2p.mjs";

import {
  BUNSHIN_CAST_PRESETS,
  CONSONANT_PROFILES,
  resolveBunshinCast,
  computeFastSpeechRatio,
  computeUltraSpeechRatio,
  warpFastPlateau,
  tokenizeJapaneseKana,
  compileKanaToPhaseKoe,
  formatPhaseKoeScript,
  expandPhaseKoeToArisFrames,
  speakKanaViaAstraAris,
  speakManzaiKuda,
  synthManzaiDuoDialogue,
  encodeWav16Bit,
} from "./astra_koe_aris_bridge.mjs";

import {
  HAYAKUCHI_BENCH_CORPUS,
  HAYAKUCHI_ANTIPATTERNS,
  REAL_WHISPER_CARBON_RESULTS,
  synthHayakuchiKudaCorpus,
  buildExpectedPhoneticTokens,
  extractBlindAcousticFrames,
  decodeWaveformPhoneticTokens,
  computeLevenshteinPhoneticScore,
  synthesizeWithAntiPattern,
  evaluateInteriorBoundaryClicks,
  evaluateHayakuchiAsrSample,
  runHayakuchiAsrBenchmark,
  formatHayakuchiAsrScorecardMarkdown,
} from "./hayakuchi_asr_bench.mjs";

import {
  formantsTo44CellAreas,
  speakKanaViaVocalTrax44,
} from "./vocaltrax_44_japanese.mjs";

import {
  applyDiffVoxMcAdamsFx,
} from "./diffvox_mcadams_fx.mjs";

import {
  decodeWavToMono24k,
  solveLevinsonDurbin,
  extractVoiceProfileGfmIaif,
  speakKanaWithClonedProfile,
} from "./gfm_iaif_wakita_cloner.mjs";

import {
  runPowerNormalizedVocalTraxWithProof,
  witnessUnnormalizedTimeVaryingEnergyGrowth,
  proveBiquadSchurCohnAndWcpg,
  verifyBorgEvenCosineNullSpace,
  simulateKirkham3ModeAttractor,
} from "./formal_dsp_proofs.mjs";

import {
  stepMindlinLabiumRk4,
  buildBirdMotorGestureScore,
  synthesizeMindlinBirdsong,
} from "./avian_syrinx_mindlin.mjs";

import {
  synthClarinetNote,
  synthShakuhachiNote,
  synthBrassLipReedNote,
  synthCelloBowedNote,
  synthesizePhysicalInstrumentShowcase,
  speakKanaWithPhysicalExciter,
} from "./physical_instruments.mjs";

export {
  areasToReflections,
  runRecurrentVocalTrax,
  evalWaveguideTransferExact,
  convolveWaveguideFrozenBlocks,
  synthAris22Pole2ZeroDecoder,
  measureGolfInterharmonicGap,
  measureHarukoVowelSobriety,
  measureHarukoSobrietyAndGap,
  LEX_OPEN,
  LEX_CLOSE,
  KANJI_WORD_DICT,
  KANA_CONTENT_STEMS,
  annotateLexicalWords,
  splitCodeIdentifier,
  englishWordRuleG2P,
  englishCodeToPhoneticMorae,
  compileTextForKuda,
  BUNSHIN_CAST_PRESETS,
  CONSONANT_PROFILES,
  resolveBunshinCast,
  computeFastSpeechRatio,
  computeUltraSpeechRatio,
  warpFastPlateau,
  tokenizeJapaneseKana,
  compileKanaToPhaseKoe,
  formatPhaseKoeScript,
  expandPhaseKoeToArisFrames,
  speakKanaViaAstraAris,
  speakManzaiKuda,
  synthManzaiDuoDialogue,
  encodeWav16Bit,
  HAYAKUCHI_BENCH_CORPUS,
  HAYAKUCHI_ANTIPATTERNS,
  REAL_WHISPER_CARBON_RESULTS,
  synthHayakuchiKudaCorpus,
  buildExpectedPhoneticTokens,
  extractBlindAcousticFrames,
  decodeWaveformPhoneticTokens,
  computeLevenshteinPhoneticScore,
  synthesizeWithAntiPattern,
  evaluateInteriorBoundaryClicks,
  evaluateHayakuchiAsrSample,
  runHayakuchiAsrBenchmark,
  formatHayakuchiAsrScorecardMarkdown,
  formantsTo44CellAreas,
  speakKanaViaVocalTrax44,
  applyDiffVoxMcAdamsFx,
  decodeWavToMono24k,
  solveLevinsonDurbin,
  extractVoiceProfileGfmIaif,
  speakKanaWithClonedProfile,
  runPowerNormalizedVocalTraxWithProof,
  witnessUnnormalizedTimeVaryingEnergyGrowth,
  proveBiquadSchurCohnAndWcpg,
  verifyBorgEvenCosineNullSpace,
  simulateKirkham3ModeAttractor,
  stepMindlinLabiumRk4,
  buildBirdMotorGestureScore,
  synthesizeMindlinBirdsong,
  synthClarinetNote,
  synthShakuhachiNote,
  synthBrassLipReedNote,
  synthCelloBowedNote,
  synthesizePhysicalInstrumentShowcase,
  speakKanaWithPhysicalExciter,
};
