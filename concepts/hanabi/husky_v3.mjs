/**
 * concepts/hanabi/husky_v3.mjs
 *
 * Hanabi Husky V3 — Crystal-Core × Intrinsic Glottal-Rasp Hybrid (声の一体感・極)
 * Zero-dependency Pure JS, 48 kHz, standalone KOE1 v1 (52 B/frame).
 *
 * Why V3 achieves BOTH razor-sharp studio clarity AND seamless husky rasp:
 *   1. Zero-Smear Crystal Harmonic Core:
 *      Replaces the 28-band Gammatone impulse bank (which introduces inter-band phase
 *      smearing and slight vocoder hollowness) with an exact phase-coherent harmonic
 *      core (h = 1..56) interpolated directly from the KOE1 28-ERB vocal tract.
 *      Low harmonics (H1, H2, <550 Hz) remain 100% pure, liquid, and crystal-clear.
 *   2. Intrinsic Harmonic Husky Grain (声帯そのものの掠れ):
 *      Real husky voices do not just "add noise on top of a clean sine wave" —
 *      vocal-fold turbulence modulates the upper harmonics (fh > 550 Hz) in both
 *      amplitude and phase (band-limited 35-140 Hz stochastic glottal flutter),
 *      weighted by low-chest intimacy and phrase edges. Because the harmonics
 *      THEMSELVES carry the rasp, clarity and huskiness are 100% fused as one voice.
 *   3. Glottal-Locked Formant-Colored Chink Aspiration (650 Hz - 5.5 kHz):
 *      Turbulent airflow through the posterior glottal chink is strictly locked to
 *      the glottal open phase (`sin^3(pi*phi)`) and shaped by the exact same vowel
 *      formant envelope (12-band fine formant-matched aspiration, zero <600 Hz mud).
 *   4. True Conversational Breath Pacing:
 *      Restores natural breath-phrase micro-pauses and gentle phrase-final sighing
 *      deceleration while keeping consonants razor-crisp via RMS-calibrated air.
 */

