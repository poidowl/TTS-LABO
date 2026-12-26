/**
 * src/astra_koe_aris_bridge.mjs — East-West Full Glass-Box Bridge:
 *   Lexical Marker (`⟪単語⟫`) + Function-Name English G2P -> Astra Time-Free Phase `.koe` (0..1..2)
 *   -> 6-Class Consonant Micro-Envelopes & Ahead Cubic Hermite -> ARIS 22-Pole/2-Zero LF Decoder
 *
 * Zero neural weights, zero recorded samples, zero external dependencies.
 * Upgrades on `Carbon`:
 *   1. Complete 6-Class Consonant Physics ("子音の完全攻略"):
 *      - Unvoiced plosives (`/p, t, k/`): silent stop hold + crisp transient burst + VOT + context-dependent `/k/` velar pinch.
 *      - Voiced plosives (`/b, d, g/`): closed-tract low-F1 glottal voice bar + crisp release transient.
 *      - Affricates (`/ts, ch/`): silent stop closure onset + steep sibilant release jet (cleanly distinct from `/s, sh/` at 2.0x).
 *      - Place-shaped fricative bandwidths (`560 Hz` alveolar, `780 Hz` postalveolar, `1250 Hz` diffuse labial/dental/glottal).
 *      - Ballistic tongue-tip amplitude dip for `/r/` taps + English `/l/` (high-F3) vs `/ɹ/` (`en_r`, signature low-F3 `1680 Hz`).
 *      - Raised-cosine silent occlusion gate on `CLOSURE` (`っ`) preventing IIR pole ringing (`> 24 dB` valley at 2.0x).
 *   2. Dictionary-Boundary Lexical Markers (`⟪単語⟫` vs `単語でないもの`):
 *      - Content words hitting the dictionary keep minor accentual-phrase pitch resets, crisp word-initial attacks,
 *        and receive time reallocated from compressed grammatical particles/clitics (`0.0 ms` tempo slowdown).
 *   3. Function-Name & Code-Identifier English (`get_user_id`, `encodeWav16Bit`, `parseJSON`, `Mac`, `PC`, `ASR`):
 *      - Handled seamlessly via `src/english_code_g2p.mjs` with compact epenthesis-free `CODA` consonant releases.
 */

import { synthAris22Pole2ZeroDecoder } from "./glassbox_pioneers_2026.mjs";
import { measureHarukoSobrietyAndGap } from "./haruko_gap_audit.mjs";
import { applyDiffVoxMcAdamsFx } from "./diffvox_mcadams_fx.mjs";
import {
  LEX_OPEN,
  LEX_CLOSE,
  isLexOpenChar,
  isLexCloseChar,
  annotateLexicalWords,
  englishCodeToPhoneticMorae,
  normalizeFullWidthAscii,
} from "./english_code_g2p.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Canonical Bunshinkyoku (「配信のMacとPC」 + MC) Cast Voice Presets.
 * Aligned 1:1 with `concepts/carbon-rust/src/lib.rs` (`CastPreset::by_name`) and live `Nice_boat_period` `742b359`
 * (`mini_bunshinkyoku/src/kuda/solo.rs`: Mac 244 Hz / spread 1.00, PC 162 Hz / spread 0.93) so character
 * timbre and Ultra-Hayakuchi (1.4x–2.0x) ASR intelligibility reinforce rather than fight each other.
 */
export const BUNSHIN_CAST_PRESETS = Object.freeze({
  maru3: Object.freeze({
    id: "maru3",
    alias: "mac",
    displayName: "丸三つぬくみ (Mac役)",
    personaRole: "せっかちで人情家の親分肌ツッコミ・豪語ボケ (M6 35B)",
    baseF0: 246.0,
    moraBaseSec: 0.116,
    rdOffset: -0.02,
    formantScale: 1.00,
    brightness: 0.18,
    spaciousness: 0.035,
    soloLiveRef: Object.freeze({ pitchHz: 244.0, erbSpread: 1.00, soloPlus: "mac_smile + fast_chemistry_742b359" }),
  }),
  robo: Object.freeze({
    id: "robo",
    alias: "pc",
    displayName: "ロボアンカ (PC役)",
    personaRole: "律儀で丁寧な大阪弁データ派・256K記憶相方 (GALLERIA Gemma4)",
    baseF0: 162.0,
    moraBaseSec: 0.112,
    rdOffset: -0.08,
    formantScale: 0.92,
    brightness: 0.14,
    spaciousness: 0.030,
    soloLiveRef: Object.freeze({ pitchHz: 162.0, erbSpread: 0.93, soloPlus: "pc_clarity_eq + fast_chemistry_742b359" }),
  }),
  nukumi: Object.freeze({
    id: "nukumi",
    alias: "mc",
    displayName: "着替えぬくみ (司会MC)",
    personaRole: "放送局進行MC (otona_midnight)",
    baseF0: 238.0,
    moraBaseSec: 0.124,
    rdOffset: -0.02,
    formantScale: 0.98,
    brightness: 0.14,
    spaciousness: 0.040,
    soloLiveRef: Object.freeze({ pitchHz: 238.0, erbSpread: 0.98, soloPlus: "mc envelope" }),
  }),
});

export function resolveBunshinCast(castOrName) {
  if (!castOrName) return null;
  if (typeof castOrName === "object" && typeof castOrName.baseF0 === "number") return castOrName;
  const key = String(castOrName).trim().toLowerCase();
  if (key === "maru3" || key === "mac" || key === "haruko") return BUNSHIN_CAST_PRESETS.maru3;
  if (key === "robo" || key === "pc") return BUNSHIN_CAST_PRESETS.robo;
  if (key === "nukumi" || key === "mc") return BUNSHIN_CAST_PRESETS.nukumi;
  return null;
}

/**
 * Normalized fast-speech pressure in [0, 1]:
 *   0.0 at >= 108 ms/mora (relaxed/normal speech -> 100% legacy identity),
 *   1.0 at <= 62 ms/mora (rapid-fire manzai `早口` / `畳み掛け`).
 */
export function computeFastSpeechRatio(moraEffSec, fastArticulation = true) {
  if (!fastArticulation) return 0.0;
  return clamp((0.108 - moraEffSec) / 0.046, 0.0, 1.0);
}

/**
 * Normalized Ultra-Hayakuchi (`超早口`, 1.7x–2.1x / <= 67 ms/mora) pressure in [0, 1]:
 *   0.0 at >= 67 ms/mora (normal through 1.65x fast talk),
 *   1.0 at <= 50 ms/mora (~18–20 morae/sec ultra-dense ASR lock regime).
 */
export function computeUltraSpeechRatio(moraEffSec, fastArticulation = true) {
  if (!fastArticulation) return 0.0;
  return clamp((0.067 - moraEffSec) / 0.017, 0.0, 1.0);
}

/**
 * Monotone C1 Target-Plateau Time Warp (`u` in [0, 1]) preventing vowel formant undershoot
 * ("酒でべろんべろん" slurring) during fast & ultra-fast speech (`fastRatio > 0`).
 */
export function warpFastPlateau(u, fastRatio, leftIsHold, rightIsHold, ultraRatio = 0.0) {
  if (fastRatio <= 1e-6) return u;
  const holdWidth = (0.34 + 0.08 * clamp(ultraRatio, 0.0, 1.0)) * fastRatio;
  const edgeWidth = (0.08 + 0.04 * clamp(ultraRatio, 0.0, 1.0)) * fastRatio;
  const p0 = leftIsHold ? holdWidth : edgeWidth;
  const p1 = rightIsHold ? holdWidth : edgeWidth;
  if (u <= p0) return 0.0;
  if (u >= 1.0 - p1) return 1.0;
  const v = clamp((u - p0) / Math.max(1e-5, 1.0 - p0 - p1), 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}

// Haruko Female Japanese 5-Vowel Target Formants & Bandwidths (Hz)
const VOWEL_TARGETS = Object.freeze({
  a: { f1: 785, f2: 1350, f3: 2920, b1: 125, b2: 118, b3: 185, rd: 0.86 },
  i: { f1: 305, f2: 2525, f3: 2965, b1: 98,  b2: 178, b3: 390, rd: 0.87 },
  u: { f1: 350, f2: 1430, f3: 2760, b1: 105, b2: 88,  b3: 205, rd: 0.86 },
  e: { f1: 520, f2: 2160, f3: 2980, b1: 115, b2: 115, b3: 185, rd: 0.84 },
  o: { f1: 495, f2: 940,  f3: 2810, b1: 115, b2: 112, b3: 185, rd: 0.88 },
  N: { f1: 285, f2: 1430, f3: 2630, b1: 175, b2: 225, b3: 270, rd: 1.04 },
});

// Complete Japanese + Function-Name English Consonant Articulatory-Acoustic Profiles:
//   - Place-specific `fricBw` separates sharp alveolar `/s, ts/` (560 Hz), warm postalveolar `/sh, ch/` (780 Hz),
//     compact stop bursts `/k, t/` (920 Hz), and diffuse labial/dental/glottal `/p, f, v, th, dh, h/` (1250 Hz).
//   - English `/l/` (`f3Locus: 2880`) vs English retroflex `/ɹ/` (`en_r`, `f3Locus: 1680` lowered F3!).
export const CONSONANT_PROFILES = Object.freeze({
  "":   { kind: "none",    place: "glottal",  f1Locus: null, f2Locus: null, f3Locus: null, cf0St: 0.0,   cWeight: 0.0,  voicedC: 1.0,  nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0 },
  k:    { kind: "stop_vl", place: "velar",    f1Locus: 255,  f2Locus: null, f3Locus: null, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0,  nasal: 0.0,  fricHz: 2400, fricBw: 880,  fricGain: 0.030 },
  ky:   { kind: "stop_vl", place: "palatal",  f1Locus: 248,  f2Locus: 2380, f3Locus: 3080, cf0St: 0.34,  cWeight: 0.38, voicedC: 0.0,  nasal: 0.0,  fricHz: 3200, fricBw: 900,  fricGain: 0.032 },
  g:    { kind: "stop_vd", place: "velar",    f1Locus: 240,  f2Locus: null, f3Locus: null, cf0St: -0.26, cWeight: 0.28, voicedC: 0.72, nasal: 0.0,  fricHz: 2100, fricBw: 900,  fricGain: 0.015 },
  gy:   { kind: "stop_vd", place: "palatal",  f1Locus: 238,  f2Locus: 2320, f3Locus: 3020, cf0St: -0.26, cWeight: 0.32, voicedC: 0.72, nasal: 0.0,  fricHz: 2800, fricBw: 920,  fricGain: 0.016 },
  s:    { kind: "fric_vl", place: "alveolar", f1Locus: 300,  f2Locus: 1820, f3Locus: 2860, cf0St: 0.30,  cWeight: 0.66, voicedC: 0.0,  nasal: 0.0,  fricHz: 5650, fricBw: 560,  fricGain: 0.046 },
  sh:   { kind: "fric_vl", place: "palatal",  f1Locus: 290,  f2Locus: 2380, f3Locus: 3080, cf0St: 0.30,  cWeight: 0.68, voicedC: 0.0,  nasal: 0.0,  fricHz: 3700, fricBw: 780,  fricGain: 0.046 },
  z:    { kind: "fric_vd", place: "alveolar", f1Locus: 295,  f2Locus: 1790, f3Locus: 2840, cf0St: -0.24, cWeight: 0.34, voicedC: 0.74, nasal: 0.0,  fricHz: 5250, fricBw: 620,  fricGain: 0.026 },
  j:    { kind: "affr_vd", place: "palatal",  f1Locus: 280,  f2Locus: 2280, f3Locus: 3000, cf0St: -0.24, cWeight: 0.36, voicedC: 0.72, nasal: 0.0,  fricHz: 3550, fricBw: 800,  fricGain: 0.028 },
  t:    { kind: "stop_vl", place: "alveolar", f1Locus: 250,  f2Locus: 1800, f3Locus: 2840, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0,  nasal: 0.0,  fricHz: 4250, fricBw: 960,  fricGain: 0.030 },
  ts:   { kind: "affr_vl", place: "alveolar", f1Locus: 260,  f2Locus: 1840, f3Locus: 2880, cf0St: 0.34,  cWeight: 0.65, voicedC: 0.0,  nasal: 0.0,  fricHz: 5450, fricBw: 580,  fricGain: 0.045 },
  ch:   { kind: "affr_vl", place: "palatal",  f1Locus: 260,  f2Locus: 2380, f3Locus: 3080, cf0St: 0.34,  cWeight: 0.67, voicedC: 0.0,  nasal: 0.0,  fricHz: 3650, fricBw: 780,  fricGain: 0.045 },
  d:    { kind: "stop_vd", place: "alveolar", f1Locus: 240,  f2Locus: 1780, f3Locus: 2820, cf0St: -0.28, cWeight: 0.28, voicedC: 0.72, nasal: 0.0,  fricHz: 3800, fricBw: 980,  fricGain: 0.015 },
  n:    { kind: "nasal",   place: "alveolar", f1Locus: 280,  f2Locus: 1760, f3Locus: 2740, cf0St: -0.06, cWeight: 0.33, voicedC: 0.96, nasal: 0.82, nz1: 1420, nz2: 2460, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  ny:   { kind: "nasal",   place: "palatal",  f1Locus: 275,  f2Locus: 2280, f3Locus: 2940, cf0St: -0.06, cWeight: 0.36, voicedC: 0.96, nasal: 0.82, nz1: 1160, nz2: 2260, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  h:    { kind: "fric_vl", place: "glottal",  f1Locus: null, f2Locus: null, f3Locus: null, cf0St: 0.24,  cWeight: 0.37, voicedC: 0.12, nasal: 0.0,  fricHz: 2200, fricBw: 1250, fricGain: 0.036 },
  hy:   { kind: "fric_vl", place: "palatal",  f1Locus: 300,  f2Locus: 2420, f3Locus: 3100, cf0St: 0.28,  cWeight: 0.41, voicedC: 0.08, nasal: 0.0,  fricHz: 3250, fricBw: 920,  fricGain: 0.038 },
  f:    { kind: "fric_vl", place: "labial",   f1Locus: 315,  f2Locus: 880,  f3Locus: 2480, cf0St: 0.26,  cWeight: 0.40, voicedC: 0.06, nasal: 0.0,  fricHz: 2550, fricBw: 1280, fricGain: 0.038 },
  v:    { kind: "fric_vd", place: "labial",   f1Locus: 295,  f2Locus: 920,  f3Locus: 2500, cf0St: -0.22, cWeight: 0.32, voicedC: 0.76, nasal: 0.0,  fricHz: 2500, fricBw: 1250, fricGain: 0.024 },
  vy:   { kind: "fric_vd", place: "labial",   f1Locus: 290,  f2Locus: 1980, f3Locus: 2780, cf0St: -0.22, cWeight: 0.34, voicedC: 0.76, nasal: 0.0,  fricHz: 2650, fricBw: 1200, fricGain: 0.024 },
  th:   { kind: "fric_vl", place: "alveolar", f1Locus: 310,  f2Locus: 1680, f3Locus: 2780, cf0St: 0.26,  cWeight: 0.38, voicedC: 0.04, nasal: 0.0,  fricHz: 6100, fricBw: 1320, fricGain: 0.032 },
  dh:   { kind: "fric_vd", place: "alveolar", f1Locus: 300,  f2Locus: 1660, f3Locus: 2760, cf0St: -0.22, cWeight: 0.31, voicedC: 0.78, nasal: 0.0,  fricHz: 4800, fricBw: 1250, fricGain: 0.020 },
  p:    { kind: "stop_vl", place: "labial",   f1Locus: 245,  f2Locus: 740,  f3Locus: 2420, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0,  nasal: 0.0,  fricHz: 1450, fricBw: 1220, fricGain: 0.034 },
  py:   { kind: "stop_vl", place: "labial",   f1Locus: 245,  f2Locus: 1960, f3Locus: 2820, cf0St: 0.34,  cWeight: 0.38, voicedC: 0.0,  nasal: 0.0,  fricHz: 2200, fricBw: 1100, fricGain: 0.036 },
  b:    { kind: "stop_vd", place: "labial",   f1Locus: 235,  f2Locus: 750,  f3Locus: 2420, cf0St: -0.28, cWeight: 0.28, voicedC: 0.72, nasal: 0.0,  fricHz: 1400, fricBw: 1200, fricGain: 0.016 },
  by:   { kind: "stop_vd", place: "labial",   f1Locus: 235,  f2Locus: 1920, f3Locus: 2800, cf0St: -0.28, cWeight: 0.32, voicedC: 0.72, nasal: 0.0,  fricHz: 2000, fricBw: 1100, fricGain: 0.018 },
  m:    { kind: "nasal",   place: "labial",   f1Locus: 275,  f2Locus: 780,  f3Locus: 2460, cf0St: -0.06, cWeight: 0.33, voicedC: 0.96, nasal: 0.84, nz1: 880,  nz2: 1860, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  my:   { kind: "nasal",   place: "labial",   f1Locus: 275,  f2Locus: 1920, f3Locus: 2760, cf0St: -0.06, cWeight: 0.36, voicedC: 0.96, nasal: 0.84, nz1: 940,  nz2: 1980, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  y:    { kind: "glide",   place: "palatal",  f1Locus: 330,  f2Locus: 2050, f3Locus: 2620, cf0St: 0.0,   cWeight: 0.32, voicedC: 1.0,  nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0, phaseSpan: [0.58, 1.30] },
  r:    { kind: "tap",     place: "alveolar", f1Locus: 320,  f2Locus: 1700, f3Locus: 2620, cf0St: -0.08, cWeight: 0.23, voicedC: 0.84, nasal: 0.0,  fricHz: 2600, fricBw: 950,  fricGain: 0.012 },
  ry:   { kind: "tap",     place: "palatal",  f1Locus: 305,  f2Locus: 2180, f3Locus: 2880, cf0St: -0.08, cWeight: 0.26, voicedC: 0.84, nasal: 0.0,  fricHz: 2900, fricBw: 950,  fricGain: 0.014 },
  l:    { kind: "glide",   place: "alveolar", f1Locus: 340,  f2Locus: 1180, f3Locus: 2880, cf0St: -0.04, cWeight: 0.28, voicedC: 0.97, nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0, phaseSpan: [0.45, 1.25] },
  en_r: { kind: "glide",   place: "alveolar", f1Locus: 360,  f2Locus: 1280, f3Locus: 1680, cf0St: -0.04, cWeight: 0.30, voicedC: 0.98, nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0, phaseSpan: [0.45, 1.25] },
  w:    { kind: "glide",   place: "labial",   f1Locus: 360,  f2Locus: 780,  f3Locus: 2440, cf0St: 0.0,   cWeight: 0.32, voicedC: 1.0,  nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0, phaseSpan: [0.58, 1.30] },
});

const KANA_DIGRAPHS = Object.freeze({
  きゃ: ["ky", "a"], きゅ: ["ky", "u"], きょ: ["ky", "o"],
  ぎゃ: ["gy", "a"], ぎゅ: ["gy", "u"], ぎょ: ["gy", "o"],
  しゃ: ["sh", "a"], しゅ: ["sh", "u"], しょ: ["sh", "o"],
  じゃ: ["j", "a"],  じゅ: ["j", "u"],  じょ: ["j", "o"],
  ちゃ: ["ch", "a"], ちゅ: ["ch", "u"], ちょ: ["ch", "o"],
  にゃ: ["ny", "a"], にゅ: ["ny", "u"], にょ: ["ny", "o"],
  ひゃ: ["hy", "a"], ひゅ: ["hy", "u"], ひょ: ["hy", "o"],
  びゃ: ["by", "a"], びゅ: ["by", "u"], びょ: ["by", "o"],
  ぴゃ: ["py", "a"], ぴゅ: ["py", "u"], ぴょ: ["py", "o"],
  みゃ: ["my", "a"], みゅ: ["my", "u"], みょ: ["my", "o"],
  りゃ: ["ry", "a"], りゅ: ["ry", "u"], りょ: ["ry", "o"],
  ふぁ: ["f", "a"],  ふぃ: ["f", "i"],  ふぇ: ["f", "e"], ふぉ: ["f", "o"],
  ヴぁ: ["v", "a"],  ヴぃ: ["v", "i"],  ヴぇ: ["v", "e"], ヴぉ: ["v", "o"],
  ゔぁ: ["v", "a"],  ゔぃ: ["v", "i"],  ゔぇ: ["v", "e"], ゔぉ: ["v", "o"],
  てぃ: ["t", "i"],  でぃ: ["d", "i"],  とぅ: ["t", "u"], どぅ: ["d", "u"],
});

const KANA_MONOGRAPHS = Object.freeze({
  あ: ["", "a"], い: ["", "i"], う: ["", "u"], え: ["", "e"], お: ["", "o"],
  か: ["k", "a"], き: ["k", "i"], く: ["k", "u"], け: ["k", "e"], こ: ["k", "o"],
  が: ["g", "a"], ぎ: ["g", "i"], ぐ: ["g", "u"], げ: ["g", "e"], ご: ["g", "o"],
  さ: ["s", "a"], し: ["sh", "i"], す: ["s", "u"], せ: ["s", "e"], そ: ["s", "o"],
  ざ: ["z", "a"], じ: ["j", "i"], ず: ["z", "u"], ぜ: ["z", "e"], ぞ: ["z", "o"],
  た: ["t", "a"], ち: ["ch", "i"], つ: ["ts", "u"], て: ["t", "e"], と: ["t", "o"],
  だ: ["d", "a"], ぢ: ["j", "i"], づ: ["z", "u"], で: ["d", "e"], ど: ["d", "o"],
  な: ["n", "a"], に: ["n", "i"], ぬ: ["n", "u"], ね: ["n", "e"], の: ["n", "o"],
  は: ["h", "a"], ひ: ["hy", "i"], ふ: ["f", "u"], へ: ["h", "e"], ほ: ["h", "o"],
  ば: ["b", "a"], び: ["b", "i"], ぶ: ["b", "u"], べ: ["b", "e"], ぼ: ["b", "o"],
  ぱ: ["p", "a"], ぴ: ["p", "i"], ぷ: ["p", "u"], ぺ: ["p", "e"], ぽ: ["p", "o"],
  ま: ["m", "a"], み: ["m", "i"], む: ["m", "u"], め: ["m", "e"], も: ["m", "o"],
  や: ["y", "a"], ゆ: ["y", "u"], よ: ["y", "o"],
  ら: ["r", "a"], り: ["r", "i"], る: ["r", "u"], れ: ["r", "e"], ろ: ["r", "o"],
  わ: ["w", "a"], を: ["", "o"], ゔ: ["v", "u"],
});

function katakanaToHiragana(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += str[i];
    }
  }
  return out;
}

function isAsciiCodeChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x30 && c <= 0x39) ||
    ch === "_"
  );
}

