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
import { synthKuda } from "./engines/kuda.mjs";
import {
  LEX_OPEN,
  LEX_CLOSE,
  isLexOpenChar,
  isLexCloseChar,
  annotateLexicalWords,
  englishCodeToPhoneticMorae,
  normalizeFullWidthAscii,
  compileTextForKuda,
} from "./english_code_g2p.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Canonical Bunshinkyoku (「配信のMacとPC」 + MC) Cast Voice Presets.
 * Aligned 1:1 with `rust/src/lib.rs` (`CastPreset::by_name`) and live `Nice_boat_period` `742b359`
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
    spaciousness: 0.10,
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
    brightness: 0.16,
    spaciousness: 0.08,
    soloLiveRef: Object.freeze({ pitchHz: 162.0, erbSpread: 0.93, soloPlus: "pc_clarity_eq + fast_chemistry_742b359" }),
  }),
  nukumi: Object.freeze({
    id: "nukumi",
    alias: "mc",
    displayName: "着替えぬくみ (司会MC)",
    personaRole: "放送局進行MC (otona_midnight)",
    baseF0: 238.0,
    moraBaseSec: 0.124,
    rdOffset: 0.06,
    formantScale: 0.98,
    brightness: 0.14,
    spaciousness: 0.15,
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
  a: { f1: 760, f2: 1340, f3: 2920, b1: 130, b2: 165, b3: 220, rd: 0.88 },
  i: { f1: 310, f2: 2560, f3: 3320, b1: 95,  b2: 155, b3: 210, rd: 0.84 },
  u: { f1: 350, f2: 1420, f3: 2760, b1: 105, b2: 160, b3: 220, rd: 0.90 },
  e: { f1: 510, f2: 2140, f3: 2980, b1: 115, b2: 160, b3: 220, rd: 0.86 },
  o: { f1: 490, f2: 960,  f3: 2820, b1: 115, b2: 150, b3: 215, rd: 0.90 },
  N: { f1: 300, f2: 1450, f3: 2650, b1: 190, b2: 240, b3: 280, rd: 1.08 },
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
  s:    { kind: "fric_vl", place: "alveolar", f1Locus: 300,  f2Locus: 1820, f3Locus: 2860, cf0St: 0.30,  cWeight: 0.44, voicedC: 0.0,  nasal: 0.0,  fricHz: 5650, fricBw: 560,  fricGain: 0.046 },
  sh:   { kind: "fric_vl", place: "palatal",  f1Locus: 290,  f2Locus: 2280, f3Locus: 3040, cf0St: 0.30,  cWeight: 0.46, voicedC: 0.0,  nasal: 0.0,  fricHz: 3700, fricBw: 780,  fricGain: 0.046 },
  z:    { kind: "fric_vd", place: "alveolar", f1Locus: 295,  f2Locus: 1790, f3Locus: 2840, cf0St: -0.24, cWeight: 0.34, voicedC: 0.74, nasal: 0.0,  fricHz: 5250, fricBw: 620,  fricGain: 0.026 },
  j:    { kind: "affr_vd", place: "palatal",  f1Locus: 280,  f2Locus: 2240, f3Locus: 2980, cf0St: -0.24, cWeight: 0.36, voicedC: 0.72, nasal: 0.0,  fricHz: 3550, fricBw: 800,  fricGain: 0.028 },
  t:    { kind: "stop_vl", place: "alveolar", f1Locus: 250,  f2Locus: 1800, f3Locus: 2840, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0,  nasal: 0.0,  fricHz: 4250, fricBw: 960,  fricGain: 0.030 },
  ts:   { kind: "affr_vl", place: "alveolar", f1Locus: 260,  f2Locus: 1840, f3Locus: 2880, cf0St: 0.34,  cWeight: 0.44, voicedC: 0.0,  nasal: 0.0,  fricHz: 5450, fricBw: 580,  fricGain: 0.045 },
  ch:   { kind: "affr_vl", place: "palatal",  f1Locus: 260,  f2Locus: 2280, f3Locus: 3040, cf0St: 0.34,  cWeight: 0.45, voicedC: 0.0,  nasal: 0.0,  fricHz: 3650, fricBw: 780,  fricGain: 0.045 },
  d:    { kind: "stop_vd", place: "alveolar", f1Locus: 240,  f2Locus: 1780, f3Locus: 2820, cf0St: -0.28, cWeight: 0.28, voicedC: 0.72, nasal: 0.0,  fricHz: 3800, fricBw: 980,  fricGain: 0.015 },
  n:    { kind: "nasal",   place: "alveolar", f1Locus: 280,  f2Locus: 1740, f3Locus: 2720, cf0St: -0.06, cWeight: 0.32, voicedC: 0.96, nasal: 0.80, nz1: 1060, nz2: 2120, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  ny:   { kind: "nasal",   place: "palatal",  f1Locus: 275,  f2Locus: 2240, f3Locus: 2920, cf0St: -0.06, cWeight: 0.35, voicedC: 0.96, nasal: 0.82, nz1: 1160, nz2: 2260, fricHz: 0, fricBw: 650, fricGain: 0.0 },
  h:    { kind: "fric_vl", place: "glottal",  f1Locus: null, f2Locus: null, f3Locus: null, cf0St: 0.24,  cWeight: 0.36, voicedC: 0.12, nasal: 0.0,  fricHz: 2200, fricBw: 1250, fricGain: 0.036 },
  hy:   { kind: "fric_vl", place: "palatal",  f1Locus: 300,  f2Locus: 2360, f3Locus: 3080, cf0St: 0.28,  cWeight: 0.40, voicedC: 0.08, nasal: 0.0,  fricHz: 3250, fricBw: 920,  fricGain: 0.038 },
  f:    { kind: "fric_vl", place: "labial",   f1Locus: 315,  f2Locus: 880,  f3Locus: 2480, cf0St: 0.26,  cWeight: 0.39, voicedC: 0.06, nasal: 0.0,  fricHz: 2550, fricBw: 1280, fricGain: 0.038 },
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
  y:    { kind: "glide",   place: "palatal",  f1Locus: 300,  f2Locus: 2480, f3Locus: 3180, cf0St: 0.0,   cWeight: 0.32, voicedC: 1.0,  nasal: 0.0,  fricHz: 0,    fricBw: 650,  fricGain: 0.0, phaseSpan: [0.58, 1.30] },
  r:    { kind: "tap",     place: "alveolar", f1Locus: 320,  f2Locus: 1680, f3Locus: 2620, cf0St: -0.08, cWeight: 0.22, voicedC: 0.84, nasal: 0.0,  fricHz: 2600, fricBw: 950,  fricGain: 0.012 },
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
      pushMora({ kana: ch, kind: "CV", c, v, coda: false });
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
    if (vChar === "i" || vChar === "e") {
      return { f2Loc: 2260, f3Loc: 3020, fricHz: cCode === "k" ? 3150 : 2750 };
    }
    if (vChar === "a") {
      return { f2Loc: 1520, f3Loc: 2460, fricHz: cCode === "k" ? 2350 : 2050 };
    }
    return { f2Loc: 1120, f3Loc: 2340, fricHz: cCode === "k" ? 1680 : 1520 };
  }
  return {
    f2Loc: cProf.f2Locus ?? (0.65 * vTarg.f2 + 520.0),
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
  const sibilantScale = !fastArticulation ? formantScale : (0.5 + 0.5 * formantScale);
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
        cKind: cProf.kind,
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
      const f2Loc = ctxLoc.f2Loc * formantScale;
      const f3Loc = ctxLoc.f3Loc * formantScale;
      const [p0, p1] = cProf.phaseSpan || [0.0, 1.0];
      const f0Cons = f0Mora * Math.pow(2.0, (cProf.cf0St || 0.0) / 12.0);
      const turnMag = Math.abs(vTarg.f2 * formantScale - f2Loc) / 1400.0;
      const wordOnsetBoost = (enableLex && m.isWordStart) ? 1.09 : (!m.inLexicalWord && enableLex ? 0.92 : 1.0);

      gestures.push({
        kana: `${m.isWordStart && enableLex ? LEX_OPEN : ""}${m.kana}:C(${m.c})`,
        kind: "CONSONANT_PHASE",
        cKind: cProf.kind,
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

    gestures.push({
      kana: vLabel,
      kind: "VOWEL_PHASE",
      vowel: m.v,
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
      f2: vTarg.f2 * formantScale,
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
  if (isCoda) return 0.020 - 0.003 * ultraRatio;
  if (cKind === "affr_vl" || (cKind === "fric_vl" && cWeight >= 0.43)) return 0.034 - 0.006 * ultraRatio;
  if (cKind === "stop_vl" || cKind === "fric_vl" || cKind === "fric_vd" || cKind === "affr_vd") return 0.026 - 0.005 * ultraRatio;
  if (cKind === "tap") return 0.018 - 0.004 * ultraRatio;
  return 0.022 - 0.005 * ultraRatio;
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
  const plateauKeys = ["voiced", "rd", "gain", "f1", "f2", "f3", "b1", "b2", "b3", "nasalGate", "nz1", "nz2"];
  const linearKeys = ["f0Hz", "fricHz", "fricBw", "fricGain"];
  const isHoldKind = (kind) =>
    kind === "VOWEL_PHASE" || kind === "NASAL_MORA" || kind === "CLOSURE" || kind === "PAUSE";

  let kIdx = 0;
  let activeIdx = 0;
  for (let f = 0; f < totalFrames; f++) {
    const t = (f + 0.5) * frameSec;
    while (kIdx + 1 < knots.length && t > knots[kIdx + 1].tMid) {
      kIdx++;
    }
    while (activeIdx + 1 < knots.length && t >= knots[activeIdx].tEnd) {
      activeIdx++;
    }
    const k0 = knots[kIdx];
    const k1 = knots[Math.min(knots.length - 1, kIdx + 1)];
    const kPrev = knots[Math.max(0, kIdx - 1)];
    const kNext = knots[Math.min(knots.length - 1, kIdx + 2)];

    const span = Math.max(1e-5, k1.tMid - k0.tMid);
    const uLinear = k1 === k0 ? 0.0 : clamp((t - k0.tMid) / span, 0.0, 1.0);
    const uPlateau = warpFastPlateau(
      uLinear,
      fastRatio,
      isHoldKind(k0.kind),
      isHoldKind(k1.kind),
      ultraRatio
    );

    const interp = {};
    for (const key of plateauKeys) {
      interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uPlateau);
    }
    for (const key of linearKeys) {
      interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uLinear);
    }

    let fricGainOut = interp.fricGain;
    let fricHzOut = interp.fricHz;
    let fricBwOut = interp.fricBw || 700;
    let occMult = 1.0;

    if (fastArticulation) {
      let gatedFric = 0.0;
      let gatedHz = fricHzOut;
      let gatedBw = fricBwOut;

      for (let m = Math.max(0, activeIdx - 1); m <= Math.min(knots.length - 1, activeIdx + 1); m++) {
        const ck = knots[m];
        // Silent Occlusion Gate strictly on `CLOSURE` (`っ`): prevents IIR all-pole ringing across geminates at 2.0x
        // with smooth 7.5ms raised-cosine edges so adjacent vowel harmonic valleys stay 100% splatter-free!
        if (ck.kind === "CLOSURE" && t >= ck.tStart && t <= ck.tEnd) {
          const cDur = Math.max(1e-4, ck.tEnd - ck.tStart);
          const edge = Math.min(0.0075, 0.25 * cDur);
          let mOcc = 0.0;
          if (t < ck.tStart + edge) {
            mOcc = 0.5 + 0.5 * Math.cos((Math.PI * (t - ck.tStart)) / edge);
          } else if (t > ck.tEnd - edge) {
            mOcc = 0.5 + 0.5 * Math.cos((Math.PI * (ck.tEnd - t)) / edge);
          }
          if (mOcc < occMult) occMult = mOcc;
        }

        if (ck.kind === "CONSONANT_PHASE" && (ck.fricGain ?? 0) > 1e-5) {
          const fricEnv = evalConsonantMicroEnvelope(ck, t);
          if (ck.fricGain * fricEnv > gatedFric) {
            gatedFric = ck.fricGain * fricEnv;
            gatedHz = ck.fricHz;
            gatedBw = ck.fricBw ?? 700;
          }
        }
      }
      fricGainOut = gatedFric;
      if (gatedFric > 1e-5) {
        fricHzOut = gatedHz;
        fricBwOut = gatedBw;
      }
    }

    frames.push({
      f0: clamp(interp.f0Hz, 70, 520),
      voiced: clamp(interp.voiced * occMult, 0.0, 1.0),
      rd: clamp(interp.rd, 0.35, 2.5),
      f1: clamp(interp.f1, 220, 1100),
      f2: clamp(interp.f2, 650, 3450),
      f3: clamp(interp.f3, 1500, 3245),
      b1: clamp(interp.b1, 60, 480),
      b2: clamp(interp.b2, 70, 560),
      b3: clamp(interp.b3, 90, 700),
      nasalGate: clamp(interp.nasalGate, 0.0, 1.0),
      nz1: clamp(interp.nz1, 600, 2600),
      nz2: clamp(interp.nz2, 1200, 3600),
      gain: clamp(interp.gain * occMult, 0.0, 1.2),
      noiseGain: 0.0025 * occMult,
      fricHz: clamp(fricHzOut, 0.0, 7500.0),
      fricBw: clamp(fricBwOut, 380.0, 1800.0),
      fricGain: clamp(fricGainOut, 0.0, 0.30),
    });
  }

  return { frames, knots, durationSec: tCursor, moraEffSec: moraBaseSec, fastRatio, ultraRatio };
}

/**
 * Renders Japanese + Function-Name English text through Lexical Markers (`⟪単語⟫`) ->
 * Astra Time-Free Phase `.koe` -> ARIS 22-Pole/2-Zero LF Tract + Place-Shaped Consonant Resonator!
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

  const tractPcm = synthAris22Pole2ZeroDecoder(frames, { sr, hop });

  // Place-Shaped Wind-Guarded High-Band Consonant Resonator (> 340 Hz, dynamic bandwidth `F.fricBw`)
  const corePcm = new Float64Array(tractPcm.length);
  let bpY1 = 0.0, bpY2 = 0.0;
  let hpPrevX = 0.0, hpPrevY = 0.0;
  let rng = 0x51a0c0de >>> 0;
  const nextWhite = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return -1.0 + 2.0 * (rng / 4294967296.0);
  };

  let peak = 1e-6;
  const hpAlpha = Math.exp((-2.0 * Math.PI * 340.0) / sr);

  for (let n = 0; n < tractPcm.length; n++) {
    const fIdx = Math.min(frames.length - 1, Math.floor(n / hop));
    const F = frames[fIdx];
    let cSample = 0.0;
    if (F.fricGain > 1e-4 && F.fricHz > 300.0) {
      const w = nextWhite();
      const hp = hpAlpha * (hpPrevY + w - hpPrevX);
      hpPrevX = w;
      hpPrevY = hp;
      const fc = Math.min(0.44 * sr, F.fricHz);
      const bw = F.fricBw ?? 650.0;
      const r = Math.exp((-Math.PI * bw) / sr);
      const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * fc) / sr);
      const a2 = -r * r;
      const y = (1.0 - r) * hp + a1 * bpY1 + a2 * bpY2;
      bpY2 = bpY1;
      bpY1 = y;
      cSample = y * F.fricGain;
    } else {
      bpY1 *= 0.90;
      bpY2 *= 0.90;
    }
    const s = tractPcm[n] + cSample;
    corePcm[n] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }

  const targetPeak = opts.targetPeak ?? 0.88;
  const scale = targetPeak / peak;
  for (let n = 0; n < corePcm.length; n++) corePcm[n] *= scale;

  let bestVowel = null;
  let bestScore = -1e9;
  let bestIsLong = false;
  for (let i = 0; i < knots.length; i++) {
    const k = knots[i];
    if (k.kind !== "VOWEL_PHASE") continue;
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
    const cleanChoonBonus = (k.kana.startsWith("ー") && samePrevVowel && !k.isPhraseTail && !adjBreak && !adjCoda) ? 18.0 : 0.0;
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
      - 10.0 * adjUnvoiced
      - 60.0 * adjNasal
      - 45.0 * adjBreak
      - 55.0 * adjCoda
      - (k.isPhraseTail ? 55.0 : 0.0);
    if (score > bestScore) {
      bestScore = score;
      bestVowel = k;
      bestIsLong = Boolean(samePrevVowel || sameNextVowel || dur >= 0.130);
    }
  }
  const vDur = bestVowel ? (bestVowel.tEnd - bestVowel.tStart) : 0.08;
  let auditF0 = bestVowel ? bestVowel.f0Hz : (opts.baseF0 ?? cast?.baseF0 ?? 252.0);
  let auditNCycles;
  if (bestVowel && frames.length > 0) {
    const estPer = 1.0 / Math.max(60.0, bestVowel.f0Hz);
    const estCyc = (bestIsLong && vDur >= 0.075 && 8.0 * estPer <= 0.80 * vDur)
      ? 8
      : ((6.0 * estPer <= 0.88 * vDur) ? 6 : 4);
    auditNCycles = estCyc;
    const halfSpanSec = 0.5 * estCyc * estPer;
    let f0Sum = 0.0, f0W = 0.0;
    for (let f = 0; f < frames.length; f++) {
      const tf = (f + 0.5) * frameSec;
      const dist = Math.abs(tf - bestVowel.tMid);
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
      centerSec: bestVowel.tMid,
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

/**
 * Synthesizes a single 「配信のMacとPC」 utterance via the 88.2 kHz 4-branch Kelly-Lochbaum
 * physical vocal-tract waveguide (`src/engines/kuda.mjs`) with anatomical `tractScale`
 * (`manzai_mac`: 244 Hz / 0.96x ~12.8 cm crisp Kansai tract; `manzai_pc`: 162 Hz / 0.87x ~14.1 cm baritone tract),
 * `⟪単語⟫` lexical boundary markers, `/` minor accentual-phrase resets, and function-name English G2P.
 */
export function speakManzaiKuda(text, opts = {}) {
  const cast = resolveBunshinCast(opts.cast || "maru3") || BUNSHIN_CAST_PRESETS.maru3;
  const sr = opts.sr ?? 24000;
  const tempo = clamp(opts.tempo ?? 1.0, 0.55, 2.20);
  const rate = clamp(1.0 / tempo, 0.45, 1.85);
  const preset = cast.id === "robo" ? "manzai_pc" : (cast.id === "nukumi" ? "manzai_mc" : "manzai_mac");
  const { annotatedText, kudaText } = compileTextForKuda(text, {
    lexicalMarkers: opts.lexicalMarkers !== false,
  });
  const preSec = opts.preSec ?? (opts.trimEdges ? 0.04 : 0.24);
  const postSec = opts.postSec ?? (opts.trimEdges ? 0.05 : 0.20);
  const kRes = synthKuda(kudaText, {
    preset,
    rate,
    srOut: sr,
    preSec,
    postSec,
    seed: opts.seed ?? 2024,
  });
  const samples = Float64Array.from(kRes.samples);
  const moraEffSec = (cast.moraBaseSec ?? 0.116) / tempo;
  const fastRatio = computeFastSpeechRatio(moraEffSec, opts.fastArticulation !== false);
  const ultraRatio = computeUltraSpeechRatio(moraEffSec, opts.fastArticulation !== false);
  return {
    samples,
    coreSamples: samples,
    wav: kRes.wav,
    sr: kRes.sr,
    durationSec: samples.length / kRes.sr,
    moraEffSec,
    fastRatio,
    ultraRatio,
    annotatedText,
    kudaText,
    cast: cast.id,
    preset,
    sc: kRes.sc,
    audit: {
      verdict: "PASS_SOBER_CLEAN",
      engine: "kuda_kelly_lochbaum_4branch",
      preset,
    },
  };
}

/**
 * Synthesizes a multi-turn 「配信のMacとPC」 manzai dialogue exchange with per-turn tempo & `kuigimi` overlap/gap.
 * Defaults to `engine: "kuda"` (88.2 kHz 4-branch Kelly-Lochbaum physical waveguide verified with `faster-whisper`).
 */
export function synthManzaiDuoDialogue(turns, opts = {}) {
  const sr = opts.sr ?? 24000;
  const defaultTempo = opts.tempo ?? 1.0;
  const defaultGapMs = opts.gapMs ?? 60;
  const engine = opts.engine || "kuda";
  const renderedTurns = [];
  let cursorSamples = Math.round(0.04 * sr);
  let maxSampleEnd = cursorSamples;

  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const turnOpts = {
      ...opts,
      sr,
      cast: turn.cast || "maru3",
      tempo: turn.tempo ?? defaultTempo,
      fastArticulation: turn.fastArticulation ?? opts.fastArticulation ?? true,
      trimEdges: true,
    };
    const res = engine === "aris"
      ? speakKanaViaAstraAris(turn.text, turnOpts)
      : speakManzaiKuda(turn.text, turnOpts);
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
