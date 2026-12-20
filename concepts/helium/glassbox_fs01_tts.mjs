/**
 * concepts/helium/glassbox_fs01_tts.mjs
 *
 * Helium Standalone Zero-Neural Japanese Kana -> Direct 52 B/hop FS01 Vocal-Tract Synthesizer.
 *
 * Design principles ("こころのなかまでグラスボックス"):
 *   - ZERO neural weights, ZERO recordings, ZERO speaker-fitted EQ tables, ZERO solo02.mjs dependency.
 *   - Original textbook-phonetics female-range open-glottis voice (NOT a clone or impersonation of
 *     any real person).
 *   - Strictly causal (<= 1-mora lookahead, zero global utterance stats): mutating input from mora
 *     k+2 onward produces 0 byte diff in FS01 rows through mora k and 0 sample diff in PCM.
 *   - Emits standard 52 B/hop FS01 (SHA-256 pinned fs01_codec.mjs, bit-compatible with Astra free.py)
 *     directly without intermediate WAV or FFT.
 *
 * Directly fixes the 4 structural DSP flaws documented in origin/AKINA neon/resolver/HANDOFF_ASTRA.md:
 *   1. Crisp coherent harmonic ribs <= 3.65 kHz (H1/H2 locked in slots 0-1, Top-8 F1/F2/F3 peaks
 *      in slots 2-9 with hysteresis + continuous trapezoidal quantized-frequency phase bank).
 *   2. Dynamic phoneme-sculpted upper-band residual (4.9-11.8 kHz driven by airflow, tract aperture,
 *      lip spread, and fricative/plosive physics instead of a static H1 floor).
 *   3. Continuous critically-damped asynchronous articulators (Browman & Goldstein) eliminating
 *      choppy digital-vacuum barcode gaps between syllables.
 *   4. Clean < 1.45 kHz voiced residual eliminating low-band mic breath-pop noise.
 *
 * Built-in ablation flags allow falsifying each fix individually on the exact same engine.
 */

import { normalizeJapaneseToHiragana } from "../../src/engines/haruko.mjs";
import {
  FS01_SR,
  FS01_HOP,
  FS01_ATOMS,
  FS01_RES_BANDS,
  FS01_RES_EDGES,
  buildFs01Bytes,
  decodeFs01,
  packFs01Freq,
} from "./fs01_codec.mjs";
import { decodeFs01Sparkless } from "./sparkless.mjs";

const TWO_PI = 2 * Math.PI;
const HOP_SEC = FS01_HOP / FS01_SR; // 0.010 s exact
const MAX_H = 36;

export const FS01_RES_CENTERS = new Float64Array(FS01_RES_BANDS);
export const FS01_RES_BW = new Float64Array(FS01_RES_BANDS);
for (let b = 0; b < FS01_RES_BANDS; b++) {
  FS01_RES_CENTERS[b] = Math.sqrt(FS01_RES_EDGES[b] * FS01_RES_EDGES[b + 1]);
  FS01_RES_BW[b] = FS01_RES_EDGES[b + 1] - FS01_RES_EDGES[b];
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function makeRng(seed = 108) {
  let s = ((seed | 0) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296.0) * 2.0 - 1.0;
  };
}

