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
  HIDAMARI_VESSEL_PATH,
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
  ORPHAN_SR,
  ORPHAN_PROFILE,
  scoreOrphanKoe1,
  renderOrphanCrystal48k,
} from "./orphan_crystal.mjs";

export {
  STANDALONE_FILES,
  packStandaloneGenesis,
} from "./pack.mjs";
