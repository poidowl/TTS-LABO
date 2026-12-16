/**
 * neon/solo02_kawaii/husky_fusion.mjs
 *
 * Neon Branch Release: Husky V8 Perfect Fusion
 * ("Dosshiri Chest Weight × Summit-Grade Clarity × Always-On Fused Strawberry Charm × ANC Sculpting")
 *
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame).
 *
 * Key innovations:
 *   1. Single Shared Vocal Tract (`evalTractDb`) for BOTH periodic harmonics and glottal chink breath
 *      — eliminates voice-vs-breath vocal-tract mismatch ("合体漏れゼロ").
 *   2. Always-On Petite Smiling Vocal Tract (`baseSmile: +3.6..3.8%`) fused directly into the low
 *      Dosshiri base (≤205 Hz) — zero 222 Hz register-switch seam.
 *   3. 28-Band Real-Calibrated Strawberry Halo (1.1-9.4 kHz F2/F3/F4 silk, 1.79 dB 28-band MAE vs real).
 *   4. Lively Real-Voice Onset Pounce (+0.65..0.72 st settling over 30 ms) + ANC Anti-Robot Sculpting
 *      (zero-phase 5-band split + 16 kHz full-pitch-span NLMS + 910 Hz piriform fossa notch).
 */

import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { bakeHusky } from "../../concepts/hanabi/husky_renderer.mjs";
import { renderHuskyV4, HUSKY_V3_PRESETS, HUSKY_V3_SR } from "../../concepts/hanabi/husky_v3.mjs";

export const FUSION_SR = HUSKY_V3_SR;

export const FUSION_PRESETS = Object.freeze({
  v8_fusion: HUSKY_V3_PRESETS.v8_fusion,
  v8_fusion_silk: HUSKY_V3_PRESETS.v8_fusion_silk,
});

export { bakeHusky };

/**
 * Renders a KOE1 v1 binary through Neon Husky V8 Perfect Fusion.
 * @param {Uint8Array} koeBytes
 * @param {string|object} [presetOrOpts="v8_fusion"]
 * @returns {{ samples: Float32Array, sr: number, sampleRate: number }}
 */
export function renderHuskyFusion(koeBytes, presetOrOpts = "v8_fusion") {
  return renderHuskyV4(koeBytes, presetOrOpts);
}

/**
 * End-to-end Japanese kana text -> Husky V8 Perfect Fusion 48 kHz PCM.
 * @param {string} kanaText
 * @param {object} [opts]
 * @param {string} [opts.preset="v8_fusion"]
 * @param {number} [opts.rate=0.88]
 */
export function synthHuskyFusion(kanaText, { preset = "v8_fusion", rate = 0.88 } = {}) {
  const srcKoe = synthSolo02(kanaText, { rate }).koe;
  const huskyKoe = bakeHusky(srcKoe);
  const rendered = renderHuskyFusion(huskyKoe, preset);
  return { ...rendered, koe: huskyKoe };
}

export {
  COMPLETE_AKINA_SR,
  COMPLETE_AKINA_PRESETS,
  bakeCompleteAkina,
  renderCompleteAkina,
  synthCompleteAkina,
} from "./complete_akina.mjs";