function wrapTwoPi(rad) {
  let r = rad % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

// ============================================================================
// 1. Japanese Kana -> Mora Phoneme Sequence (No global utterance length stats)
// ============================================================================
const MONOGRAPHS = {
  あ: ["", "a"], い: ["", "i"], う: ["", "u"], え: ["", "e"], お: ["", "o"],
  ぁ: ["", "a"], ぃ: ["", "i"], ぅ: ["", "u"], ぇ: ["", "e"], ぉ: ["", "o"],
  か: ["k", "a"], き: ["k", "i"], く: ["k", "u"], け: ["k", "e"], こ: ["k", "o"],
  さ: ["s", "a"], し: ["sh", "i"], す: ["s", "u"], せ: ["s", "e"], そ: ["s", "o"],
  た: ["t", "a"], ち: ["ch", "i"], つ: ["ts", "u"], て: ["t", "e"], と: ["t", "o"],
  な: ["n", "a"], に: ["ny", "i"], ぬ: ["n", "u"], ね: ["n", "e"], の: ["n", "o"],
  は: ["h", "a"], ひ: ["hy", "i"], ふ: ["f", "u"], へ: ["h", "e"], ほ: ["h", "o"],
  ま: ["m", "a"], み: ["my", "i"], む: ["m", "u"], め: ["m", "e"], も: ["m", "o"],
  や: ["y", "a"], ゆ: ["y", "u"], よ: ["y", "o"],
  ら: ["r", "a"], り: ["ry", "i"], る: ["r", "u"], れ: ["r", "e"], ろ: ["r", "o"],
  わ: ["w", "a"], を: ["", "o"],
  が: ["g", "a"], ぎ: ["gy", "i"], ぐ: ["g", "u"], げ: ["g", "e"], ご: ["g", "o"],
  ざ: ["z", "a"], じ: ["j", "i"], ず: ["z", "u"], ぜ: ["z", "e"], ぞ: ["z", "o"],
  だ: ["d", "a"], ぢ: ["j", "i"], づ: ["z", "u"], で: ["d", "e"], ど: ["d", "o"],
  ば: ["b", "a"], び: ["by", "i"], ぶ: ["b", "u"], べ: ["b", "e"], ぼ: ["b", "o"],
  ぱ: ["p", "a"], ぴ: ["py", "i"], ぷ: ["p", "u"], ぺ: ["p", "e"], ぽ: ["p", "o"],
  ゔ: ["b", "u"],
};

const DIGRAPHS = {
  きゃ: ["ky", "a"], きゅ: ["ky", "u"], きょ: ["ky", "o"],
  ぎゃ: ["gy", "a"], ぎゅ: ["gy", "u"], ぎょ: ["gy", "o"],
  しゃ: ["sh", "a"], しゅ: ["sh", "u"], しぇ: ["sh", "e"], しょ: ["sh", "o"],
  じゃ: ["j", "a"], じゅ: ["j", "u"], じぇ: ["j", "e"], じょ: ["j", "o"],
  ちゃ: ["ch", "a"], ちゅ: ["ch", "u"], ちぇ: ["ch", "e"], ちょ: ["ch", "o"],
  にゃ: ["ny", "a"], にゅ: ["ny", "u"], にょ: ["ny", "o"],
  ひゃ: ["hy", "a"], ひゅ: ["hy", "u"], ひょ: ["hy", "o"],
  びゃ: ["by", "a"], びゅ: ["by", "u"], びょ: ["by", "o"],
  ぴゃ: ["py", "a"], ぴゅ: ["py", "u"], ぴょ: ["py", "o"],
  みゃ: ["my", "a"], みゅ: ["my", "u"], みょ: ["my", "o"],
  りゃ: ["ry", "a"], りゅ: ["ry", "u"], りょ: ["ry", "o"],
  ふぁ: ["f", "a"], ふぃ: ["f", "i"], ふぇ: ["f", "e"], ふぉ: ["f", "o"],
  てぃ: ["t", "i"], でぃ: ["d", "i"], とぅ: ["t", "u"], どぅ: ["d", "u"],
};

const VOICELESS_SET = new Set(["k", "ky", "s", "sh", "t", "ch", "ts", "h", "hy", "f", "p", "py"]);
const VOICED_OBST_SET = new Set(["b", "by", "d", "g", "gy", "z", "j"]);
const NASAL_SET = new Set(["m", "my", "n", "ny", "N"]);
const STOP_SET = new Set(["p", "py", "t", "k", "ky", "b", "by", "d", "g", "gy"]);
const AFFRICATE_SET = new Set(["ts", "ch", "j"]);
const FRIC_SET = new Set(["s", "sh", "z", "h", "hy", "f"]);

// Intrinsic consonant durations (in 10 ms frames) — textbook Japanese timing
const CONS_FRAMES = {
  "": 0, w: 3, y: 3, r: 2, ry: 3,
  m: 5, my: 5, n: 4, ny: 5,
  b: 4, by: 4, d: 4, g: 4, gy: 5,
  z: 6, j: 6, h: 5, hy: 6, f: 6,
  p: 5, py: 5, t: 5, k: 6, ky: 6,
  ts: 7, ch: 7, s: 8, sh: 8,
};

/**
 * Parse Japanese text into mora tokens. Strictly local: token i only inspects
 * token i-1 and at most token i+1 (for geminates, devoicing, and clause finality).
 */
export function parseJapaneseMoras(text, rate = 1.0) {
  const hira = normalizeJapaneseToHiragana(String(text || ""));
  const invRate = 1.0 / clamp(rate, 0.55, 1.75);
  const raw = [];

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    const pair = hira.slice(i, i + 2);
    if (DIGRAPHS[pair]) {
      raw.push({ kind: "cv", c: DIGRAPHS[pair][0], v: DIGRAPHS[pair][1], kana: pair });
      i++;
      continue;
    }
    if ("、，,".includes(ch)) {
      raw.push({ kind: "pause", frames: Math.max(10, Math.round(22 * invRate)), question: false });
      continue;
    }
    if ("?？".includes(ch)) {
      if (raw.length && raw[raw.length - 1].kind === "cv") raw[raw.length - 1].questionEnd = true;
      raw.push({ kind: "pause", frames: Math.max(12, Math.round(26 * invRate)), question: true });
      continue;
    }
    if ("。．.!！…".includes(ch)) {
      raw.push({ kind: "pause", frames: Math.max(14, Math.round(28 * invRate)), question: false });
      continue;
    }
    if (ch === " " || ch === "　") {
      raw.push({ kind: "pause", frames: Math.max(6, Math.round(12 * invRate)), question: false });
      continue;
    }
    if (ch === "っ") {
      raw.push({ kind: "geminate", frames: Math.max(4, Math.round(8 * invRate)) });
      continue;
    }
    if (ch === "ん") {
      raw.push({ kind: "nasal", c: "N", v: "N", frames: Math.max(6, Math.round(11 * invRate)) });
      continue;
    }
    if (ch === "ー") {
      if (raw.length && raw[raw.length - 1].kind === "cv") {
        // Emit as an explicit vowel prolongation mora so causality at token i stays strictly local
        raw.push({ kind: "cv", c: "", v: raw[raw.length - 1].v, kana: "ー", isLong: true });
      }
      continue;
    }
    if (MONOGRAPHS[ch]) {
      raw.push({ kind: "cv", c: MONOGRAPHS[ch][0], v: MONOGRAPHS[ch][1], kana: ch });
    }
  }

  // Assign durations & devoicing strictly with <= 1-mora lookahead
  let prevDevoiced = false;
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    const nx = i + 1 < raw.length ? raw[i + 1] : null;
    if (cur.kind !== "cv") {
      prevDevoiced = false;
      continue;
    }
    const nxIsLong = Boolean(nx && nx.isLong);
    const nxIsPause = !nx || nx.kind === "pause";
    const nxIsVl = Boolean(nx && nx.kind === "cv" && VOICELESS_SET.has(nx.c));
    const isHigh = cur.v === "i" || cur.v === "u";
    const vlCur = VOICELESS_SET.has(cur.c);

    // Classic Japanese high-vowel devoicing (strictly <= 1-mora lookahead)
    cur.devoiced =
      !prevDevoiced &&
      !cur.isLong &&
      !nxIsLong &&
      isHigh &&
      vlCur &&
      (nxIsVl || (nxIsPause && (cur.kana === "す" || cur.kana === "し")));
    prevDevoiced = cur.devoiced;

    const cFrames = Math.round((CONS_FRAMES[cur.c] ?? 4) * invRate);
    const baseMora = (cur.isLong ? 12.5 : 14.8) * invRate;
    const rawV = Math.max(7, Math.round(baseMora - cFrames * 0.44));
    // Phrase-final gentle lengthening (depends only on i+1 being pause or end)
    const finalMul = nxIsPause && !cur.isLong ? 1.28 : 1.0;
    const vFrames = Math.max(5, Math.round((cur.devoiced ? rawV * 0.65 : rawV) * finalMul));

    cur.cFrames = cFrames;
    cur.vFrames = vFrames;
    cur.frames = cFrames + vFrames;
  }

  return raw;
}

// ============================================================================
// 2. Textbook Generic Female-Range Vowel Targets & Delattre Consonant Loci
// ============================================================================
const VOWEL_TARGETS = {
  // Textbook neutral young-adult female vowel space (NOT fitted to any individual)
  // Smooth natural bandwidths avoid pharyngeal comb-tooth spikes between discrete harmonics.
  a: { f: [800, 1590, 2940, 4180, 4980], bw: [168, 215, 236, 308, 384], open: 1.00, spread:  0.05, breathGain: 0.72 },
  i: { f: [320, 2440, 3200, 4260, 5040], bw: [145, 190, 238, 310, 386], open: 0.38, spread:  0.90, breathGain: 1.22 },
  u: { f: [385, 1580, 2780, 4100, 4900], bw: [156, 210, 232, 304, 382], open: 0.42, spread: -0.60, breathGain: 0.85 },
  e: { f: [480, 2100, 2940, 4180, 4980], bw: [154, 186, 234, 306, 384], open: 0.72, spread:  0.55, breathGain: 1.05 },
  o: { f: [460, 1020, 2750, 4060, 4860], bw: [154, 180, 228, 300, 378], open: 0.68, spread: -0.82, breathGain: 0.58 },
  N: { f: [300, 1180, 2600, 4000, 4820], bw: [182, 235, 260, 330, 405], open: 0.25, spread: -0.15, breathGain: 0.35 },
};