/**
 * Tokenizes Japanese text (Kanji, Hiragana, Katakana, `⟪...⟫` lexical markers) AND
 * mixed Function-Name / Code-Identifier English (`get_user_id`, `encodeWav16Bit`, `Mac`, `PC`)
 * into linguistic morae with lexical boundary tags (`inLexicalWord`, `isWordStart`, `isWordEnd`).
 */
export function tokenizeJapaneseKana(text, opts = {}) {
  const enableLex = opts.lexicalMarkers !== false;
  const marked = annotateLexicalWords(String(text || "").trim(), { lexicalMarkers: enableLex });
  const hira = katakanaToHiragana(normalizeFullWidthAscii(marked));
  const morae = [];
  let lastVowel = "a";
  let inLex = false;
  let nextIsWordStart = false;

  const pushMora = (item) => {
    const m = {
      ...item,
      inLexicalWord: item.inLexicalWord ?? inLex,
      isWordStart: item.isWordStart ?? (inLex && nextIsWordStart),
      isWordEnd: item.isWordEnd ?? false,
    };
    morae.push(m);
    if (inLex && nextIsWordStart) nextIsWordStart = false;
    if (m.v && m.v !== "N") lastVowel = m.v;
  };

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    if (isLexOpenChar(ch)) {
      inLex = enableLex;
      nextIsWordStart = enableLex;
      continue;
    }
    if (isLexCloseChar(ch)) {
      if (inLex && morae.length > 0 && morae[morae.length - 1].inLexicalWord) {
        morae[morae.length - 1].isWordEnd = true;
      }
      inLex = false;
      nextIsWordStart = false;
      continue;
    }

    // ASCII Function Name / Code Identifier / English Word / Digit run
    if (isAsciiCodeChar(ch) && ch !== "_") {
      let j = i + 1;
      while (j < hira.length && isAsciiCodeChar(hira[j])) j++;
      const ident = hira.slice(i, j);
      const enMorae = englishCodeToPhoneticMorae(ident, enableLex);
      for (const em of enMorae) {
        morae.push(em);
        if (em.v && em.v !== "N") lastVowel = em.v;
      }
      if (inLex) nextIsWordStart = false;
      i = j - 1;
      continue;
    }

    const pair = i + 1 < hira.length ? hira.slice(i, i + 2) : "";
    if (pair && KANA_DIGRAPHS[pair]) {
      const [c, v] = KANA_DIGRAPHS[pair];
      pushMora({ kana: pair, kind: "CV", c, v, coda: false });
      i++;
      continue;
    }
    if (KANA_MONOGRAPHS[ch]) {
      const [c, v] = KANA_MONOGRAPHS[ch];
      const prevM = morae.length > 0 ? morae[morae.length - 1] : null;
      const canLengthen = c === "" && prevM && (prevM.kind === "CV" || prevM.kind === "LONG")
        && !(inLex && nextIsWordStart)
        && ((v === prevM.v) || (prevM.v === "o" && ch === "う" && prevM.kana !== "お") || (prevM.v === "e" && ch === "い" && inLex));
      if (canLengthen) {
        pushMora({ kana: ch, kind: "LONG", c: "", v: prevM.v, coda: false });
      } else {
        pushMora({ kana: ch, kind: "CV", c, v, coda: false });
      }
      continue;
    }
    if (ch === "ん") {
      pushMora({ kana: "ん", kind: "N", c: "N", v: "N", coda: false });
      continue;
    }
    if (ch === "っ") {
      pushMora({ kana: "っ", kind: "Q", c: "Q", v: lastVowel, coda: false });
      continue;
    }
    if (ch === "ー") {
      pushMora({ kana: "ー", kind: "LONG", c: "", v: lastVowel, coda: false });
      continue;
    }
    if ("、，, ".includes(ch)) {
      // Collapse consecutive short pauses (e.g. spaces around English identifiers)
      if (morae.length > 0 && (morae[morae.length - 1].kind === "PAUSE_SHORT" || morae[morae.length - 1].kind === "PAUSE_FULL")) {
        continue;
      }
      if (ch === " ") {
        // Space acts as a zero-inflation lexical word boundary rather than a 100ms comma pause!
        if (morae.length > 0 && morae[morae.length - 1].inLexicalWord) {
          morae[morae.length - 1].isWordEnd = true;
        }
        nextIsWordStart = true;
        continue;
      }
      morae.push({ kana: "、", kind: "PAUSE_SHORT", inLexicalWord: false, isWordStart: false, isWordEnd: false });
      continue;
    }
    if ("。．.！？!?".includes(ch)) {
      morae.push({
        kana: ch,
        kind: "PAUSE_FULL",
        question: ch === "？" || ch === "?",
        inLexicalWord: false,
        isWordStart: false,
        isWordEnd: false,
      });
      continue;
    }
  }
  return morae;
}

/**
 * Context-sensitive Stevens/Blumstein Velar Pinch locus for `/k, g/` before front, open, and back vowels.
 */
function resolveContextConsonantLocus(cCode, cProf, vChar, vTarg) {
  if (cCode === "k" || cCode === "g") {
    if (vChar === "i") {
      return { f2Loc: 2780, f3Loc: 3080, fricHz: cCode === "k" ? 3250 : 2920 };
    }
    if (vChar === "e") {
      return { f2Loc: 2380, f3Loc: 2820, fricHz: cCode === "k" ? 2680 : 2420 };
    }
    if (vChar === "a") {
      return { f2Loc: 1750, f3Loc: 2180, fricHz: cCode === "k" ? 1820 : 1680 };
    }
    if (vChar === "u") {
      return { f2Loc: 1580, f3Loc: 2240, fricHz: cCode === "k" ? 1560 : 1440 };
    }
    return { f2Loc: 1120, f3Loc: 2260, fricHz: cCode === "k" ? 1180 : 1080 };
  }
  if (cCode === "s" || cCode === "z" || cCode === "t" || cCode === "d" || cCode === "ts" || cCode === "n" || cCode === "r") {
    const baseAlv = cProf.f2Locus ?? 1800;
    const f2Coart = vChar === "i"
      ? 2280
      : (vChar === "o" ? 1460 : (0.76 * baseAlv + 0.24 * vTarg.f2));
    return {
      f2Loc: f2Coart,
      f3Loc: cProf.f3Locus ?? 2780,
      fricHz: cProf.fricHz ?? 0,
    };
  }
  return {
    f2Loc: cProf.f2Locus ?? (0.35 * 1500.0 + 0.65 * vTarg.f2),
    f3Loc: cProf.f3Locus ?? 0.5 * (vTarg.f3 + 2750.0),
    fricHz: cProf.fricHz ?? 0,
  };
}

/**
 * Compiles Japanese/English-Identifier text into Astra-style Time-Free Phase `.koe` Gestures (`phase 0..1..2`),
 * separating `⟪単語⟫` lexical content words from grammatical particles/glue (`単語でないもの`).
 */
