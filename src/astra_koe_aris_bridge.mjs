/**
 * src/astra_koe_aris_bridge.mjs — East-West Full Glass-Box Bridge:
 *   Astra Time-Free Phase `.koe` (0..1..2) -> Ahead Cubic Hermite & Clock 01 -> ARIS 22-Pole/2-Zero LF Decoder
 *
 * Zero neural weights, zero recorded samples, zero external dependencies.
 * Connects Astra's time-free articulatory phase gestures (`phase 0..1` consonant constriction,
 * `phase 1..2` vowel target, `0.58..1.30` glide overlap, `Clock 01` curvature time-density,
 * `Motion 01` 1-step lookahead cubic Hermite `Ahead`, and `Audit 04/07` wind-guarded tail sigh)
 * directly to Leiden University's `ARIS` (Sep 2026) 22-pole / 2-gated-nasal-zero LF physical vocal tract!
 */

import { synthAris22Pole2ZeroDecoder } from "./glassbox_pioneers_2026.mjs";
import { measureHarukoSobrietyAndGap } from "./haruko_gap_audit.mjs";
import { applyDiffVoxMcAdamsFx } from "./diffvox_mcadams_fx.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Canonical Bunshinkyoku (「配信のMacとPC」 + MC) Cast Voice Presets.
 * Aligned 1:1 with `rust/src/lib.rs` (`CastPreset::by_name`) and cross-referenced against
 * live `Nice_boat_period` (`mini_bunshinkyoku/src/kuda/solo.rs`: Mac 258 Hz / spread 1.01, PC 140 Hz / spread 0.87).
 */