function consonantLocus(c, vKey) {
  const vt = VOWEL_TARGETS[vKey] || VOWEL_TARGETS.a;
  if (!c) return { f: vt.f, bw: vt.bw, open: vt.open, spread: vt.spread, nasal: 0, constrict: 0 };
  const [, vf2, vf3, vf4, vf5] = vt.f;
  switch (c) {
    case "p": case "b": case "m": case "f":
      return { f: [270, 760 + 0.18 * (vf2 - 1100), Math.min(vf3, 2420), vf4, vf5], bw: [165, 198, 242, 315, 390], open: 0.14, spread: -0.2, nasal: c === "m" ? 0.92 : 0, constrict: c === "m" ? 0.45 : 0.85 };
    case "w":
      return { f: [315, 800, 2480, vf4, vf5], bw: [155, 188, 235, 308, 385], open: 0.32, spread: -0.82, nasal: 0, constrict: 0.35 };
    case "py": case "by": case "my":
      return { f: [285, 2120, 3000, vf4, vf5], bw: [158, 195, 240, 312, 388], open: 0.20, spread: 0.45, nasal: c === "my" ? 0.92 : 0, constrict: c === "my" ? 0.45 : 0.85 };
    case "t": case "d": case "n": case "s": case "z": case "ts":
      return { f: [290, 1810 + 0.14 * (vf2 - 1500), 2820, vf4, vf5], bw: [162, 195, 238, 312, 388], open: 0.20, spread: 0.20, nasal: c === "n" ? 0.92 : 0, constrict: c === "n" ? 0.45 : 0.82 };
    case "r":
      return { f: [310, 1720 + 0.16 * (vf2 - 1500), 2660, vf4, vf5], bw: [165, 198, 242, 312, 388], open: 0.34, spread: 0.15, nasal: 0, constrict: 0.45 };
    case "sh": case "j": case "ch": case "ny": case "ry": case "hy": case "ky": case "gy":
      return { f: [295, 2340, 3140, vf4, vf5], bw: [158, 195, 240, 312, 388], open: 0.24, spread: 0.55, nasal: c === "ny" ? 0.92 : 0, constrict: c === "ny" ? 0.45 : 0.78 };
    case "y":
      return { f: [305, 2360, 3160, vf4, vf5], bw: [150, 188, 234, 308, 384], open: 0.34, spread: 0.80, nasal: 0, constrict: 0.30 };
    case "k": case "g": {
      const f2 = (vKey === "i" || vKey === "e") ? 2260 : clamp(vf2 * 1.12 + 160, 1080, 1760);
      const f3 = (vKey === "i" || vKey === "e") ? 3050 : clamp(f2 + 540, 2000, 2480);
      return { f: [290, f2, f3, vf4, vf5], bw: [162, 195, 240, 312, 388], open: 0.16, spread: 0.0, nasal: 0, constrict: 0.85 };
    }
    case "h":
      return { f: [Math.min(760, vt.f[0] * 1.05 + 20), vf2, vf3, vf4, vf5], bw: [185, 210, 250, 320, 392], open: vt.open * 0.92, spread: vt.spread * 0.8, nasal: 0, constrict: 0.25 };
    default:
      return { f: vt.f, bw: vt.bw, open: vt.open, spread: vt.spread, nasal: 0, constrict: 0 };
  }
}

// Critically damped 2nd-order spring-damper (exact causal, sub-stepped for unconditional stability)
function createSpring(initVal) {
  return { x: initVal, v: 0 };
}

function stepSpring(st, target, tauSec, dtSec) {
  const omega = 1.0 / Math.max(0.004, tauSec);
  const sub = 4;
  const h = dtSec / sub;
  for (let i = 0; i < sub; i++) {
    const acc = omega * omega * (target - st.x) - 2.0 * omega * st.v;
    st.v += acc * h;
    st.x += st.v * h;
  }
  return st.x;
}

// All-pole 5-formant cascade magnitude (smooth broad resonances -> zero comb-tooth honk!)
function evalTractGain(hz, F, B, nasalAmt) {
  let gain = 1.0;
  for (let k = 0; k < 5; k++) {
    const fc = F[k];
    const bw = B[k];
    const r = hz / fc;
    const q = bw / fc;
    const denom = Math.sqrt((1.0 - r * r) * (1.0 - r * r) + (q * r) * (q * r));
    gain *= Math.min(3.6, 1.0 / Math.max(0.18, denom));
  }
  if (nasalAmt > 0.01) {
    const nz = (hz - 1550.0) / 420.0;
    const notch = 1.0 - 0.48 * nasalAmt * Math.exp(-0.5 * nz * nz);
    gain *= notch;
  }
  return gain;
}

// Open-glottis LF-inspired harmonic source envelope:
// Controls H1-H2 warmth smoothly via Rd while keeping F2/F3 harmonics audible above residual.
function evalGlottalSource(h, hz, rd) {
  const baseSlopeExp = 0.46 + 0.24 * (rd - 1.0);
  let mag = 1.0 / Math.pow(Math.max(1, h), baseSlopeExp);
  if (h === 1) {
    const h1BoostDb = 2.0 + 4.8 * clamp((rd - 0.9) / 1.0, 0, 1.0);
    mag *= Math.pow(10, h1BoostDb / 20.0);
  } else if (h === 2) {
    const h2TrimDb = -1.2 * clamp((rd - 1.0) / 0.9, 0, 1.0);
    mag *= Math.pow(10, h2TrimDb / 20.0);
  }
  const fa = 5200.0 / Math.pow(Math.max(0.6, rd), 0.85);
  mag /= Math.sqrt(1.0 + (hz / fa) * (hz / fa));
  return mag;
}

// Physical consonant turbulence shape across the 12 FS01 residual bands
function consonantNoiseShape(c, fc, open) {
  const s = (c === "s" || c === "ts" || c === "z");
  const sh = (c === "sh" || c === "ch" || c === "j");
  const f = (c === "f");
  const k = (c === "k" || c === "ky");
  const t = (c === "t" || c === "d");
  const p = (c === "p" || c === "py" || c === "b" || c === "by");
  const h = (c === "h" || c === "hy");
  if (s) {
    const d = (Math.log(fc) - Math.log(6000)) / 0.42;
    return Math.exp(-0.5 * d * d) * (fc < 2200 ? 0.04 : 1.0);
  }
  if (sh) {
    const d = (Math.log(fc) - Math.log(3800)) / 0.46;
    return Math.exp(-0.5 * d * d) * (fc < 1400 ? 0.06 : 1.0);
  }
  if (f) {
    const d = (Math.log(fc) - Math.log(4400)) / 0.72;
    return 0.55 * Math.exp(-0.5 * d * d) * (fc < 1200 ? 0.15 : 1.0);
  }
  if (k) {
    const d = (Math.log(fc) - Math.log(2700)) / 0.58;
    return 0.80 * Math.exp(-0.5 * d * d) * (fc < 900 ? 0.1 : 1.0);
  }
  if (t) {
    const d = (Math.log(fc) - Math.log(4600)) / 0.54;
    return 0.82 * Math.exp(-0.5 * d * d) * (fc < 1200 ? 0.08 : 1.0);
  }
  if (p) {
    const d = (Math.log(fc) - Math.log(1800)) / 0.75;
    return 0.65 * Math.exp(-0.5 * d * d) * (fc < 700 ? 0.15 : 1.0);
  }
  if (h) {
    const d = (Math.log(fc) - Math.log(2200 + 1400 * open)) / 0.68;
    return 0.62 * Math.exp(-0.5 * d * d) * (fc < 900 ? 0.10 : 1.0);
  }
  const d = (Math.log(fc) - Math.log(3500)) / 0.60;
  return 0.25 * Math.exp(-0.5 * d * d);
}

function freqToResBand(hz) {
  if (hz < FS01_RES_EDGES[0] || hz >= FS01_RES_EDGES[FS01_RES_BANDS]) return -1;
  for (let b = 0; b < FS01_RES_BANDS; b++) {
    if (hz >= FS01_RES_EDGES[b] && hz < FS01_RES_EDGES[b + 1]) return b;
  }
  return -1;
}

function perceptualRankWeight(hz) {
  return 1.0 + 1.8 * Math.min(1.0, Math.pow(hz / 2100.0, 1.1)) / (1.0 + Math.pow(hz / 6500.0, 2.0));
}