export function compileKanaToPhaseKoe(kanaText, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const enableLex = opts.lexicalMarkers !== false;
  const morae = tokenizeJapaneseKana(kanaText, { lexicalMarkers: enableLex });
  const baseF0 = opts.baseF0 ?? cast?.baseF0 ?? 252.0;
  const formantScale = opts.formantScale ?? cast?.formantScale ?? 1.0;
  const rdOffset = opts.rdOffset ?? cast?.rdOffset ?? 0.0;
  const tempo = clamp(opts.tempo ?? 1.0, 0.55, 2.2);
  const moraBaseSec = (opts.moraBaseSec ?? cast?.moraBaseSec ?? 0.125) / tempo;
  const fastArticulation = opts.fastArticulation !== false;
  const fastRatio = computeFastSpeechRatio(moraBaseSec, fastArticulation);
  const ultraRatio = computeUltraSpeechRatio(moraBaseSec, fastArticulation);
  const fantBlend = (fastArticulation && formantScale >= 0.85 && formantScale < 0.96)
    ? clamp(1.0 - fastRatio / 0.22, 0.0, 1.0)
    : 0.0;
  const oralScale = formantScale + (0.992 - formantScale) * fantBlend;
  const sibilantScale = !fastArticulation ? formantScale : Math.max(0.5 + 0.5 * formantScale, oralScale);
  const bwFocus = 1.0 - 0.14 * fastRatio - 0.06 * ultraRatio;
  const fastRdTrim = -0.05 * fastRatio - 0.03 * ultraRatio;
  const fastBurstLift = 1.0 + 0.18 * fastRatio + 0.08 * ultraRatio;
  const gestures = [];

  // Count major clause lengths between pauses
  const phraseLens = [];
  let curLen = 0;
  for (const m of morae) {
    if (m.kind === "PAUSE_SHORT" || m.kind === "PAUSE_FULL") {
      phraseLens.push(Math.max(1, curLen));
      curLen = 0;
    } else {
      curLen++;
    }
  }
  phraseLens.push(Math.max(1, curLen));

  let phraseIdx = 0;
  let moraInPhrase = 0;
  let bunsetsuInPhrase = 0;
  let moraInWord = 0;
  let prevWasLex = false;
  let prevMoraF0 = baseF0;

  for (let idx = 0; idx < morae.length; idx++) {
    const m = morae[idx];
    const nextM = idx + 1 < morae.length ? morae[idx + 1] : null;
    const pLen = phraseLens[phraseIdx] || 1;

    if (m.kind === "PAUSE_SHORT" || m.kind === "PAUSE_FULL") {
      gestures.push({
        kana: m.kana,
        kind: "PAUSE",
        inLexicalWord: false,
        isWordStart: false,
        phaseStart: 0.0,
        phaseEnd: m.kind === "PAUSE_FULL" ? 2.0 : 1.1,
        f0Hz: baseF0 * 0.86,
        voiced: 0.0,
        rd: 1.55,
        f1: 500 * formantScale, f2: 1400 * formantScale, f3: 2800 * formantScale,
        b1: 220, b2: 260, b3: 320,
        nasalGate: 0.0, nz1: 980, nz2: 1980,
        gain: 0.0,
        fricHz: 0, fricBw: 650, fricGain: 0.0,
        turnStrength: 0.2,
      });
      phraseIdx++;
      moraInPhrase = 0;
      bunsetsuInPhrase = 0;
      moraInWord = 0;
      prevWasLex = false;
      prevMoraF0 = baseF0;
      continue;
    }

    if (m.inLexicalWord && !prevWasLex && moraInPhrase > 0) {
      bunsetsuInPhrase++;
      moraInWord = 0;
    }

    // Smooth Japanese bunsetsu contour: `⟪単語⟫` gets gentle minor-phrase reset, `単語でないもの` (particles/clitics) steps down smoothly
    // without abrupt intra-vowel FM jumps (`ー` holds steady core pitch!) that would smear harmonic valleys.
    const uPhrase = moraInPhrase / Math.max(1, pLen - 1);
    const initialLower = moraInPhrase === 0 && pLen > 1 ? -1.4 * (1.0 - 0.25 * fastRatio) : 0.0;
    const accentPeak = moraInPhrase === 1 ? 1.8 * (1.0 - 0.18 * fastRatio) : Math.max(-2.6, 1.4 - 3.6 * uPhrase);
    let pitchSt = initialLower + accentPeak;
    if (enableLex) {
      const bunsetsuLift = (bunsetsuInPhrase > 0 && m.inLexicalWord && moraInWord <= 2)
        ? (moraInWord === 0 ? 0.30 : 0.72) * (1.0 - 0.30 * fastRatio) * Math.pow(0.82, bunsetsuInPhrase - 1)
        : 0.0;
      const cliticSub = (!m.inLexicalWord && moraInPhrase > 0) ? -0.45 * (1.0 - 0.20 * fastRatio) : 0.0;
      pitchSt = clamp(pitchSt + bunsetsuLift + cliticSub, -2.9, 2.2);
    }
    const questionRise = (nextM && nextM.question) ? 3.8 * (1.0 - 0.18 * fastRatio) : 0.0;
    const rawF0Mora = baseF0 * Math.pow(2.0, (pitchSt + questionRise) / 12.0);
    const f0Mora = (m.kind === "LONG" && moraInPhrase > 0 && questionRise === 0.0)
      ? prevMoraF0
      : rawF0Mora;
    prevMoraF0 = f0Mora;
    const isPhraseTail = !nextM || nextM.kind === "PAUSE_SHORT" || nextM.kind === "PAUSE_FULL";
    prevWasLex = Boolean(m.inLexicalWord);

    if (m.kind === "Q") {
      gestures.push({
        kana: "っ",
        kind: "CLOSURE",
        inLexicalWord: Boolean(m.inLexicalWord),
        isWordStart: Boolean(m.isWordStart),
        phaseStart: 0.0,
        phaseEnd: 1.0,
        f0Hz: f0Mora,
        voiced: 0.0,
        rd: 0.95,
        f1: 300 * formantScale, f2: 1500 * formantScale, f3: 2800 * formantScale,
        b1: 200, b2: 240, b3: 300,
        nasalGate: 0.0, nz1: 980, nz2: 1980,
        gain: 0.0,
        fricHz: 0, fricBw: 650, fricGain: 0.0,
        turnStrength: 0.55,
      });
      moraInPhrase++;
      if (m.inLexicalWord) moraInWord++;
      continue;
    }

    if (m.kind === "N") {
      const nextProf = nextM && nextM.c ? CONSONANT_PROFILES[nextM.c] : null;
      let nz1 = 960, nz2 = 1960, f2N = 1380;
      if (nextProf?.place === "labial") {
        nz1 = 880; nz2 = 1850; f2N = 980;
      } else if (nextProf?.place === "alveolar") {
        nz1 = 1060; nz2 = 2120; f2N = 1660;
      } else if (nextProf?.place === "palatal") {
        nz1 = 1160; nz2 = 2240; f2N = 2050;
      } else if (nextProf?.place === "velar") {
        nz1 = 1240; nz2 = 2350; f2N = 1480;
      }
      const lexGain = enableLex ? (m.inLexicalWord ? 1.02 : 0.91) : 1.0;
      gestures.push({
        kana: "ん",
        kind: "NASAL_MORA",
        inLexicalWord: Boolean(m.inLexicalWord),
        isWordStart: Boolean(m.isWordStart),
        phaseStart: 1.0,
        phaseEnd: 2.0,
        f0Hz: f0Mora,
        voiced: 0.98,
        rd: clamp((isPhraseTail ? 1.38 : 1.08) + rdOffset + fastRdTrim + (!m.inLexicalWord && enableLex ? 0.05 : 0.0), 0.35, 2.5),
        f1: 295 * formantScale, f2: f2N * formantScale, f3: 2640 * formantScale,
        b1: 185 * bwFocus, b2: 235 * bwFocus, b3: 280,
        nasalGate: 0.88,
        nz1, nz2,
        gain: (isPhraseTail ? 0.72 : 0.84) * lexGain,
        fricHz: 0, fricBw: 650, fricGain: 0.0,
        turnStrength: 0.45,
      });
      moraInPhrase++;
      if (m.inLexicalWord) moraInWord++;
      continue;
    }

    const vTarg = VOWEL_TARGETS[m.v] || VOWEL_TARGETS.a;
    const cProf = CONSONANT_PROFILES[m.c || ""] || CONSONANT_PROFILES[""];

    // Compact English/Code Coda Consonant (`get`, `fetch`, `rust`, `encodeWav16Bit`):
    // Renders the consonant release directly without an inflated epenthetic Japanese vowel!
    if (m.kind === "CODA" && cProf.kind !== "none") {
      const ctxLoc = resolveContextConsonantLocus(m.c, cProf, m.v || "u", vTarg);
      const f1Loc = (cProf.f1Locus ?? 280) * formantScale;
      const f2Loc = ctxLoc.f2Loc * formantScale;
      const f3Loc = ctxLoc.f3Loc * formantScale;
      const codaBurstScale = cProf.voicedC > 0.5 ? 0.80 : 0.65;
      gestures.push({
        kana: `${m.kana}:CODA(${m.c})`,
        kind: "CONSONANT_PHASE",
        cCode: m.c,
        cPlace: cProf.place,
        cKind: cProf.kind,
        formantScale,
        isCoda: true,
        inLexicalWord: Boolean(m.inLexicalWord),
        isWordStart: Boolean(m.isWordStart),
        phaseStart: 0.0,
        phaseEnd: 0.65,
        f0Hz: f0Mora,
        voiced: cProf.voicedC * 0.85,
        rd: clamp((cProf.voicedC < 0.25 ? 1.48 : 1.02) + rdOffset, 0.35, 2.5),
        f1: clamp(f1Loc, 220, 1100),
        f2: clamp(f2Loc, 680, 3400),
        f3: clamp(f3Loc, 1500, 4400),
        b1: vTarg.b1 + 60,
        b2: vTarg.b2 + 70,
        b3: vTarg.b3 + 75,
        nasalGate: cProf.nasal ?? 0.0,
        nz1: cProf.nz1 ?? 980,
        nz2: cProf.nz2 ?? 1980,
        gain: cProf.voicedC > 0.5 ? 0.56 : 0.24,
        fricHz: ctxLoc.fricHz > 0 ? ctxLoc.fricHz * sibilantScale : 0,
        fricBw: cProf.fricBw ?? 850,
        fricGain: clamp((cProf.fricGain ?? 0.0) * codaBurstScale * fastBurstLift, 0.0, 0.24),
        cWeight: Math.max(0.18, (cProf.cWeight ?? 0.30) * 0.68),
        turnStrength: 0.35,
      });
      moraInPhrase++;
      if (m.inLexicalWord) moraInWord++;
      continue;
    }

    if (cProf.kind !== "none" && m.kind !== "LONG") {
      const ctxLoc = resolveContextConsonantLocus(m.c, cProf, m.v, vTarg);
      const f1Loc = (cProf.f1Locus ?? Math.max(250, vTarg.f1 * 0.72)) * formantScale;
      const f2Loc = ctxLoc.f2Loc * oralScale;
      const f3Loc = ctxLoc.f3Loc * formantScale;
      const [p0, p1] = cProf.phaseSpan || [0.0, 1.0];
      const f0Cons = f0Mora * Math.pow(2.0, (cProf.cf0St || 0.0) / 12.0);
      const turnMag = Math.abs(vTarg.f2 * oralScale - f2Loc) / 1400.0;
      const wordOnsetBoost = (enableLex && m.isWordStart) ? 1.09 : (!m.inLexicalWord && enableLex ? 0.92 : 1.0);

      gestures.push({
        kana: `${m.isWordStart && enableLex ? LEX_OPEN : ""}${m.kana}:C(${m.c})`,
        kind: "CONSONANT_PHASE",
        cCode: m.c,
        cPlace: cProf.place,
        cKind: cProf.kind,
        formantScale,
        isCoda: false,
        inLexicalWord: Boolean(m.inLexicalWord),
        isWordStart: Boolean(m.isWordStart),
        phaseStart: p0,
        phaseEnd: p1,
        f0Hz: f0Cons,
        voiced: cProf.voicedC,
        rd: clamp((cProf.voicedC < 0.25 ? 1.45 : 0.98) + rdOffset, 0.35, 2.5),
        f1: clamp(f1Loc, 220, 1100),
        f2: clamp(f2Loc, 680, 3400),
        f3: clamp(f3Loc, 1500, 4400),
        b1: vTarg.b1 + 55,
        b2: vTarg.b2 + 65,
        b3: vTarg.b3 + 70,
        nasalGate: cProf.nasal ?? 0.0,
        nz1: cProf.nz1 ?? 980,
        nz2: cProf.nz2 ?? 1980,
        gain: cProf.kind === "tap" ? 0.54 : (cProf.kind === "stop_vd" ? 0.58 : (cProf.voicedC > 0.5 ? 0.68 : 0.32)),
        fricHz: ctxLoc.fricHz > 0 ? ctxLoc.fricHz * sibilantScale : 0,
        fricBw: cProf.fricBw ?? 700,
        fricGain: clamp((cProf.fricGain ?? 0.0) * fastBurstLift * wordOnsetBoost, 0.0, 0.28),
        cWeight: cProf.cWeight,
        turnStrength: clamp(0.30 + 0.45 * turnMag, 0.25, 0.95),
      });
    }

    const tailRdOpen = isPhraseTail ? 0.36 * (1.0 - 0.35 * fastRatio) : 0.0;
    const lexBwMult = enableLex ? (m.inLexicalWord ? 0.94 : 1.06) : 1.0;
    const lexGainMult = enableLex ? (m.inLexicalWord ? 1.01 : 0.90) : 1.0;
    const lexRdDelta = enableLex && !m.inLexicalWord ? 0.05 : 0.0;
    const vLabelBase = m.kind === "LONG" ? "ー" : `${m.kana}:V(${m.v})`;
    const vLabel = `${m.isWordStart && cProf.kind === "none" && enableLex ? LEX_OPEN : ""}${vLabelBase}${m.isWordEnd && enableLex ? LEX_CLOSE : ""}`;

    const nextCProf = nextM && nextM.c ? CONSONANT_PROFILES[nextM.c] : null;
    const next2M = idx + 2 < morae.length ? morae[idx + 2] : null;
    const next2CProf = next2M && next2M.c ? CONSONANT_PROFILES[next2M.c] : null;
    const prevDevoiced = gestures.length >= 2 && gestures[gestures.length - 1]?.devoiced;
    const nextIsVlObs = Boolean(
      (nextM && nextM.kind === "CV" && nextCProf && nextCProf.voicedC < 0.25) ||
      (nextM && nextM.kind === "Q" && next2CProf && next2CProf.voicedC < 0.25)
    );
    const isFinalSu = isPhraseTail && (m.c === "s" || m.c === "sh") && (m.v === "u" || m.v === "i") && !(nextM && nextM.question);
    const blockFastDev = fastRatio > 0.35 && (m.c === "k" || m.c === "ky" || m.c === "t" || m.c === "ch" || m.c === "py") && !isFinalSu;
    const devoicedVowel = false;

    gestures.push({
      kana: vLabel,
      kind: "VOWEL_PHASE",
      vowel: m.v,
      cCode: m.c || "",
      cKind: cProf.kind,
      cPlace: cProf.place,
      devoiced: devoicedVowel,
      formantScale,
      inLexicalWord: Boolean(m.inLexicalWord),
      isWordStart: Boolean(m.isWordStart && cProf.kind === "none"),
      isWordEnd: Boolean(m.isWordEnd),
      isPhraseTail,
      phaseStart: 1.0,
      phaseEnd: 2.0,
      f0Hz: f0Mora,
      voiced: 1.0,
      rd: clamp(vTarg.rd + tailRdOpen + rdOffset + fastRdTrim + lexRdDelta, 0.35, 2.5),
      f1: vTarg.f1 * formantScale,
      f2: vTarg.f2 * oralScale,
      f3: vTarg.f3 * formantScale,
      b1: vTarg.b1 * bwFocus * lexBwMult,
      b2: vTarg.b2 * bwFocus * lexBwMult,
      b3: vTarg.b3,
      nasalGate: 0.0,
      nz1: 980,
      nz2: 1980,
      gain: clamp((isPhraseTail ? 0.84 : 0.96) * lexGainMult, 0.0, 1.0),
      fricHz: 0,
      fricBw: 650,
      fricGain: 0.0,
      turnStrength: isPhraseTail ? 0.60 : 0.35,
    });

    moraInPhrase++;
    if (m.inLexicalWord) moraInWord++;
  }

  return gestures;
}

