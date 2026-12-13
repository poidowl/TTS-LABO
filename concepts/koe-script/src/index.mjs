/**
 * index.mjs — koe-script v0.8.0 Unified Clean-Room Barrel Export (Air Tracer × KoeScript × Inverse Acoustics × KOE1 v2)
 * 100% pure JavaScript, zero dependencies, 0 KB external audio, 0 KB neural weights.
 */

export {
  KOE_MAGIC,
  KOE_LEGACY_VERSION,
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
  evalConsonantLocusHz,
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
  C_SOUND_CM_S,
  N_ORAL_CELLS,
  N_NASAL_CELLS,
  N_PIRI_CELLS,
  VOWEL_TUBE_TARGETS,
  CONSONANT_GESTURES,
  solveLaryngealRegister,
  computeVocalTractAreas,
  AirTracerTube,
  compileAirGesturePlan,
  traceGesturePlanToAudio,
  traceSpeechToWav,
  measureTubeResonances,
  evaluateAirTraceDiagnostics,
  measureWindowCentroidHz,
  analyzeAirTracerBoundaryAndTiming
} from './air_tracer.mjs';

export {
  resamplePcmHermite,
  solveWakitaTubeAreas,
  estimateSpeakerAnatomy,
  invertWavToVocalTract,
  retraceVocalTractMotion,
  inverseAirTraceWavToWav
} from './inverse_acoustics.mjs';

export {
  traceCompiledKoeScript,
  resolveKoeScriptWithAir
} from './koe_air_bridge.mjs';

export {
  decodeRiffWav,
  encodeRiffWav16
} from './wav_io.mjs';

import { renderKoeToWav } from './koe_codec.mjs';
import { transformKoeBytes } from './koe_shader.mjs';
import { resolveKoeScript } from './koe_resolver.mjs';
import { resolveKoeScriptWithAir } from './koe_air_bridge.mjs';
import { encodeRiffWav16 } from './wav_io.mjs';

/**
 * Unified KoeScript -> WAV + KOE1 v2 pipeline.
 *   opts.engine = 'air' (default: Direct 55kHz 24-cell Air Tracer .wav; passes through KOE1 v2 if opts.shader is active)
 *   opts.engine = 'air-koe1' (Air Tracer -> KOE1 v2 -> Voice Renderer .wav)
 *   opts.engine = 'resolver' (v0.7 Pole-Zero Spectral Resolver -> KOE1 v2 -> Voice Renderer .wav)
 */
export function renderKoeScriptToWav(scriptText, voiceCssText = '', opts = {}) {
  const engine = opts.engine || 'air';
  const hasShader = Boolean(opts.shader && Object.keys(opts.shader).length > 0);

  if (engine === 'resolver' || engine === 'legacy') {
    const resolved = resolveKoeScript(scriptText, voiceCssText, opts);
    const shadedKoeBytes = hasShader ? transformKoeBytes(resolved.koeBytes, opts.shader) : resolved.koeBytes;
    const wav = renderKoeToWav(shadedKoeBytes);
    const wavBytes = encodeRiffWav16(wav.pcm, wav.sr);
    return {
      ...resolved,
      engine: 'resolver',
      koeBytes: shadedKoeBytes,
      shadedKoeBytes,
      pcm: wav.pcm,
      sr: wav.sr,
      wavBytes
    };
  }

  const traced = resolveKoeScriptWithAir(scriptText, voiceCssText, opts);
  if (hasShader || engine === 'air-koe1') {
    const shadedKoeBytes = hasShader ? transformKoeBytes(traced.koeBytes, opts.shader) : traced.koeBytes;
    const wav = renderKoeToWav(shadedKoeBytes);
    const wavBytes = encodeRiffWav16(wav.pcm, wav.sr);
    return {
      ...traced,
      engine: 'air-koe1',
      directPcm: traced.pcm,
      koeBytes: shadedKoeBytes,
      shadedKoeBytes,
      pcm: wav.pcm,
      sr: wav.sr,
      wavBytes
    };
  }

  return {
    ...traced,
    engine: 'air',
    shadedKoeBytes: traced.koeBytes
  };
}
