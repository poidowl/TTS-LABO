/**
 * neon/fs01/akina_fs01_tts.mjs
 *
 * Complete Akina V27.2 — Zero-Dependency Pure-JS Open-Air Perceptual FS01 TTS.
 *
 * Architecture:
 *   Japanese kana text
 *     -> Open-Air Akina vocal-tract synthesis (V26 Pure-Linear Cream + unlocked 1.5-10 kHz
 *        full-band projection & Akina breath-leak resonance "息漏れ響き")
 *     -> Perceptual-Weighted FS01 Greedy 10-Atom + 12-Residual Extraction (52 B / 10 ms hop)
 *        (strips DSP/filterbank artifacts naturally while preserving vocal openness & F2/F3!)
 *     -> Standard unmodified FS01 OLA decoder (bit-compatible with Astra concepts/astra/fs01/free.py).
 *
 * Verified repository metrics (Test F / default v27_2_fs01_akina):
 *   - MIMI-0.1 SOLO audit: PASS (0 violations)
 *   - AirCaress: 78-79%, zero electric clicks (maxDiff ~ 0.078)
 *   - ERLE waterfall: erleLow ~ 16.6-18.2 dB -> erleAir ~ 4.1-4.8 dB (drop 12.5-13.4 dB,
 *     matching Real akina_fb_1's 11.9 dB waterfall and beating KOE1 V26's 13.6 dB low clarity!)
 */

import {
  COMPLETE_AKINA_PRESETS,
  synthCompleteAkina,
} from "../solo02_kawaii/complete_akina.mjs";
import {
  FS01_SR,
  encodeFs01,
  decodeFs01,
} from "./fs01_codec.mjs";

export const AKINA_FS01_SR = FS01_SR;

const v26Base = COMPLETE_AKINA_PRESETS.v26_akina_cream;

// Open-Air base vocal-tract preset: unlocks 1.5-10 kHz projection & Akina breath-leak resonance
// so FS01's 10 free atoms carry both Dosshiri chest warmth and airy full-band openness.
const OPEN_AIR_BASE = Object.freeze({
  ...v26Base,
  id: "v26_open_air_source",
  airAbsorbHz: 17500,
  airBusScale: 1.24,
  chinkBreathCore: 0.30,
  chinkBreathEdge: 0.86,
  tractEq28: Object.freeze(
    v26Base.tractEq28.map((v, idx) => {
      if (idx < 14) return v;
      if (idx < 18) return v + 2.2;  // 1.5 - 2.8 kHz vocal projection / F2-F3 clarity
      if (idx < 22) return v + 4.2;  // 2.8 - 5.0 kHz crisp vocal openness
      return v + 6.5;                // 5.0 - 11 kHz full-band silk halo
    })
  ),
});

export const AKINA_FS01_PRESETS = Object.freeze({
  v27_2_fs01_akina: Object.freeze({
    id: "v27_2_fs01_akina",
    label: "V27.2 ★ FS01 Complete Akina（抜け解放 × 聴覚重み10アトム＋薄残差）",
    sourcePreset: OPEN_AIR_BASE,
    perceptualWeight: true,
    atomsOnly: false,
    residualScale: 0.72,
  }),
  v27_2_fs01_open: Object.freeze({
    id: "v27_2_fs01_open",
    label: "V27.2 FS01 Open（抜け解放 × 標準FS01往復・フル残差）",
    sourcePreset: OPEN_AIR_BASE,
    perceptualWeight: false,
    atomsOnly: false,
    residualScale: 1.0,
  }),
  v27_2_fs01_pure10: Object.freeze({
    id: "v27_2_fs01_pure10",
    label: "V27.2 FS01 純10アトム（残差OFF・原音ノイズレス質感）",
    sourcePreset: OPEN_AIR_BASE,
    perceptualWeight: true,
    atomsOnly: true,
    residualScale: 0.0,
  }),
});

function normalizePcm(pcm) {
  const out = new Float32Array(pcm.length);
  let sq = 0;
  let cnt = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (Math.abs(v) > 2e-4) { sq += v * v; cnt++; }
  }
  const rms = Math.sqrt(sq / Math.max(1, cnt));
  let gain = rms > 1e-7 ? 0.152 / rms : 1.0;
  let pk = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.86) gain *= 0.86 / pk;
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

/**
 * Render a standalone 52 B/hop FS01 binary score to normalized 48 kHz mono Float32Array PCM.
 */
export function renderAkinaFs01(fs01Bytes, preset = "v27_2_fs01_akina", decodeOpts = {}) {
  const opts = typeof preset === "string"
    ? (AKINA_FS01_PRESETS[preset] || AKINA_FS01_PRESETS.v27_2_fs01_akina)
    : { ...AKINA_FS01_PRESETS.v27_2_fs01_akina, ...preset };

  const raw = decodeFs01(fs01Bytes, {
    atomsOnly: opts.atomsOnly,
    residualScale: opts.residualScale,
    ...decodeOpts,
  });
  const samples = normalizePcm(raw);
  return { samples, sr: FS01_SR, sampleRate: FS01_SR };
}

/**
 * End-to-end Japanese kana text -> V27.2 FS01 Complete Akina (48 kHz PCM + 52 B/hop FS01 binary).
 */
export function synthAkinaFs01(kanaText, { preset = "v27_2_fs01_akina", rate = 0.88, decodeOpts = {} } = {}) {
  const opts = typeof preset === "string"
    ? (AKINA_FS01_PRESETS[preset] || AKINA_FS01_PRESETS.v27_2_fs01_akina)
    : { ...AKINA_FS01_PRESETS.v27_2_fs01_akina, ...preset };

  const base = synthCompleteAkina(kanaText, { preset: opts.sourcePreset, rate });
  const fs01 = encodeFs01(base.samples, { perceptualWeight: opts.perceptualWeight });
  const rendered = renderAkinaFs01(fs01, opts, decodeOpts);
  return { ...rendered, fs01, koe: base.koe };
}