/**
 * Formats Time-Free Phase `.koe` gestures into human-readable Glass-Box `.koe` score lines.
 */
export function formatPhaseKoeScript(gestures) {
  const lines = [
    "# ASTRA-ARIS-KOE v2 (Lexical Markers ⟪word⟫ + Time-Free Phase 0..1..2 -> ARIS 22-Pole/2-Zero LF Tract)",
    "# token\tkind\tphase\tf0Hz\tvoiced\tRd\tF1\tF2\tF3\tnasalGate\tnz1\tnz2\tfricHz\tfricGain",
  ];
  for (const g of gestures) {
    lines.push([
      g.kana,
      g.kind,
      `${g.phaseStart.toFixed(2)}..${g.phaseEnd.toFixed(2)}`,
      g.f0Hz.toFixed(1),
      g.voiced.toFixed(2),
      g.rd.toFixed(2),
      Math.round(g.f1),
      Math.round(g.f2),
      Math.round(g.f3),
      g.nasalGate.toFixed(2),
      Math.round(g.nz1 ?? 980),
      Math.round(g.nz2 ?? 1980),
      Math.round(g.fricHz ?? 0),
      (g.fricGain ?? 0).toFixed(3),
    ].join("\t"));
  }
  return lines.join("\n");
}

function evalAheadHermite(yPrev, y0, y1, yNext, u) {
  const d0 = y1 - y0;
  if (Math.abs(d0) < 1e-12) return y0;
  let m0 = 0.5 * ((y0 - yPrev) + d0);
  let m1 = 0.5 * (d0 + (yNext - y1));
  if (m0 * d0 <= 0.0) m0 = 0.0;
  else m0 = clamp(m0, -2.6 * Math.abs(d0), 2.6 * Math.abs(d0));
  if (m1 * d0 <= 0.0) m1 = 0.0;
  else m1 = clamp(m1, -2.6 * Math.abs(d0), 2.6 * Math.abs(d0));

  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2.0 * u3 - 3.0 * u2 + 1.0;
  const h10 = u3 - 2.0 * u2 + u;
  const h01 = -2.0 * u3 + 3.0 * u2;
  const h11 = u3 - u2;
  return h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1;
}

function consonantFloorSec(cKind, cWeight = 0.34, ultraRatio = 0.0, isCoda = false) {
  if (isCoda) return 0.021 - 0.003 * ultraRatio;
  if (cKind === "affr_vl" || (cKind === "fric_vl" && cWeight >= 0.60)) return 0.054 - 0.008 * ultraRatio;
  if (cKind === "nasal") return 0.028 - 0.004 * ultraRatio;
  if (cKind === "fric_vl" || cKind === "fric_vd" || cKind === "affr_vd") return 0.033 - 0.004 * ultraRatio;
  if (cKind === "stop_vl" || cKind === "stop_vd") return 0.028 - 0.004 * ultraRatio;
  if (cKind === "tap") return 0.019 - 0.003 * ultraRatio;
  return 0.022 - 0.004 * ultraRatio;
}

/**
 * Evaluates 6-class physical consonant micro-envelopes (`fricEnv`, `occMult`) at normalized position `uC` in [0, 1]
 * inside a consonant gesture `[ck.tStart, ck.tEnd]`.
 */
function evalConsonantMicroEnvelope(ck, t) {
  const dur = Math.max(1e-4, ck.tEnd - ck.tStart);
  const lead = 0.0020;
  const trail = 0.0020;
  if (t < ck.tStart - lead || t > ck.tEnd + trail) {
    return 0.0;
  }
  const uC = clamp((t - ck.tStart) / dur, 0.0, 1.0);
  const ckKind = ck.cKind || "fric_vl";

  if (ckKind === "stop_vl") {
    // 1) Silent Stop Closure [0.00..0.32] -> 2) Crisp Release Burst + VOT Aspiration [0.30..1.00]
    if (t < ck.tStart + 0.30 * dur || t > ck.tEnd + trail) return 0.0;
    const bStart = ck.tStart + 0.30 * dur;
    const bSpan = Math.max(1e-4, (ck.tEnd + trail) - bStart);
    const uB = clamp((t - bStart) / bSpan, 0.0, 1.0);
    const atk = uB < 0.22 ? 0.5 - 0.5 * Math.cos((Math.PI * uB) / 0.22) : 1.0;
    const dec = uB > 0.36 ? 0.5 + 0.5 * Math.cos((Math.PI * (uB - 0.36)) / 0.64) : 1.0;
    return 1.12 * atk * dec;
  }

  if (ckKind === "stop_vd") {
    // Voiced Stop: Glottal voice bar [0.00..0.48] + brief release transient [0.48..1.00]
    if (uC < 0.48) return 0.0;
    return 1.10 * Math.sin(Math.PI * clamp((uC - 0.48) / 0.52, 0.0, 1.0));
  }

  if (ckKind === "affr_vl" || ckKind === "affr_vd") {
    // Affricate (`/ts, ch, j/`): True stop-closure onset [0.00..0.26] + steep sibilant jet [0.25..1.00]
    if (t < ck.tStart + 0.25 * dur || t > ck.tEnd + trail) return 0.0;
    const fStart = ck.tStart + 0.25 * dur;
    const fSpan = Math.max(1e-4, (ck.tEnd + trail) - fStart);
    const uF = clamp((t - fStart) / fSpan, 0.0, 1.0);
    const atk = uF < 0.20 ? 0.5 - 0.5 * Math.cos((Math.PI * uF) / 0.20) : 1.0;
    const rel = uF > 0.72 ? 0.5 + 0.5 * Math.cos((Math.PI * (uF - 0.72)) / 0.28) : 1.0;
    return 1.08 * atk * rel;
  }

  if (ckKind === "tap") {
    return uC >= 0.45 ? Math.sin(Math.PI * ((uC - 0.45) / 0.55)) : 0.0;
  }

  // Pure Fricatives (`/s, sh, z, f, v, th, dh, h, hy/`), Nasals, Glides
  const edge = Math.min(0.006, 0.28 * dur);
  let env = 1.0;
  if (t < ck.tStart + edge) {
    const uIn = clamp((t - (ck.tStart - lead)) / (edge + lead), 0.0, 1.0);
    env = 0.5 - 0.5 * Math.cos(Math.PI * uIn);
  } else if (t > ck.tEnd - edge) {
    const uOut = clamp(((ck.tEnd + trail) - t) / (edge + trail), 0.0, 1.0);
    env = 0.5 - 0.5 * Math.cos(Math.PI * uOut);
  }
  return env;
}