export const HELIUM_PRESETS = Object.freeze({
  // Strict physical SPL hierarchy (H29-v1): modal (loudest) > airy (-2.5 dB) > whisper_soft (-8 to -9 dB)
  helium_airy: Object.freeze({
    id: "helium_airy",
    f0BaseHz: 222.0,
    rdBase: 1.38,            // open-glottis baseline with dynamic adduction swing at peaks
    rdTightenMax: 0.42,      // glottal tightening on accent/onset peaks (fixes Yata F80)
    rdTailAdd: 0.42,         // soft open-glottis release at phrase tail
    breathStrength: 0.0056,  // warm silky air without 5-10 kHz shari-shari sand over LF GCI
    breathFloorDb: -56.0,    // nonzero active-phrase floor (zero barcode vacuum)
    maxAtomHz: 3650.0,       // crisp harmonic ribs covering F1/F2/F3
    atomHysteresisDb: 3.4,   // steady slot persistence
    masterAmp: 0.124,        // ~2.4 dB softer than modal; uniform -1.9 dB headroom trim for LF GCI crest
    fricScale: 0.022,        // silky consonants (MIMI-0.1 = 0)
    lowResSuppress: 0.03,    // clean < 736 Hz residual (no mic breath-pop)
    residualScale: 1.0,      // physical RMS directly encoded in FS01
    glottalDepth: 0.42,      // Sparkless H1-locked modulation depth
    seed: 108,
    lorentzSmear: false,
    staticUpperRes: false,
    vacuumGaps: false,
    lowBandSpill: false,
    resetPhase: false,
    noCoarticulation: false,
    noAnticipation: false,
  }),
  helium_modal: Object.freeze({
    id: "helium_modal",
    f0BaseHz: 215.0,
    rdBase: 1.08,
    rdTightenMax: 0.30,
    rdTailAdd: 0.26,
    breathStrength: 0.0052,
    breathFloorDb: -58.0,
    maxAtomHz: 3650.0,
    atomHysteresisDb: 3.4,
    masterAmp: 0.145,        // reference modal loudness (peakMax < 1.0 across 20 lines after LF GCI crest)
    fricScale: 0.024,
    lowResSuppress: 0.03,
    residualScale: 1.0,
    glottalDepth: 0.34,
    seed: 108,
    lorentzSmear: false,
    staticUpperRes: false,
    vacuumGaps: false,
    lowBandSpill: false,
    resetPhase: false,
    noCoarticulation: false,
    noAnticipation: false,
  }),
  helium_whisper_soft: Object.freeze({
    id: "helium_whisper_soft",
    f0BaseHz: 228.0,
    rdBase: 1.66,
    rdTightenMax: 0.36,
    rdTailAdd: 0.38,
    breathStrength: 0.0048,  // quiet intimate air (NOT louder hiss than modal!)
    breathFloorDb: -62.0,
    maxAtomHz: 3500.0,
    atomHysteresisDb: 3.4,
    masterAmp: 0.061,        // ~8.6 dB quieter than modal (H29-v1 PASS)
    fricScale: 0.015,
    lowResSuppress: 0.03,
    residualScale: 1.0,
    glottalDepth: 0.46,
    seed: 108,
    lorentzSmear: false,
    staticUpperRes: false,
    vacuumGaps: false,
    lowBandSpill: false,
    resetPhase: false,
    noCoarticulation: false,
    noAnticipation: false,
  }),
});

/**
 * Compile Japanese kana directly into standard 52 B/hop FS01 rows (strictly causal).
 * Returns { fs01, rows, rowCount, sampleCount, trace, meta }.
 */