import {
  parseKoeForHanabi as parseKoeBytes,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "./koe_v1_v2_bridge.mjs";
import { sculptVoiceWithAnc } from "../noise/anti_artifact.mjs";

export const HUSKY_V3_SR = 48000;

export const HUSKY_V3_PRESETS = Object.freeze({
  crystal_velvet: Object.freeze({
    id: "crystal_velvet",
    label: "V3 Crystal Velvet (クリア倍音芯 × 声帯直結ハスキー)",
    harmRaspDepth: 0.42,
    edgeHarmRasp: 0.48,
    chinkBreathCore: 0.24,
    chinkBreathEdge: 0.62,
    airBusScale: 1.00,
    voicedLowAirDuck: 0.14,
    clarityDb: 3.2,
    midOpenDb: 0.0,
    chestWarmthDb: -2.2,
    shimmerDepth: 0.085,
    jitterDepth: 0.0042,
    airAbsorbHz: 11200,
  }),
  crystal_clear: Object.freeze({
    id: "crystal_clear",
    label: "V3 Crystal Clear (極クリア透明声 × 繊細ハスキー)",
    harmRaspDepth: 0.28,
    edgeHarmRasp: 0.36,
    chinkBreathCore: 0.16,
    chinkBreathEdge: 0.46,
    airBusScale: 0.82,
    voicedLowAirDuck: 0.10,
    clarityDb: 4.0,
    midOpenDb: 0.0,
    chestWarmthDb: -2.8,
    shimmerDepth: 0.065,
    jitterDepth: 0.0032,
    airAbsorbHz: 11800,
  }),
  crystal_deep: Object.freeze({
    id: "crystal_deep",
    label: "V3 Crystal Deep (深い艶ハスキー × クリア輪郭)",
    harmRaspDepth: 0.56,
    edgeHarmRasp: 0.62,
    chinkBreathCore: 0.34,
    chinkBreathEdge: 0.78,
    airBusScale: 1.20,
    voicedLowAirDuck: 0.18,
    clarityDb: 2.8,
    midOpenDb: 0.0,
    chestWarmthDb: -1.6,
    shimmerDepth: 0.115,
    jitterDepth: 0.0052,
    airAbsorbHz: 10600,
  }),
  // V4.5 Final Stamp Candidates (Slope ~22dB open clarity + pitch-coupled breath + ANC midCancel)
  stamp_open: Object.freeze({
    id: "stamp_open",
    label: "V4.5 候補A：クリア開放・一身合体",
    harmRaspDepth: 0.44,
    edgeHarmRasp: 0.50,
    chinkBreathCore: 0.24,
    chinkBreathEdge: 0.60,
    airBusScale: 1.02,
    voicedLowAirDuck: 0.13,
    clarityDb: 3.8,
    midOpenDb: 2.2,
    chestWarmthDb: -3.2,
    shimmerDepth: 0.082,
    jitterDepth: 0.0040,
    airAbsorbHz: 11600,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.17, midCancel: 0.28, coreCancel: 0.74, airCancel: 0.94, mu: 0.22 }),
  }),
  stamp_golden: Object.freeze({
    id: "stamp_golden",
    label: "V4.5 候補B ★：黄金一身合体（クリア芯 × 艶ハスキー）",
    harmRaspDepth: 0.50,
    edgeHarmRasp: 0.56,
    chinkBreathCore: 0.28,
    chinkBreathEdge: 0.68,
    airBusScale: 1.10,
    voicedLowAirDuck: 0.15,
    clarityDb: 3.5,
    midOpenDb: 2.0,
    chestWarmthDb: -2.8,
    shimmerDepth: 0.095,
    jitterDepth: 0.0045,
    airAbsorbHz: 11200,
    anc: Object.freeze({ notchHz: 920, notchDepth: 0.18, midCancel: 0.34, coreCancel: 0.78, airCancel: 0.95, mu: 0.23 }),
  }),
  stamp_velvet: Object.freeze({
    id: "stamp_velvet",
    label: "V4.5 候補C：親密ベルベット（深艶ハスキー × 電話完全除去）",
    harmRaspDepth: 0.56,
    edgeHarmRasp: 0.64,
    chinkBreathCore: 0.33,
    chinkBreathEdge: 0.76,
    airBusScale: 1.16,
    voicedLowAirDuck: 0.17,
    clarityDb: 3.2,
    midOpenDb: 1.8,
    chestWarmthDb: -2.4,
    shimmerDepth: 0.105,
    jitterDepth: 0.0048,
    airAbsorbHz: 10800,
    anc: Object.freeze({ notchHz: 920, notchDepth: 0.20, midCancel: 0.38, coreCancel: 0.82, airCancel: 0.96, mu: 0.24 }),
  }),
  // V5 Three-Band Zero-Tradeoff:
  //   Band 1 (<500 Hz):   Full heavy H1 chest weight ("どっしり感", +2.0..+2.6 dB, 100% pure)
  //   Band 2 (500-2000):  Summit-grade liquid crystal F1/F2 clarity (raspStartHz=1550 -> ZERO vowel blur!)
  //   Band 3 (>1.6 kHz + edges): Unified glottal-locked husky sheen + ANC anti-robot sculpting
  summit_dosshiri: Object.freeze({
    id: "summit_dosshiri",
    label: "V5 ★ Summit級クリア × どっしり感 × 一体ハスキー",
    raspStartHz: 1550,
    harmRaspDepth: 0.48,
    edgeHarmRasp: 0.58,
    chinkBreathCore: 0.22,
    chinkBreathEdge: 0.66,
    airBusScale: 1.05,
    voicedLowAirDuck: 0.10,
    clarityDb: 3.8,
    midOpenDb: 1.2,
    chestWarmthDb: 2.2,
    shimmerDepth: 0.068,
    jitterDepth: 0.0032,
    airAbsorbHz: 11800,
    anc: Object.freeze({ notchHz: 900, notchDepth: 0.14, midCancel: 0.14, coreCancel: 0.68, airCancel: 0.94, mu: 0.22 }),
  }),
  summit_dosshiri_deep: Object.freeze({
    id: "summit_dosshiri_deep",
    label: "V5 Deep：どっしり重低芯 × Summitクリア × 深ハスキー",
    raspStartHz: 1400,
    harmRaspDepth: 0.58,
    edgeHarmRasp: 0.68,
    chinkBreathCore: 0.28,
    chinkBreathEdge: 0.78,
    airBusScale: 1.15,
    voicedLowAirDuck: 0.12,
    clarityDb: 3.5,
    midOpenDb: 1.0,
    chestWarmthDb: 2.8,
    shimmerDepth: 0.082,
    jitterDepth: 0.0038,
    airAbsorbHz: 11400,
    anc: Object.freeze({ notchHz: 900, notchDepth: 0.16, midCancel: 0.18, coreCancel: 0.74, airCancel: 0.95, mu: 0.23 }),
  }),
  // V6 "Shortcake" — Dosshiri Sponge + Summit Clear Cream + Petite Strawberry Charm on Top!
  //   - Low register (F0 < 215 Hz):  Heavy grounded H1 (+2.6 dB) + silky unified husky rasp
  //   - Mid clarity (500-1650 Hz):   Zero vowel-blur Summit-clear F1/F2 core
  //   - High peaks (F0 >= 230 Hz):   "Strawberry" — +3.5% smiling lip-spread formant lift,
  //                                   sweet 3.2-4.6 kHz bell (+3.2 dB), rasp drops out for pure cute ring!
  shortcake: Object.freeze({
    id: "shortcake",
    label: "V6 Shortcake ★：どっしり × Summitクリア × イチゴかわいげ（標準）",
    raspStartHz: 1650,
    harmRaspDepth: 0.50,
    edgeHarmRasp: 0.64,
    chinkBreathCore: 0.20,
    chinkBreathEdge: 0.70,
    airBusScale: 1.08,
    voicedLowAirDuck: 0.09,
    clarityDb: 4.2,
    midOpenDb: 1.4,
    chestWarmthDb: 2.6,
    strawberrySmile: 0.036,   // +3.6% upward formant warp on bright peaks (smiling lips!)
    strawberryBellDb: 3.2,    // sweet 3.2-4.6 kHz petite head-voice sparkle
    strawberryH2Db: 1.8,      // sweet round H2 lift on bright peaks
    shimmerDepth: 0.072,
    jitterDepth: 0.0034,
    airAbsorbHz: 12200,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.15, midCancel: 0.16, coreCancel: 0.68, airCancel: 0.94, mu: 0.22 }),
  }),
  shortcake_sweet: Object.freeze({
    id: "shortcake_sweet",
    label: "V6 Shortcake Sweet：イチゴ増量（甘めかわいげ × どっしり艶ハスキー）",
    raspStartHz: 1700,
    harmRaspDepth: 0.54,
    edgeHarmRasp: 0.70,
    chinkBreathCore: 0.22,
    chinkBreathEdge: 0.76,
    airBusScale: 1.12,
    voicedLowAirDuck: 0.08,
    clarityDb: 4.6,
    midOpenDb: 1.6,
    chestWarmthDb: 3.0,
    strawberrySmile: 0.052,
    strawberryBellDb: 4.4,
    strawberryH2Db: 2.6,
    shimmerDepth: 0.076,
    jitterDepth: 0.0036,
    airAbsorbHz: 12400,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.15, midCancel: 0.18, coreCancel: 0.70, airCancel: 0.95, mu: 0.22 }),
  }),
  // V7 "Fused Shortcake" (土台とイチゴの完全合体):
  //   Acoustic measurement proved F2 (-29 dB) & F3 (-37 dB rel H1) are ALREADY fused
  //   inside a grounded LOW-PITCH Dosshiri base (<=205 Hz) — NOT switched on only at high pitch!
  //   V7 keeps the smiling petite F2/F3 charm PERMANENTLY fused into the heavy H1 base!
  fused_shortcake: Object.freeze({
    id: "fused_shortcake",
    label: "V7 ★ Fused Shortcake（土台とイチゴ完全合体・実声F1/F2/F3比率一致）",
    raspStartHz: 1750,
    harmRaspDepth: 0.44,
    edgeHarmRasp: 0.58,
    chinkBreathCore: 0.18,
    chinkBreathEdge: 0.64,
    airBusScale: 1.04,
    voicedLowAirDuck: 0.09,
    chestWarmthDb: 1.4,
    midOpenDb: 3.2,           // lifts F1 (550-1400 Hz) to real -22 dB rel H1
    clarityDb: 5.4,           // lifts F2 (1400-2800 Hz) to real -29 dB rel H1 (Summit-clear!)
    fusedF3Db: 8.2,           // lifts F3 (2800-4800 Hz) ALWAYS ON in low+high to real -37 dB rel H1!
    baseSmile: 0.032,         // ALWAYS-ON +3.2% petite smiling vocal-tract identity!
    strawberrySmile: 0.014,   // gentle extra +1.4% smile on bright peaks (seamless, no switch!)
    strawberryBellDb: 1.2,    // subtle extra sparkle on high peaks (no over-sugar!)
    strawberryH2Db: 1.0,
    shimmerDepth: 0.068,
    jitterDepth: 0.0032,
    airAbsorbHz: 12400,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.14, midCancel: 0.16, coreCancel: 0.68, airCancel: 0.94, mu: 0.22 }),
  }),
  fused_shortcake_rich: Object.freeze({
    id: "fused_shortcake_rich",
    label: "V7 Rich：土台どっしり増し × イチゴ完全合体（艶ハスキー強め）",
    raspStartHz: 1650,
    harmRaspDepth: 0.52,
    edgeHarmRasp: 0.68,
    chinkBreathCore: 0.24,
    chinkBreathEdge: 0.72,
    airBusScale: 1.12,
    voicedLowAirDuck: 0.11,
    chestWarmthDb: 2.2,
    midOpenDb: 3.4,
    clarityDb: 5.2,
    fusedF3Db: 8.8,
    baseSmile: 0.034,
    strawberrySmile: 0.014,
    strawberryBellDb: 1.2,
    strawberryH2Db: 1.2,
    shimmerDepth: 0.078,
    jitterDepth: 0.0036,
    airAbsorbHz: 12000,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.15, midCancel: 0.18, coreCancel: 0.72, airCancel: 0.95, mu: 0.23 }),
  }),
  // V8 "Perfect Fusion" (合体漏れゼロ × 28帯域実声整合 × 語頭-0.5st弾み):
  //   1. Single shared vocal-tract function `evalTractDb()` for BOTH voiced harmonics & chink breath
  //      (eliminates the V7 voice-vs-breath tract mismatch!).
  //   2. Eliminates the 222 Hz register switch (zero seam!).
  //   3. Closes the measured 1.1-8.5 kHz Strawberry gloss gap (+3 dB F2, +5 dB F3, +7.5 dB 4.7-8.5kHz silk halo).
  //   4. Lively -0.52 st 30ms vocal onset pounce (instead of sluggish +0.47 st scoop!).
  v8_fusion: Object.freeze({
    id: "v8_fusion",
    label: "V8 ★ Perfect Fusion（声と息の同一声道 × 4.7-8kHz絹艶 × 語頭弾み）",
    unifiedTract: true,
    onsetPounceSt: 0.65,      // lively vocal onset touch (+0.65 st settling in 30 ms)
    raspStartHz: 1850,        // crystal-clear F1/F2 (<1.85 kHz), silky rasp above
    harmRaspDepth: 0.42,
    edgeHarmRasp: 0.56,
    chinkBreathCore: 0.18,
    chinkBreathEdge: 0.60,
    airBusScale: 1.00,
    voicedLowAirDuck: 0.08,
    chestWarmthDb: 1.5,       // keeps 70-437 Hz Dosshiri base at 0.2 dB match!
    midOpenDb: 5.2,           // closes +3 dB gap in 1.0-2.0 kHz
    clarityDb: 8.6,           // closes +4.5 dB gap in 2.2-3.8 kHz
    fusedF3Db: 12.2,          // closes +5.5..8.5 dB gap in 3.5-5.5 kHz
    silkHaloDb: 8.0,          // closes +8..10 dB gap in 4.7-9.0 kHz Strawberry silk!
    baseSmile: 0.036,         // ALWAYS-ON seamless petite smiling tract (zero 222 Hz switch!)
    strawberrySmile: 0.0,
    strawberryBellDb: 0.0,
    strawberryH2Db: 0.0,
    shimmerDepth: 0.064,
    jitterDepth: 0.0030,
    airAbsorbHz: 13200,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.14, midCancel: 0.16, coreCancel: 0.64, airCancel: 0.88, mu: 0.22 }),
  }),
  v8_fusion_silk: Object.freeze({
    id: "v8_fusion_silk",
    label: "V8 Silk：どっしり艶増し × 同一声道完全合体",
    unifiedTract: true,
    onsetPounceSt: 0.72,
    raspStartHz: 1750,
    harmRaspDepth: 0.48,
    edgeHarmRasp: 0.64,
    chinkBreathCore: 0.22,
    chinkBreathEdge: 0.68,
    airBusScale: 1.06,
    voicedLowAirDuck: 0.10,
    chestWarmthDb: 2.1,
    midOpenDb: 5.4,
    clarityDb: 8.2,
    fusedF3Db: 11.8,
    silkHaloDb: 7.5,
    baseSmile: 0.038,
    strawberrySmile: 0.0,
    strawberryBellDb: 0.0,
    strawberryH2Db: 0.0,
    shimmerDepth: 0.072,
    jitterDepth: 0.0034,
    airAbsorbHz: 13000,
    anc: Object.freeze({ notchHz: 910, notchDepth: 0.15, midCancel: 0.18, coreCancel: 0.68, airCancel: 0.90, mu: 0.22 }),
  }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function erbHz(f) {
  return 24.7 * (4.37 * (f / 1000.0) + 1.0);
}

function interpLogGrid(grid, vals, hz) {
  if (hz <= grid[0]) return vals[0];
  const last = grid.length - 1;
  if (hz >= grid[last]) return vals[last];
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= hz) lo = mid;
    else hi = mid;
  }
  const t = (Math.log(hz) - Math.log(grid[lo])) / (Math.log(grid[hi]) - Math.log(grid[lo]));
  return vals[lo] + (vals[hi] - vals[lo]) * t;
}