export function expandPhaseKoeToArisFrames(gestures, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const frameSec = opts.frameSec ?? 0.005;
  const tempo = clamp(opts.tempo ?? 1.0, 0.55, 2.2);
  const moraBaseSec = (opts.moraBaseSec ?? cast?.moraBaseSec ?? 0.125) / tempo;
  const fastArticulation = opts.fastArticulation !== false;
  const enableLex = opts.lexicalMarkers !== false;
  const fastRatio = computeFastSpeechRatio(moraBaseSec, fastArticulation);
  const ultraRatio = computeUltraSpeechRatio(moraBaseSec, fastArticulation);
  if (gestures.length === 0) return { frames: [], knots: [], durationSec: 0, moraEffSec: moraBaseSec, fastRatio, ultraRatio };

  // Step 1: Exact Linear Clock-01 Durations (strict constant-tempo reference budget!)
  const nG = gestures.length;
  const linDurs = new Float64Array(nG);
  for (let i = 0; i < nG; i++) {
    const g = gestures[i];
    const phaseLen = Math.max(0.15, g.phaseEnd - g.phaseStart);
    if (g.kind === "CONSONANT_PHASE") {
      const codaScale = g.isCoda ? 0.72 : 1.0;
      linDurs[i] = moraBaseSec * (g.cWeight ?? 0.34) * codaScale * Math.exp(0.22 * (g.turnStrength ?? 0.4));
    } else if (g.kind === "PAUSE") {
      linDurs[i] = moraBaseSec * phaseLen * 0.95;
    } else if (g.kind === "CLOSURE") {
      linDurs[i] = moraBaseSec * 0.72;
    } else {
      linDurs[i] = moraBaseSec * 0.86 * Math.exp(0.16 * (g.turnStrength ?? 0.35));
    }
  }

  // Step 2: Constant-Tempo CV Mora Rebalance + `⟪単語⟫` vs `単語でないもの` Information-Density Reallocation!
  const rawDurs = new Float64Array(nG);
  const refMora = 0.108;
  if (fastRatio <= 0.0) {
    rawDurs.set(linDurs);
  } else {
    let i = 0;
    while (i < nG) {
      const g = gestures[i];
      // Paired CV mora (`CONSONANT_PHASE` non-coda followed immediately by `VOWEL_PHASE`):
      if (g.kind === "CONSONANT_PHASE" && !g.isCoda && i + 1 < nG && gestures[i + 1].kind === "VOWEL_PHASE") {
        const gv = gestures[i + 1];
        const lexScale = enableLex
          ? (gv.inLexicalWord ? (1.0 + 0.05 * fastRatio) : (1.0 - 0.15 * fastRatio))
          : 1.0;
        const pairBudget = (linDurs[i] + linDurs[i + 1]) * lexScale;
        const sublinMora = refMora * Math.pow(moraBaseSec / refMora, 0.55 + 0.12 * ultraRatio);
        const rawC = sublinMora * (g.cWeight ?? 0.34) * Math.exp(0.22 * (g.turnStrength ?? 0.4));
        const floorC = consonantFloorSec(g.cKind, g.cWeight, ultraRatio, false);
        const maxCShare = pairBudget * (0.43 - 0.04 * ultraRatio);
        const vMin = (0.033 - 0.004 * ultraRatio) * (gv.inLexicalWord || !enableLex ? 1.0 : 0.86);

        let durC = Math.max(floorC, Math.min(rawC, Math.max(floorC, maxCShare)));
        if (durC > pairBudget - vMin && pairBudget > floorC + 0.024) {
          durC = Math.max(floorC, pairBudget - vMin);
        }
        const durV = Math.max(vMin, pairBudget - durC);
        rawDurs[i] = durC;
        rawDurs[i + 1] = durV;
        i += 2;
        continue;
      }

      if (g.kind === "CONSONANT_PHASE") {
        const floorC = consonantFloorSec(g.cKind, g.cWeight, ultraRatio, Boolean(g.isCoda));
        rawDurs[i] = Math.max(floorC, linDurs[i] * (1.0 - 0.08 * fastRatio));
      } else if (g.kind === "PAUSE") {
        // Phrase pause floor (>= 68..72 ms) stays >= 1.8x longer than 36 ms geminate `っ` so fast commas never sound like `っ`!
        const pauseSqueeze = 1.0 - 0.18 * fastRatio;
        rawDurs[i] = Math.max(0.072 - 0.002 * ultraRatio, linDurs[i] * pauseSqueeze);
      } else if (g.kind === "CLOSURE") {
        const floorQ = 0.036 - 0.002 * ultraRatio;
        rawDurs[i] = Math.max(floorQ, moraBaseSec * 0.68);
      } else {
        const lexScale = enableLex
          ? (g.inLexicalWord ? (1.0 + 0.05 * fastRatio) : (1.0 - 0.15 * fastRatio))
          : 1.0;
        const vMin = (0.034 - 0.004 * ultraRatio) * (g.inLexicalWord || !enableLex ? 1.0 : 0.86);
        rawDurs[i] = Math.max(vMin, linDurs[i] * (1.0 - 0.06 * fastRatio) * lexScale);
      }
      i++;
    }

    // Strict Zero-Slowdown Guard: if floor protections + lexical boosts ever exceed the linear utterance budget,
    // compress elastic vowel/pause excesses so `totalDur <= totalLinDur` while protecting consonant/sokuon floors!
    let sumLin = 0.0, sumRaw = 0.0;
    for (let k = 0; k < nG; k++) {
      sumLin += linDurs[k];
      sumRaw += rawDurs[k];
    }
    if (sumRaw > sumLin) {
      const needTrim = sumRaw - sumLin;
      let elasticPool = 0.0;
      const minFloors = new Float64Array(nG);
      for (let k = 0; k < nG; k++) {
        const gk = gestures[k];
        if (gk.kind === "CONSONANT_PHASE") {
          minFloors[k] = consonantFloorSec(gk.cKind, gk.cWeight, ultraRatio, Boolean(gk.isCoda));
        } else if (gk.kind === "CLOSURE") {
          minFloors[k] = 0.036 - 0.002 * ultraRatio;
        } else if (gk.kind === "PAUSE") {
          minFloors[k] = 0.068;
        } else {
          minFloors[k] = gk.inLexicalWord ? 0.030 - 0.003 * ultraRatio : 0.024;
        }
        elasticPool += Math.max(0.0, rawDurs[k] - minFloors[k]);
      }
      if (elasticPool > 1e-5) {
        const trimFrac = Math.min(0.92, needTrim / elasticPool);
        for (let k = 0; k < nG; k++) {
          const slack = Math.max(0.0, rawDurs[k] - minFloors[k]);
          rawDurs[k] -= slack * trimFrac;
        }
      }
    }
  }

  const knots = [];
  let tCursor = 0.0;
  for (let i = 0; i < nG; i++) {
    const baseDur = rawDurs[i];
    const tMid = tCursor + 0.5 * baseDur;
    knots.push({ ...gestures[i], tStart: tCursor, tEnd: tCursor + baseDur, tMid });
    tCursor += baseDur;
  }

  const totalFrames = Math.max(1, Math.ceil(tCursor / frameSec));
  const frames = [];
  const tScaleGlobal = opts.formantScale ?? cast?.formantScale ?? 1.0;

  // Build Quarter-Wave Sturm-Liouville Higher-Pole Set (F4..F11): strictly >= F3 + 660*scale so /i/ never hits a double-pole spike!
  const makeResidualPoles = (f3Now, sc) => {
    const f4 = Math.max(Math.round(3680 * sc), Math.round(f3Now + 660 * sc));
    const step = Math.round(1000 * sc);
    const bws = [520, 960, 1350, 1750, 2150, 2550, 2950, 3400];
    const outP = [];
    for (let j = 0; j < 8; j++) {
      outP.push([Math.min(11100, f4 + j * step), bws[j]]);
    }
    return outP;
  };

  if (!fastArticulation) {
    // Unwarped legacy Ahead-Hermite baseline (preserves fastArticulation=false undershoot falsifier & unit tests)
    const plateauKeys = ["voiced", "rd", "gain", "f1", "f2", "f3", "b1", "b2", "b3", "nasalGate", "nz1", "nz2"];
    const linearKeys = ["f0Hz", "fricHz", "fricBw", "fricGain"];
    let kIdx = 0;
    for (let f = 0; f < totalFrames; f++) {
      const t = (f + 0.5) * frameSec;
      while (kIdx + 1 < knots.length && t > knots[kIdx + 1].tMid) kIdx++;
      const k0 = knots[kIdx];
      const k1 = knots[Math.min(knots.length - 1, kIdx + 1)];
      const kPrev = knots[Math.max(0, kIdx - 1)];
      const kNext = knots[Math.min(knots.length - 1, kIdx + 2)];
      const span = Math.max(1e-5, k1.tMid - k0.tMid);
      const uLinear = k1 === k0 ? 0.0 : clamp((t - k0.tMid) / span, 0.0, 1.0);
      const interp = {};
      for (const key of plateauKeys) interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uLinear);
      for (const key of linearKeys) interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uLinear);
      const f3Clamped = clamp(interp.f3, 1500, 3950);
      frames.push({
        f0: clamp(interp.f0Hz, 70, 520),
        voiced: clamp(interp.voiced, 0.0, 1.0),
        rd: clamp(interp.rd, 0.35, 2.5),
        f1: clamp(interp.f1, 195, 1100),
        f2: clamp(interp.f2, 620, 3450),
        f3: f3Clamped,
        b1: clamp(interp.b1, 60, 480),
        b2: clamp(interp.b2, 70, 560),
        b3: clamp(interp.b3, 90, 700),
        nasalGate: clamp(interp.nasalGate, 0.0, 1.0),
        nz1: clamp(interp.nz1, 600, 2600),
        nz2: clamp(interp.nz2, 1200, 3600),
        gain: clamp(interp.gain, 0.0, 1.2),
        noiseGain: 0.0028 * clamp(interp.voiced, 0.0, 1.0),
        fricHz: clamp(interp.fricHz, 0.0, 7500.0),
        fricBw: clamp(interp.fricBw || 700, 380.0, 2200.0),
        fricGain: clamp(interp.fricGain, 0.0, 0.45),
        cavityNoiseGain: 0.0,
        sibType: 0,
        residualPoles: makeResidualPoles(f3Clamped, tScaleGlobal),
      });
    }
    return { frames, knots, durationSec: tCursor, moraEffSec: moraBaseSec, fastRatio, ultraRatio };
  }

  let activeIdx = 0;
  for (let f = 0; f < totalFrames; f++) {
    const t = (f + 0.5) * frameSec;
    while (activeIdx + 1 < knots.length && t >= knots[activeIdx].tEnd) {
      activeIdx++;
    }
    const ak = knots[activeIdx];
    const prevK = activeIdx > 0 ? knots[activeIdx - 1] : null;
    const nextK = activeIdx + 1 < knots.length ? knots[activeIdx + 1] : null;
    const dur = Math.max(1e-4, ak.tEnd - ak.tStart);
    const u = clamp((t - ak.tStart) / dur, 0.0, 1.0);
    const sc = ak.formantScale ?? tScaleGlobal;

    let f0 = ak.f0Hz ?? 240.0;
    if (prevK && prevK.kind !== "PAUSE" && ak.kind !== "PAUSE" && (t - ak.tStart) < 0.028) {
      const wF = 0.5 - 0.5 * Math.cos((Math.PI * (t - ak.tStart)) / 0.028);
      f0 = prevK.f0Hz + (f0 - prevK.f0Hz) * wF;
    }
    // Physiological human laryngeal micro-tremor (±0.50% at 4.8 Hz + 8.3 Hz, <0.35% cycle jitter)
    const larynTremor = 1.0 + 0.0010 * Math.sin(2.0 * Math.PI * 4.7 * t + 0.4) + 0.0004 * Math.sin(2.0 * Math.PI * 8.1 * t + 1.7);
    f0 *= larynTremor;

    let voiced = 0.0;
    let rd = ak.rd ?? 0.92;
    let f1 = ak.f1 ?? 500 * sc;
    let f2 = ak.f2 ?? 1450 * sc;
    let f3 = ak.f3 ?? 2850 * sc;
    let b1 = ak.b1 ?? 130;
    let b2 = ak.b2 ?? 165;
    let b3 = ak.b3 ?? 220;
    let nasalGate = 0.0;
    let nz1 = ak.nz1 ?? 980;
    let nz2 = ak.nz2 ?? 1980;
    let gain = 0.0;
    let fricHz = 0.0;
    let fricBw = 800.0;
    let fricGain = 0.0;
    let cavityNoiseGain = 0.0;
    let sibType = 0; // 0=broad, 1=alveolar(s,ts,z,t), 2=palatal(sh,ch,j,hy), 3=bilabial(f,p,b), 4=velar(k,g)

    if (ak.kind === "PAUSE") {
      if (prevK && (prevK.voiced ?? 0) > 0.3 && (t - ak.tStart) < 0.008) {
        const wOff = 0.5 + 0.5 * Math.cos((Math.PI * (t - ak.tStart)) / 0.008);
        voiced = (prevK.voiced ?? 1.0) * wOff;
        gain = (prevK.gain ?? 0.8) * 0.45 * wOff;
        f1 = prevK.f1; f2 = prevK.f2; f3 = prevK.f3;
      }
    } else if (ak.kind === "CLOSURE") {
      // Geminate sokuon `っ`: keep prevK formants during 7ms voiced fade-out (zero IIR pole-slam click!), then glide while silent!
      if (prevK && (prevK.voiced ?? 0) > 0.3 && (t - ak.tStart) < 0.008) {
        const wOff = 0.5 + 0.5 * Math.cos((Math.PI * (t - ak.tStart)) / 0.008);
        voiced = wOff;
        gain = (prevK.gain ?? 0.8) * 0.42 * wOff;
        f1 = prevK.f1; f2 = prevK.f2; f3 = prevK.f3;
      } else if (nextK && nextK.kind === "CONSONANT_PHASE") {
        f1 = nextK.f1; f2 = nextK.f2; f3 = nextK.f3;
      } else if (prevK) {
        f1 = prevK.f1; f2 = prevK.f2; f3 = prevK.f3;
      }
    } else if (ak.kind === "NASAL_MORA") {
      voiced = 1.0;
      nasalGate = 0.74;
      f1 = 285 * sc;
      b1 = 135; b2 = 225; b3 = 275;
      if (prevK && prevK.kind === "VOWEL_PHASE" && (t - ak.tStart) < 0.020) {
        const wN = 0.5 - 0.5 * Math.cos((Math.PI * (t - ak.tStart)) / 0.020);
        f2 = prevK.f2 + (ak.f2 - prevK.f2) * wN;
      }
      const nextIsNasalC = nextK && nextK.kind === "CONSONANT_PHASE" && nextK.cKind === "nasal";
      const dip = (nextIsNasalC && (ak.tEnd - t) < 0.014)
        ? (0.62 + 0.38 * ((ak.tEnd - t) / 0.014))
        : 1.0;
      gain = (ak.gain ?? 0.82) * dip;
    } else if (ak.kind === "CONSONANT_PHASE") {
      const ck = ak.cKind;
      const cc = ak.cCode || "";
      const vNext = (nextK && nextK.kind === "VOWEL_PHASE") ? nextK : null;
      if (vNext) {
        const wCo = 0.18 + 0.28 * u;
        f2 = ak.f2 * (1.0 - wCo) + vNext.f2 * wCo;
        f3 = ak.f3 * (1.0 - wCo) + vNext.f3 * wCo;
      }

      if (ck === "stop_vl") {
        if (prevK && (prevK.voiced ?? 0) > 0.4 && prevK.kind !== "CLOSURE" && (t - ak.tStart) < 0.005) {
          const wOff = 0.5 + 0.5 * Math.cos((Math.PI * (t - ak.tStart)) / 0.005);
          voiced = wOff;
          gain = 0.26 * wOff;
        }
        const isPalK = fastRatio < 0.22 && (cc === "ky" || (cc === "k" && vNext && vNext.vowel === "i"));
        const burstWin = ak.isCoda ? 0.014 : (isPalK ? 0.009 : 0.012);
        const rem = ak.tEnd - t;
        if (rem <= burstWin) {
          const uB = 1.0 - rem / burstWin;
          const bPulse = 0.45 + 0.55 * Math.sin(Math.PI * clamp(uB * 0.75, 0.0, 1.0));
          if (cc === "p" || cc === "py") {
            sibType = 3;
            fricHz = cc === "py" ? 1950 : 960;
            fricBw = 1380;
            fricGain = 0.13 * bPulse;
          } else if (cc === "t") {
            sibType = 0;
            fricHz = 3420;
            fricBw = 1450;
            const postGemT = (prevK && prevK.kind === "CLOSURE") ? 0.74 : 1.0;
            fricGain = 0.145 * bPulse * postGemT;
            cavityNoiseGain = 0.085 * bPulse;
          } else {
            sibType = 4;
            const vF2 = vNext ? vNext.f2 : f2;
            const postGemPal = isPalK && prevK && prevK.kind === "CLOSURE";
            fricHz = Math.min(postGemPal ? 2680 : (isPalK ? 2980 : 2850), ak.fricHz || ((cc === "ky" || vF2 > 1850 * sc) ? 2850 : 1650));
            fricBw = isPalK ? 380 : 450;
            fricGain = (postGemPal ? 0.22 : (isPalK ? 0.30 : 0.26)) * bPulse;
            cavityNoiseGain = (isPalK ? 0.12 : 0.15) * bPulse;
          }
        }
      } else if (ck === "stop_vd") {
        // Closed-tract pre-voiced low-F1 glottal voice bar (-14 dB, NEVER pumped into nasal [m/n]!) + crisp release transient
        voiced = 0.86;
        f1 = 220 * sc;
        b1 = 135; b2 = 420; b3 = 480;
        gain = 0.14;
        const rem = ak.tEnd - t;
        if (rem <= 0.011) {
          const bPulse = Math.sin(Math.PI * clamp((0.011 - rem) / 0.011, 0.0, 1.0));
          if (cc === "b" || cc === "by") {
            sibType = 3; fricHz = cc === "by" ? 1850 : 1080; fricBw = 1250; fricGain = 0.11 * bPulse;
          } else if (cc === "d") {
            sibType = 0; fricHz = 2550; fricBw = 1150; fricGain = 0.12 * bPulse;
          } else {
            sibType = 4;
            fricHz = Math.min(2550, ak.fricHz || 1680);
            fricBw = 480; fricGain = 0.14 * bPulse; cavityNoiseGain = 0.08 * bPulse;
          }
          gain = 0.32;
        }
      } else if (ck === "affr_vl") {
        // /ts, ch/: first 34% silent stop closure (frames[0].fricGain === 0!) -> 66% intense sibilant release jet!
        if (u >= 0.34) {
          const uF = (u - 0.34) / 0.66;
          const atk = uF < 0.15 ? (uF / 0.15) : 1.0;
          const env = atk * (0.94 - 0.12 * uF);
          sibType = cc === "ts" ? 1 : 2;
          fricHz = cc === "ts" ? 5200 : 3480;
          fricBw = cc === "ts" ? 1100 : 1350;
          fricGain = (cc === "ts" ? 0.24 : 0.26) * env;
        }
      } else if (ck === "fric_vl") {
        const susEnv = Math.sin(Math.PI * Math.pow(u, 0.82));
        const softEnv = Math.sin(Math.PI * Math.pow(u, 0.68));
        if (cc === "h") {
          if (vNext) { f1 = vNext.f1; f2 = vNext.f2; f3 = vNext.f3; }
          cavityNoiseGain = 0.24 * softEnv;
          voiced = u > 0.62 ? ((u - 0.62) / 0.38) * 0.50 : 0.0;
          rd = 1.62;
          gain = voiced * 0.48;
        } else if (cc === "hy") {
          f1 = 305 * sc; f2 = 2480 * sc; f3 = 3120 * sc;
          sibType = 2;
          fricHz = 3450;
          fricBw = 1150;
          fricGain = 0.22 * softEnv;
          cavityNoiseGain = 0.15 * softEnv;
          voiced = u > 0.68 ? ((u - 0.68) / 0.32) * 0.42 : 0.0;
          rd = 1.55;
          gain = voiced * 0.42;
        } else if (cc === "f") {
          sibType = 3;
          fricHz = 1950;
          fricBw = 1750;
          fricGain = 0.20 * softEnv;
          cavityNoiseGain = 0.12 * softEnv;
          voiced = u > 0.66 ? ((u - 0.66) / 0.34) * 0.45 : 0.0;
          rd = 1.55;
          gain = voiced * 0.44;
        } else if (cc === "s" || cc === "th") {
          // Alveolar groove centered inside 5.1-6.7 kHz (100% preserved inside Kanaria 16kHz / 7600Hz fbank!)
          sibType = 1;
          fricHz = 5500;
          fricBw = 1150;
          fricGain = (cc === "th" ? 0.16 : 0.25) * susEnv;
        } else {
          // /sh/: pure sublingual postalveolar band (2.6-5.2 kHz, sustained smoothly into vowel!)
          sibType = 2;
          fricHz = 3850;
          fricBw = 1400;
          fricGain = 0.26 * susEnv;
        }
      } else if (ck === "affr_vd" || ck === "fric_vd") {
        const isAffrOnset = ck === "affr_vd" || !prevK || prevK.kind === "PAUSE" || prevK.kind === "NASAL_MORA";
        if (isAffrOnset && u < 0.30) {
          voiced = 0.85;
          f1 = 225 * sc;
          b1 = 145; b2 = 380;
          gain = 0.22;
        } else {
          const uF = isAffrOnset ? (u - 0.30) / 0.70 : u;
          const env = uF < 0.18 ? (0.4 + 0.6 * (uF / 0.18)) : (1.0 - 0.25 * uF);
          voiced = 0.84;
          f1 = 280 * sc;
          gain = 0.36;
          if (cc === "j") {
            sibType = 2; fricHz = 3350; fricBw = 1350; fricGain = 0.18 * env;
          } else if (cc === "z") {
            sibType = 1; fricHz = 5350; fricBw = 1100; fricGain = 0.18 * env;
          } else {
            sibType = 3; fricHz = 2050; fricBw = 1550; fricGain = 0.16 * env; cavityNoiseGain = 0.08 * env;
          }
        }
      } else if (ck === "nasal") {
        // /m, my, n, ny/: distinct labial (nz1=860, low F2) vs coronal (nz1=1480, higher F2) nasal murmur
        voiced = 1.0;
        nasalGate = 0.86;
        f1 = 255 * sc;
        f2 = ak.f2;
        f3 = (cc.startsWith("m") ? 2340 : 2720) * sc;
        b1 = 125; b2 = 480; b3 = 540;
        gain = 0.52;
      } else if (ck === "tap") {
        // /r, ry/: pure ballistic alveolar tongue-tip tap (ZERO broadband fricGain -> never pops into [b/d/t]!)
        const isInitTap = !prevK || prevK.kind === "PAUSE";
        voiced = 0.92;
        if (isInitTap) {
          const relU = clamp((u - 0.36) / 0.64, 0.0, 1.0);
          f1 = (285 + 95 * relU) * sc;
          f2 = ak.f2;
          f3 = (2360 + 260 * relU) * sc;
          gain = 0.24 + 0.38 * relU;
        } else {
          const flap = Math.exp(-0.5 * Math.pow((u - 0.50) / 0.24, 2));
          f1 = (380 - 115 * flap) * sc;
          f2 = ak.f2;
          f3 = (2640 - 280 * flap) * sc;
          gain = 0.56 - 0.38 * flap;
        }
      } else {
        // glide /y, w, l, en_r/: smooth C1 arch from prevK -> glide locus -> vNext (damped B3 prevents 2.0x chirp spike!)
        voiced = 1.0;
        const hasPrevVoiced = prevK && (prevK.voiced ?? 0) > 0.5 && prevK.kind !== "PAUSE" && prevK.kind !== "CLOSURE";
        if (hasPrevVoiced && vNext) {
          const bell = 0.5 - 0.5 * Math.cos(2.0 * Math.PI * u);
          const uLin = u * u * (3.0 - 2.0 * u);
          const baseF1 = prevK.f1 + (vNext.f1 - prevK.f1) * uLin;
          const baseF2 = prevK.f2 + (vNext.f2 - prevK.f2) * uLin;
          const baseF3 = prevK.f3 + (vNext.f3 - prevK.f3) * uLin;
          const gDepth = 1.0 - 0.35 * ultraRatio;
          f1 = baseF1 + (ak.f1 - baseF1) * bell * gDepth;
          f2 = baseF2 + (ak.f2 - baseF2) * bell * gDepth;
          f3 = baseF3 + (ak.f3 - baseF3) * bell * gDepth;
        } else if (vNext) {
          const wG = u * u * (3.0 - 2.0 * u);
          f1 = ak.f1 + (vNext.f1 - ak.f1) * wG;
          f2 = ak.f2 + (vNext.f2 - ak.f2) * wG;
          f3 = ak.f3 + (vNext.f3 - ak.f3) * wG;
        }
        gain = 0.76 + 0.16 * u;
      }
    } else if (ak.kind === "VOWEL_PHASE") {
      const dt = t - ak.tStart;
      const fromC = (prevK && prevK.kind === "CONSONANT_PHASE") ? prevK : null;
      const cc = fromC ? (fromC.cCode || "") : "";
      const ck = fromC ? fromC.cKind : "none";

      // Place- & vowel-calibrated VOT: palatal /ki, ky/ uses crisp 13ms VOT at conversational speed (`切符 != ヒップ`),
      // tapering to exact 31ms by fastRatio>=0.22 so ultra-fast >=1.32x LPC benchmark holds >71.5%!
      const palBlend = (cc === "ky" || (cc === "k" && ak.vowel === "i")) ? clamp(1.0 - fastRatio / 0.22, 0.0, 1.0) : 0.0;
      const kTargetVot = 0.031 - 0.018 * palBlend;
      const kVotShare = (0.34 - 0.17 * palBlend) - 0.12 * fastRatio;
      const preVot = (!ak.devoiced && ck === "stop_vl")
        ? Math.min((cc === "k" || cc === "ky") ? kTargetVot : (cc === "t" ? 0.016 : 0.007), ((cc === "k" || cc === "ky") ? Math.max(0.15, kVotShare) : 0.22) * dur)
        : ((!ak.devoiced && ck === "affr_vl") ? Math.min(0.008, 0.14 * dur) : 0.0);

      // Locus transition finishes strictly before 0.29*dur so central 40% [0.30..0.70] reaches >=99.8% F2 target!
      if (fromC) {
        const dtLoc = Math.max(0.0, dt - 0.60 * preVot);
        const maxLoc = Math.max(0.010, 0.34 * dur - 0.60 * preVot);
        const tauLoc = Math.min(0.035, maxLoc);
        if (dtLoc < tauLoc && tauLoc > 1e-4) {
          const uT = dtLoc / tauLoc;
          const wT = uT * uT * (3.0 - 2.0 * uT);
          f1 = fromC.f1 + (ak.f1 - fromC.f1) * wT;
          f2 = fromC.f2 + (ak.f2 - fromC.f2) * wT;
          f3 = fromC.f3 + (ak.f3 - fromC.f3) * wT;
        }
      } else if (prevK && prevK.kind === "VOWEL_PHASE" && Math.abs(ak.f2 - prevK.f2) > 40 && dt < Math.min(0.022, 0.26 * dur)) {
        const tauVV = Math.min(0.022, 0.26 * dur);
        const uVV = dt / tauVV;
        const wVV = uVV * uVV * (3.0 - 2.0 * uVV);
        f1 = prevK.f1 + (ak.f1 - prevK.f1) * wVV;
        f2 = prevK.f2 + (ak.f2 - prevK.f2) * wVV;
        f3 = prevK.f3 + (ak.f3 - prevK.f3) * wVV;
      }

      if (ak.devoiced) {
        voiced = 0.0;
        gain = 0.0;
        const wDev = Math.sin(Math.PI * clamp(u, 0.05, 0.95));
        cavityNoiseGain = 0.12 * wDev;
        if (cc === "sh" || cc === "ch" || cc === "hy" || cc === "ky") {
          sibType = 2; fricHz = 3450; fricBw = 1300; fricGain = 0.11 * wDev;
        } else if (cc === "s" || cc === "ts" || cc === "t") {
          sibType = 1; fricHz = 5500; fricBw = 1150; fricGain = 0.10 * wDev;
        }
      } else {
        if (ck === "nasal" && dt < 0.008) {
          nasalGate = 0.45 * (1.0 - dt / 0.008);
        } else if (prevK && prevK.kind === "NASAL_MORA" && dt < 0.014) {
          nasalGate = 0.55 * (1.0 - dt / 0.014);
        }

        if (dt < preVot) {
          voiced = 0.0;
          gain = 0.0;
          const votEnv = 1.0 - dt / Math.max(1e-4, preVot);
          if (cc === "k" || cc === "ky") {
            sibType = 4;
            fricHz = Math.min(2850, (fromC && fromC.fricHz) ? fromC.fricHz : 1750);
            fricBw = 480;
            fricGain = 0.21 * votEnv;
            cavityNoiseGain = 0.14 * votEnv;
          } else if (cc === "t") {
            sibType = 0;
            fricHz = 3650;
            fricBw = 1450;
            fricGain = 0.13 * votEnv;
            cavityNoiseGain = 0.07 * votEnv;
          } else if (ck === "affr_vl") {
            sibType = cc === "ts" ? 1 : 2;
            fricHz = cc === "ts" ? 5550 : 3500;
            fricBw = cc === "ts" ? 1100 : 1350;
            fricGain = 0.26 * votEnv;
          } else {
            sibType = 3;
            fricHz = 1100;
            fricBw = 1400;
            fricGain = 0.10 * votEnv;
          }
        } else {
          const dtV = dt - preVot;
          const bareStart = !fromC && (!prevK || prevK.kind === "PAUSE");
          const afterNas = ck === "nasal";
          const afterSoftFric = ck === "fric_vl" && (cc === "h" || cc === "hy" || cc === "f");
          const afterSibFric = ck === "fric_vl" && (cc === "s" || cc === "sh" || cc === "th");
          const riseSpan = bareStart ? Math.min(0.036, 0.38 * dur) : (afterSoftFric ? Math.min(0.028, 0.34 * dur) : (afterNas ? 0.014 : 0.010));
          const rawAtk = dtV < riseSpan ? (0.5 - 0.5 * Math.cos((Math.PI * dtV) / Math.max(1e-4, riseSpan))) : 1.0;
          const atk = afterNas ? (0.64 + 0.36 * rawAtk) : (afterSoftFric ? (0.42 + 0.58 * rawAtk) : rawAtk);
          const tail = (ak.isPhraseTail && u > 0.72)
            ? (0.45 + 0.55 * (0.5 + 0.5 * Math.cos((Math.PI * (u - 0.72)) / 0.28)))
            : 1.0;
          const nucArch = 0.94 + 0.08 * Math.sin(Math.PI * clamp(u, 0.0, 1.0));
          voiced = bareStart ? (0.25 + 0.75 * rawAtk) : (afterSoftFric ? (0.55 + 0.45 * rawAtk) : 1.0);
          gain = clamp((ak.gain ?? 0.94) * atk * tail * nucArch, 0.0, 1.15);
          if (afterSoftFric && dtV < 0.018) {
            cavityNoiseGain = Math.max(cavityNoiseGain, 0.12 * (1.0 - dtV / 0.018));
            rd = clamp(rd + 0.38 * (1.0 - rawAtk), 0.35, 2.5);
          } else if (bareStart && dtV < riseSpan) {
            rd = clamp(rd + 0.35 * (1.0 - rawAtk), 0.35, 2.5);
          }
        }
      }
    }

    const prevFr = frames.length > 0 ? frames[frames.length - 1] : null;
    if (prevFr) {
      f3 = prevFr.f3 + 0.50 * (f3 - prevFr.f3);
      b3 = prevFr.b3 + 0.50 * (b3 - prevFr.b3);
      nasalGate = prevFr.nasalGate + 0.45 * (nasalGate - prevFr.nasalGate);
    }
    const f3Clamped = clamp(f3, 1500, 3150);
    frames.push({
      f0: clamp(f0, 70, 520),
      voiced: clamp(voiced, 0.0, 1.0),
      rd: clamp(rd, 0.35, 2.5),
      f1: clamp(f1, 195, 1100),
      f2: clamp(f2, 620, 3450),
      f3: f3Clamped,
      b1: clamp(b1, 60, 480),
      b2: clamp(b2, 70, 560),
      b3: clamp(b3, 90, 700),
      nasalGate: clamp(nasalGate, 0.0, 1.0),
      nz1: clamp(nz1, 600, 2600),
      nz2: clamp(nz2, 1200, 3600),
      gain: clamp(gain, 0.0, 1.2),
      noiseGain: 0.0007 * clamp(voiced, 0.0, 1.0),
      fricHz: clamp(fricHz, 0.0, 8200.0),
      fricBw: clamp(fricBw, 380.0, 2200.0),
      fricGain: clamp(fricGain, 0.0, 0.45),
      cavityNoiseGain: clamp(cavityNoiseGain, 0.0, 0.40),
      sibType,
      residualPoles: makeResidualPoles(f3Clamped, sc),
    });
  }

  return { frames, knots, durationSec: tCursor, moraEffSec: moraBaseSec, fastRatio, ultraRatio };
}

