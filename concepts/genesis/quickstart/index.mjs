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
  DEFAULT_GVOX_PATH,
  DEFAULT_LAWBOOK_PATH,
  DEFAULT_VESSEL_PATH,
  HIDAMARI_VESSEL_PATH,
  loadDefaultVoiceLaws,
  loadDefaultLawBook,
  loadDefaultVessel,
  loadHidamariVessel,
  resolveQuickstartLawBook,
  resolveQuickstartVessel,
  resolveQuickstartVoiceLaws,
  listBuiltinVoices,
  speakGenesis,
  fitLocalVoice,
  discoverQuickstartLaws,
  executeLawBookProgram,
  listDiscoveryDomains,
} from "./engine.mjs";

export {
  DISCOVERY_DOMAINS,
  createCoupledOscillatorDomain,
  createDiscoveryDomain,
  defaultEpisodesForDomain,
  GBC_SCHEMA,
  GBC_OP,
  packInsn,
  unpackInsn,
  createGbcProgram,
  serializeGbcProgram,
  deserializeGbcProgram,
  createGbcVmState,
  resetGbcVmState,
  execGbcStep,
  disassembleGbc,
  decompileGbcRule,
  decompileGbcToLawBook,
  compileSimpleRuleToGbc,
  discoverBytecodeLaws,
} from "../discovery/index.mjs";

export {
  GVOX_MAGIC,
  GVOX_VERSION,
  GVOX_QR_MAX_BYTES,
  GVOX_PREFIX,
  GVOX_ALPHABET,
  encodeGvoxSpell,
  decodeGvoxSpell,
  isGvoxSpell,
  encodeGvox,
  decodeGvox,
  auditGvoxBytes,
  breedGvox,
} from "./gvox.mjs";

export {
  BLOOD_PKG_DIR,
  DEFAULT_GVOX_PRESET_PATH,
  getDefaultBloodBinaryPath,
  findBloodBinary,
  getBloodStatus,
  ensureBloodBinaryBuilt,
  runBloodTests,
  runBloodCommand,
  speakWithBlood,
  decodeFs01WithBlood,
  discoverWithBlood,
  verifyWithBlood,
} from "./blood_bridge.mjs";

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
  observePcm10ms,
  alignTranscriptHsmm,
  transportVoiceLawsByVessel,
  adaptVoiceLaws,
  auditVoiceLaws,
} from "./voicelaws_fit.mjs";

export {
  generateWithPhonology,
} from "./phonology.mjs";

export {
  STANDALONE_FILES,
  packStandaloneGenesis,
} from "./pack.mjs";
