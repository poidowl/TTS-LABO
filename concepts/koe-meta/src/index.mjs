/**
 * index.mjs — Koe Meta Architecture v0.6.0 Unified Clean-Room Barrel Export
 * 100% pure JavaScript, zero dependencies, 0 KB external audio, 0 KB neural weights.
 */

export {
  KOE_MAGIC,
  KOE_VERSION,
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
  encodeWavToKoe,
  parseKoeBytes,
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
  toHiragana,
  compileKoeScript
} from './koe_script.mjs';

export {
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
  tokenizeExpr,
  compileExpr
} from './expr_eval.mjs';

export {
  serializeKoe1ToText,
  inspectMetaKoeSchema,
  resolveMetaKoe,
  renderMetaKoeToWav,
  roundtripWavViaBedrockKoe1
} from './meta_koe.mjs';

export {
  decodeRiffWav,
  encodeRiffWav16
} from './wav_io.mjs';

import { renderKoeToWav } from './koe_codec.mjs';
import { transformKoeBytes } from './koe_shader.mjs';
import { resolveKoeScript } from './koe_resolver.mjs';

export function renderKoeScriptToWav(scriptText, voiceCssText = '', opts = {}) {
  const resolved = resolveKoeScript(scriptText, voiceCssText, opts);
  const shadedKoe = opts.shader ? transformKoeBytes(resolved.koeBytes, opts.shader) : resolved.koeBytes;
  const wav = renderKoeToWav(shadedKoe);
  return {
    ...resolved,
    koeBytes: shadedKoe,
    pcm: wav.pcm,
    sr: wav.sr
  };
}