export const BUNSHIN_CAST_PRESETS = Object.freeze({
  maru3: Object.freeze({
    id: "maru3",
    alias: "mac",
    displayName: "丸三つぬくみ (Mac役)",
    personaRole: "せっかちで人情家の親分肌ツッコミ・豪語ボケ (M6 35B)",
    baseF0: 254.0,
    moraBaseSec: 0.118,
    rdOffset: -0.02,
    formantScale: 1.00,
    brightness: 0.18,
    spaciousness: 0.10,
    soloLiveRef: Object.freeze({ pitchHz: 258.0, erbSpread: 1.01, soloPlus: "mac_smile + soften_edges + clear_release" }),
  }),
  robo: Object.freeze({
    id: "robo",
    alias: "pc",
    displayName: "ロボアンカ (PC役)",
    personaRole: "律儀で丁寧な大阪弁データ派・256K記憶相方 (GALLERIA Gemma4)",
    baseF0: 158.0,
    moraBaseSec: 0.112,
    rdOffset: -0.10,
    formantScale: 0.86,
    brightness: 0.10,
    spaciousness: 0.08,
    soloLiveRef: Object.freeze({ pitchHz: 140.0, erbSpread: 0.87, soloPlus: "none (raw Summit / KOE1)" }),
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
 * Monotone C1 Target-Plateau Time Warp (`u` in [0, 1]) preventing vowel formant undershoot
 * ("酒でべろんべろん" slurring) during fast speech (`fastRatio > 0`).
 * Holds a steady articulatory plateau around vowel midpoints and accelerates consonant-to-vowel release.
 */
export function warpFastPlateau(u, fastRatio, leftIsVowel, rightIsVowel) {
  if (fastRatio <= 1e-6) return u;
  const p0 = leftIsVowel ? 0.34 * fastRatio : 0.08 * fastRatio;
  const p1 = rightIsVowel ? 0.34 * fastRatio : 0.08 * fastRatio;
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

// 1955 Delattre Consonant F2 Loci + Hombert/Ohala/Ewan (1979) CF0 Perturbation + Nasal Zero Profiles
const CONSONANT_PROFILES = Object.freeze({
  "":   { kind: "none",      place: "glottal", f1Locus: null, f2Locus: null, cf0St: 0.0,   cWeight: 0.0,  voicedC: 1.0, nasal: 0.0,  fricHz: 0,    fricGain: 0.0 },
  k:    { kind: "stop_vl",   place: "velar",   f1Locus: 260,  f2Locus: null, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0, nasal: 0.0,  fricHz: 2400, fricGain: 0.06 },
  ky:   { kind: "stop_vl",   place: "palatal", f1Locus: 250,  f2Locus: 2380, cf0St: 0.34,  cWeight: 0.38, voicedC: 0.0, nasal: 0.0,  fricHz: 3200, fricGain: 0.07 },
  g:    { kind: "stop_vd",   place: "velar",   f1Locus: 260,  f2Locus: null, cf0St: -0.26, cWeight: 0.28, voicedC: 0.65,nasal: 0.0,  fricHz: 2100, fricGain: 0.025 },
  gy:   { kind: "stop_vd",   place: "palatal", f1Locus: 250,  f2Locus: 2320, cf0St: -0.26, cWeight: 0.32, voicedC: 0.65,nasal: 0.0,  fricHz: 2800, fricGain: 0.03 },
  s:    { kind: "fric_vl",   place: "alveolar",f1Locus: 300,  f2Locus: 1820, cf0St: 0.30,  cWeight: 0.44, voicedC: 0.0, nasal: 0.0,  fricHz: 5600, fricGain: 0.11 },
  sh:   { kind: "fric_vl",   place: "palatal", f1Locus: 290,  f2Locus: 2280, cf0St: 0.30,  cWeight: 0.46, voicedC: 0.0, nasal: 0.0,  fricHz: 3700, fricGain: 0.11 },
  z:    { kind: "fric_vd",   place: "alveolar",f1Locus: 300,  f2Locus: 1790, cf0St: -0.24, cWeight: 0.34, voicedC: 0.72,nasal: 0.0,  fricHz: 5200, fricGain: 0.055 },
  j:    { kind: "fric_vd",   place: "palatal", f1Locus: 285,  f2Locus: 2240, cf0St: -0.24, cWeight: 0.36, voicedC: 0.70,nasal: 0.0,  fricHz: 3500, fricGain: 0.06 },
  t:    { kind: "stop_vl",   place: "alveolar",f1Locus: 255,  f2Locus: 1800, cf0St: 0.32,  cWeight: 0.34, voicedC: 0.0, nasal: 0.0,  fricHz: 4200, fricGain: 0.065 },
  ts:   { kind: "affr_vl",   place: "alveolar",f1Locus: 265,  f2Locus: 1840, cf0St: 0.34,  cWeight: 0.44, voicedC: 0.0, nasal: 0.0,  fricHz: 5400, fricGain: 0.105 },
  ch:   { kind: "affr_vl",   place: "palatal", f1Locus: 265,  f2Locus: 2280, cf0St: 0.34,  cWeight: 0.45, voicedC: 0.0, nasal: 0.0,  fricHz: 3600, fricGain: 0.105 },
  d:    { kind: "stop_vd",   place: "alveolar",f1Locus: 255,  f2Locus: 1780, cf0St: -0.28, cWeight: 0.28, voicedC: 0.68,nasal: 0.0,  fricHz: 3800, fricGain: 0.025 },
  n:    { kind: "nasal",     place: "alveolar",f1Locus: 285,  f2Locus: 1740, cf0St: -0.06, cWeight: 0.32, voicedC: 0.95,nasal: 0.80, nz1: 1060, nz2: 2120, fricHz: 0, fricGain: 0.0 },
  ny:   { kind: "nasal",     place: "palatal", f1Locus: 280,  f2Locus: 2240, cf0St: -0.06, cWeight: 0.35, voicedC: 0.95,nasal: 0.82, nz1: 1160, nz2: 2260, fricHz: 0, fricGain: 0.0 },
  h:    { kind: "fric_vl",   place: "glottal", f1Locus: null, f2Locus: null, cf0St: 0.24,  cWeight: 0.36, voicedC: 0.12,nasal: 0.0,  fricHz: 2200, fricGain: 0.075 },
  hy:   { kind: "fric_vl",   place: "palatal", f1Locus: 300,  f2Locus: 2360, cf0St: 0.28,  cWeight: 0.40, voicedC: 0.08,nasal: 0.0,  fricHz: 3200, fricGain: 0.085 },
  f:    { kind: "fric_vl",   place: "labial",  f1Locus: 320,  f2Locus: 880,  cf0St: 0.26,  cWeight: 0.40, voicedC: 0.08,nasal: 0.0,  fricHz: 2600, fricGain: 0.08 },
  p:    { kind: "stop_vl",   place: "labial",  f1Locus: 250,  f2Locus: 740,  cf0St: 0.32,  cWeight: 0.35, voicedC: 0.0, nasal: 0.0,  fricHz: 1500, fricGain: 0.06 },
  py:   { kind: "stop_vl",   place: "labial",  f1Locus: 250,  f2Locus: 1960, cf0St: 0.34,  cWeight: 0.38, voicedC: 0.0, nasal: 0.0,  fricHz: 2200, fricGain: 0.065 },
  b:    { kind: "stop_vd",   place: "labial",  f1Locus: 250,  f2Locus: 750,  cf0St: -0.28, cWeight: 0.28, voicedC: 0.68,nasal: 0.0,  fricHz: 1400, fricGain: 0.025 },
  by:   { kind: "stop_vd",   place: "labial",  f1Locus: 250,  f2Locus: 1920, cf0St: -0.28, cWeight: 0.32, voicedC: 0.68,nasal: 0.0,  fricHz: 2000, fricGain: 0.03 },
  m:    { kind: "nasal",     place: "labial",  f1Locus: 275,  f2Locus: 780,  cf0St: -0.06, cWeight: 0.33, voicedC: 0.96,nasal: 0.84, nz1: 880,  nz2: 1860, fricHz: 0, fricGain: 0.0 },
  my:   { kind: "nasal",     place: "labial",  f1Locus: 275,  f2Locus: 1920, cf0St: -0.06, cWeight: 0.36, voicedC: 0.96,nasal: 0.84, nz1: 940,  nz2: 1980, fricHz: 0, fricGain: 0.0 },
  y:    { kind: "glide",     place: "palatal", f1Locus: 300,  f2Locus: 2480, cf0St: 0.0,   cWeight: 0.32, voicedC: 1.0, nasal: 0.0,  fricHz: 0,    fricGain: 0.0, phaseSpan: [0.58, 1.30] },
  r:    { kind: "tap",       place: "alveolar",f1Locus: 330,  f2Locus: 1680, cf0St: -0.08, cWeight: 0.22, voicedC: 0.88,nasal: 0.0,  fricHz: 2600, fricGain: 0.015 },
  ry:   { kind: "tap",       place: "palatal", f1Locus: 310,  f2Locus: 2180, cf0St: -0.08, cWeight: 0.26, voicedC: 0.88,nasal: 0.0,  fricHz: 2900, fricGain: 0.02 },
  w:    { kind: "glide",     place: "labial",  f1Locus: 360,  f2Locus: 780,  cf0St: 0.0,   cWeight: 0.32, voicedC: 1.0, nasal: 0.0,  fricHz: 0,    fricGain: 0.0, phaseSpan: [0.58, 1.30] },
});

const KANA_DIGRAPHS = Object.freeze({
  きゃ: ["ky", "a"], きゅ: ["ky", "u"], きょ: ["ky", "o"],
  ぎゃ: ["gy", "a"], ぎゅ: ["gy", "u"], ぎょ: ["gy", "o"],
  しゃ: ["sh", "a"], しゅ: ["sh", "u"], しょ: ["sh", "o"], しゃれ: null,
  じゃ: ["j", "a"],  じゅ: ["j", "u"],  じょ: ["j", "o"],
  ちゃ: ["ch", "a"], ちゅ: ["ch", "u"], ちょ: ["ch", "o"],
  にゃ: ["ny", "a"], にゅ: ["ny", "u"], にょ: ["ny", "o"],
  ひゃ: ["hy", "a"], ひゅ: ["hy", "u"], ひょ: ["hy", "o"],
  びゃ: ["by", "a"], びゅ: ["by", "u"], びょ: ["by", "o"],
  ぴゃ: ["py", "a"], ぴゅ: ["py", "u"], ぴょ: ["py", "o"],
  みゃ: ["my", "a"], みゅ: ["my", "u"], みょ: ["my", "o"],
  りゃ: ["ry", "a"], りゅ: ["ry", "u"], りょ: ["ry", "o"],
  ふぁ: ["f", "a"],  ふぃ: ["f", "i"],  ふぇ: ["f", "e"], ふぉ: ["f", "o"],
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
  わ: ["w", "a"], を: ["", "o"],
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

/**
 * Tokenizes Japanese kana text into linguistic morae with coarticulation context.
 */
export function tokenizeJapaneseKana(text) {
  const hira = katakanaToHiragana(text.trim());
  const morae = [];
  let lastVowel = "a";

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    const pair = i + 1 < hira.length ? hira.slice(i, i + 2) : "";
    if (pair && KANA_DIGRAPHS[pair]) {
      const [c, v] = KANA_DIGRAPHS[pair];
      morae.push({ kana: pair, kind: "CV", c, v });
      lastVowel = v;
      i++;
      continue;
    }
    if (KANA_MONOGRAPHS[ch]) {
      const [c, v] = KANA_MONOGRAPHS[ch];
      morae.push({ kana: ch, kind: "CV", c, v });
      lastVowel = v;
      continue;
    }
    if (ch === "ん") {
      morae.push({ kana: "ん", kind: "N", c: "N", v: "N" });
      continue;
    }
    if (ch === "っ") {
      morae.push({ kana: "っ", kind: "Q", c: "Q", v: lastVowel });
      continue;
    }
    if (ch === "ー") {
      morae.push({ kana: "ー", kind: "LONG", c: "", v: lastVowel });
      continue;
    }
    if ("、，, ".includes(ch)) {
      morae.push({ kana: "、", kind: "PAUSE_SHORT" });
      continue;
    }
    if ("。．.！？!?".includes(ch)) {
      morae.push({ kana: ch, kind: "PAUSE_FULL", question: ch === "？" || ch === "?" });
      continue;
    }
  }
  return morae;
}

/**
 * Compiles Japanese kana into Astra-style Time-Free Phase `.koe` Gestures (`phase 0..1..2`).
 * Each gesture is independent of wall-clock milliseconds until rendered through `Clock 01`!
 */
export function compileKanaToPhaseKoe(kanaText, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const morae = tokenizeJapaneseKana(kanaText);
  const baseF0 = opts.baseF0 ?? cast?.baseF0 ?? 252.0;
  const formantScale = opts.formantScale ?? cast?.formantScale ?? 1.0;
  const rdOffset = opts.rdOffset ?? cast?.rdOffset ?? 0.0;
  const tempo = clamp(opts.tempo ?? 1.0, 0.55, 2.2);
  const moraBaseSec = (opts.moraBaseSec ?? cast?.moraBaseSec ?? 0.125) / tempo;
  const fastRatio = computeFastSpeechRatio(moraBaseSec, opts.fastArticulation !== false);
  // Keep high-band sibilant/burst turbulence crisp even on longer vocal tracts (PC/robo formantScale=0.86 -> 0.93)
  const sibilantScale = opts.fastArticulation === false ? formantScale : (0.5 + 0.5 * formantScale);
  const bwFocus = 1.0 - 0.14 * fastRatio;
  const fastRdTrim = -0.05 * fastRatio;
  const fastBurstLift = 1.0 + 0.18 * fastRatio;
  const gestures = [];

  // Split into accentual phrases at pauses to compute Fujisaki-like natural pitch curve
  let phraseIdx = 0;
  let moraInPhrase = 0;

  // Count phrase lengths first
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

  for (let idx = 0; idx < morae.length; idx++) {
    const m = morae[idx];
    const nextM = idx + 1 < morae.length ? morae[idx + 1] : null;
    const pLen = phraseLens[phraseIdx] || 1;

    if (m.kind === "PAUSE_SHORT" || m.kind === "PAUSE_FULL") {
      gestures.push({
        kana: m.kana,
        kind: "PAUSE",
        phaseStart: 0.0,
        phaseEnd: m.kind === "PAUSE_FULL" ? 2.0 : 1.1,
        f0Hz: baseF0 * 0.86,
        voiced: 0.0,
        rd: 1.55,
        f1: 500 * formantScale, f2: 1400 * formantScale, f3: 2800 * formantScale,
        b1: 220, b2: 260, b3: 320,
        nasalGate: 0.0, nz1: 980, nz2: 1980,
        gain: 0.0,
        fricHz: 0, fricGain: 0.0,
        turnStrength: 0.2,
      });
      phraseIdx++;
      moraInPhrase = 0;
      continue;
    }

    // Natural Japanese Fujisaki-inspired accent contour: rise on mora 0->1, gentle declination across phrase
    const uPhrase = moraInPhrase / Math.max(1, pLen - 1);
    const initialLower = moraInPhrase === 0 && pLen > 1 ? -1.4 : 0.0;
    const accentPeak = moraInPhrase === 1 ? 1.8 : Math.max(-2.6, 1.4 - 3.6 * uPhrase);
    const questionRise = (nextM && nextM.question) ? 3.8 : 0.0;
    const f0Mora = baseF0 * Math.pow(2.0, (initialLower + accentPeak + questionRise) / 12.0);
    const isPhraseTail = !nextM || nextM.kind === "PAUSE_SHORT" || nextM.kind === "PAUSE_FULL";

    if (m.kind === "Q") {
      // Sokuon (geminate closure `っ`): silent stop hold in phase 0..1
      gestures.push({
        kana: "っ",
        kind: "CLOSURE",
        phaseStart: 0.0,
        phaseEnd: 1.0,
        f0Hz: f0Mora,
        voiced: 0.0,
        rd: 0.95,
        f1: 300 * formantScale, f2: 1500 * formantScale, f3: 2800 * formantScale,
        b1: 200, b2: 240, b3: 300,
        nasalGate: 0.0, nz1: 980, nz2: 1980,
        gain: 0.0,
        fricHz: 0, fricGain: 0.0,
        turnStrength: 0.55,
      });
      moraInPhrase++;
      continue;
    }

    if (m.kind === "N") {
      // Moraic Nasal `ん` with Astra Solo 02 lookahead place assimilation -> ARIS Gated Nasal Zeros!
      const nextProf = nextM && nextM.c ? CONSONANT_PROFILES[nextM.c] : null;
      let nz1 = 960, nz2 = 1960, f2N = 1380;
      if (nextProf?.place === "labial") {
        nz1 = 880; nz2 = 1850; f2N = 980;   // [m] before p/b/m
      } else if (nextProf?.place === "alveolar") {
        nz1 = 1060; nz2 = 2120; f2N = 1660; // [n] before t/d/s/z/n/r
      } else if (nextProf?.place === "palatal") {
        nz1 = 1160; nz2 = 2240; f2N = 2050; // [ɲ]
      } else if (nextProf?.place === "velar") {
        nz1 = 1240; nz2 = 2350; f2N = 1480; // [ŋ] before k/g
      }
      gestures.push({
        kana: "ん",
        kind: "NASAL_MORA",
        phaseStart: 1.0,
        phaseEnd: 2.0,
        f0Hz: f0Mora,
        voiced: 0.98,
        rd: clamp((isPhraseTail ? 1.38 : 1.08) + rdOffset + fastRdTrim, 0.35, 2.5),
        f1: 295 * formantScale, f2: f2N * formantScale, f3: 2640 * formantScale,
        b1: 185 * bwFocus, b2: 235 * bwFocus, b3: 280,
        nasalGate: 0.88,
        nz1, nz2,
        gain: isPhraseTail ? 0.72 : 0.84,
        fricHz: 0, fricGain: 0.0,
        turnStrength: 0.45,
      });
      moraInPhrase++;
      continue;
    }

    // Standard CV / V / LONG mora: Phase 0..1 (Consonant Gesture) -> Phase 1..2 (Vowel Nucleus)
    const vTarg = VOWEL_TARGETS[m.v] || VOWEL_TARGETS.a;
    const cProf = CONSONANT_PROFILES[m.c || ""] || CONSONANT_PROFILES[""];

    if (cProf.kind !== "none" && m.kind !== "LONG") {
      const f1Loc = (cProf.f1Locus ?? Math.max(260, vTarg.f1 * 0.72)) * formantScale;
      const f2Loc = (cProf.f2Locus ?? (0.65 * vTarg.f2 + 520.0)) * formantScale;
      const [p0, p1] = cProf.phaseSpan || [0.0, 1.0];
      const f0Cons = f0Mora * Math.pow(2.0, (cProf.cf0St || 0.0) / 12.0);
      const turnMag = Math.abs(vTarg.f2 * formantScale - f2Loc) / 1400.0;
      const rawFricHz = cProf.fricHz ?? 0;

      gestures.push({
        kana: `${m.kana}:C(${m.c})`,
        kind: "CONSONANT_PHASE",
        cKind: cProf.kind,
        phaseStart: p0,
        phaseEnd: p1,
        f0Hz: f0Cons,
        voiced: cProf.voicedC,
        rd: clamp((cProf.voicedC < 0.25 ? 1.45 : 0.98) + rdOffset, 0.35, 2.5),
        f1: clamp(f1Loc, 220, 1100),
        f2: clamp(f2Loc, 680, 3400),
        f3: 0.5 * (vTarg.f3 + 2750) * formantScale,
        b1: vTarg.b1 + 55,
        b2: vTarg.b2 + 65,
        b3: vTarg.b3 + 70,
        nasalGate: cProf.nasal ?? 0.0,
        nz1: cProf.nz1 ?? 980,
        nz2: cProf.nz2 ?? 1980,
        gain: cProf.voicedC > 0.5 ? 0.68 : 0.35,
        fricHz: rawFricHz > 0 ? rawFricHz * sibilantScale : 0,
        fricGain: clamp((cProf.fricGain ?? 0.0) * fastBurstLift, 0.0, 0.28),
        cWeight: cProf.cWeight,
        turnStrength: clamp(0.30 + 0.45 * turnMag, 0.25, 0.95),
      });
    }

    // Vowel Nucleus Phase 1..2 (with Audit 04 phrase-tail gentle Rd opening; tightened at fast tempo)
    const tailRdOpen = isPhraseTail ? 0.36 * (1.0 - 0.35 * fastRatio) : 0.0;
    gestures.push({
      kana: m.kind === "LONG" ? "ー" : `${m.kana}:V(${m.v})`,
      kind: "VOWEL_PHASE",
      isPhraseTail,
      phaseStart: 1.0,
      phaseEnd: 2.0,
      f0Hz: f0Mora,
      voiced: 1.0,
      rd: clamp(vTarg.rd + tailRdOpen + rdOffset + fastRdTrim, 0.35, 2.5),
      f1: vTarg.f1 * formantScale,
      f2: vTarg.f2 * formantScale,
      f3: vTarg.f3 * formantScale,
      b1: vTarg.b1 * bwFocus,
      b2: vTarg.b2 * bwFocus,
      b3: vTarg.b3,
      nasalGate: 0.0,
      nz1: 980,
      nz2: 1980,
      gain: isPhraseTail ? 0.84 : 0.96,
      fricHz: 0,
      fricGain: 0.0,
      turnStrength: isPhraseTail ? 0.60 : 0.35,
    });

    moraInPhrase++;
  }

  return gestures;
}

/**
 * Formats Time-Free Phase `.koe` gestures into human-readable Glass-Box `.koe` score lines.
 */
export function formatPhaseKoeScript(gestures) {
  const lines = [
    "# ASTRA-ARIS-KOE v1 (Time-Free Phase 0..1..2 -> ARIS 22-Pole/2-Zero LF Tract)",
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

/**
 * Monotone-clamped 1-Step Lookahead Cubic Hermite (`Ahead` — Astra Motion 01 winner: 8-for-8 over Past/Linear/Stop!).
 */
function evalAheadHermite(yPrev, y0, y1, yNext, u) {
  const d0 = y1 - y0;
  if (Math.abs(d0) < 1e-12) return y0;
  let m0 = 0.5 * ((y0 - yPrev) + d0);
  let m1 = 0.5 * (d0 + (yNext - y1));
  // Fritsch-Carlson monotonicity clamp prevents unphysical formant overshoot!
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

/**
 * Expands Time-Free Phase `.koe` gestures into 5ms ARIS control frames via `Clock 01` + `Motion 01 Ahead`.
 */
function consonantFloorSec(cKind, cWeight = 0.34) {
  if (cKind === "affr_vl" || (cKind === "fric_vl" && cWeight >= 0.43)) return 0.034; // s, sh, ts, ch
  if (cKind === "stop_vl" || cKind === "fric_vl" || cKind === "fric_vd") return 0.026; // k, t, p, h, f, z, j
  if (cKind === "tap") return 0.018; // r
  return 0.022; // g, d, b, m, n, y, w
}

export function expandPhaseKoeToArisFrames(gestures, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const frameSec = opts.frameSec ?? 0.005; // 5 ms high-resolution articulatory control
  const tempo = clamp(opts.tempo ?? 1.0, 0.55, 2.2);
  const moraBaseSec = (opts.moraBaseSec ?? cast?.moraBaseSec ?? 0.125) / tempo;
  const fastArticulation = opts.fastArticulation !== false;
  const fastRatio = computeFastSpeechRatio(moraBaseSec, fastArticulation);
  if (gestures.length === 0) return [];

  // Non-linear fast-speech timing (Lindblom/Gay kinematics):
  // At normal speed (`fastRatio == 0`), exact Clock 01 identity.
  // At fast manzai speed (`fastRatio > 0`), vowels & pauses compress first while consonants keep VOT/sibilant floors.
  const knots = [];
  let tCursor = 0.0;
  const refMora = 0.108;
  for (let i = 0; i < gestures.length; i++) {
    const g = gestures[i];
    const phaseLen = Math.max(0.15, g.phaseEnd - g.phaseStart);
    let baseDur;
    if (g.kind === "CONSONANT_PHASE") {
      if (fastRatio > 0.0) {
        const sublinMora = refMora * Math.pow(moraBaseSec / refMora, 0.55);
        const rawC = sublinMora * (g.cWeight ?? 0.34) * Math.exp(0.22 * (g.turnStrength ?? 0.4));
        baseDur = Math.max(consonantFloorSec(g.cKind, g.cWeight), rawC);
      } else {
        baseDur = moraBaseSec * (g.cWeight ?? 0.34) * Math.exp(0.22 * (g.turnStrength ?? 0.4));
      }
    } else if (g.kind === "PAUSE") {
      if (fastRatio > 0.0) {
        const pauseSqueeze = 1.0 - 0.24 * fastRatio;
        baseDur = Math.max(0.038, moraBaseSec * phaseLen * 0.95 * pauseSqueeze);
      } else {
        baseDur = moraBaseSec * phaseLen * 0.95;
      }
    } else if (g.kind === "CLOSURE") {
      baseDur = fastRatio > 0.0 ? Math.max(0.036, moraBaseSec * 0.68) : moraBaseSec * 0.72;
    } else {
      const rawV = moraBaseSec * 0.86 * Math.exp(0.16 * (g.turnStrength ?? 0.35));
      baseDur = fastRatio > 0.0 ? Math.max(0.036, rawV * (1.0 - 0.08 * fastRatio)) : rawV;
    }
    const tMid = tCursor + 0.5 * baseDur;
    knots.push({ ...g, tStart: tCursor, tEnd: tCursor + baseDur, tMid });
    tCursor += baseDur;
  }

  const totalFrames = Math.max(1, Math.ceil(tCursor / frameSec));
  const frames = [];
  const plateauKeys = ["voiced", "rd", "gain", "f1", "f2", "f3", "b1", "b2", "b3", "nasalGate", "nz1", "nz2"];
  const linearKeys = ["f0Hz", "fricHz", "fricGain"];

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
      k0.kind === "VOWEL_PHASE" || k0.kind === "NASAL_MORA",
      k1.kind === "VOWEL_PHASE" || k1.kind === "NASAL_MORA"
    );

    const interp = {};
    for (const key of plateauKeys) {
      interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uPlateau);
    }
    for (const key of linearKeys) {
      interp[key] = evalAheadHermite(kPrev[key] ?? 0, k0[key] ?? 0, k1[key] ?? 0, kNext[key] ?? 0, uLinear);
    }

    // Confine unvoiced consonant burst/frication (`fricGain`) strictly to consonant constriction/release intervals
    // so Hermite knot interpolation never sprays high-band turbulence into adjacent vowel nuclei!
    let fricGainOut = interp.fricGain;
    let fricHzOut = interp.fricHz;
    if (fastArticulation) {
      let gatedFric = 0.0;
      let gatedHz = fricHzOut;
      for (let m = Math.max(0, activeIdx - 1); m <= Math.min(knots.length - 1, activeIdx + 1); m++) {
        const ck = knots[m];
        if (ck.kind !== "CONSONANT_PHASE" || (ck.fricGain ?? 0) <= 1e-5) continue;
        const lead = 0.0020, trail = 0.0020;
        if (t >= ck.tStart - lead && t <= ck.tEnd + trail) {
          const edge = Math.min(0.006, 0.28 * (ck.tEnd - ck.tStart));
          let env = 1.0;
          if (t < ck.tStart + edge) {
            const uIn = clamp((t - (ck.tStart - lead)) / (edge + lead), 0.0, 1.0);
            env = 0.5 - 0.5 * Math.cos(Math.PI * uIn);
          } else if (t > ck.tEnd - edge) {
            const uOut = clamp(((ck.tEnd + trail) - t) / (edge + trail), 0.0, 1.0);
            env = 0.5 - 0.5 * Math.cos(Math.PI * uOut);
          }
          if (ck.fricGain * env > gatedFric) {
            gatedFric = ck.fricGain * env;
            gatedHz = ck.fricHz;
          }
        }
      }
      fricGainOut = gatedFric;
      if (gatedFric > 1e-5) fricHzOut = gatedHz;
    }

    frames.push({
      f0: clamp(interp.f0Hz, 70, 520),
      voiced: clamp(interp.voiced, 0.0, 1.0),
      rd: clamp(interp.rd, 0.35, 2.5),
      f1: clamp(interp.f1, 220, 1100),
      f2: clamp(interp.f2, 650, 3450),
      f3: clamp(interp.f3, 2000, 4800),
      b1: clamp(interp.b1, 60, 480),
      b2: clamp(interp.b2, 70, 560),
      b3: clamp(interp.b3, 90, 700),
      nasalGate: clamp(interp.nasalGate, 0.0, 1.0),
      nz1: clamp(interp.nz1, 600, 2600),
      nz2: clamp(interp.nz2, 1200, 3600),
      gain: clamp(interp.gain, 0.0, 1.2),
      noiseGain: 0.0025,
      fricHz: clamp(fricHzOut, 0.0, 7500.0),
      fricGain: clamp(fricGainOut, 0.0, 0.30),
    });
  }

  return { frames, knots, durationSec: tCursor, moraEffSec: moraBaseSec, fastRatio };
}

/**
 * Renders Japanese Kana through Astra Time-Free Phase `.koe` -> ARIS 22-Pole/2-Zero LF Tract + Wind-Guarded Consonant Assist!
 */
export function speakKanaViaAstraAris(kanaText, opts = {}) {
  const cast = resolveBunshinCast(opts.cast);
  const sr = opts.sr ?? 24000;
  const frameSec = opts.frameSec ?? 0.005;
  const hop = Math.round(sr * frameSec);

  const gestures = compileKanaToPhaseKoe(kanaText, opts);
  const koeScript = formatPhaseKoeScript(gestures);
  const { frames, knots, durationSec, moraEffSec, fastRatio } = expandPhaseKoeToArisFrames(gestures, { ...opts, frameSec });

  const tractPcm = synthAris22Pole2ZeroDecoder(frames, { sr, hop });

  // Astra Solo 01 + Audit 07 Wind-Guarded High-Band Consonant Resonator (zero rumble below 300 Hz!)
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
      const r = Math.exp((-Math.PI * 650.0) / sr);
      const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * fc) / sr);
      const a2 = -r * r;
      const y = (1.0 - r) * hp + a1 * bpY1 + a2 * bpY2;
      bpY2 = bpY1;
      bpY1 = y;
      cSample = y * F.fricGain;
    } else {
      bpY1 *= 0.92;
      bpY2 *= 0.92;
    }
    const s = tractPcm[n] + cSample;
    corePcm[n] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }

  const targetPeak = opts.targetPeak ?? 0.88;
  const scale = targetPeak / peak;
  for (let n = 0; n < corePcm.length; n++) corePcm[n] *= scale;

  // Select the most stationary interior oral vowel nucleus for the `No Gate, No Spool` audit:
  // avoids `t = 0` IIR cold-start transients (`tStart < 0.020`), avoids adjacent nasal/pause boundaries,
  // and minimizes coarticulatory F1/F2 jump across the vowel window.
  let bestVowel = null;
  let bestScore = -1e9;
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
    const samePrevVowel = prevK.kind === "VOWEL_PHASE" && Math.abs(k.f2 - prevK.f2) < 80 && Math.abs(k.f1 - prevK.f1) < 60;
    const sameNextVowel = nextK.kind === "VOWEL_PHASE" && Math.abs(k.f2 - nextK.f2) < 80 && Math.abs(k.f1 - nextK.f1) < 60;
    const diffusePenalty = Math.max(0.0, (k.f2 - k.f1) - 1150.0) * 0.065;
    const cleanChoonBonus = (k.kana === "ー" && samePrevVowel && !k.isPhraseTail && !adjBreak) ? 18.0 : 0.0;
    const longVowelBonus = (samePrevVowel ? 20.0 : 0.0) + (sameNextVowel ? 20.0 : 0.0) + cleanChoonBonus;
    const score = dur * 1000.0 + longVowelBonus - diffusePenalty - 120.0 * coldStart - 0.045 * fJump - 55.0 * adjFric - 10.0 * adjUnvoiced - 60.0 * adjNasal - 45.0 * adjBreak - (k.isPhraseTail ? 55.0 : 0.0);
    if (score > bestScore) {
      bestScore = score;
      bestVowel = k;
    }
  }
  const vDur = bestVowel ? (bestVowel.tEnd - bestVowel.tStart) : 0.08;
  let auditF0 = bestVowel ? bestVowel.f0Hz : (opts.baseF0 ?? cast?.baseF0 ?? 252.0);
  if (bestVowel && frames.length > 0) {
    const estPer = 1.0 / Math.max(60.0, bestVowel.f0Hz);
    const estCyc = (vDur >= 0.075 && 8.0 * estPer <= 0.80 * vDur) ? 8 : ((6.0 * estPer <= 0.88 * vDur) ? 6 : 4);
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

  // Apply DiffVox 2-axis timbre + tempo-coupled room ducking & low-F0 chest anti-mud when cast/FX specified
  const useDiffVox = opts.applyDiffVox ?? Boolean(cast || opts.brightness !== undefined || opts.spaciousness !== undefined);
  let out = corePcm;
  let effectiveBrightness = 0.0;
  let effectiveSpaciousness = 0.0;
  if (useDiffVox) {
    const rawBright = opts.brightness ?? cast?.brightness ?? 0.0;
    const rawSpace = opts.spaciousness ?? cast?.spaciousness ?? 0.0;
    const baseF0 = opts.baseF0 ?? cast?.baseF0 ?? 252.0;
    const lowRegBoost = (opts.fastArticulation !== false && baseF0 < 190.0) ? 0.16 * fastRatio : 0.0;
    effectiveBrightness = clamp(rawBright + lowRegBoost, -1.0, 1.0);
    effectiveSpaciousness = opts.fastArticulation === false
      ? clamp(rawSpace, 0.0, 1.0)
      : clamp(rawSpace * (1.0 - 0.72 * fastRatio), 0.0, 1.0);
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
 * Synthesizes a multi-turn 「配信のMacとPC」 manzai dialogue exchange with per-turn tempo & `kuigimi` overlap/gap.
 *
 * @param {Array<{cast: string, text: string, tempo?: number, gapMs?: number, fastArticulation?: boolean}>} turns
 */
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

/**
 * Encodes Float64Array / Float32Array mono audio into a standard 16-bit PCM RIFF WAV Uint8Array.
 */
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
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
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