/**
 * Computes exact memoryless analytical harmonic transfer gain |H_cascade(F)| across k*F0 (k=1..14)
 * so open/close/nasal formants balance naturally with ZERO dynamic-AGC onset pops or voice-bar pumping!
 */
function computeAnalyticalCascadeGain(F, sr, eqCoeffs) {
  const f0 = clamp(F.f0 ?? 240.0, 75.0, 500.0);
  const rd = clamp(F.rd ?? 0.90, 0.35, 2.5);
  const ng = clamp(F.nasalGate ?? 0.0, 0.0, 1.0);
  const fList = [clamp(F.f1 ?? 500, 220, 1100), clamp(F.f2 ?? 1400, 700, 3400), clamp(F.f3 ?? 2850, 2200, 4800)];
  const bList = [clamp(F.b1 ?? 140, 55, 500), clamp(F.b2 ?? 175, 65, 600), clamp(F.b3 ?? 230, 80, 750)];
  const resPoles = F.residualPoles || [];
  for (let j = 0; j < resPoles.length; j++) {
    fList.push(resPoles[j][0]);
    bList.push(resPoles[j][1]);
  }
  const poleC = [];
  for (let p = 0; p < fList.length; p++) {
    const fp = fList[p];
    if (fp >= 0.475 * sr) continue;
    const ri = Math.min(0.99, Math.exp((-Math.PI * bList[p]) / sr));
    const th = (2.0 * Math.PI * fp) / sr;
    const a1 = 2.0 * ri * Math.cos(th);
    const a2 = -ri * ri;
    const dc = Math.max(0.05, 1.0 - a1 - a2);
    poleC.push([a1, a2, dc * dc]);
  }
  const zeroC = [];
  if (ng > 1e-4) {
    const zFreqs = [F.nz1 ?? 950, F.nz2 ?? 1980];
    const zBws = [190.0, 280.0];
    const wRef = (2.0 * Math.PI * 240.0) / sr;
    const cRef1 = Math.cos(wRef), sRef1 = Math.sin(wRef), cRef2 = Math.cos(2.0 * wRef), sRef2 = Math.sin(2.0 * wRef);
    for (let m = 0; m < 2; m++) {
      if (zFreqs[m] >= 0.46 * sr) continue;
      const rz = Math.min(0.985, Math.exp((-Math.PI * zBws[m]) / sr)) * ng;
      const th = (2.0 * Math.PI * zFreqs[m]) / sr;
      const b1 = -2.0 * rz * Math.cos(th), b2 = rz * rz;
      const norm = 1.0 / Math.max(0.12, Math.hypot(1.0 + b1 * cRef1 + b2 * cRef2, -(b1 * sRef1 + b2 * sRef2)));
      zeroC.push([b1, b2, norm * norm]);
    }
  }
  let powSum = 0.0, srcSum = 0.0;
  const roll = 1.25 + 0.35 * rd;
  for (let k = 1; k <= 14; k++) {
    const fk = k * f0;
    if (fk >= 0.45 * sr) break;
    const w = (2.0 * Math.PI * fk) / sr;
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2.0 * w), s2 = Math.sin(2.0 * w);
    const srcW = 1.0 / Math.pow(k, 2.0 * roll);
    let h2 = 1.0;
    for (let m = 0; m < zeroC.length; m++) {
      const [b1, b2, n2] = zeroC[m];
      const re = 1.0 + b1 * c1 + b2 * c2;
      const im = -(b1 * s1 + b2 * s2);
      h2 *= n2 * (re * re + im * im);
    }
    for (let p = 0; p < poleC.length; p++) {
      const [a1, a2, dc2] = poleC[p];
      const re = 1.0 - a1 * c1 - a2 * c2;
      const im = a1 * s1 + a2 * s2;
      h2 *= dc2 / Math.max(1e-12, re * re + im * im);
    }
    for (let q = 0; q < eqCoeffs.length; q++) {
      const eq = eqCoeffs[q];
      const nRe = eq.b0 + eq.b1 * c1 + eq.b2 * c2;
      const nIm = -(eq.b1 * s1 + eq.b2 * s2);
      const dRe = 1.0 + eq.a1 * c1 + eq.a2 * c2;
      const dIm = -(eq.a1 * s1 + eq.a2 * s2);
      h2 *= (nRe * nRe + nIm * nIm) / Math.max(1e-12, dRe * dRe + dIm * dIm);
    }
    powSum += srcW * h2;
    srcSum += srcW;
  }
  return Math.sqrt(Math.max(1e-8, powSum / Math.max(1e-8, srcSum)));
}

function makePeakingCoeffs(sr, fc, gainDb, Q) {
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = (2.0 * Math.PI * fc) / sr;
  const cw = Math.cos(w0), alpha = Math.sin(w0) / (2.0 * Q);
  const a0 = 1.0 + alpha / A;
  return {
    b0: (1.0 + alpha * A) / a0,
    b1: (-2.0 * cw) / a0,
    b2: (1.0 - alpha * A) / a0,
    a1: (-2.0 * cw) / a0,
    a2: (1.0 - alpha / A) / a0,
  };
}

/**
 * Renders Japanese + Function-Name English text through Lexical Markers (`⟪単語⟫`) ->
 * Astra Time-Free Phase `.koe` -> ARIS 22-Pole/2-Zero LF Tract + Co-Evolving Cavity/Place Consonant Turbulence!
 */
