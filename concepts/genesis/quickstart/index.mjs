/**
 * Public exports for the zero-dependency instant-speak Genesis Quickstart package.
 */
export {
  DEFAULT_SENTENCE,
  DEFAULT_SENTENCE_KANA,
  normalizeQuickstartText,
} from "./reading.mjs";

export {
  PRESET_DIR,
  DEFAULT_LAWBOOK_PATH,
  DEFAULT_VESSEL_PATH,
  loadDefaultLawBook,
  loadDefaultVessel,
  resolveQuickstartLawBook,
  resolveQuickstartVessel,
  listBuiltinVoices,
  speakGenesis,
  fitLocalVoice,
  discoverQuickstartLaws,
} from "./engine.mjs";

export {
  STANDALONE_FILES,
  packStandaloneGenesis,
} from "./pack.mjs";
