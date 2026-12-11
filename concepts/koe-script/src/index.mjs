/**
 * index.mjs — koe-script v0.6.0 Unified Clean-Room Barrel Export
 * 100% pure JavaScript, zero dependencies, 0 KB external audio, 0 KB neural weights.
 */

export {
  KOE_MAGIC,
  KOE_VERSION,
  KOE_MIN_SAMPLE_RATE,
  KOE_MAX_SAMPLE_RATE,
  KOE_MAX_DURATION_SEC,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  FRAME_BYTES,
  HEADER_BYTES,
  VOICED_ERB_GRID,
  VOICED_HZ_GRID,
  AIR_ERB_GRID,
  AIR_HZ_GRID,
  hzToErb,
  erbToHz,
  erbBandwidthHz,
  expectedFftBinsPerAirBand,
  fftRadix2,
  encodeWavToKoe,
  parseKoeBytes,
  applyMasteringSoftLimiter,
  renderKoeToWav
} from './koe_codec.mjs';

export {
  KOE_SHADER_PRESETS,
  transformKoeBytes
} from './koe_shader.mjs';

export {
  DEFAULT_VOICE_STYLE,
  BUILTIN_VOICE_CSS,
  applyStyleDeclaration,
  parseVoiceCss,
  resolveCascadedStyle
} from './voice_css.mjs';

export {
  CONS_TIMING,
  normalizeJapaneseText,
  toHiragana,
  fujisakiGp,
  fujisakiGa,
  buildFujisakiPhraseModel,
  compileKoeScript
} from './koe_script.mjs';

export {
  KOE_DCT_MODES,
  projectErbToDctModes,
  reconstructErbFromDctModes,
  solvePhysiologyConstraints,
  resolveKeyframesToKoe,
  resolveKoeScript
} from './koe_resolver.mjs';

export {
  extractVoiceCssFromKoe,
  formatVoiceCssBlock,
  extractVoiceCssFromWav
} from './css_extractor.mjs';

export {
  decodeRiffWav,
  encodeRiffWav16
} from './wav_io.mjs';

import { renderKoeToWav } from './koe_codec.mjs';
import { transformKoeBytes } from './koe_shader.mjs';
import { resolveKoeScript } from './koe_resolver.mjs';
import { encodeRiffWav16 } from './wav_io.mjs';

export function renderKoeScriptToWav(scriptText, voiceCssText = '', opts = {}) {
  const resolved = resolveKoeScript(scriptText, voiceCssText, opts);
  const hasShader = opts.shader && Object.keys(opts.shader).length > 0;
  const shadedKoeBytes = hasShader ? transformKoeBytes(resolved.koeBytes, opts.shader) : resolved.koeBytes;
  const wav = renderKoeToWav(shadedKoeBytes);
  const wavBytes = encodeRiffWav16(wav.pcm, wav.sr);
  return {
    ...resolved,
    koeBytes: shadedKoeBytes,
    shadedKoeBytes,
    pcm: wav.pcm,
    sr: wav.sr,
    wavBytes
  };
}