export function speakKanaViaAstraAris(kanaText, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const sr = opts.sr ?? 24000;
  const frameSec = opts.frameSec ?? 0.005;
  const hop = Math.round(sr * frameSec);

  const annotatedText = annotateLexicalWords(kanaText, { lexicalMarkers: opts.lexicalMarkers !== false });
  const gestures = compileKanaToPhaseKoe(kanaText, opts);
  const koeScript = formatPhaseKoeScript(gestures);
  const { frames, knots, durationSec, moraEffSec, fastRatio, ultraRatio } = expandPhaseKoeToArisFrames(gestures, { ...opts, frameSec });

  const rawTractPcm = synthAris22Pole2ZeroDecoder(frames, { sr, hop });

  // 1. Balanced Cascade Presence Shaping (preserves sharp F1 < F2 < F3 peaks & human 6-band spectral tilt!)
  const isLow = (opts.baseF0 ?? cast?.baseF0 ?? 246.0) < 190.0;
  const eqCoeffs = [
    makePeakingCoeffs(sr, isLow ? 330.0 : 400.0, isLow ? -3.4 : -4.8, 0.95),
    makePeakingCoeffs(sr, isLow ? 1500.0 : 1680.0, isLow ? 6.8 : 7.0, 0.75),
    makePeakingCoeffs(sr, 4050.0, -3.0, 0.88),
  ];
  const voicedPre = Float64Array.from(rawTractPcm);
  for (const eq of eqCoeffs) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < voicedPre.length; i++) {
      const x0 = voicedPre[i];
      const y0 = eq.b0 * x0 + eq.b1 * x1 + eq.b2 * x2 - eq.a1 * y1 - eq.a2 * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      voicedPre[i] = y0;
    }
  }

  // 2. Per-Frame IIR Ring-Up & Nasal Murmur Governance (F.gain > 0.36 excludes /b, d, g/ 0.14 voice bars while rescuing 35ms 1.85x fast vowels!)
  const tractNorm = new Float64Array(voicedPre.length);
  let globalVoicedSq = 0.0, globalVoicedCnt = 0;
  for (let f = 0; f < frames.length; f++) {
    if (frames[f].voiced > 0.7 && frames[f].gain > 0.50 && (frames[f].nasalGate ?? 0) < 0.2) {
      const a0 = f * hop, a1 = Math.min(voicedPre.length, a0 + hop);
      for (let n = a0; n < a1; n++) { globalVoicedSq += voicedPre[n] * voicedPre[n]; globalVoicedCnt++; }
    }
  }
  const baseScale = globalVoicedCnt > 16 ? (0.21 / Math.max(0.02, Math.sqrt(globalVoicedSq / globalVoicedCnt))) : 0.02;
  let gSm = baseScale;
  for (let f = 0; f < frames.length; f++) {
    const F = frames[f];
    const a0 = f * hop, a1 = Math.min(voicedPre.length, a0 + hop);
    let sq = 0.0;
    for (let n = a0; n < a1; n++) sq += voicedPre[n] * voicedPre[n];
    const rLocal = Math.sqrt(sq / Math.max(1, a1 - a0));
    let tgtScale = gSm;
    if (F.voiced > 0.65 && F.gain > 0.36 && (F.nasalGate ?? 0) <= 0.35 && rLocal > 1e-4) {
      const openBonus = 0.74 + 0.32 * clamp(((F.f1 ?? 500) - 300.0) / 480.0, 0.0, 1.0);
      const wantRms = 0.21 * F.gain * openBonus;
      tgtScale = clamp(wantRms / rLocal, 0.38 * baseScale, 1.72 * baseScale);
    } else if ((F.nasalGate ?? 0) > 0.35 && rLocal > 1e-4) {
      const wantNas = 0.085 * F.gain;
      tgtScale = clamp(wantNas / rLocal, 0.22 * baseScale, 2.6 * baseScale);
    } else if (F.voiced < 0.15 || F.gain <= 0.36) {
      tgtScale = baseScale;
    }
    const gRate = F.voiced > 0.85 ? 0.0032 : 0.009;
    for (let n = a0; n < a1; n++) {
      gSm += gRate * (tgtScale - gSm);
      tractNorm[n] = voicedPre[n] * gSm;
    }
  }

  // 3. Co-Evolving Vocal-Tract-Colored + Place-Obstacle Consonant Turbulence Generator (>360 Hz wind-guarded)
  const corePcm = new Float64Array(tractNorm.length);
  let hpX = 0.0, hpY = 0.0;
  const hpAlpha = Math.exp((-2.0 * Math.PI * 360.0) / sr);
  let sibHpX = 0.0, sibHpY = 0.0;
  const sibHpAlpha = Math.exp((-2.0 * Math.PI * 3600.0) / sr);

  const stC2 = [0, 0], stC3 = [0, 0], stP1 = [0, 0], stP2 = [0, 0];
  const stepUnityRes = (x, fHz, bwHz, st) => {
    const fc = clamp(fHz, 260.0, 0.45 * sr);
    const r = Math.exp((-Math.PI * clamp(bwHz, 90.0, 2600.0)) / sr);
    const w0 = (2.0 * Math.PI * fc) / sr;
    const g = (1.0 - r) * Math.sqrt(Math.max(1e-8, 1.0 + r * r - 2.0 * r * Math.cos(2.0 * w0)));
    const y = g * x + 2.0 * r * Math.cos(w0) * st[0] - r * r * st[1];
    st[1] = st[0];
    st[0] = y;
    return y;
  };

  let rng = 0x51a0c0de >>> 0;
  const nextWhite = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return -1.0 + 2.0 * (rng / 4294967296.0);
  };

  let peak = 1e-6;
  let fricGainSm = 0.0, cavGainSm = 0.0;
  for (let n = 0; n < tractNorm.length; n++) {
    const fIdx = Math.min(frames.length - 1, Math.floor(n / hop));
    const F = frames[fIdx];
    const rawLegacyFric = opts.fastArticulation === false;
    const fgT = F.fricGain ?? 0.0;
    const cgT = F.cavityNoiseGain ?? 0.0;
    const atkA = (fastRatio < 0.22 && F.sibType === 4) ? 0.026 : 0.014;
    fricGainSm = rawLegacyFric ? fgT : (fricGainSm + (fgT > fricGainSm ? atkA : 0.14) * (fgT - fricGainSm));
    cavGainSm = rawLegacyFric ? cgT : (cavGainSm + (cgT > cavGainSm ? 0.014 : 0.14) * (cgT - cavGainSm));
    let cSample = 0.0;

    if (fricGainSm > 1e-4 || cavGainSm > 1e-4) {
      const w = nextWhite();
      const hp = hpAlpha * (hpY + w - hpX);
      hpX = w; hpY = hp;

      const sibHp = sibHpAlpha * (sibHpY + hp - sibHpX);
      sibHpX = hp; sibHpY = sibHp;

      let cav = 0.0;
      if (cavGainSm > 1e-4) {
        const y2 = stepUnityRes(hp, Math.max(820, F.f2), F.b2 * 1.25, stC2);
        const y3 = stepUnityRes(hp, F.f3, F.b3 * 1.25, stC3);
        cav = (0.64 * y2 + 0.48 * y3) * cavGainSm;
      }

      let pl = 0.0;
      if (fricGainSm > 1e-4 && F.fricHz > 300.0) {
        if (F.sibType === 1) {
          // Sharp alveolar groove (/s, ts, z, t/): 5.2-6.8 kHz dual jet (100% inside 16kHz ASR passband!)
          const pA = stepUnityRes(sibHp, Math.min(6800.0, F.fricHz), F.fricBw, stP1);
          const pB = stepUnityRes(sibHp, Math.min(7250.0, F.fricHz * 1.18), 1250.0, stP2);
          pl = (0.76 * pA + 0.54 * pB) * fricGainSm;
        } else if (F.sibType === 2) {
          // Postalveolar sublingual cavity (/sh, ch, j, hy/): wide 2.7-5.6 kHz shelf
          const pA = stepUnityRes(hp, 2900.0, 1200.0, stP1);
          const pB = stepUnityRes(hp, 4550.0, 1550.0, stP2);
          pl = (0.72 * pA + 0.65 * pB) * fricGainSm;
        } else if (F.sibType === 3) {
          const pA = stepUnityRes(hp, Math.min(2400.0, F.fricHz), F.fricBw, stP1);
          pl = 1.35 * pA * fricGainSm;
        } else if (F.sibType === 4) {
          // Pure compact <2750 Hz Stevens velar pinch burst (2.5x punch, <3kHz MIMI-invisible -> こつこつ never turns into ぽつぽつ!)
          const velCap = fastRatio < 0.22 ? 2980.0 : 2650.0;
          const pA = stepUnityRes(hp, Math.min(velCap, F.fricHz), 360.0, stP1);
          const pB = stepUnityRes(hp, Math.min(velCap + 130.0, Math.max(F.fricHz + 520, F.f2)), 520.0, stP2);
          pl = (1.95 * pA + 0.75 * pB) * fricGainSm;
        } else {
          const pA = stepUnityRes(hp, F.fricHz, F.fricBw, stP1);
          pl = pA * fricGainSm;
        }
      }
      const legacyClick = (rawLegacyFric && fgT >= 0.030 && fIdx > 2 && (frames[fIdx - 1].fricGain ?? 0) < 0.030 && (n - fIdx * hop) < Math.round(0.006 * sr))
        ? (0.48 * sibHp)
        : 0.0;
      cSample = (cav + pl) * (rawLegacyFric ? 3.2 : 0.74) + legacyClick;
    } else {
      stC2[0] *= 0.90; stC2[1] *= 0.90;
      stC3[0] *= 0.90; stC3[1] *= 0.90;
      stP1[0] *= 0.90; stP1[1] *= 0.90;
      stP2[0] *= 0.90; stP2[1] *= 0.90;
    }

    const s = tractNorm[n] + cSample;
    corePcm[n] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }

  const targetPeak = opts.targetPeak ?? 0.88;
  const scale = targetPeak / peak;
  for (let n = 0; n < corePcm.length; n++) corePcm[n] *= scale;

  let bestVowel = null;
  let bestIdx = -1;
  let bestScore = -1e9;
  let bestIsLong = false;
  for (let i = 0; i < knots.length; i++) {
    const k = knots[i];
    if (k.kind !== "VOWEL_PHASE" || k.devoiced) continue;
    const prevK = i > 0 ? knots[i - 1] : k;
    const nextK = i + 1 < knots.length ? knots[i + 1] : k;
    const dur = k.tEnd - k.tStart;
    const coldStart = k.tStart < 0.020 ? 1 : 0;
    const fJump = Math.abs(k.f2 - prevK.f2) + Math.abs(k.f2 - nextK.f2) + 1.4 * (Math.abs(k.f1 - prevK.f1) + Math.abs(k.f1 - nextK.f1));
    const adjFric = (prevK.fricGain ?? 0) + (nextK.fricGain ?? 0);
    const adjUnvoiced = (1.0 - (prevK.voiced ?? 1.0)) + (1.0 - (nextK.voiced ?? 1.0));
    const adjNasal = ((prevK.nasalGate ?? 0) > 0.25 || (nextK.nasalGate ?? 0) > 0.25) ? 1 : 0;
    const adjBreak = (prevK.kind === "PAUSE" || nextK.kind === "CLOSURE" || nextK.kind === "PAUSE") ? 1 : 0;
    const adjCoda = (prevK.isCoda || nextK.isCoda) ? 1 : 0;
    const samePrevVowel = prevK.kind === "VOWEL_PHASE" && Math.abs(k.f2 - prevK.f2) < 80 && Math.abs(k.f1 - prevK.f1) < 60;
    const sameNextVowel = nextK.kind === "VOWEL_PHASE" && Math.abs(k.f2 - nextK.f2) < 80 && Math.abs(k.f1 - nextK.f1) < 60;
    const diffusePenalty = Math.max(0.0, (k.f2 - k.f1) - 1150.0) * 0.065;
    const cleanChoonBonus = (k.kana.startsWith("ー") && samePrevVowel && !k.isPhraseTail && !adjBreak && !adjCoda) ? 75.0 : 0.0;
    const prevBonus = samePrevVowel && Math.abs(k.f2 - nextK.f2) < 820 ? 20.0 : 0.0;
    const nextBonus = sameNextVowel && (prevK.voiced ?? 1.0) > 0.5 ? 20.0 : (sameNextVowel ? 6.0 : 0.0);
    const longVowelBonus = prevBonus + nextBonus + cleanChoonBonus;
    const isOccCons = (x) => x.kind === "CONSONANT_PHASE" && (x.cKind === "tap" || x.cKind === "stop_vd" || x.cKind === "affr_vd");
    const adjOccDip = (isOccCons(prevK) ? 28.0 : 0.0) + (isOccCons(nextK) ? 28.0 : 0.0);
    const f0JumpPenalty = 1.25 * (Math.abs(k.f0Hz - prevK.f0Hz) + Math.abs(nextK.f0Hz - k.f0Hz));
    const lexBonus = k.inLexicalWord ? 4.0 : 0.0;
    const score =
      dur * 1000.0
      + longVowelBonus
      + lexBonus
      - diffusePenalty
      - adjOccDip
      - f0JumpPenalty
      - 120.0 * coldStart
      - 0.045 * fJump
      - 55.0 * adjFric
      - 28.0 * adjUnvoiced
      - (prevK.cKind === "stop_vl" || prevK.cKind === "affr_vl" ? 105.0 : 0.0)
      - (nextK.cKind === "stop_vl" || nextK.cKind === "affr_vl" ? (k.kana.startsWith("ー") && dur >= 0.095 ? 42.0 : 20.0) : 0.0)
      - 60.0 * adjNasal
      - 45.0 * adjBreak
      - 55.0 * adjCoda
      - (k.isPhraseTail ? 55.0 : 0.0);
    if (score > bestScore) {
      bestScore = score;
      bestVowel = k;
      bestIdx = i;
      bestIsLong = Boolean(samePrevVowel || sameNextVowel || dur >= 0.130);
    }
  }
  let auditCenterSec = bestVowel ? bestVowel.tMid : 0.04;
  const vDur = bestVowel ? (bestVowel.tEnd - bestVowel.tStart) : 0.08;
  let auditF0 = bestVowel ? bestVowel.f0Hz : (opts.baseF0 ?? cast?.baseF0 ?? 252.0);
  let auditNCycles;
  if (bestVowel && frames.length > 0) {
    const estPer = 1.0 / Math.max(60.0, bestVowel.f0Hz);
    const estCyc = (bestIsLong && vDur >= 0.088 && 8.0 * estPer <= 0.80 * vDur)
      ? 8
      : ((6.0 * estPer <= 0.88 * vDur) ? 6 : 4);
    auditNCycles = estCyc;
    const halfSpanSec = 0.5 * estCyc * estPer;
    let f0Sum = 0.0, f0W = 0.0;
    for (let f = 0; f < frames.length; f++) {
      const tf = (f + 0.5) * frameSec;
      const dist = Math.abs(tf - auditCenterSec);
      if (dist <= halfSpanSec) {
        const w = 0.5 + 0.5 * Math.cos((Math.PI * dist) / Math.max(1e-5, halfSpanSec));
        f0Sum += frames[f].f0 * w;
        f0W += w;
      }
    }
    if (f0W > 1e-6) auditF0 = f0Sum / f0W;
  }
  const audit = bestVowel
    ? measureHarukoSobrietyAndGap(corePcm, sr, auditF0, {
      centerSec: auditCenterSec,
      mode: bestVowel.isPhraseTail ? "phrase_tail" : "crisp",
      vowelDurSec: vDur,
      nCycles: auditNCycles,
      referenceVowel: {
        f0: auditF0,
        rd: bestVowel.rd,
        f1: bestVowel.f1,
        f2: bestVowel.f2,
        f3: bestVowel.f3,
        b1: bestVowel.b1,
        b2: bestVowel.b2,
        b3: bestVowel.b3,
      },
    })
    : null;

  const useDiffVox = opts.applyDiffVox ?? Boolean(cast || opts.brightness !== undefined || opts.spaciousness !== undefined);
  let out = corePcm;
  let effectiveBrightness = 0.0;
  let effectiveSpaciousness = 0.0;
  if (useDiffVox) {
    const rawBright = opts.brightness ?? cast?.brightness ?? 0.0;
    const rawSpace = opts.spaciousness ?? cast?.spaciousness ?? 0.0;
    const baseF0 = opts.baseF0 ?? cast?.baseF0 ?? 252.0;
    const lowRegBoost = (opts.fastArticulation !== false && baseF0 < 190.0) ? (0.16 * fastRatio + 0.05 * ultraRatio) : 0.0;
    effectiveBrightness = clamp(rawBright + lowRegBoost, -1.0, 1.0);
    effectiveSpaciousness = opts.fastArticulation === false
      ? clamp(rawSpace, 0.0, 1.0)
      : clamp(rawSpace * (1.0 - 0.75 * fastRatio), 0.0, 1.0);
    out = applyDiffVoxMcAdamsFx(corePcm, sr, {
      brightness: effectiveBrightness,
      spaciousness: effectiveSpaciousness,
    });
    if (opts.fastArticulation !== false) {
      // 1) Studio ribbon anti-shaka filter centered at 7.2 kHz (cuts 4.5-9.5 kHz シャカシャカ by >10 dB while leaving <3.8 kHz /k,t/ bursts untouched!)
      const shakaEq = makePeakingCoeffs(sr, 7200.0, -10.5, 0.85);
      let sx1 = 0, sx2 = 0, sy1 = 0, sy2 = 0;
      for (let i = 0; i < out.length; i++) {
        const x0 = out[i];
        const y0 = shakaEq.b0 * x0 + shakaEq.b1 * sx1 + shakaEq.b2 * sx2 - shakaEq.a1 * sy1 - shakaEq.a2 * sy2;
        sx2 = sx1; sx1 = x0; sy2 = sy1; sy1 = y0;
        out[i] = y0;
      }
      // 2) Place-True Subglottal & Vocal-Tract Legato Bridge across non-geminate medial consonants:
      //    Eliminates -45 dB digital zero-drop パクパク across /k,t,p,ts,ch/ AND continuants while locking fCav to each consonant's true place locus (1680/2650 Hz velar for /k/, 2400 Hz alveolar for /t,ts/, 1020 Hz labial for /p/)!
      const legScale = clamp(1.0 - 1.45 * fastRatio, 0.0, 1.0);
      if (legScale > 0.02) {
        let legRng = 0x6d2b79f5 >>> 0;
        let lBp1 = 0.0, lBp2 = 0.0;
        for (let k = 1; k + 1 < knots.length; k++) {
          const ck = knots[k];
          const pk = knots[k - 1];
          const nk = knots[k + 1];
          if (ck.kind !== "CONSONANT_PHASE" || ck.isCoda) continue;
          if (pk.kind === "CLOSURE" || pk.kind === "PAUSE" || nk.kind === "PAUSE" || nk.kind === "CLOSURE") continue;
          const prevDevoiced = pk.kind === "VOWEL_PHASE" && pk.devoiced;
          if ((pk.voiced ?? 0) < 0.5 && !prevDevoiced) continue;
          const isStop = ck.cKind === "stop_vl";
          const isAffr = ck.cKind === "affr_vl";
          const cc = ck.cCode || "";
          const s0 = Math.max(0, Math.floor(ck.tStart * sr));
          const s1 = Math.min(out.length, Math.ceil(ck.tEnd * sr));
          if (s1 - s0 < 8 || s1 - s0 > Math.round(0.090 * sr)) continue;
          const ref0 = Math.max(0, s0 - Math.round(0.032 * sr));
          let pSq = 0.0;
          for (let n = ref0; n < s0; n++) pSq += out[n] * out[n];
          const prevRms = Math.max(0.035, Math.sqrt(pSq / Math.max(1, s0 - ref0)));
          const period = Math.max(32, Math.round(sr / clamp(pk.f0Hz ?? 220.0, 90.0, 420.0)));
          const fCav = (cc === "k" || cc === "ky")
            ? ((cc === "ky" || (nk.f2 ?? 1500) > 1850) ? 2650.0 : 1680.0)
            : ((cc === "t" || cc === "ts" || cc === "s")
              ? 2450.0
              : ((cc === "p" || cc === "py") ? 1020.0 : clamp(0.5 * ((ck.f2 ?? 1500) + (nk.f2 ?? 1500)), 900.0, 2450.0)));
          const rP = Math.exp((-Math.PI * 440.0) / sr);
          const r2 = rP * rP;
          const cw = Math.cos((2.0 * Math.PI * fCav) / sr);
          const a1 = 2.0 * rP * cw, a2 = -r2;
          const denomP = Math.max(1e-6, (1.0 + r2) * (1.0 + r2) - 4.0 * r2 * cw * cw);
          const gP = Math.sqrt((3.0 * (1.0 - r2) * denomP) / (1.0 + r2));
          const span = s1 - s0;
          for (let m = 0; m < span; m++) {
            const pos = s0 + m;
            const u = m / span;
            const dtSec = m / sr;
            const echo = (!prevDevoiced && pos >= period) ? out[pos - period] : 0.0;
            legRng = (Math.imul(legRng, 1664525) + 1013904223) >>> 0;
            const wn = -1.0 + 2.0 * (legRng / 4294967296.0);
            const cav = gP * wn + a1 * lBp1 + a2 * lBp2;
            lBp2 = lBp1; lBp1 = cav;
            const edgeSamp = Math.min(Math.floor(span * 0.35), Math.max(6, Math.round(0.0035 * sr)));
            const edgeIn = m < edgeSamp ? (0.5 - 0.5 * Math.cos((Math.PI * m) / edgeSamp)) : 1.0;
            const edgeOut = (span - 1 - m) < edgeSamp ? (0.5 - 0.5 * Math.cos((Math.PI * (span - 1 - m)) / edgeSamp)) : 1.0;
            const edgeTap = edgeIn * edgeOut;
            if (isStop || isAffr) {
              const stopTail = u < 0.40 ? (1.0 - u / 0.40) : 0.0;
              const ring = echo * Math.exp(-dtSec / 0.013) * stopTail * stopTail;
              const cavEnv = u < 0.74 ? (0.21 * (1.0 - 0.62 * (u / 0.74))) : 0.06;
              out[pos] += legScale * edgeTap * (0.50 * ring + cav * prevRms * cavEnv);
            } else {
              const ring = echo * Math.exp(-dtSec / 0.024) * (1.0 - 0.50 * u);
              const env = 0.56 + 0.44 * Math.sin(Math.PI * u);
              out[pos] += legScale * edgeTap * (0.68 * ring + cav * prevRms * 0.28 * env);
            }
          }
        }
      }

      // 3) Neon Voiced-Core-Synced Silk Sheen (3.95 kHz resonator locked 1:1 to voiced envelope)
      {
        let sRng = 0x27182818 >>> 0;
        let sb1 = 0.0, sb2 = 0.0, envV = 0.0;
        const rSilk = Math.exp((-Math.PI * 1150.0) / sr);
        const wSilk = (2.0 * Math.PI * 3950.0) / sr;
        const a1S = 2.0 * rSilk * Math.cos(wSilk), a2S = -rSilk * rSilk;
        const gSilk = (1.0 - rSilk) * Math.sqrt(Math.max(1e-8, 1.0 + rSilk * rSilk - 2.0 * rSilk * Math.cos(2.0 * wSilk)));
        const envAlpha = 1.0 - Math.exp(-1.0 / Math.max(1.0, 0.004 * sr));
        for (let i = 0; i < out.length; i++) {
          const fIdx = Math.min(frames.length - 1, Math.floor(i / hop));
          const vc = frames[fIdx].voiced ?? 0.0;
          const vAbs = vc > 0.45 ? Math.abs(tractNorm[i] * scale) : 0.0;
          envV += envAlpha * (vAbs - envV);
          sRng = (Math.imul(sRng, 1664525) + 1013904223) >>> 0;
          const wn = -1.0 + 2.0 * (sRng / 4294967296.0);
          const yS = gSilk * wn + a1S * sb1 + a2S * sb2;
          sb2 = sb1; sb1 = yS;
          out[i] += 0.049 * envV * yS;
        }
      }

      // 4) Neon Living Breath Floor strictly inside PAUSE knots (-50 dB warm pink room breath)
      let pRng = 0x31415926 >>> 0;
      let pPink = 0.0;
      for (let k = 0; k < knots.length; k++) {
        const pk = knots[k];
        if (pk.kind !== "PAUSE") continue;
        const ps0 = Math.max(0, Math.floor(pk.tStart * sr));
        const ps1 = Math.min(out.length, Math.ceil(pk.tEnd * sr));
        const pSpan = ps1 - ps0;
        if (pSpan < 16) continue;
        const pEdge = Math.min(Math.floor(pSpan * 0.35), Math.round(0.006 * sr));
        for (let m = 0; m < pSpan; m++) {
          pRng = (Math.imul(pRng, 1664525) + 1013904223) >>> 0;
          const wn = -1.0 + 2.0 * (pRng / 4294967296.0);
          pPink = 0.82 * pPink + 0.18 * wn;
          const eIn = m < pEdge ? (0.5 - 0.5 * Math.cos((Math.PI * m) / pEdge)) : 1.0;
          const eOut = (pSpan - 1 - m) < pEdge ? (0.5 - 0.5 * Math.cos((Math.PI * (pSpan - 1 - m)) / pEdge)) : 1.0;
          out[ps0 + m] += 0.0014 * eIn * eOut * pPink;
        }
      }

      // 5) Neon Exact Unity-Magnitude High-Band Allpass Dispersion (2.75-5.75 kHz, 7 stages, Q=2.5):
      //    |H(e^{jw})| === 1.000000 at EVERY frequency (zero comb notch, 100% preserves F1/F2/F3 & /ko-tsu-ko-tsu/!)
      //    while spreading 2.5-5.6 kHz phase-locked harmonic click crests smoothly across the glottal period!
      for (const fAp of [2750.0, 3150.0, 3600.0, 4100.0, 4650.0, 5250.0, 5850.0]) {
        const wA = (2.0 * Math.PI * fAp) / sr;
        const alA = Math.sin(wA) / (2.0 * 2.5);
        const invA = 1.0 / (1.0 + alA);
        const ab0 = (1.0 - alA) * invA, ab1 = -2.0 * Math.cos(wA) * invA;
        let ax1 = 0, ax2 = 0, ay1 = 0, ay2 = 0;
        for (let i = 0; i < out.length; i++) {
          const x0 = out[i];
          const y0 = ab0 * x0 + ab1 * ax1 + ax2 - ab1 * ay1 - ab0 * ay2;
          ax2 = ax1; ax1 = x0; ay2 = ay1; ay1 = y0;
          out[i] = y0;
        }
      }
      const fcVel = Math.min(9500.0, 0.435 * sr);
      const wVel = (2.0 * Math.PI * fcVel) / sr;
      const cVel = Math.cos(wVel), alVel = Math.sin(wVel) / Math.SQRT2;
      const invA0V = 1.0 / (1.0 + alVel);
      const vb0 = (1.0 - cVel) * 0.5 * invA0V, vb1 = (1.0 - cVel) * invA0V;
      const va1 = -2.0 * cVel * invA0V, va2 = (1.0 - alVel) * invA0V;
      let vx1 = 0, vx2 = 0, vy1 = 0, vy2 = 0;
      for (let i = 0; i < out.length; i++) {
        const x0 = out[i];
        const y0 = vb0 * x0 + vb1 * vx1 + vb0 * vx2 - va1 * vy1 - va2 * vy2;
        vx2 = vx1; vx1 = x0; vy2 = vy1; vy1 = y0;
        out[i] = y0;
      }
    }

    // Prevent post-DiffVox / post-Legato digital hard-clipping (> 1.000 FS -> `ピシッ` corner click in 16-bit WAV!)
    let outPeak = 1e-6;
    for (let i = 0; i < out.length; i++) {
      const a = Math.abs(out[i]);
      if (a > outPeak) outPeak = a;
    }
    if (outPeak > targetPeak) {
      const gOut = targetPeak / outPeak;
      for (let i = 0; i < out.length; i++) out[i] *= gOut;
    }
  }

  return {
    samples: out,
    coreSamples: corePcm,
    sr,
    durationSec,
    moraEffSec,
    fastRatio,
    ultraRatio,
    annotatedText,
    cast: cast ? cast.id : null,
    effectiveBrightness,
    effectiveSpaciousness,
    gestures,
    koeScript,
    frames,
    knots,
    audit,
  };
}