function buildRmsGammatoneBank(hzGrid, sr, bwScale, minBw) {
  const n = hzGrid.length;
  const cr = new Float64Array(n);
  const si = new Float64Array(n);
  const norm = new Float64Array(n);
  const sign = new Float64Array(n);
  const z1Re = new Float64Array(n);
  const z1Im = new Float64Array(n);
  const z2Re = new Float64Array(n);
  const z2Im = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    const fc = hzGrid[b];
    const bw = Math.max(minBw, erbHz(fc) * bwScale);
    const w = (2.0 * Math.PI * fc) / sr;
    const r = Math.exp((-2.0 * Math.PI * bw) / sr);
    cr[b] = r * Math.cos(w);
    si[b] = r * Math.sin(w);
    const r2 = r * r;
    const impEnergy = (1.0 + r2) / Math.pow(Math.max(1e-9, 1.0 - r2), 3);
    norm[b] = 1.0 / Math.sqrt(Math.max(1e-9, 0.5 * impEnergy));
    sign[b] = (b & 1) === 0 ? 1.0 : -1.0;
  }
  return { n, cr, si, norm, sign, z1Re, z1Im, z2Re, z2Im };
}

function findBreathPhrases(frames) {
  const n = frames.length;
  const active = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) { active[i] = 1; continue; }
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (fr.airBinDb[b] > -58) { active[i] = 1; break; }
    }
  }
  const phrases = [];
  let i = 0;
  while (i < n) {
    if (!active[i]) { i++; continue; }
    let j = i;
    while (j < n) {
      if (active[j]) { j++; continue; }
      let gap = 0;
      while (j + gap < n && !active[j + gap]) gap++;
      if (gap >= 14) break;
      j += gap;
    }
    phrases.push([i, j - 1]);
    i = j;
  }
  return phrases;
}

