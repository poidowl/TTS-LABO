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
  DEFAULT_VOICELAWS_PATH,
  DEFAULT_LAWBOOK_PATH,
  DEFAULT_VESSEL_PATH,
  HIDAMARI_VESSEL_PATH,
  loadDefaultVoiceLaws,
  loadDefaultLawBook,
  loadDefaultVessel,
  loadHidamariVessel,
  resolveQuickstartLawBook,
  resolveQuickstartVessel,
  listBuiltinVoices,
  speakGenesis,
  fitLocalVoice,
  discoverQuickstartLaws,
} from "./engine.mjs";

export {
  FS01_SR,
  FS01_HOP,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  FS01_ATOMS,
  FS01_RES_BANDS,
  compileFramesToFs01_132,
  renderFs01Sparkless,
} from "./fs01_vocalizer.mjs";

export {
  STANDALONE_FILES,
  packStandaloneGenesis,
} from "./pack.mjs";