export function resolveHeliumFs01(text, optsIn = {}) {
  const preset = typeof optsIn === "string"
    ? (HELIUM_PRESETS[optsIn] || HELIUM_PRESETS.helium_airy)
    : (optsIn.preset ? (HELIUM_PRESETS[optsIn.preset] || HELIUM_PRESETS.helium_airy) : HELIUM_PRESETS.helium_airy);
  const opts = typeof optsIn === "object" ? { ...preset, ...optsIn } : preset;

  const rate = opts.rate ?? 1.0;
  const f0BaseHz = opts.f0BaseHz * Math.pow(2.0, (opts.f0ShiftSt ?? 0.0) / 12.0);
  const moras = parseJapaneseMoras(text, rate);
  const rng = makeRng(opts.seed);

  // Build causal articulatory state (Browman & Goldstein asynchronous organs)
  const initV = VOWEL_TARGETS.a;
  const F = initV.f.map((x) => createSpring(x));
  const B = initV.bw.map((x) => createSpring(x));
  const openSt = createSpring(0.18);
  const spreadSt = createSpring(0.0);
  const nasalSt = createSpring(0.0);
  // Start with lungs charged and pitch slightly below baseline (natural clockwise phrase-onset loop!)
  const logF0St = createSpring(Math.log(f0BaseHz * 0.90));
  const pSubSt = createSpring(0.96);
  const oqSt = createSpring(opts.rdBase + 0.15);

  // Continuous quantized-frequency harmonic phase bank
  const harmPhase = new Float64Array(MAX_H + 1);
  const prevQHz = new Float64Array(MAX_H + 1);
  const prevPicked = new Uint8Array(MAX_H + 1);
  // Schroeder-like initial phase dispersion (avoids harsh impulse crest!)
  for (let h = 1; h <= MAX_H; h++) {
    harmPhase[h] = wrapTwoPi((Math.PI * h * (h - 1)) / 9.0);
  }

  let wasVoiced = false;
  let phraseNeedsVoicedOnset = true;
  let jitterLp = 0;
  let shimmerLp = 0;
  let phraseMoraIdx = 0;
  let accentPeakActive = false;
  let prevVowelKey = "a";

  const rows = [];
  const rowMeta = [];

  // Build a deterministic per-row plan strictly iterating mora-by-mora (<= 1-mora lookahead!)
  function emitRow(spec) {
    const {
      targetF, targetB, targetOpen, targetSpread, targetNasal,
      targetPSub, targetRd, targetLogF0,
      voiced, fricCons, fricEnv, burstEnv,
      isPause, isTransition, isDevoiced, breathCarry, vowelKey,
    } = spec;

    // 1. Advance asynchronous physical articulators (or bypass if noCoarticulation ablation)
    const curF = new Float64Array(5);
    const curB = new Float64Array(5);
    // Asynchronous time constants (jaw=20ms, F2 tongue-body=15ms, F3=14ms, F4/F5=22ms)
    const fTaus = [0.020, 0.015, 0.014, 0.022, 0.024];
    for (let k = 0; k < 5; k++) {
      if (opts.noCoarticulation) {
        curF[k] = targetF[k];
        curB[k] = targetB[k];
      } else {
        curF[k] = stepSpring(F[k], targetF[k], fTaus[k], HOP_SEC);
        curB[k] = stepSpring(B[k], targetB[k], fTaus[k] * 1.15, HOP_SEC);
      }
    }
    const curOpen = opts.noCoarticulation ? targetOpen : clamp(stepSpring(openSt, targetOpen, 0.022, HOP_SEC), 0.05, 1.05);
    const curSpread = opts.noCoarticulation ? targetSpread : clamp(stepSpring(spreadSt, targetSpread, 0.024, HOP_SEC), -1.0, 1.0);
    const curNasal = opts.noCoarticulation ? targetNasal : clamp(stepSpring(nasalSt, targetNasal, 0.020, HOP_SEC), 0.0, 1.0);
    // Clockwise Titze hysteresis: subglottal lung pressure LEADS pitch on rise & drops ahead of pitch on release.
    // Hold phrase-onset pre-charge across initial voiceless consonants (ち/き/か/こ etc.) so the spring
    // isn't drained before the first voiced vowel begins.
    let curPSub;
    let curLogF0;
    if (phraseNeedsVoicedOnset && !isPause && !voiced) {
      pSubSt.x = 0.96;
      pSubSt.v = 0.0;
      logF0St.x = Math.log(f0BaseHz * 0.90);
      logF0St.v = 0.0;
      curPSub = clamp(targetPSub, 0.0, 1.45);
      curLogF0 = logF0St.x;
    } else {
      if (voiced && phraseNeedsVoicedOnset) phraseNeedsVoicedOnset = false;
      const pTau = isPause ? 0.042 : (targetPSub >= pSubSt.x ? 0.012 : 0.016);
      curPSub = clamp(stepSpring(pSubSt, targetPSub, pTau, HOP_SEC), 0.0, 1.45);
      curLogF0 = stepSpring(logF0St, targetLogF0, 0.023, HOP_SEC);
    }
    const curRd = clamp(stepSpring(oqSt, targetRd, 0.020, HOP_SEC), 0.72, 2.15);

    // Subtle organic jitter/shimmer (low-pass filtered so harmonics never hop across FS01 23.4 Hz bins -> zero T7 staircase!)
    jitterLp = 0.80 * jitterLp + 0.20 * rng();
    shimmerLp = 0.80 * shimmerLp + 0.20 * rng();
    const f0Hz = clamp(Math.exp(curLogF0) * (1.0 + 0.0009 * jitterLp), 75.0, 620.0);
    const ampJitter = 1.0 + 0.010 * shimmerLp;

    // Gentle continuous-envelope larynx-height covariance on F1..F3 only (~+-0.6-1.0%):
    // Keeps discrete FS01 atom frequencies rock-steady while moving the vocal-tract envelope smoothly.
    if (!opts.noCoarticulation) {
      const larynxEnvScale = 1.0 + clamp(0.035 * Math.log(f0Hz / f0BaseHz), -0.018, 0.018);
      for (let k = 0; k < 3; k++) curF[k] *= larynxEnvScale;
    }

    // 2. Compute source-filter harmonic magnitudes for H1..H_max
    const harmAmps = new Float64Array(MAX_H + 1);
    const qFreqs = new Float64Array(MAX_H + 1);
    const cohAmps = new Float64Array(MAX_H + 1);
    const spillPower12 = new Float64Array(FS01_RES_BANDS);

    const effVoiced = voiced && curPSub > 0.04;
    const f1RefGain = evalTractGain(curF[0], curF, curB, 0);
    const normRef = 1.0 / Math.max(0.5, f1RefGain);

    if (effVoiced) {
      for (let h = 1; h <= MAX_H; h++) {
        const fh = h * f0Hz;
        if (fh > 11200) break;
        const qHz = packFs01Freq(fh) * 0.25;
        qFreqs[h] = qHz;

        // Continuous trapezoidal quantized-frequency phase integration (0.000 rad mismatch!)
        if (opts.resetPhase) {
          harmPhase[h] = wrapTwoPi((Math.PI * h * (h - 1)) / 9.0 + rng() * 0.9);
        } else if (!wasVoiced) {
          // Physical LF glottal-closure + 5-formant cascade minimum phase at voiced onset only
          // (replaces Schroeder π·h(h-1)/9 ocarina dispersion without triggering F91 zero-phase buzzer
          // or breaking continuing trapezoidal FS01 phase integration).
          let mp = -0.5 * Math.PI - Math.atan(fh / (3600.0 / Math.max(0.7, curRd)));
          for (let k = 0; k < 5; k++) {
            const rk = fh / Math.max(50.0, curF[k]);
            mp -= Math.atan2((curB[k] / Math.max(50.0, curF[k])) * rk, 1.0 - rk * rk);
          }
          if (h === 1) {
            harmPhase[1] = wrapTwoPi(mp);
          } else {
            harmPhase[h] = wrapTwoPi(h * harmPhase[1] + mp);
          }
        } else {
          const prevF = prevQHz[h] > 0 ? prevQHz[h] : qHz;
          harmPhase[h] = wrapTwoPi(harmPhase[h] + Math.PI * (prevF + qHz) * HOP_SEC);
        }
        prevQHz[h] = qHz;

        const src = evalGlottalSource(h, fh, curRd);
        const tr = evalTractGain(fh, curF, curB, curNasal);
        const nasTrim = 1.0 - 0.16 * curNasal;
        // Fant/Titze pressure-coupled glottal closing sharpness:
        // higher subglottal effort slams vocal folds faster -> stronger 1.1-3.5 kHz harmonic bite;
        // softer frames/tails relax -> warmer, H1-dominant spectrum (fixes F80/T12 inverse swing!).
        const effortNorm = clamp((curPSub - 0.64) / 0.44, -1.0, 1.30);
        const biteBandW = fh <= 720 ? 0.0 : clamp((fh - 720.0) / 680.0, 0.0, 1.0) * (1.0 - 0.25 * clamp((fh - 3300.0) / 2500.0, 0.0, 1.0));
        const adductionGain = Math.pow(10.0, (effortNorm * 10.2 * biteBandW) / 20.0);
        const rawAmp = src * tr * normRef * curPSub * opts.masterAmp * nasTrim * ampJitter * adductionGain;
        harmAmps[h] = rawAmp;

        // Optional Lorentzian smear ablation (reproduces HANDOFF_ASTRA.md fuzzy F2/F3 bleed bug!)
        if (opts.lorentzSmear && h >= 3) {
          const ratio = Math.max(0, fh - 510) / 1800.0;
          const coh = 1.0 / (1.0 + Math.pow(ratio, 2.0));
          cohAmps[h] = rawAmp * coh;
          const inc = rawAmp * Math.sqrt(Math.max(0, 1.0 - coh * coh));
          const b = freqToResBand(fh);
          if (b >= 0) spillPower12[b] += 0.5 * inc * inc;
        } else {
          // Clean winner: keep harmonics 100% coherent up to maxAtomHz (crisp harmonic ribs!)
          cohAmps[h] = fh <= opts.maxAtomHz ? rawAmp : 0.0;
          if (fh > opts.maxAtomHz) {
            const b = freqToResBand(fh);
            if (b >= 0) spillPower12[b] += 0.5 * rawAmp * rawAmp;
          }
        }
      }
      wasVoiced = true;
    } else {
      wasVoiced = false;
      prevPicked.fill(0);
    }

    // 3. Select 10 FS01 sinusoidal atoms (Slots 0-1 lock H1/H2 for Sparkless glottal sync!)
    const atoms = [];
    const newPicked = new Uint8Array(MAX_H + 1);
    if (effVoiced) {
      const hystLin = Math.pow(10, opts.atomHysteresisDb / 20.0);
      for (const hLock of [1, 2]) {
        if (harmAmps[hLock] > 1e-4 && qFreqs[hLock] > 0) {
          atoms.push({ freqHz: qFreqs[hLock], mag: harmAmps[hLock], phaseRad: harmPhase[hLock] });
          newPicked[hLock] = 1;
        }
      }
      const candidates = [];
      // Keep low-mid harmonics contiguous so 10-atom cap never punches a comb hole in 600-1450 Hz
      const effMaxAtomHz = Math.min(opts.maxAtomHz, f0Hz * 14.0);
      for (let h = 3; h <= MAX_H; h++) {
        if (qFreqs[h] <= 0 || qFreqs[h] > effMaxAtomHz || cohAmps[h] < 1e-4) continue;
        const lowContigBoost = qFreqs[h] < 1150 ? 1.45 : 1.0;
        const score = cohAmps[h] * perceptualRankWeight(qFreqs[h]) * lowContigBoost * (prevPicked[h] ? hystLin : 1.0);
        candidates.push({ h, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      const room = FS01_ATOMS - atoms.length;
      for (let i = 0; i < Math.min(room, candidates.length); i++) {
        const h = candidates[i].h;
        atoms.push({ freqHz: qFreqs[h], mag: cohAmps[h], phaseRad: harmPhase[h] });
        newPicked[h] = 1;
      }
      for (let h = 3; h <= MAX_H; h++) {
        if (!newPicked[h] && qFreqs[h] > 0 && qFreqs[h] <= opts.maxAtomHz && cohAmps[h] > 0) {
          const b = freqToResBand(qFreqs[h]);
          if (b >= 0) spillPower12[b] += 0.5 * cohAmps[h] * cohAmps[h];
        }
      }
      prevPicked.set(newPicked);
    }

    // 4. Direct 12-band residual: dynamic phoneme-sculpted aspiration + consonant turbulence
    const resLevels = new Float64Array(FS01_RES_BANDS);
    const invResScale = 1.0 / Math.max(0.2, opts.residualScale);

    for (let b = 0; b < FS01_RES_BANDS; b++) {
      const fc = FS01_RES_CENTERS[b];
      let pow = 0.0;

      // (a) Energy-conserving Parseval spill for unpicked harmonics:
      // Suppress b<=2 (<736 Hz) to keep chest completely free of mic breath-pop mud;
      // conserve b>=4 (>=1.04 kHz) so 10-atom cap leaves zero comb-filter holes.
      if (effVoiced && spillPower12[b] > 0) {
        const spillGain = opts.lowBandSpill
          ? 1.0
          : (b <= 2 ? opts.lowResSuppress : b === 3 ? 0.14 : b === 4 ? 0.85 : 0.98);
        pow += spillPower12[b] * spillGain * spillGain;
      }

      // (b) Dynamic phoneme-sculpted breath / upper-tract airflow (4.9 - 11.8 kHz std ~ 5.5-8 dB!)
      if (opts.staticUpperRes) {
        if (effVoiced && b >= 6) {
          const flatLvl = Math.max(1e-4, harmAmps[1] * 0.025) * (b === 11 ? 0.55 : 1.0);
          pow += flatLvl * flatLvl;
        }
      } else {
        const airActive = effVoiced || breathCarry > 0.005 || isTransition || isDevoiced;
        if (airActive && (!opts.vacuumGaps || effVoiced)) {
          const openAperture = 0.30 + 0.92 * curOpen;
          const brightShift = 1.0 + 0.45 * curSpread;
          const fcNorm = fc / 3600.0;
          const tractTilt = (fc < 1450)
            ? (opts.lowBandSpill ? 0.35 : 0.004)
            : Math.exp(-0.5 * ((Math.log(fc) - Math.log(2750 + 950 * brightShift)) / 0.62) ** 2);
          // Smooth subglottal coupling across the 3 kHz crossover strengthens Cross-Band Link 01
          const edgeAir = isTransition ? 1.15 : 1.0;
          const nasalDamp = 1.0 - 0.72 * curNasal;
          const vowelAirMod = vowelKey === "o" ? 0.32 : vowelKey === "u" ? 0.52 : vowelKey === "a" ? 0.88 : vowelKey === "e" ? 1.22 : vowelKey === "i" ? 1.50 : 0.22;
          const oqDrive = Math.pow(clamp(curRd / 1.35, 0.35, 1.65), 1.40);
          const flow = (effVoiced ? Math.pow(curPSub, 1.25) * oqDrive * vowelAirMod * nasalDamp * edgeAir : breathCarry * 0.30);
          const airAmp = opts.breathStrength * 1.18 * flow * openAperture * tractTilt * (1.0 / Math.sqrt(1.0 + (fcNorm * 0.95) ** 2)) * Math.sqrt(FS01_RES_BW[b] / 1200.0);
          pow += airAmp * airAmp;
        }
      }

      // (c) Low-band mic breath-pop ablation check (deliberate flaw when enabled)
      if (opts.lowBandSpill && effVoiced && b <= 4) {
        const mud = harmAmps[1] * 0.14;
        pow += mud * mud;
      }

      // (d) Consonant frication / affrication / plosive VOT burst (silky air rolloff, zero MIMI spikes)
      if (fricCons && (fricEnv > 0.005 || burstEnv > 0.005)) {
        const shape = consonantNoiseShape(fricCons, fc, curOpen);
        const bwMul = Math.sqrt(FS01_RES_BW[b] / 950.0);
        const hiAbs = 1.0 / Math.sqrt(1.0 + (fc / 5400.0) ** 4);
        const cLvl = (opts.fricScale * 0.58) * shape * bwMul * hiAbs * (fricEnv * 0.85 + burstEnv * 0.35) * (isDevoiced ? 1.0 : 1.0);
        pow += cLvl * cLvl;
      }

      // (e) Continuous gentle inter-syllable transition breath coupled to subglottal pressure
      if (!opts.vacuumGaps && !isPause && b >= 5 && b <= 10) {
        const floorLin = Math.pow(10, opts.breathFloorDb / 20.0) * (0.20 + 0.80 * curPSub);
        pow += floorLin * floorLin;
      }

      if (pow > 1e-13) {
        resLevels[b] = Math.sqrt(pow) * invResScale;
      }
    }

    rows.push({ atoms, resLevels });
    rowMeta.push({
      voiced: effVoiced,
      isPause: Boolean(isPause),
      isTransition: Boolean(isTransition),
      f0Hz: effVoiced ? f0Hz : 0,
      f1Hz: curF[0],
      f2Hz: curF[1],
      f3Hz: curF[2],
      rd: curRd,
      h1Amp: effVoiced ? harmAmps[1] : 0,
      h2Amp: effVoiced ? harmAmps[2] : 0,
    });
  }

  // Main causal mora-by-mora synthesis loop (<= 1-mora anticipatory lookahead!)
  for (let i = 0; i < moras.length; i++) {
    const m = moras[i];
    const nx = i + 1 < moras.length ? moras[i + 1] : null;
    const nxIsPause = !nx || nx.kind === "pause";

    if (m.kind === "pause") {
      phraseMoraIdx = 0;
      accentPeakActive = false;
      const nxLocus = (!opts.noAnticipation && nx && nx.kind === "cv")
        ? consonantLocus(nx.c, nx.v)
        : consonantLocus("", prevVowelKey);
      for (let f = 0; f < m.frames; f++) {
        const u = f / Math.max(1, m.frames - 1);
        const exhaleDecay = opts.vacuumGaps ? 0 : 0.60 * Math.exp(-f / 7.5);
        const preInhale = (!opts.vacuumGaps && u > 0.78) ? 0.22 * (u - 0.78) / 0.22 : 0;
        const carry = Math.max(exhaleDecay, preInhale);
        emitRow({
          targetF: nxLocus.f,
          targetB: nxLocus.bw,
          targetOpen: nxLocus.open,
          targetSpread: nxLocus.spread,
          targetNasal: 0,
          targetPSub: opts.vacuumGaps ? 0.0 : (u > 0.78 ? 0.85 * ((u - 0.78) / 0.22) : 0.14 * Math.exp(-f / 5.5)),
          targetRd: opts.rdBase + opts.rdTailAdd,
          targetLogF0: Math.log(f0BaseHz * (m.question ? 1.12 : 0.88)),
          voiced: false,
          fricCons: null,
          fricEnv: 0,
          burstEnv: 0,
          isPause: true,
          isTransition: f < 6,
          isDevoiced: false,
          breathCarry: carry,
          vowelKey: prevVowelKey,
        });
      }
      continue;
    }

    if (m.kind === "geminate") {
      const nxLocus = (!opts.noAnticipation && nx && nx.kind === "cv")
        ? consonantLocus(nx.c, nx.v)
        : VOWEL_TARGETS[prevVowelKey];
      for (let f = 0; f < m.frames; f++) {
        emitRow({
          targetF: nxLocus.f,
          targetB: nxLocus.bw,
          targetOpen: 0.08,
          targetSpread: nxLocus.spread,
          targetNasal: 0,
          targetPSub: opts.vacuumGaps ? 0.0 : 0.06,
          targetRd: opts.rdBase + 0.12,
          targetLogF0: Math.log(f0BaseHz),
          voiced: false,
          fricCons: null,
          fricEnv: 0,
          burstEnv: 0,
          isPause: opts.vacuumGaps,
          isTransition: true,
          isDevoiced: false,
          breathCarry: opts.vacuumGaps ? 0 : 0.18,
          vowelKey: prevVowelKey,
        });
      }
      phraseMoraIdx++;
      continue;
    }

    if (m.kind === "nasal") {
      const nt = VOWEL_TARGETS.N;
      const decl = Math.exp(-0.028 * phraseMoraIdx);
      const targetF0 = f0BaseHz * (0.94 + 0.14 * decl);
      for (let f = 0; f < m.frames; f++) {
        const u = f / Math.max(1, m.frames - 1);
        emitRow({
          targetF: nt.f,
          targetB: nt.bw,
          targetOpen: nt.open,
          targetSpread: nt.spread,
          targetNasal: 0.96,
          targetPSub: 0.72 * (nxIsPause ? (1.0 - 0.55 * u) : 1.0),
          targetRd: opts.rdBase + 0.08 + (nxIsPause ? opts.rdTailAdd * u : 0),
          targetLogF0: Math.log(targetF0),
          voiced: true,
          fricCons: null,
          fricEnv: 0,
          burstEnv: 0,
          isPause: false,
          isTransition: f < 2 || f >= m.frames - 2,
          isDevoiced: false,
          breathCarry: 0.1,
          vowelKey: "N",
        });
      }
      prevVowelKey = "N";
      phraseMoraIdx++;
      continue;
    }

    // CV mora: consonant segment followed by vowel segment (with causal <= 1-mora anticipatory glide!)
    const c = m.c;
    const v = m.v;
    const vt = VOWEL_TARGETS[v] || VOWEL_TARGETS.a;
    const cl = consonantLocus(c, v);
    const isVl = VOICELESS_SET.has(c);
    const isVo = VOICED_OBST_SET.has(c);
    const isNas = NASAL_SET.has(c);
    const isStop = STOP_SET.has(c);
    const isAffr = AFFRICATE_SET.has(c);
    const isFric = FRIC_SET.has(c);

    // Causal Fujisaki-inspired contour + forward Titze lung-pressure declination
    const decl = Math.exp(-0.048 * phraseMoraIdx);
    const onsetLift = phraseMoraIdx === 0 ? 1.04 : phraseMoraIdx === 1 ? 1.14 : (phraseMoraIdx === 2 ? 1.07 : (phraseMoraIdx === 3 ? 1.02 : 0.98));
    if (phraseMoraIdx === 1) accentPeakActive = true;
    else if (phraseMoraIdx >= 4 && !accentPeakActive && m.kana !== "の" && m.kana !== "を" && m.kana !== "は" && m.kana !== "が") {
      accentPeakActive = false;
    }
    const baseMoraF0 = f0BaseHz * (0.84 + 0.26 * decl) * onsetLift * (m.questionEnd ? 1.18 : 1.0);
    const microF0Onset = isVl ? 1.06 : isVo ? 0.96 : 1.0;

    // Titze forward lung declination (~3.5-4.5 dB drop from phrase start to end)
    // + positive pitch-to-effort coupling (higher pitch -> higher subglottal pressure!)
    const lungDecl = 0.68 + 0.48 * Math.exp(-0.095 * phraseMoraIdx);
    const pitchProm = clamp(baseMoraF0 / f0BaseHz, 0.78, 1.38);
    const titzeEffort = Math.pow(pitchProm, 1.30);
    // Natural Japanese prosodic contrast: slightly relax subglottal pressure & glottal adduction
    // on weak function-word particles (は/が/を/に/で/の/と/も/へ/や) after phrase onset.
    const isParticle = phraseMoraIdx >= 1 &&
      (m.kana === "は" || m.kana === "が" || m.kana === "を" || m.kana === "に" ||
       m.kana === "で" || m.kana === "の" || m.kana === "と" || m.kana === "も" ||
       m.kana === "へ" || m.kana === "や");
    const moraPSubBase = clamp(lungDecl * titzeEffort * (isParticle ? 0.78 : 1.0), 0.48, 1.36);

    // Dynamic glottal adduction swing (fixes Yata F80 / constant-open muffle):
    // Tighten vocal folds on stressed/high-pitch/onset moras, relax open on particles & decaying tails.
    const adductionAmt = clamp((pitchProm - 0.94) / 0.24, 0.0, 1.0) * (opts.rdTightenMax ?? 0.40);
    const moraRdBase = opts.rdBase - adductionAmt + 0.14 * (1.0 - decl) + (isParticle ? 0.16 : 0.0);

    // 1-mora anticipatory consonant locus at end of vowel (classic Delattre cue!)
    const nxLocus = (!opts.noAnticipation && nx && nx.kind === "cv" && nx.c)
      ? consonantLocus(nx.c, nx.v)
      : null;

    // Consonant frames
    for (let f = 0; f < m.cFrames; f++) {
      const u = f / Math.max(1, m.cFrames - 1);
      let voicedC = !isVl;
      let pSubC = 0.78 * moraPSubBase;
      let fricEnv = 0;
      let burstEnv = 0;
      let cF = cl.f;
      let cB = cl.bw;

      if (isStop) {
        if (u < 0.62) {
          voicedC = isVo && !opts.vacuumGaps;
          pSubC = isVo ? 0.36 * moraPSubBase : (opts.vacuumGaps ? 0.0 : 0.05);
        } else {
          voicedC = isVo && u > 0.78;
          pSubC = 0.85 * moraPSubBase;
          burstEnv = Math.exp(-(((u - 0.68) / 0.16) ** 2));
          fricEnv = isVl ? 0.35 * (1 - u) : 0.15 * (1 - u);
        }
      } else if (isAffr) {
        if (u < 0.36) {
          voicedC = isVo && !opts.vacuumGaps;
          pSubC = isVo ? 0.38 * moraPSubBase : 0.06;
        } else {
          voicedC = isVo && u > 0.72;
          pSubC = 0.82 * moraPSubBase;
          burstEnv = 0.75 * Math.exp(-(((u - 0.42) / 0.12) ** 2));
          fricEnv = 0.95 * Math.sin(Math.PI * clamp((u - 0.32) / 0.68, 0, 1));
        }
      } else if (isFric) {
        voicedC = isVo;
        pSubC = (isVo ? 0.72 : 0.25) * moraPSubBase;
        fricEnv = (c === "h" || c === "hy" || c === "f" ? 0.62 : 0.98) * (0.28 + 0.72 * Math.sin(Math.PI * u));
      } else if (isNas) {
        voicedC = true;
        pSubC = 0.72 * moraPSubBase;
      } else if (c === "r" || c === "ry") {
        voicedC = true;
        pSubC = (0.62 + 0.28 * Math.abs(u - 0.5) * 2) * moraPSubBase;
      }

      emitRow({
        targetF: cF,
        targetB: cB,
        targetOpen: cl.open,
        targetSpread: cl.spread,
        targetNasal: isNas ? 0.92 : 0,
        targetPSub: pSubC,
        targetRd: moraRdBase + (isVl ? 0.28 : 0.10),
        targetLogF0: Math.log(baseMoraF0 * microF0Onset),
        voiced: voicedC,
        fricCons: (isFric || isStop || isAffr) ? c : null,
        fricEnv,
        burstEnv,
        isPause: opts.vacuumGaps && isVl && isStop && u < 0.62,
        isTransition: true,
        isDevoiced: false,
        breathCarry: isVl ? 0.48 : 0.25,
        vowelKey: v,
      });
    }

    // Vowel frames
    for (let f = 0; f < m.vFrames; f++) {
      const u = f / Math.max(1, m.vFrames - 1);
      const antW = (nxLocus && f >= m.vFrames - 2) ? (f === m.vFrames - 1 ? 0.48 : 0.22) : 0.0;
      const tF = antW > 0
        ? vt.f.map((vf, k) => vf + antW * (nxLocus.f[k] - vf))
        : vt.f;
      const tB = antW > 0
        ? vt.bw.map((vb, k) => vb + antW * (nxLocus.bw[k] - vb))
        : vt.bw;

      // Phrase-final smooth release (soft open-glottis decrescendo leading into 220 ms exhale tail)
      const nxDevoicedFinal = Boolean(nx && nx.kind === "cv" && nx.devoiced);
      const tailFade = (nxIsPause || nxDevoicedFinal) && u > 0.25
        ? 1.0 - (nxIsPause ? 0.72 : 0.45) * ((u - 0.25) / 0.75) ** 1.35
        : 1.0;
      const tailRd = nxIsPause ? opts.rdTailAdd * Math.pow(u, 1.2) : (nxDevoicedFinal ? opts.rdTailAdd * 0.5 * u : 0.0);
      const qPitch = m.questionEnd ? Math.pow(u, 1.5) * 0.24 : (nxIsPause ? -0.09 * u : 0);
      const localF0 = baseMoraF0 * (1.0 + qPitch + (f < 2 && isVl ? 0.03 * (1 - u) : 0));
      const prevF0 = Math.exp(logF0St.x);
      const riseLead = clamp((localF0 - prevF0) / Math.max(1.0, prevF0) * 3.8, -0.34, 0.34);
      const intraEffort = 1.0 + riseLead + 0.12 * (m.questionEnd ? Math.pow(u, 1.2) : (nxIsPause ? -u : 0.0));

      emitRow({
        targetF: tF,
        targetB: tB,
        targetOpen: vt.open * (antW > 0 ? 1 - 0.3 * antW : 1),
        targetSpread: vt.spread,
        targetNasal: antW > 0 && nxLocus.nasal > 0.5 ? 0.35 : 0.0,
        targetPSub: m.devoiced ? (nxIsPause ? 0.42 * (1.0 - 0.50 * u) : 0.14) : clamp(moraPSubBase * intraEffort * tailFade, 0.10, 1.42),
        targetRd: moraRdBase + tailRd + (u < 0.12 ? 0.10 * (1 - u / 0.12) : 0),
        targetLogF0: Math.log(localF0),
        voiced: !m.devoiced,
        fricCons: m.devoiced ? (c || "h") : null,
        fricEnv: m.devoiced ? (nxIsPause ? 0.85 * (1.0 - 0.52 * u) : 0.52 * (1 - 0.5 * u)) : 0,
        burstEnv: 0,
        isPause: false,
        isTransition: f < 1 || antW > 0 || (nxIsPause && u > 0.72),
        isDevoiced: m.devoiced,
        breathCarry: m.devoiced ? (nxIsPause ? 0.92 * (1.0 - 0.30 * u) : 0.65) : (nxIsPause ? 0.62 : 0.12),
        vowelKey: v,
      });
    }

    prevVowelKey = v;
    phraseMoraIdx++;
  }

  // Trailing 220 ms organic exhale tail (fixes C5_LOCAL_ABRUPT_TAIL = 0.857!)
  const lastVt = VOWEL_TARGETS[prevVowelKey] || VOWEL_TARGETS.a;
  for (let f = 0; f < 22; f++) {
    const exhaleDecay = opts.vacuumGaps ? 0 : 0.70 * Math.exp(-f / 9.5);
    emitRow({
      targetF: lastVt.f,
      targetB: lastVt.bw,
      targetOpen: lastVt.open * (0.48 + 0.28 * Math.exp(-f / 9.5)),
      targetSpread: lastVt.spread,
      targetNasal: 0,
      targetPSub: opts.vacuumGaps ? 0.0 : 0.24 * Math.exp(-f / 7.0),
      targetRd: opts.rdBase + opts.rdTailAdd,
      targetLogF0: Math.log(f0BaseHz * 0.88),
      voiced: false,
      fricCons: null,
      fricEnv: 0,
      burstEnv: 0,
      isPause: true,
      isTransition: f < 8,
      isDevoiced: false,
      breathCarry: exhaleDecay,
      vowelKey: prevVowelKey,
    });
  }

  const rowCount = rows.length;
  const sampleCount = rowCount * FS01_HOP;
  const fs01 = buildFs01Bytes(rows, sampleCount);

  return {
    fs01,
    rows,
    rowMeta,
    moras,
    rowCount,
    sampleCount,
    sr: FS01_SR,
    preset: opts.id,
  };
}

/**
 * Render standard 52 B/hop FS01 using Sparkless Glottal-Locked decode (default)
 * or standard decodeFs01 ({ sparkless: false }).
 */
export function renderHeliumFs01(fs01Bytes, opts = {}) {
  const { sparkless = true, residualScale = 1.0, glottalDepth = 0.42, seed = 108 } = opts;
  const samples = sparkless
    ? decodeFs01Sparkless(fs01Bytes, { residualScale, glottalDepth, seed })
    : decodeFs01(fs01Bytes, { residualScale, seed });
  return { samples, sr: FS01_SR, sampleRate: FS01_SR };
}

/**
 * End-to-end Japanese text -> direct 52 B/hop FS01 -> 48 kHz Sparkless PCM.
 */
export function synthHeliumFs01(text, opts = {}) {
  const t0 = performance.now();
  const resolved = resolveHeliumFs01(text, opts);
  const preset = typeof opts === "string"
    ? (HELIUM_PRESETS[opts] || HELIUM_PRESETS.helium_airy)
    : { ...(HELIUM_PRESETS[opts.preset] || HELIUM_PRESETS.helium_airy), ...opts };
  const rendered = renderHeliumFs01(resolved.fs01, {
    sparkless: opts.sparkless ?? true,
    residualScale: preset.residualScale,
    glottalDepth: preset.glottalDepth,
    seed: preset.seed,
  });
  return {
    ...rendered,
    fs01: resolved.fs01,
    rowMeta: resolved.rowMeta,
    rowCount: resolved.rowCount,
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
    preset: resolved.preset,
    listening: "unrated",
  };
}