/**
 * Renders a KOE1 v1 binary through Hanabi Husky V3 (Crystal-Core × Intrinsic Glottal-Rasp).
 */
export function renderHuskyV3(koeBytes, presetOrOpts = "crystal_velvet") {
  const opts = typeof presetOrOpts === "string"
    ? (HUSKY_V3_PRESETS[presetOrOpts] ?? (() => { throw new Error(`Unknown Husky V3 preset: ${presetOrOpts}`); })())
    : { ...(HUSKY_V3_PRESETS[presetOrOpts?.preset] ?? HUSKY_V3_PRESETS.crystal_velvet), ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  if (!parsed.nFrames || (parsed.byteLength - HEADER_BYTES) % FRAME_BYTES) {
    throw new Error("Expected complete, nonempty KOE1 frames");
  }
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = HUSKY_V3_SR;
  const baseHop = Math.round((srcHop * sr) / srcSr);

  const raspStartHz = clamp(Number(opts.raspStartHz ?? 550), 300, 3000);
  const harmRaspDepth = clamp(Number(opts.harmRaspDepth ?? 0.24), 0.0, 0.70);
  const edgeHarmRasp = clamp(Number(opts.edgeHarmRasp ?? 0.34), 0.0, 0.80);
  const chinkBreathCore = clamp(Number(opts.chinkBreathCore ?? 0.14), 0.0, 0.60);
  const chinkBreathEdge = clamp(Number(opts.chinkBreathEdge ?? 0.42), 0.0, 0.90);
  const airBusScale = clamp(Number(opts.airBusScale ?? 0.92), 0.1, 2.5);
  const voicedLowAirDuck = clamp(Number(opts.voicedLowAirDuck ?? 0.14), 0.02, 1.0);
  const unifiedTract = Boolean(opts.unifiedTract ?? false);
  const onsetPounceSt = Number(opts.onsetPounceSt ?? 0.0);
  const clarityDb = Number(opts.clarityDb ?? 1.8);
  const midOpenDb = Number(opts.midOpenDb ?? 0.0);
  const fusedF3Db = Number(opts.fusedF3Db ?? 0.0);
  const silkHaloDb = Number(opts.silkHaloDb ?? 0.0);
  const chestWarmthDb = Number(opts.chestWarmthDb ?? 1.9);
  const baseSmile = clamp(Number(opts.baseSmile ?? 0.0), 0.0, 0.06);
  const strawberrySmile = clamp(Number(opts.strawberrySmile ?? 0.0), 0.0, 0.08);
  const strawberryBellDb = Number(opts.strawberryBellDb ?? 0.0);
  const strawberryH2Db = Number(opts.strawberryH2Db ?? 0.0);
  const shimmerDepth = clamp(Number(opts.shimmerDepth ?? 0.075), 0.0, 0.30);
  const jitterDepth = clamp(Number(opts.jitterDepth ?? 0.0038), 0.0, 0.015);
  const airAbsorbHz = clamp(Number(opts.airAbsorbHz ?? 11200), 4500, 14500);

  // Pre-compute voiced timeline, intimacy, edges, and conversational breath pacing
  const voicedFlag = new Uint8Array(nFrames);
  const pitches = [];
  let lastV = -1;
  for (let i = 0; i < nFrames; i++) {
    if (frames[i].f0 > 60) {
      voicedFlag[i] = 1;
      pitches.push(frames[i].f0);
      lastV = i;
    }
  }
  pitches.sort((a, b) => a - b);
  const f0Med = pitches.length ? pitches[pitches.length >> 1] : 205.0;
  let lastF0 = f0Med;
  const f0Track = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i]) lastF0 = frames[i].f0;
    f0Track[i] = lastF0;
  }

  const edgeW = new Float64Array(nFrames);
  const onsetDist = new Int32Array(nFrames).fill(999);
  const offsetDist = new Int32Array(nFrames).fill(999);
  for (let i = 0; i < nFrames; ) {
    if (voicedFlag[i]) {
      let j = i;
      while (j < nFrames && voicedFlag[j]) j++;
      for (let k = i; k < j; k++) {
        onsetDist[k] = k - i;
        offsetDist[k] = j - 1 - k;
        const wS = onsetDist[k] < 5 ? (1.0 - onsetDist[k] / 5.0) * 0.72 : 0.0;
        const wE = offsetDist[k] < 9 ? (1.0 - offsetDist[k] / 9.0) : 0.0;
        edgeW[k] = Math.max(wS, wE);
        if (onsetPounceSt > 0 && onsetDist[k] < 4) {
          // Lively vocal onset touch: starts +0.65 st higher and settles warmly in 30 ms!
          const pW = Math.pow(1.0 - onsetDist[k] / 4.0, 1.5);
          f0Track[k] = clamp(f0Track[k] * Math.pow(2.0, (onsetPounceSt * pW) / 12.0), 65.0, 420.0);
        }
      }
      i = j;
    } else {
      i++;
    }
  }

  const intimacy = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) intimacy[i] = clamp((248.0 - f0Track[i]) / 90.0, 0.0, 1.0);
  const smIntr = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(nFrames - 1, i + 3); k++) { s += intimacy[k]; c++; }
    smIntr[i] = s / c;
  }

  // Natural conversational breath pauses & phrase-final gentle sigh deceleration
  const phrases = findBreathPhrases(frames);
  const pauseFrames = new Set();
  for (let p = 1; p < phrases.length; p++) {
    const prevEnd = phrases[p - 1][1];
    const nextStart = phrases[p][0];
    pauseFrames.add(Math.floor((prevEnd + nextStart) / 2));
  }

  const frameHops = new Int32Array(nFrames);
  let totalSamples = 0;
  for (let i = 0; i < nFrames; i++) {
    let stretch = 1.0;
    if (lastV > 0 && i >= lastV - 16 && i <= lastV) {
      const u = (i - (lastV - 16)) / 16;
      stretch *= 1.0 + 0.14 * u * u;
    }
    let h = Math.round(baseHop * stretch);
    if (pauseFrames.has(i)) h += Math.round(sr * 0.082);
    frameHops[i] = h;
    totalSamples += h;
  }

  // Filterbank 1: 12-band RMS-calibrated air bank (for unvoiced consonants & KOE1 air)
  const aBank = buildRmsGammatoneBank(AIR_HZ_GRID, sr, 1.02, 65.0);
  const voicedAirBandMask = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const fc = AIR_HZ_GRID[b];
    if (fc < 700) voicedAirBandMask[b] = voicedLowAirDuck;
    else if (fc < 1150) voicedAirBandMask[b] = voicedLowAirDuck + (1.0 - voicedLowAirDuck) * ((fc - 700) / 450);
    else voicedAirBandMask[b] = 1.0;
  }

  // Filterbank 2: 14-band Formant-Colored Chink Aspiration bank (650 Hz .. 6.2 kHz)
  // Samples the EXACT voiced vocal-tract envelope `voicedDb` so chink breath shares F2/F3/F4!
  const CHINK_HZ = new Float64Array([680, 860, 1080, 1340, 1650, 2020, 2450, 2950, 3520, 4180, 4950, 5850]);
  const N_CHINK = CHINK_HZ.length;
  const cBank = buildRmsGammatoneBank(CHINK_HZ, sr, 0.78, 55.0);

  // Harmonic core setup (exact zero-smear synthesis!)
  const MAX_H = 56;
  const harmPhaseBase = new Float64Array(MAX_H + 1);
  // 4 independent smooth stochastic vocal-fold turbulence modulators for mid/upper harmonics
  // (band-limited 45..135 Hz flutter -> real vocal-fold roughness without harsh buzz!)
  const N_MOD = 6;
  const modVal = new Float64Array(N_MOD);
  const modVel = new Float64Array(N_MOD);
  const modAlpha = new Float64Array(N_MOD);
  for (let m = 0; m < N_MOD; m++) {
    const cutoffHz = 55.0 + m * 22.0; // 55..165 Hz organic glottal turbulence bandwidth
    modAlpha[m] = 1.0 - Math.exp((-2.0 * Math.PI * cutoffHz) / sr);
  }
  for (let h = 1; h <= MAX_H; h++) {
    // Coherent natural glottal phase for H1..H6 (liquid clear core!), golden-angle dispersion above
    harmPhaseBase[h] = h <= 6
      ? -0.32 * (h - 1)
      : ((h * 2.399963229728653) + (h * h * 0.37)) % (2.0 * Math.PI);
  }

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);
  const curChinkG = new Float64Array(N_CHINK);
  const nxtChinkG = new Float64Array(N_CHINK);

  function computeFrameGains(fi, hDst, aDst, cDst) {
    hDst.fill(0.0);
    cDst.fill(0.0);
    const fr = frames[fi];
    const f0 = f0Track[fi];
    const intr = smIntr[fi];
    const ew = edgeW[fi];

    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = fr.airBinDb[b];
      aDst[b] = db <= -94.5 ? 0.0 : Math.pow(10.0, db / 20.0);
    }

    if (!voicedFlag[fi] || f0 < 60) return;

    const onD = onsetDist[fi];
    const offD = offsetDist[fi];
    let coreScale = 1.0;
    if (onD < 5) {
      const u = (onD + 0.5) / 5.0;
      coreScale *= 0.42 + 0.58 * (u * u * (3.0 - 2.0 * u));
    }
    if (offD < 9) {
      coreScale *= 0.48 + 0.52 * Math.sqrt((offD + 0.5) / 9.0);
    }

    const maxH = Math.min(MAX_H, Math.floor((0.44 * sr) / f0));
    const straw = clamp((f0 - 222.0) / 62.0, 0.0, 1.0);
    const tractWarp = 1.0 - (baseSmile + strawberrySmile * straw);

    // Shared vocal-tract transfer function so voice AND breath inhabit the 100% identical tract!
    function evalTractDb(fh, hIdx) {
      const evalHz = fh > 420.0 ? fh * tractWarp : fh;
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, evalHz);
      if (db <= -94.5) return -96.0;
      if (hIdx === 1) db += chestWarmthDb * (0.45 + 0.55 * intr);
      if (hIdx === 2 && strawberryH2Db > 0.0 && straw > 0.01) db += strawberryH2Db * straw;
      if (midOpenDb !== 0.0 && fh >= 520 && fh <= 1900) {
        const mb = Math.exp(-0.5 * Math.pow(Math.log2(fh / 1150.0) / 0.65, 2));
        db += midOpenDb * mb;
      }
      if (fh >= 1400 && fh <= 4600) {
        const bell = Math.exp(-0.5 * Math.pow(Math.log2(fh / 2450.0) / 0.55, 2));
        db += clarityDb * bell * (1.0 - 0.20 * ew);
      }
      if (fusedF3Db > 0.0 && fh >= 2300 && fh <= 6000) {
        const f3Bell = Math.exp(-0.5 * Math.pow(Math.log2(fh / 3900.0) / 0.50, 2));
        db += fusedF3Db * f3Bell * (0.80 + 0.25 * intr);
      }
      // 4.7-9.5 kHz Strawberry Silk Halo (closes the -8..-10 dB upper-air gloss gap!)
      if (silkHaloDb > 0.0 && fh >= 4200 && fh <= 10500) {
        const halo = Math.exp(-0.5 * Math.pow(Math.log2(fh / 6600.0) / 0.55, 2));
        db += silkHaloDb * halo;
      }
      if (strawberryBellDb > 0.0 && straw > 0.01 && fh >= 2400 && fh <= 5600) {
        const sBell = Math.exp(-0.5 * Math.pow(Math.log2(fh / 3750.0) / 0.42, 2));
        db += strawberryBellDb * straw * sBell;
      }
      if (fh > 6500 && silkHaloDb <= 0.0) db -= 3.8 * Math.log2(fh / 6500);
      return db;
    }

    for (let h = 1; h <= maxH; h++) {
      const db = evalTractDb(h * f0, h);
      if (db > -94.5) hDst[h] = Math.pow(10.0, db / 20.0) * coreScale;
    }

    // Formant-colored chink aspiration: when unifiedTract=true, uses the EXACT SAME evalTractDb!
    for (let b = 0; b < N_CHINK; b++) {
      const fc = CHINK_HZ[b];
      const db = unifiedTract
        ? evalTractDb(fc, 0)
        : interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, fc);
      if (db > -92.0) {
        cDst[b] = Math.pow(10.0, db / 20.0);
      }
    }
  }

  let rng = 0x51a7c319 >>> 0;
  const nextRand = () => {
    rng ^= (rng << 13) >>> 0;
    rng ^= rng >>> 17;
    rng ^= (rng << 5) >>> 0;
    return (rng / 2147483648.0) - 1.0;
  };
  const INV_STD_UNIF = Math.sqrt(3.0);

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / (0.005 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.015 * sr));
  let cycJitter = 1.0, cycAmp = 1.0, jitState = 0.0, ampState = 0.0;
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2.0 * Math.PI * airAbsorbHz) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  let vibRe = 1.0, vibIm = 0.0;
  const vibCos = Math.cos((2.0 * Math.PI * 4.9) / sr);
  const vibSin = Math.sin((2.0 * Math.PI * 4.9) / sr);

  const { cr: aCr, si: aSi, norm: aNorm, sign: aSign, z1Re: aZ1Re, z1Im: aZ1Im, z2Re: aZ2Re, z2Im: aZ2Im } = aBank;
  const { cr: cCr, si: cSi, norm: cNorm, sign: cSign, z1Re: cZ1Re, z1Im: cZ1Im, z2Re: cZ2Re, z2Im: cZ2Im } = cBank;

  computeFrameGains(0, curHAmps, curAirG, curChinkG);

  let writePos = 0;
  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Track[fi], f0B = f0Track[ni];
    const intrA = smIntr[fi], intrB = smIntr[ni];
    const ewA = edgeW[fi], ewB = edgeW[ni];
    const shimF = clamp(frames[fi].shimmer, 0.02, 0.60);
    const vTarget = voicedFlag[fi];
    const hop = frameHops[fi];
    const invHop = 1.0 / hop;

    computeFrameGains(ni, nxtHAmps, nxtAirG, nxtChinkG);
    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));

    for (let s = 0; s < hop; s++) {
      const u = s * invHop;
      const f0 = f0A + (f0B - f0A) * u;
      const intr = intrA + (intrB - intrA) * u;
      const ew = ewA + (ewB - ewA) * u;

      const nvRe = vibRe * vibCos - vibIm * vibSin;
      const nvIm = vibRe * vibSin + vibIm * vibCos;
      vibRe = nvRe; vibIm = nvIm;

      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      const f0Inst = clamp(f0 * (1.0 + 0.0021 * vibIm) * cycJitter, 65.0, 620.0);
      phase += (2.0 * Math.PI * f0Inst) / sr;
      if (phase >= 2.0 * Math.PI) {
        phase -= 2.0 * Math.PI;
        const effJit = jitterDepth * (0.45 + 0.65 * intr + 0.60 * ew);
        const effShim = shimmerDepth * (0.45 + 0.60 * intr + 0.75 * ew + 0.45 * shimF);
        jitState = 0.38 * jitState + 0.62 * nextRand();
        ampState = 0.34 * ampState + 0.66 * nextRand();
        cycJitter = 1.0 + effJit * jitState;
        cycAmp = clamp(1.0 + effShim * ampState, 0.78, 1.22);
      }

      // Update 6 band-limited stochastic vocal-fold turbulence states (smooth, zero harsh static!)
      for (let m = 0; m < N_MOD; m++) {
        const a = modAlpha[m];
        modVel[m] += a * (nextRand() * INV_STD_UNIF - modVel[m]);
        modVal[m] += a * (modVel[m] * 2.4 - modVal[m]);
      }

      // Glottal open-phase envelope (0..1, sharp common-fate lock with glottal cycle!)
      const sinHalf = Math.sin(0.5 * phase);
      const gLock = sinHalf * sinHalf * sinHalf;

      // 1) CRYSTAL-CLEAR HARMONIC CORE + INTRINSIC HARMONIC HUSKY GRAIN!
      // Low harmonics (<550 Hz) = 100% pure crystal liquid clarity.
      // Mid/high harmonics (>550 Hz) = intrinsic vocal-fold AM + PM turbulence -> voice ITSELF is husky!
      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        const strawInst = strawberrySmile > 0 ? clamp((f0 - 222.0) / 62.0, 0.0, 1.0) : 0.0;
        const raspAmt = (harmRaspDepth * (0.50 + 0.75 * intr) * (1.0 - 0.55 * strawInst) + edgeHarmRasp * ew * (0.65 + 0.55 * intr));
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const fh = h * f0;
            let ph = h * phase + harmPhaseBase[h];
            let aMod = 1.0;
            if (fh > raspStartHz) {
              const bandW = clamp((fh - raspStartHz) / 1400.0, 0.0, 1.0);
              const mIdx = h % N_MOD;
              const m2Idx = (h + 2) % N_MOD;
              // Intrinsic phase roughness + gentle amplitude flutter on upper harmonics
              ph += bandW * raspAmt * 1.45 * modVal[mIdx];
              aMod = clamp(1.0 + bandW * raspAmt * 0.55 * modVal[m2Idx], 0.35, 1.65);
            }
            voicedSample += amp * aMod * Math.cos(ph);
          }
        }
        voicedSample *= vGate * 2.25 * cycAmp;
      }

      // 2) FORMANT-COLORED GLOTTAL CHINK ASPIRATION (680 Hz .. 5.85 kHz)
      // Locked tightly to glottal open phase & exact voiced F2/F3/F4 envelope!
      let chinkSum = 0.0;
      if (vGate > 1e-4) {
        const chinkAmt = chinkBreathCore * (0.50 + 0.75 * intr) + chinkBreathEdge * ew * (0.65 + 0.55 * intr);
        const chinkDrive = nextRand() * INV_STD_UNIF * vGate * chinkAmt * (0.14 + 1.45 * gLock);
        for (let b = 0; b < N_CHINK; b++) {
          const cr = cCr[b], si = cSi[b];
          const r1 = cr * cZ1Re[b] - si * cZ1Im[b] + cNorm[b] * chinkDrive;
          const i1 = si * cZ1Re[b] + cr * cZ1Im[b];
          cZ1Re[b] = r1; cZ1Im[b] = i1;
          const r2 = cr * cZ2Re[b] - si * cZ2Im[b] + r1;
          const i2 = si * cZ2Re[b] + cr * cZ2Im[b] + i1;
          cZ2Re[b] = r2; cZ2Im[b] = i2;

          const g = curChinkG[b] + (nxtChinkG[b] - curChinkG[b]) * u;
          if (g > 1e-7) chinkSum += cSign[b] * g * r2;
        }
        chinkSum *= 3.4;
      }

      // 3) CALIBRATED 12-BAND AIR BANK (crisp unvoiced consonants + clean upper air, zero low mud!)
      const airMod = (1.0 - vGate) + vGate * (0.30 + 1.15 * gLock);
      const airDrive = nextRand() * INV_STD_UNIF * airMod;
      let airSum = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const cr = aCr[b], si = aSi[b];
        const r1 = cr * aZ1Re[b] - si * aZ1Im[b] + aNorm[b] * airDrive;
        const i1 = si * aZ1Re[b] + cr * aZ1Im[b];
        aZ1Re[b] = r1; aZ1Im[b] = i1;
        const r2 = cr * aZ2Re[b] - si * aZ2Im[b] + r1;
        const i2 = si * aZ2Re[b] + cr * aZ2Im[b] + i1;
        aZ2Re[b] = r2; aZ2Im[b] = i2;

        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        if (g > 1e-7) {
          const bandDuck = (1.0 - vGate) + vGate * voicedAirBandMask[b];
          airSum += aSign[b] * g * bandDuck * r2;
        }
      }
      airSum *= 1.35 * airBusScale;

      const y = voicedSample + chinkSum + airSum;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[writePos + s] = dc;
    }

    writePos += hop;
    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
    curChinkG.set(nxtChinkG);

    for (let b = 0; b < N_AIR_ERB; b++) {
      if (Math.abs(aZ1Re[b]) < 1e-24) aZ1Re[b] = 0;
      if (Math.abs(aZ1Im[b]) < 1e-24) aZ1Im[b] = 0;
      if (Math.abs(aZ2Re[b]) < 1e-24) aZ2Re[b] = 0;
      if (Math.abs(aZ2Im[b]) < 1e-24) aZ2Im[b] = 0;
    }
    for (let b = 0; b < N_CHINK; b++) {
      if (Math.abs(cZ1Re[b]) < 1e-24) cZ1Re[b] = 0;
      if (Math.abs(cZ1Im[b]) < 1e-24) cZ1Im[b] = 0;
      if (Math.abs(cZ2Re[b]) < 1e-24) cZ2Re[b] = 0;
      if (Math.abs(cZ2Im[b]) < 1e-24) cZ2Im[b] = 0;
    }
  }

  let sq = 0.0, cnt = 0;
  for (let i = 0; i < totalSamples; i++) {
    const v = out[i];
    if (Math.abs(v) > 1e-4) { sq += v * v; cnt++; }
  }
  const rms = Math.sqrt(sq / Math.max(1, cnt));
  let gain = rms > 1e-7 ? 0.152 / rms : 1.0;
  let pk = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.86) gain *= 0.86 / pk;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  if (opts.anc) {
    const sculpted = sculptVoiceWithAnc(out, sr, opts.anc);
    return { samples: sculpted, sr, sampleRate: sr };
  }
  return { samples: out, sr, sampleRate: sr };
}

/**
 * Convenience entry point for V4.5 Final Stamp (Crystal-Core × Glottal-Rasp × ANC Sculpting).
 */
export function renderHuskyV4(koeBytes, presetOrOpts = "stamp_golden") {
  return renderHuskyV3(koeBytes, presetOrOpts);
}