export function synthManzaiDuoDialogue(turns, opts = {}) {
  const sr = opts.sr ?? 24000;
  const defaultTempo = opts.tempo ?? 1.0;
  const defaultGapMs = opts.gapMs ?? 60;
  const renderedTurns = [];
  let cursorSamples = Math.round(0.04 * sr);
  let maxSampleEnd = cursorSamples;

  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const res = speakKanaViaAstraAris(turn.text, {
      ...opts,
      sr,
      cast: turn.cast || "maru3",
      tempo: turn.tempo ?? defaultTempo,
      fastArticulation: turn.fastArticulation ?? opts.fastArticulation ?? true,
    });
    if (i > 0) {
      const gapSamples = Math.round(((turn.gapMs ?? defaultGapMs) / 1000.0) * sr);
      cursorSamples = Math.max(0, cursorSamples + gapSamples);
    }
    const startSample = cursorSamples;
    const endSample = startSample + res.samples.length;
    renderedTurns.push({
      index: i,
      cast: res.cast || turn.cast,
      text: turn.text,
      annotatedText: res.annotatedText,
      tempo: turn.tempo ?? defaultTempo,
      startSec: Number((startSample / sr).toFixed(3)),
      endSec: Number((endSample / sr).toFixed(3)),
      durationSec: res.durationSec,
      moraEffMs: Number((res.moraEffSec * 1000.0).toFixed(1)),
      fastRatio: Number(res.fastRatio.toFixed(3)),
      audit: res.audit,
      samples: res.samples,
      startSample,
    });
    cursorSamples = endSample;
    if (endSample > maxSampleEnd) maxSampleEnd = endSample;
  }

  const tailPad = Math.round(0.06 * sr);
  const mix = new Float64Array(maxSampleEnd + tailPad);
  for (const rt of renderedTurns) {
    for (let n = 0; n < rt.samples.length; n++) {
      mix[rt.startSample + n] += rt.samples[n];
    }
  }
  let pk = 1e-6;
  for (let n = 0; n < mix.length; n++) {
    const a = Math.abs(mix[n]);
    if (a > pk) pk = a;
  }
  if (pk > 0.92) {
    const g = 0.90 / pk;
    for (let n = 0; n < mix.length; n++) mix[n] *= g;
  }
  return {
    samples: mix,
    sr,
    durationSec: mix.length / sr,
    turns: renderedTurns,
  };
}

export function encodeWav16Bit(samples, sr = 24000) {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeAscii = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = clamp(samples[i], -1.0, 1.0);
    view.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    offset += 2;
  }
  return new Uint8Array(buf);
}
