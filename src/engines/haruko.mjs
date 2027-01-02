/**
 * src/engines/haruko.mjs — 「春子 / 小春」 (Haruko & Koharu v1.3.1-carbon "Sober Consonant-Assist Edition")
 *
 * Clean-Room Zero-Base 48 kHz Clear Hybrid Voice Engine (100% Pure JS, 0 Dependencies, 0 KB Audio/Weights).
 *
 * Acoustic First-Principles & Anti-Goodhart Lesson ("No Drunk Shin-chan" Sobriety Law):
 *   - Chasing 28-band SVD rank via +/-13 dB mid-band (400-2500 Hz) dipoles or intra-mora LFO/foot oscillation
 *     destroys Japanese monophthong F1/F2 stability (causing pharyngeal honk & slurred articulation).
 *   - v1.3.1 keeps the F1/F2 vowel nucleus 100% sober, rock-steady, and crystal-clear (< 1.2 dB mid-band drift),
 *     assisting consonants (`Talk MC`) solely through authentic, articulate speech physiology (`consonantAssist` / `vowelRichness`):
 *       1. Anticipatory V-to-C Closing Locus (22 ms pre-closure F1/F2/F3 pull into upcoming consonant place, Delattre 1955).
 *       2. Consonant-Voicing Intrinsic Micro-F0 (+/-0.32 st, 24 ms onset cue separating清音 /p,t,k,s/ vs 濁音 /b,d,g,z/, Hombert et al. 1979).
 *       3. Subtle Nasal-Only Velopharyngeal Coarticulation (<= 2.2 dB strictly within 45 ms of actual ん/ま行/な行; 0 dB elsewhere)
 *          + Accented Vowel Nucleus Q-Focus (-16% narrower B1/B2 on pitch-accent peaks for crisp diction).
 *       4. Gentle Upper-Timbre (> 3.0 kHz ONLY, <= 3.2 dB) 3D Mouth Space: Dang & Honda (1997) piriform fossa notch
 *          (4.35 kHz on /i,e/ vs 5.15 kHz on /a,o/), pitch-coupled 3.35 kHz speaker's ring, and 6.5 kHz front/smile lip air.
 */

import { encodeWav } from "../wav.mjs";

export const HARUKO_SR = 48000;

export const HARUKO_PRESETS = Object.freeze({
  haruko: {
    id: "haruko",
    label: "春子 (Haruko — 澄みシルク・シラフ子音アシスト標準)",
    baseF0: 300.0,
    pitchSpanSt: 6.0,
    tractScale: 1.00,
    rdCore: 0.85,
    silkFreq: 2260.0,
    tiltDbPerOct: -6.0,
    softAttackMs: 13.8,
    silkAirDb: -9.1,
    tempoRate: 1.00,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.00,
    openABloom: 0.65,
    consonantClarity: 1.00,
    vowelRichness: 1.00,
  },
  koharu: {
    id: "koharu",
    label: "小春 (Koharu — 癒やし・シラフ柔らかレガート)",
    baseF0: 286.7,
    pitchSpanSt: 5.2,
    tractScale: 0.99,
    rdCore: 0.85,
    silkFreq: 1820.0,
    tiltDbPerOct: -10.0,
    softAttackMs: 16.5,
    silkAirDb: -10.0,
    tempoRate: 0.82,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.05,
    openABloom: 0.50,
    consonantClarity: 0.95,
    vowelRichness: 1.00,
  },
  sayo: {
    id: "sayo",
    label: "紗夜 (Sayo — Neon ダウナー系お姉さん・軟発声LF)",
    baseF0: 238.0,
    pitchSpanSt: 4.5,
    tractScale: 0.965,
    rdCore: 1.12,
    edgeRdBoost: 0.50,
    silkFreq: 1920.0,
    tiltDbPerOct: -8.2,
    softAttackMs: 19.5,
    silkAirDb: -8.8,
    tempoRate: 0.80,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.15,
    openABloom: 0.78,
    consonantClarity: 0.92,
    vowelRichness: 1.05,
  },
  tsuya_neon: {
    id: "tsuya_neon",
    label: "艶ネオン (Tsuya-Neon — 動的Rd張り⇔吐息×潤い艶ハイライト)",
    baseF0: 244.0,
    pitchSpanSt: 5.0,
    tractScale: 0.96,
    rdCore: 1.04,
    edgeRdBoost: 0.68,
    tsuyaGloss: 1.0,
    silkFreq: 1960.0,
    tiltDbPerOct: -7.4,
    softAttackMs: 18.0,
    silkAirDb: -7.8,
    tempoRate: 0.84,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.16,
    openABloom: 0.88,
    consonantClarity: 0.94,
    vowelRichness: 1.12,
  },
  tsuya_deep: {
    id: "tsuya_deep",
    label: "艶・極 (Tsuya-Deep — 句頭すくい上げ×溜めルバート×胸響き×語尾粘り)",
    baseF0: 238.0,
    pitchSpanSt: 5.2,
    tractScale: 0.96,
    rdCore: 1.00,
    edgeRdBoost: 0.82,
    tsuyaGloss: 1.15,
    deepProsody: 1.0,
    chestBloom: 1.0,
    creakyEdge: 1.0,
    silkFreq: 1920.0,
    tiltDbPerOct: -7.6,
    softAttackMs: 20.5,
    silkAirDb: -7.4,
    tempoRate: 0.80,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.22,
    openABloom: 0.95,
    consonantClarity: 0.92,
    vowelRichness: 1.18,
  },
  tsuya_fresh: {
    id: "tsuya_fresh",
    label: "瑞艶 (Tsuya-Fresh — 若く瑞々しい艶・張り⇔吐息×潤いシルク)",
    baseF0: 278.0,
    pitchSpanSt: 5.4,
    tractScale: 1.01,
    rdCore: 0.96,
    edgeRdBoost: 0.56,
    tsuyaGloss: 1.05,
    deepProsody: 0.45,
    chestBloom: 0.0,
    creakyEdge: 0.0,
    silkFreq: 2060.0,
    tiltDbPerOct: -6.8,
    softAttackMs: 15.8,
    silkAirDb: -7.8,
    tempoRate: 0.90,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.10,
    openABloom: 0.82,
    consonantClarity: 0.98,
    vowelRichness: 1.12,
  },
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function gaussBell(x, center, width) {
  const u = (x - center) / Math.max(1e-6, width);
  return Math.exp(-0.5 * u * u);
}

export function makeHarukoRng(seed = 2026) {
  let a = ((seed | 0) ^ 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) / 4294967296.0);
  };
}

// ============================================================================
// 1. Pre-Solved Exact Area-Balanced Fant (1985) LF Glottal Source Table
// ============================================================================
const LF_TABLE_N = 48;
const LF_PTS = 512;
const LF_RD_MIN = 0.55;
const LF_RD_MAX = 2.15;
let _lfTable = null;

function solveLfWaveform(Rd) {
  const Ra = clamp((-1.0 + 4.8 * Rd) / 100.0, 0.008, 0.14);
  const Rk = clamp((22.4 + 11.8 * Rd) / 100.0, 0.24, 0.58);
  const denomRg = 4.0 * ((0.11 * Rd) / (0.5 + 1.2 * Rk) - Ra);
  const Rg = clamp(Rk / Math.max(0.08, denomRg), 0.70, 1.65);
  const Tp = 1.0 / (2.0 * Rg);
  const Te = clamp(Tp * (1.0 + Rk), 0.38, 0.86);
  const Ta = clamp(Ra, 0.008, 0.92 * (1.0 - Te));
  const D = 1.0 - Te;
  const wg = Math.PI / Tp;

  let eps = 1.0 / Ta;
  if (Ta < D * 0.98) {
    let lo = 0.2 / Ta, hi = 500.0 / Ta;
    for (let it = 0; it < 48; it++) {
      const mid = 0.5 * (lo + hi);
      const f = mid * Ta - 1.0 + Math.exp(-mid * D);
      if (f > 0) hi = mid; else lo = mid;
    }
    eps = 0.5 * (lo + hi);
  }
  const retArea = -(1.0 / (eps * Ta)) * ((1.0 - Math.exp(-eps * D)) / eps - D * Math.exp(-eps * D));

  const evalNetArea = (a) => {
    const E0 = -1.0 / (Math.exp(a * Te) * Math.sin(wg * Te));
    const openArea =
      (E0 * (Math.exp(a * Te) * (a * Math.sin(wg * Te) - wg * Math.cos(wg * Te)) + wg)) /
      (a * a + wg * wg);
    return openArea + retArea;
  };
  let aLo = -18.0, aHi = 180.0;
  let fLo = evalNetArea(aLo);
  for (let scan = -16.0; scan <= 180.0; scan += 4.0) {
    const fS = evalNetArea(scan);
    if (Math.sign(fS) !== Math.sign(fLo)) {
      aHi = scan;
      break;
    }
    aLo = scan;
    fLo = fS;
  }
  for (let it = 0; it < 52; it++) {
    const mid = 0.5 * (aLo + aHi);
    const fm = evalNetArea(mid);
    if (Math.sign(fm) === Math.sign(fLo)) {
      aLo = mid;
      fLo = fm;
    } else {
      aHi = mid;
    }
  }
  const alpha = 0.5 * (aLo + aHi);
  const E0 = -1.0 / (Math.exp(alpha * Te) * Math.sin(wg * Te));

  const wave = new Float32Array(LF_PTS);
  let mean = 0.0;
  for (let i = 0; i < LF_PTS; i++) {
    const t = i / LF_PTS;
    const v =
      t <= Te
        ? E0 * Math.exp(alpha * t) * Math.sin(wg * t)
        : -(1.0 / (eps * Ta)) * (Math.exp(-eps * (t - Te)) - Math.exp(-eps * D));
    wave[i] = v;
    mean += v;
  }
  mean /= LF_PTS;
  let rmsSq = 0.0;
  for (let i = 0; i < LF_PTS; i++) {
    wave[i] -= mean;
    rmsSq += wave[i] * wave[i];
  }
  const invRms = 1.0 / Math.max(1e-6, Math.sqrt(rmsSq / LF_PTS));
  for (let i = 0; i < LF_PTS; i++) wave[i] *= invRms;
  return wave;
}

function getLfTable() {
  if (!_lfTable) {
    _lfTable = new Array(LF_TABLE_N);
    for (let k = 0; k < LF_TABLE_N; k++) {
      const rd = LF_RD_MIN + (LF_RD_MAX - LF_RD_MIN) * (k / (LF_TABLE_N - 1));
      _lfTable[k] = solveLfWaveform(rd);
    }
  }
  return _lfTable;
}

function sampleLfTable(tab, rd, phase01) {
  const rPos = clamp((rd - LF_RD_MIN) / (LF_RD_MAX - LF_RD_MIN), 0.0, 1.0) * (LF_TABLE_N - 1);
  const r0 = rPos | 0;
  const r1 = Math.min(LF_TABLE_N - 1, r0 + 1);
  const rf = rPos - r0;

  const p = phase01 * LF_PTS;
  const i0 = p | 0;
  const pf = p - i0;
  const idx0 = i0 & (LF_PTS - 1);
  const idx1 = (i0 + 1) & (LF_PTS - 1);

  const w0 = tab[r0][idx0] * (1.0 - pf) + tab[r0][idx1] * pf;
  const w1 = tab[r1][idx0] * (1.0 - pf) + tab[r1][idx1] * pf;
  return w0 * (1.0 - rf) + w1 * rf;
}

// ============================================================================
// 2. Clean-Room Japanese Kanji/Kana G2P + High-Vowel Devoicing + Clock-01 Timing
// ============================================================================
const KANJI_LEXICON = [
  ["こんにちは", "こんにちわ"], ["こんばんは", "こんばんわ"], ["ありがとう", "ありがとお"],
  ["おはよう", "おはよお"], ["おやすみ", "おやすみ"], ["よろしく", "よろしく"],
  ["いつまでも", "いつまでも"], ["聞いていたい", "きいていたい"], ["聴いていたい", "きいていたい"],
  ["空気を撫でる", "くうきをなでる"], ["空気", "くうき"], ["撫でる", "なでる"],
  ["新入り", "しんいり"], ["研究員", "けんきゅういん"], ["研究所", "けんきゅうじょ"],
  ["同僚", "どおりょお"], ["のぞき見", "のぞきみ"], ["いいアイデア", "いいあいであ"],
  ["物差し", "ものさし"], ["音声合成", "おんせいごうせい"], ["春子", "はるこ"],
  ["小春", "こはる"], ["丸子", "まるこ"], ["文心局", "ぶんしんきょく"],
  ["今日", "きょお"], ["明日", "あした"], ["昨日", "きのお"], ["天気", "てんき"],
  ["元気", "げんき"], ["可愛い", "かわいい"], ["声", "こえ"], ["音", "おと"],
  ["耳", "みみ"], ["言葉", "ことば"], ["話", "はなし"], ["喋る", "しゃべる"],
  ["時間", "じかん"], ["自然", "しぜん"], ["人間", "にんげん"], ["気持ち", "きもち"],
  ["優しい", "やさしい"], ["静か", "しずか"], ["明るい", "あかるい"], ["澄んだ", "すんだ"],
  ["配信", "はいしん"], ["実験", "じっけん"], ["成功", "せいこお"], ["最高", "さいこお"],
  ["私", "わたし"], ["僕", "ぼく"], ["君", "きみ"], ["皆", "みんな"],
  ["一緒", "いっしょ"], ["本当", "ほんとお"], ["大丈夫", "だいじょおぶ"],
  ["少し", "すこし"], ["沢山", "たくさん"], ["ゆっくり", "ゆっくり"],
  ["子音", "しいん"], ["母音", "ぼいん"], ["多軸", "たじく"], ["発音", "はつおん"],
  ["破裂音", "はれつおん"], ["摩擦音", "まさつおん"], ["絶望的", "ぜつぼおてき"],
  ["絶望", "ぜつぼお"], ["完璧", "かんぺき"], ["青い", "あおい"], ["海", "うみ"],
  ["行こう", "いこお"], ["悪くない", "わるくない"], ["夜空", "よぞら"], ["小さな", "ちいさな"],
  ["星", "ほし"], ["光った", "ひかった"], ["湖", "みずうみ"], ["雨", "あめ"],
  ["降って", "ふって"], ["暖かい", "あたたかい"], ["お茶", "おちゃ"], ["飲み", "のみ"],
  ["風", "かぜ"], ["吹いて", "ふいて"], ["木の葉", "きのは"], ["揺れて", "ゆれて"],
  ["夕方", "ゆうがた"], ["空", "そら"], ["綺麗", "きれい"],
];

export function normalizeJapaneseToHiragana(rawText) {
  let s = String(rawText || "こんにちは").trim();
  for (const [k, v] of KANJI_LEXICON) {
    if (s.includes(k)) s = s.split(k).join(v);
  }
  let hira = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x30a1 && c <= 0x30f6) hira += String.fromCharCode(c - 0x60);
    else hira += s[i];
  }
  hira = hira
    .replace(/(わたし|ぼく|きみ|これ|それ|あれ|ここ|そこ|あそこ|きょう|きょお|あした|きのう|きのお|こえ|おと|そら|あめ|かぜ)は/g, "$1わ")
    .replace(/は([、。，．,.!！?？\s]|$)/g, "わ$1")
    .replace(/へ([、。，．,.!！?？\s]|$)/g, "え$1");
  return hira;
}

const DIGRAPHS = {
  "きゃ": ["ky", "a"], "きゅ": ["ky", "u"], "きょ": ["ky", "o"],
  "ぎゃ": ["gy", "a"], "ぎゅ": ["gy", "u"], "ぎょ": ["gy", "o"],
  "しゃ": ["sh", "a"], "しゅ": ["sh", "u"], "しょ": ["sh", "o"],
  "じゃ": ["j", "a"],  "じゅ": ["j", "u"],  "じょ": ["j", "o"],
  "ちゃ": ["ch", "a"], "ちゅ": ["ch", "u"], "ちょ": ["ch", "o"],
  "にゃ": ["ny", "a"], "にゅ": ["ny", "u"], "にょ": ["ny", "o"],
  "ひゃ": ["hy", "a"], "ひゅ": ["hy", "u"], "ひょ": ["hy", "o"],
  "びゃ": ["by", "a"], "びゅ": ["by", "u"], "びょ": ["by", "o"],
  "ぴゃ": ["py", "a"], "ぴゅ": ["py", "u"], "ぴょ": ["py", "o"],
  "みゃ": ["my", "a"], "みゅ": ["my", "u"], "みょ": ["my", "o"],
  "りゃ": ["ry", "a"], "りゅ": ["ry", "u"], "りょ": ["ry", "o"],
  "ふぁ": ["f", "a"],  "ふぃ": ["f", "i"],  "ふぇ": ["f", "e"], "ふぉ": ["f", "o"],
  "てぃ": ["t", "i"],  "でぃ": ["d", "i"],  "つぁ": ["ts", "a"],
};

const MONOGRAPHS = {
  "あ": ["", "a"], "い": ["", "i"], "う": ["", "u"], "え": ["", "e"], "お": ["", "o"],
  "か": ["k", "a"], "き": ["ky", "i"], "く": ["k", "u"], "け": ["k", "e"], "こ": ["k", "o"],
  "が": ["g", "a"], "ぎ": ["gy", "i"], "ぐ": ["g", "u"], "げ": ["g", "e"], "ご": ["g", "o"],
  "さ": ["s", "a"], "し": ["sh", "i"], "す": ["s", "u"], "せ": ["s", "e"], "そ": ["s", "o"],
  "ざ": ["z", "a"], "じ": ["j", "i"],  "ず": ["z", "u"], "ぜ": ["z", "e"], "ぞ": ["z", "o"],
  "た": ["t", "a"], "ち": ["ch", "i"], "つ": ["ts", "u"], "て": ["t", "e"], "と": ["t", "o"],
  "だ": ["d", "a"], "ぢ": ["j", "i"],  "づ": ["z", "u"], "で": ["d", "e"], "ど": ["d", "o"],
  "な": ["n", "a"], "に": ["ny", "i"], "ぬ": ["n", "u"], "ね": ["n", "e"], "の": ["n", "o"],
  "は": ["h", "a"], "ひ": ["hy", "i"], "ふ": ["f", "u"], "へ": ["h", "e"], "ほ": ["h", "o"],
  "ば": ["b", "a"], "び": ["by", "i"], "ぶ": ["b", "u"], "べ": ["b", "e"], "ぼ": ["b", "o"],
  "ぱ": ["p", "a"], "ぴ": ["py", "i"], "ぷ": ["p", "u"], "ぺ": ["p", "e"], "ぽ": ["p", "o"],
  "ま": ["m", "a"], "み": ["my", "i"], "む": ["m", "u"], "め": ["m", "e"], "も": ["m", "o"],
  "や": ["y", "a"], "ゆ": ["y", "u"], "よ": ["y", "o"],
  "ら": ["r", "a"], "り": ["ry", "i"], "る": ["r", "u"], "れ": ["r", "e"], "ろ": ["r", "o"],
  "わ": ["w", "a"], "を": ["", "o"],
};

const VOICELESS_SET = new Set(["k", "ky", "s", "sh", "t", "ch", "ts", "h", "hy", "f", "p", "py"]);
const VOICED_OBST_SET = new Set(["b", "by", "d", "g", "gy", "z", "j"]);

const VOWEL_POS_2D = {
  a: [1.0, 0.35], i: [0.0, 1.0], u: [0.1, 0.35], e: [0.45, 0.80], o: [0.40, 0.0], N: [0.05, 0.25],
};

function parseJapaneseTokens(text, tempoRate = 1.0) {
  const hira = normalizeJapaneseToHiragana(text);
  const invRate = 1.0 / clamp(tempoRate, 0.55, 1.65);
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
      raw.push({ kind: "pause", dur: 0.21 * invRate, question: false });
      continue;
    }
    if ("?？".includes(ch)) {
      if (raw.length) raw[raw.length - 1].questionEnd = true;
      raw.push({ kind: "pause", dur: 0.23 * invRate, question: true });
      continue;
    }
    if ("。．.!！…".includes(ch)) {
      raw.push({ kind: "pause", dur: 0.24 * invRate, question: false });
      continue;
    }
    if (ch === " " || ch === "　") {
      raw.push({ kind: "pause", dur: 0.12 * invRate, question: false });
      continue;
    }
    if (ch === "っ") {
      raw.push({ kind: "geminate", dur: 0.076 * invRate });
      continue;
    }
    if (ch === "ん") {
      raw.push({ kind: "nasal", c: "N", v: "N", dur: 0.106 * invRate });
      continue;
    }
    if (ch === "ー") {
      for (let j = raw.length - 1; j >= 0; j--) {
        if (raw[j].kind === "cv") {
          raw[j].longMul = (raw[j].longMul || 1.0) + 0.72;
          break;
        }
      }
      continue;
    }
    if (MONOGRAPHS[ch]) {
      raw.push({ kind: "cv", c: MONOGRAPHS[ch][0], v: MONOGRAPHS[ch][1], kana: ch });
    }
  }

  while (raw.length && raw[raw.length - 1].kind === "pause") raw.pop();
  if (!raw.some((t) => t.kind === "cv" || t.kind === "nasal")) {
    raw.push(
      { kind: "cv", c: "k", v: "o", kana: "こ" },
      { kind: "nasal", c: "N", v: "N", dur: 0.106 },
      { kind: "cv", c: "ny", v: "i", kana: "に" },
      { kind: "cv", c: "ch", v: "i", kana: "ち" },
      { kind: "cv", c: "w", v: "a", kana: "わ" }
    );
  }

  let prevDevoiced = false;
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    if (cur.kind !== "cv" || (cur.longMul && cur.longMul > 1.1)) {
      prevDevoiced = false;
      continue;
    }
    const isHigh = cur.v === "i" || cur.v === "u";
    const vlCur = VOICELESS_SET.has(cur.c);
    const nx = raw[i + 1];
    const nxPauseOrEnd = !nx || nx.kind === "pause";
    const nxVl = nx && nx.kind === "cv" && VOICELESS_SET.has(nx.c);
    if (!prevDevoiced && isHigh && vlCur && (nxVl || (nxPauseOrEnd && (cur.kana === "す" || cur.kana === "し")))) {
      cur.devoiced = true;
      prevDevoiced = true;
    } else {
      prevDevoiced = false;
    }
  }

  const CONS_DUR = {
    "": 0.000,
    w: 0.030, y: 0.032,
    r: 0.024, ry: 0.028,
    m: 0.042, my: 0.046, n: 0.040, ny: 0.046,
    b: 0.038, by: 0.042, d: 0.036, g: 0.040, gy: 0.044,
    z: 0.054, j: 0.058,
    h: 0.046, hy: 0.056, f: 0.052,
    p: 0.048, py: 0.052, t: 0.050, k: 0.054, ky: 0.058,
    ts: 0.066, ch: 0.068,
    s: 0.072, sh: 0.072,
  };

  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    if (cur.kind === "cv") {
      const pPrev = VOWEL_POS_2D[raw[i - 1]?.v] || VOWEL_POS_2D[cur.v] || VOWEL_POS_2D.a;
      const pCur = VOWEL_POS_2D[cur.v] || VOWEL_POS_2D.a;
      const pNext = VOWEL_POS_2D[raw[i + 1]?.v] || pCur;
      const dx1 = pCur[0] - pPrev[0], dy1 = pCur[1] - pPrev[1];
      const dx2 = pNext[0] - pCur[0], dy2 = pNext[1] - pCur[1];
      const n1 = Math.hypot(dx1, dy1), n2 = Math.hypot(dx2, dy2);
      const turn = n1 > 0.05 && n2 > 0.05 ? 0.5 * (1.0 - (dx1 * dx2 + dy1 * dy2) / (n1 * n2)) : 0.0;
      const glideBonus = cur.c.endsWith("y") || cur.c === "w" ? 0.06 : 0.0;
      const clockWarp = clamp(0.95 + 0.12 * turn + glideBonus, 0.93, 1.12);

      const cDur = (CONS_DUR[cur.c] ?? 0.040) * invRate;
      const baseMora = 0.122 * invRate * clockWarp * (cur.longMul || 1.0);
      const nx = raw[i + 1];
      const clauseFinal = !nx || nx.kind === "pause";
      const vDur = Math.max(0.052 * invRate, baseMora - cDur * 0.52) * (clauseFinal ? 1.22 : 1.0);
      cur.cDur = cDur;
      cur.vDur = cur.devoiced ? vDur * 0.62 : vDur;
      cur.dur = cur.cDur + cur.vDur;
    }
  }
  return raw;
}

// ============================================================================
// 3. Pure Japanese Monophthong Vowel Targets & Delattre Consonant Locus Model
// ============================================================================
const VOWEL_TARGETS = {
  a: { f: [565, 1365, 2870, 4160, 4840], bw: [165, 195, 238, 308, 386], open: 1.00, atr: -0.75, spread:  0.10 },
  i: { f: [314, 2345, 3130, 4215, 4885], bw: [152, 195, 244, 314, 390], open: 0.88, atr: +0.95, spread: +0.90 },
  u: { f: [328, 1350, 2700, 4110, 4810], bw: [156, 188, 236, 308, 386], open: 0.90, atr: +0.15, spread: -0.68 },
  e: { f: [418, 1985, 2855, 4180, 4860], bw: [160, 192, 240, 310, 388], open: 0.95, atr: +0.55, spread: +0.58 },
  o: { f: [382, 975,  2730, 4120, 4800], bw: [160, 185, 236, 308, 386], open: 0.96, atr: -0.65, spread: -0.85 },
  N: { f: [300, 1090, 2580, 4050, 4760], bw: [188, 245, 268, 338, 410], open: 0.86, atr:  0.00, spread: -0.20 },
};

function evalConsonantLocus(c, vKey) {
  if (!c) return null;
  const vt = VOWEL_TARGETS[vKey] || VOWEL_TARGETS.a;
  const [vf1, vf2, vf3] = vt.f;

  switch (c) {
    case "p": case "b": case "m": case "f":
      return { f1: 250, f2: 740 + 0.18 * (vf2 - 1000), f3: Math.min(vf3, 2360), pull: 0.82, tau: 0.012 };
    case "w":
      return { f1: 295, f2: 760, f3: 2440, pull: 0.86, tau: 0.020 };
    case "py": case "by": case "my":
      return { f1: 270, f2: 2080, f3: 2960, pull: 0.82, tau: 0.015 };
    case "t": case "d": case "n": case "s": case "z": case "ts":
      return { f1: 270, f2: 1780 + 0.14 * (vf2 - 1500), f3: 2780, pull: 0.82, tau: 0.011 };
    case "r":
      return { f1: 285, f2: 1680 + 0.18 * (vf2 - 1500), f3: 2600, pull: 0.80, tau: 0.010 };
    case "sh": case "j": case "ch": case "ny": case "ry": case "hy": case "ky": case "gy":
      return { f1: 275, f2: 2320, f3: 3120, pull: 0.84, tau: 0.015 };
    case "y":
      return { f1: 290, f2: 2360, f3: 3150, pull: 0.86, tau: 0.020 };
    case "k": case "g": {
      if (vKey === "i" || vKey === "e") {
        return { f1: 270, f2: 2220, f3: 3020, pull: 0.84, tau: 0.014 };
      }
      const pinchF2 = clamp(vf2 * 1.12 + 160, 1020, 1680);
      const pinchF3 = clamp(pinchF2 + 540, 1960, 2440);
      return { f1: 275, f2: pinchF2, f3: pinchF3, pull: 0.84, tau: 0.014 };
    }
    case "h":
      return { f1: Math.min(680, vf1 * 1.06 + 20), f2: vf2, f3: vf3, pull: 0.35, tau: 0.010 };
    default:
      return null;
  }
}

function makeBiquadLpHp(fc, sr, Q) {
  const w0 = (2.0 * Math.PI * clamp(fc, 120.0, 0.45 * sr)) / sr;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2.0 * Q);
  const invA0 = 1.0 / (1.0 + alpha);
  return {
    lpB0: (1.0 - cosW) * 0.5 * invA0,
    lpB1: (1.0 - cosW) * invA0,
    hpB0: (1.0 + cosW) * 0.5 * invA0,
    hpB1: -(1.0 + cosW) * invA0,
    a1: -2.0 * cosW * invA0,
    a2: (1.0 - alpha) * invA0,
  };
}

function stepBiquad(x, b0, b1, b2, a1, a2, st, idx) {
  const o = idx * 4;
  const y = b0 * x + b1 * st[o] + b2 * st[o + 1] - a1 * st[o + 2] - a2 * st[o + 3];
  st[o + 1] = st[o];
  st[o] = x;
  st[o + 3] = st[o + 2];
  st[o + 2] = y;
  return y;
}

function setPeakingCoeffs(coeffs, idx, fHz, sr, Q, gainDb) {
  const o = idx * 5;
  const A = Math.pow(10.0, clamp(gainDb, -6.0, 6.0) / 40.0);
  const w0 = (2.0 * Math.PI * clamp(fHz, 120.0, 0.44 * sr)) / sr;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2.0 * Math.max(0.4, Q));
  const invA0 = 1.0 / (1.0 + alpha / A);
  coeffs[o]     = (1.0 + alpha * A) * invA0;
  coeffs[o + 1] = -2.0 * cosW * invA0;
  coeffs[o + 2] = (1.0 - alpha * A) * invA0;
  coeffs[o + 3] = coeffs[o + 1];
  coeffs[o + 4] = (1.0 - alpha / A) * invA0;
}

function stepPeakingCascade(x, coeffs, st, idx) {
  const c = idx * 5;
  const o = idx * 4;
  const y =
    coeffs[c] * x +
    coeffs[c + 1] * st[o] +
    coeffs[c + 2] * st[o + 1] -
    coeffs[c + 3] * st[o + 2] -
    coeffs[c + 4] * st[o + 3];
  st[o + 1] = st[o];
  st[o] = x;
  st[o + 3] = st[o + 2];
  st[o + 2] = y;
  return y;
}

function makeAllpass(fHz, sr, Q = 0.65) {
  const w0 = (2.0 * Math.PI * fHz) / sr;
  const alpha = Math.sin(w0) / (2.0 * Q);
  const invA0 = 1.0 / (1.0 + alpha);
  const b0 = (1.0 - alpha) * invA0;
  const b1 = -2.0 * Math.cos(w0) * invA0;
  return { b0, b1, a1: b1, a2: b0 };
}

// ============================================================================
// 4. Main Zero-Base Synthesis Engine: synthHaruko(text, opts)
// ============================================================================
export function synthHaruko(text, opts = {}) {
  const presetKey = opts.preset && HARUKO_PRESETS[opts.preset] ? opts.preset : "haruko";
  const P = { ...HARUKO_PRESETS[presetKey], ...opts };
  const sr = HARUKO_SR;
  const rng = makeHarukoRng(P.seed ?? 2026);
  const lfTab = getLfTable();
  const asyncScale = clamp(P.articulatorAsync ?? 1.0, 0.0, 1.5);
  const openABloom = clamp(P.openABloom ?? 0.65, 0.0, 1.25);
  const consClarity = clamp(P.consonantClarity ?? 1.0, 0.3, 1.6);
  const vr = clamp(P.vowelRichness ?? 1.0, 0.0, 1.4);

  const tokens = parseJapaneseTokens(text, P.tempoRate);

  const phrases = [[]];
  for (const tk of tokens) {
    if (tk.kind === "pause") {
      phrases.push(tk);
      phrases.push([]);
    } else {
      phrases[phrases.length - 1].push(tk);
    }
  }

  const leadSec = 0.045;
  const tailReleaseSec = 0.225;
  let curT = leadSec;
  const timeline = [];
  let phraseCounter = 0;

  for (const item of phrases) {
    if (!Array.isArray(item)) {
      timeline.push({ kind: "pause", t0: curT, t1: curT + item.dur });
      curT += item.dur;
      continue;
    }
    if (!item.length) continue;
    const pStart = curT;
    const nM = item.length;
    const accentIdx = nM <= 2 ? 0 : Math.min(nM - 2, Math.max(1, Math.floor(nM * 0.36)));
    const clauseOffsetSt = ((phraseCounter % 3) - 1) * -0.22;
    const phraseQuestion = Boolean(item[nM - 1]?.questionEnd);
    phraseCounter++;

    const rawSt = new Float64Array(nM);
    for (let m = 0; m < nM; m++) {
      const tk = item[m];
      let st = 0.0;
      if (m === 0 && accentIdx > 0) {
        st = -0.10 * P.pitchSpanSt;
      } else if (m <= accentIdx) {
        const rise = accentIdx <= 1 ? 1.0 : m / accentIdx;
        st = (0.34 + 0.64 * rise) * P.pitchSpanSt;
      } else {
        const post = (m - accentIdx) / Math.max(1, nM - 1 - accentIdx);
        st = (0.86 - 1.14 * Math.pow(post, 0.80)) * P.pitchSpanSt;
      }
      if (m === nM - 1) {
        st = tk.questionEnd ? 0.78 * P.pitchSpanSt : -0.26 * P.pitchSpanSt;
      }
      rawSt[m] = st;
    }
    const sortedSt = Array.from(rawSt).sort((a, b) => a - b);
    const medSt = sortedSt[sortedSt.length >> 1] || 0.0;
    const stShift = 0.22 + clauseOffsetSt - medSt;

    const deepProsody = clamp(P.deepProsody ?? 0.0, 0.0, 1.5);
    for (let m = 0; m < nM; m++) {
      const tk = item[m];
      const t0 = curT;
      let durScale = 1.0;
      if (deepProsody > 1e-3) {
        if (m === accentIdx) durScale *= 1.0 + 0.11 * deepProsody;
        if (m === nM - 1) durScale *= 1.0 + 0.28 * deepProsody;
      }
      const effDur = tk.dur * durScale;
      const t1 = curT + effDur;
      const prevC = m > 0 ? (item[m - 1].c || "") : "";
      const nextC = m + 1 < nM ? (item[m + 1].c || "") : "";
      const prevIsNasal = m > 0 && (item[m - 1].kind === "nasal" || (prevC && "mn".includes(prevC[0])));
      const nextIsNasal = m + 1 < nM && (item[m + 1].kind === "nasal" || (nextC && "mn".includes(nextC[0])));
      const selfHasNasalOnset = Boolean(tk.c && "mn".includes(tk.c[0]));

      timeline.push({
        ...tk,
        dur: effDur,
        t0,
        t1,
        tVow: tk.kind === "cv" ? t0 + tk.cDur : t0,
        moraIdx: m,
        accentIdx,
        phraseLen: nM,
        phraseStart: pStart,
        phraseQuestion,
        prevIsNasal,
        nextIsNasal,
        selfHasNasalOnset,
        stTarget: rawSt[m] + stShift,
      });
      curT = t1;
    }
    const pEnd = curT;
    for (const seg of timeline) {
      if (seg.phraseStart === pStart) {
        seg.phraseEnd = pEnd;
        seg.phraseDur = Math.max(0.16, pEnd - pStart);
      }
    }
  }

  const totalSec = curT + tailReleaseSec;
  const N = Math.max(1200, Math.round(totalSec * sr));
  const out = new Float32Array(N);

  // ==========================================================================
  // 4A. Sober Monophthong Vowel Grid (200 Hz / 5 ms)
  //     F1 & F2 stay 100% faithful to pure Japanese vowel targets (zero drunk slur, zero pharyngeal honk!).
  // ==========================================================================
  const CTRL_HZ = 200;
  const nCtrl = Math.ceil(totalSec * CTRL_HZ) + 2;
  const ctrlF0 = new Float64Array(nCtrl);
  const ctrlVoiced = new Float64Array(nCtrl);
  const ctrlEffort = new Float64Array(nCtrl);
  const ctrlPauseBarrier = new Uint8Array(nCtrl);
  const ctrlIsOpenA = new Float64Array(nCtrl);
  const ctrlVowMask = new Float64Array(nCtrl);
  const ctrlF = Array.from({ length: 5 }, () => new Float64Array(nCtrl));
  const ctrlBw = Array.from({ length: 5 }, () => new Float64Array(nCtrl));

  // Subtle, sober physiological nuances (strictly bounded <= 2.2 dB in low/mid nasal contexts, <= 3.2 dB above 3 kHz!)
  const ctrlNasalTouch = new Float64Array(nCtrl); // Strictly ONLY within 45 ms of actual ん/ま/な (0 elsewhere!)
  const ctrlLarynxRing = new Float64Array(nCtrl); // > 3.2 kHz pitch-linked epilaryngeal brightness (-1..+1)
  const ctrlAtrPir     = new Float64Array(nCtrl); // > 4.2 kHz Dang & Honda piriform fossa zero position (-1..+1)
  const ctrlLipAir     = new Float64Array(nCtrl); // > 6.2 kHz front-spread vs rounded lip air (-1..+1)

  let lastVowel = "a";
  let lastSt = 0.0;
  let ptr = 0;
  let drift1 = 0.0, drift2 = 0.0;
  const deepProsodyCtrl = clamp(P.deepProsody ?? 0.0, 0.0, 1.5);

  for (let c = 0; c < nCtrl; c++) {
    const t = c / CTRL_HZ;
    while (ptr + 1 < timeline.length && t >= timeline[ptr].t1) {
      if (timeline[ptr].v && timeline[ptr].v !== "N") lastVowel = timeline[ptr].v;
      if (timeline[ptr].stTarget !== undefined) lastSt = timeline[ptr].stTarget;
      ptr++;
    }
    const seg = timeline[ptr];

    drift1 = 0.962 * drift1 + 0.038 * rng();
    drift2 = 0.935 * drift2 + 0.065 * drift1;
    const microVibSt = 0.092 * Math.sin(2.0 * Math.PI * 5.45 * t + 2.1 * drift2);
    const slowDriftSt = drift2 * 0.92 + microVibSt;

    if (!seg || t < leadSec || seg.kind === "pause" || seg.kind === "geminate" || t > curT) {
      const vt = VOWEL_TARGETS[lastVowel] || VOWEL_TARGETS.a;
      for (let k = 0; k < 5; k++) {
        ctrlF[k][c] = vt.f[k] * P.tractScale;
        ctrlBw[k][c] = vt.bw[k];
      }
      ctrlAtrPir[c] = vt.atr;
      ctrlLipAir[c] = vt.spread;
      ctrlLarynxRing[c] = -0.25;
      ctrlF0[c] = P.baseF0 * Math.pow(2.0, (lastSt - 0.06 + slowDriftSt) / 12.0);
      if (seg && seg.kind === "geminate") {
        ctrlVoiced[c] = 0.0;
        ctrlEffort[c] = 0.0;
        continue;
      }
      const sinceEnd = t > curT ? t - curT : seg && seg.kind === "pause" ? t - seg.t0 : 9.0;
      const maxRel = t > curT ? 0.185 : 0.135;
      if (sinceEnd >= 0 && sinceEnd < maxRel && t >= leadSec) {
        const uRel = sinceEnd / maxRel;
        const ex = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * uRel), 1.3);
        ctrlVoiced[c] = 0.68 * ex;
        ctrlEffort[c] = 0.58 * ex;
        ctrlVowMask[c] = ex;
      } else {
        ctrlVoiced[c] = 0.0;
        ctrlEffort[c] = 0.0;
        if (!seg || seg.kind === "pause" || t < leadSec || t > curT) ctrlPauseBarrier[c] = 1;
      }
      continue;
    }

    lastSt = seg.stTarget;
    const uPhrase = clamp((t - seg.phraseStart) / seg.phraseDur, 0.0, 1.0);
    const declSt = -0.34 * (t - seg.phraseStart);
    let glossContourSt = 0.0;
    if (deepProsodyCtrl > 1e-3) {
      // 句頭すくい上げ（-1.15 st からとろっと入る）＋ 語尾の余韻落ち（-1.5 st）
      const dtStart = t - seg.phraseStart;
      if (dtStart >= 0 && dtStart < 0.095) {
        glossContourSt -= 1.15 * deepProsodyCtrl * Math.exp(-dtStart / 0.028);
      }
      if (seg.moraIdx === seg.phraseLen - 1 && !seg.phraseQuestion) {
        const uMora = clamp((t - seg.t0) / Math.max(0.03, seg.t1 - seg.t0), 0.0, 1.0);
        if (uMora > 0.38) {
          glossContourSt -= 1.55 * deepProsodyCtrl * ((uMora - 0.38) / 0.62);
        }
      }
    }
    const instSt = seg.stTarget + declSt + glossContourSt;
    ctrlF0[c] = P.baseF0 * Math.pow(2.0, (instSt + slowDriftSt) / 12.0);

    const vKey = seg.v || lastVowel;
    if (vKey !== "N") lastVowel = vKey;
    const vt = VOWEL_TARGETS[vKey] || VOWEL_TARGETS.a;

    // Pure, un-slurred Japanese vowel targets!
    for (let k = 0; k < 5; k++) {
      ctrlF[k][c] = vt.f[k] * P.tractScale;
      ctrlBw[k][c] = vt.bw[k];
    }
    ctrlVowMask[c] = 1.0;

    const uV = clamp((t - seg.tVow) / Math.max(0.025, seg.t1 - seg.tVow), 0.0, 1.0);
    const accentNorm = clamp(seg.stTarget / Math.max(1.2, P.pitchSpanSt * 0.50), -1.0, 1.1);

    // Subtle nasal-only velar touch (strictly ONLY within ~40 ms of an actual nasal segment; 0.0 on all pure oral morae!)
    if (seg.kind !== "nasal") {
      let nasTouch = 0.0;
      if (seg.selfHasNasalOnset) nasTouch = Math.max(nasTouch, Math.exp(-(t - seg.tVow) / 0.032));
      if (seg.prevIsNasal) nasTouch = Math.max(nasTouch, 0.75 * Math.exp(-(t - seg.t0) / 0.035));
      if (seg.nextIsNasal) nasTouch = Math.max(nasTouch, 0.85 * Math.exp(-(seg.t1 - t) / 0.032));
      ctrlNasalTouch[c] = t >= seg.tVow ? clamp(nasTouch, 0.0, 1.0) : 0.0;
    }

    // Upper-timbre (> 3.0 kHz) subtle mouth posture tracks
    ctrlLarynxRing[c] = clamp(0.70 * accentNorm - 0.25 * uPhrase, -0.9, 0.95);
    ctrlAtrPir[c] = vt.atr;
    ctrlLipAir[c] = clamp(vt.spread + (seg.phraseQuestion ? 0.35 * uPhrase : 0.12 * (1.0 - uPhrase)), -1.0, 1.05);

    if (seg.kind === "nasal") {
      ctrlVoiced[c] = 0.96;
      ctrlEffort[c] = 0.82;
      continue;
    }

    const cStr = seg.c || "";
    const inCons = t < seg.tVow;
    const isVl = VOICELESS_SET.has(cStr);

    if (seg.devoiced) {
      ctrlVoiced[c] = 0.0;
      ctrlEffort[c] = 0.0;
      continue;
    }

    if (inCons) {
      if (isVl) {
        ctrlVoiced[c] = 0.0;
        ctrlEffort[c] = 0.16;
      } else if ("bdg".includes(cStr[0])) {
        ctrlVoiced[c] = 0.85;
        ctrlEffort[c] = 0.65;
      } else if (cStr === "z" || cStr === "j") {
        ctrlVoiced[c] = 0.82;
        ctrlEffort[c] = 0.68;
      } else if (cStr[0] === "m" || cStr[0] === "n") {
        ctrlVoiced[c] = 0.96;
        ctrlEffort[c] = 0.82;
      } else if (cStr[0] === "r") {
        ctrlVoiced[c] = 0.95;
        ctrlEffort[c] = 0.80;
      } else {
        ctrlVoiced[c] = 0.97;
        ctrlEffort[c] = 0.86;
      }
    } else {
      const boundaryDip = 0.22 * Math.exp(-Math.pow(uV - 0.93, 2) / 0.014);
      const moraArc = Math.sin(Math.PI * Math.pow(uV, 0.68));
      let eff = vt.open * (0.78 + 0.26 * moraArc - boundaryDip);
      const accentBoost = 1.0 + 0.06 * clamp(seg.stTarget / Math.max(1.0, P.pitchSpanSt * 0.45), -0.6, 1.0);
      eff *= accentBoost * (1.0 - 0.11 * uPhrase);

      if (seg.moraIdx === seg.phraseLen - 1 && uV > 0.56) {
        const uTail = (uV - 0.56) / 0.44;
        eff *= 1.0 - 0.30 * uTail * uTail;
      }
      ctrlVoiced[c] = 1.0;
      ctrlEffort[c] = eff;

      // Crisp accented vowel Q-focus (-16% narrower B1/B2 on accented vowel cores for sober, bell-clear diction!)
      if (vr > 1e-3) {
        const coreBell = Math.sin(Math.PI * uV) * Math.max(0.0, accentNorm);
        ctrlBw[0][c] = vt.bw[0] * clamp(1.0 - 0.16 * vr * coreBell + 0.12 * vr * ctrlNasalTouch[c], 0.80, 1.25);
        ctrlBw[1][c] = vt.bw[1] * clamp(1.0 - 0.15 * vr * coreBell, 0.82, 1.20);
      }

      if (vKey === "a" && openABloom > 0.01) {
        const edgeWin = Math.sin((Math.PI * 0.5) * Math.min(1.0, uV * 4.5, (1.0 - uV) * 4.5));
        ctrlIsOpenA[c] = openABloom * edgeWin * edgeWin;
      }
    }
  }

  function smoothTrack(arr, radius, passes = 3) {
    let src = Float64Array.from(arr);
    const dst = new Float64Array(arr.length);
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < src.length; i++) {
        let s = 0.0, cnt = 0;
        for (let d = -radius; d <= radius; d++) {
          const j = clamp(i + d, 0, src.length - 1);
          s += src[j];
          cnt++;
        }
        dst[i] = s / cnt;
      }
      src.set(dst);
    }
    return src;
  }

  function smoothArticulatorPauseSafe(arr, leadFrames, widthFrames, radiusFrames = 16) {
    const out = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      if (ctrlPauseBarrier[i]) {
        out[i] = arr[i];
        continue;
      }
      let sum = 0.0, wTot = 0.0;
      for (const sign of [-1, 1]) {
        const dStart = sign < 0 ? 1 : 0;
        for (let d = dStart; d <= radiusFrames; d++) {
          const j = i + sign * d;
          if (j < 0 || j >= arr.length || ctrlPauseBarrier[j]) break;
          if (ctrlVowMask[j] < 0.1) continue;
          const w = gaussBell(sign * d, leadFrames, widthFrames);
          sum += w * arr[j];
          wTot += w;
        }
      }
      out[i] = wTot > 1e-6 ? sum / wTot : arr[i];
    }
    return out;
  }

  const smF1 = smoothArticulatorPauseSafe(ctrlF[0], -9.0 * asyncScale, 4.2, 16);
  const smF2 = smoothArticulatorPauseSafe(ctrlF[1], +5.0 * asyncScale, 2.8, 16);
  const smF3 = smoothArticulatorPauseSafe(ctrlF[2], +1.5 * asyncScale, 3.4, 16);
  const smF4 = smoothTrack(ctrlF[3], 6, 2);
  const smF5 = smoothTrack(ctrlF[4], 6, 2);

  const smNasalTouch = smoothTrack(ctrlNasalTouch, 3, 2);
  const smLarynxRing = smoothArticulatorPauseSafe(ctrlLarynxRing, -12.0 * asyncScale, 6.0, 22);
  const smAtrPir     = smoothArticulatorPauseSafe(ctrlAtrPir, +3.0 * asyncScale, 3.5, 16);
  const smLipAir     = smoothArticulatorPauseSafe(ctrlLipAir, +14.0 * asyncScale, 5.5, 22);

  const rawRound = new Float64Array(nCtrl);
  for (let c = 0; c < nCtrl; c++) {
    const jawOpen = clamp((ctrlF[0][c] - 320.0 * P.tractScale) / (260.0 * P.tractScale), 0.0, 1.0);
    const tongueFront = clamp((ctrlF[1][c] - 975.0 * P.tractScale) / (1380.0 * P.tractScale), 0.0, 1.0);
    rawRound[c] = (1.0 - jawOpen) * (1.0 - tongueFront);
  }
  const smRound = smoothArticulatorPauseSafe(rawRound, +23.0 * asyncScale, 4.8, 26);

  for (let c = 0; c < nCtrl; c++) {
    const r = smRound[c] * asyncScale * 0.85;
    smF2[c] *= 1.0 - 0.042 * r;
    smF3[c] *= 1.0 - 0.032 * r;
    const jawOpenSm = clamp((smF1[c] - 320.0 * P.tractScale) / (260.0 * P.tractScale), 0.0, 1.0);
    ctrlF0[c] *= Math.pow(2.0, (-0.18 * jawOpenSm) / 12.0);

    // Gentle, realistic upper-formant F4/F5 mobility (> 3.8 kHz ONLY — zero F1/F2 vowel distortion!)
    if (vr > 1e-3) {
      smF4[c] = clamp(smF4[c] + vr * (175.0 * smLarynxRing[c] - 135.0 * smAtrPir[c]) * P.tractScale, 3820.0 * P.tractScale, 4520.0 * P.tractScale);
      smF5[c] = clamp(smF5[c] + vr * (240.0 * smLipAir[c] + 110.0 * smAtrPir[c]) * P.tractScale, 4560.0 * P.tractScale, 5280.0 * P.tractScale);
    }
  }

  const smF0 = smoothTrack(ctrlF0, 4, 3);
  const interiorSt = [];
  for (let c = 10; c < nCtrl - 16; c++) {
    if (ctrlVoiced[c] > 0.75 && ctrlVoiced[c - 4] > 0.5 && ctrlVoiced[c + 6] > 0.5) {
      interiorSt.push(12.0 * Math.log2(Math.max(50.0, smF0[c]) / P.baseF0));
    }
  }
  if (interiorSt.length >= 24) {
    interiorSt.sort((a, b) => a - b);
    const med = interiorSt[interiorSt.length >> 1];
    const p10 = interiorSt[Math.floor(0.10 * (interiorSt.length - 1))];
    const p90 = interiorSt[Math.floor(0.90 * (interiorSt.length - 1))];
    const spread = Math.max(0.5, p90 - p10);
    const targetSpread = clamp(P.pitchSpanSt, 2.0, 9.5);
    const scale = clamp(targetSpread / spread, 0.78, 1.24);
    for (let c = 0; c < nCtrl; c++) {
      const st = 12.0 * Math.log2(Math.max(50.0, smF0[c]) / P.baseF0);
      smF0[c] = P.baseF0 * Math.pow(2.0, ((st - med) * scale) / 12.0);
      smF1[c] = Math.max(smF1[c], smF0[c] * 1.02);
    }
  }

  const smOpenA = smoothTrack(ctrlIsOpenA, 3, 2);
  for (let c = 0; c < nCtrl; c++) {
    if (smOpenA[c] > 0.01) {
      smF1[c] += 38.0 * smOpenA[c] * P.tractScale;
      smF2[c] += 55.0 * smOpenA[c] * P.tractScale;
    }
  }

  const smF = [smF1, smF2, smF3, smF4, smF5];
  const smBw = ctrlBw.map((tr) => smoothTrack(tr, 5, 2));

  const onsetFrames = Math.max(2, Math.round(0.030 * CTRL_HZ));
  const offsetFrames = Math.max(2, Math.round(0.040 * CTRL_HZ));
  const ctrlEdge = new Float64Array(nCtrl);
  for (let c = 0; c < nCtrl; c++) {
    if (ctrlVoiced[c] < 0.25) {
      ctrlEdge[c] = 1.0;
      continue;
    }
    let distPrevUnvoiced = onsetFrames + 1;
    for (let d = 1; d <= onsetFrames; d++) {
      if (c - d < 0 || ctrlVoiced[c - d] < 0.25) {
        distPrevUnvoiced = d;
        break;
      }
    }
    let distNextUnvoiced = offsetFrames + 1;
    for (let d = 1; d <= offsetFrames; d++) {
      if (c + d >= nCtrl || ctrlVoiced[c + d] < 0.25) {
        distNextUnvoiced = d;
        break;
      }
    }
    const eOn = distPrevUnvoiced <= onsetFrames ? 1.0 - (distPrevUnvoiced - 1) / onsetFrames : 0.0;
    const eOff = distNextUnvoiced <= offsetFrames ? 1.0 - (distNextUnvoiced - 1) / offsetFrames : 0.0;
    ctrlEdge[c] = Math.max(eOn, eOff);
  }
  const smEdge = smoothTrack(ctrlEdge, 2, 2);

  // ==========================================================================
  // 4B. High-Resolution 1000 Hz (1 ms) Articulatory Consonant & Vowel-Assist Grid!
  // ==========================================================================
  const MS_HZ = 1000;
  const nMs = Math.ceil(totalSec * MS_HZ) + 4;
  const msOralOpen = new Float32Array(nMs);
  msOralOpen.fill(1.0);
  const msVoiceBar = new Float32Array(nMs);
  const msNasalMix = new Float32Array(nMs);
  const msNasalZeroHz = new Float32Array(nMs);
  msNasalZeroHz.fill(1100.0);
  const msTractAspir = new Float32Array(nMs);
  const msSibS = new Float32Array(nMs);
  const msSibSh = new Float32Array(nMs);
  const msFricPal = new Float32Array(nMs);
  const msFricPalFreq = new Float32Array(nMs);
  msFricPalFreq.fill(2600.0);
  const msBurstAmp = new Float32Array(nMs);
  const msBurstF1 = new Float32Array(nMs);
  const msBurstF2 = new Float32Array(nMs);
  const msBurstBw = new Float32Array(nMs);
  msBurstF1.fill(1500.0);
  msBurstF2.fill(3800.0);
  msBurstBw.fill(1200.0);
  const msVoicedFricMod = new Float32Array(nMs);
  const msCf0St = new Float32Array(nMs); // Hombert-Ohala consonant-voicing intrinsic micro-F0 (+/-0.32 st, 24ms)

  const msLocW = new Float32Array(nMs);
  const msLocF1 = new Float32Array(nMs);
  const msLocF2 = new Float32Array(nMs);
  const msLocF3 = new Float32Array(nMs);

  const setRange = (tStart, tEnd, fn) => {
    const i0 = clamp(Math.round(tStart * MS_HZ), 0, nMs - 1);
    const i1 = clamp(Math.round(tEnd * MS_HZ), 0, nMs - 1);
    for (let i = i0; i <= i1; i++) fn(i, i / MS_HZ);
  };

  for (let sIdx = 0; sIdx < timeline.length; sIdx++) {
    const seg = timeline[sIdx];
    if (!seg) continue;

    if (seg.kind === "geminate") {
      const nxSeg = timeline[sIdx + 1];
      const nxC = nxSeg && nxSeg.kind === "cv" ? nxSeg.c : "";
      setRange(seg.t0, seg.t1, (i, t) => {
        const fadeIn = clamp((t - seg.t0) / 0.005, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - fadeIn);
        if (nxC === "s" || nxC === "sh") {
          const gDur = Math.max(0.020, seg.t1 - seg.t0);
          const uSib = clamp((t - (seg.t0 + 0.38 * gDur)) / (0.62 * gDur), 0.0, 1.0);
          if (uSib > 0.0) {
            const amp = 0.50 * consClarity * Math.pow(uSib, 0.85);
            if (nxC === "s") msSibS[i] = Math.max(msSibS[i], amp);
            else msSibSh[i] = Math.max(msSibSh[i], amp);
          }
        }
      });
      continue;
    }

    if (seg.kind === "nasal") {
      const nxSeg = timeline[sIdx + 1];
      const nxC = nxSeg && nxSeg.kind === "cv" ? nxSeg.c : "";
      let culHz = 1020.0;
      let oralSeal = 0.68;
      let locF2 = 0.0;
      if (nxC && "pbm".includes(nxC[0])) {
        culHz = 860.0; oralSeal = 0.90; locF2 = 780.0;
      } else if (["sh", "ch", "j", "ny", "ry", "hy", "ky", "gy", "y"].includes(nxC)) {
        culHz = 2080.0; oralSeal = 0.86; locF2 = 2160.0;
      } else if (nxC && ("tdnrsz".includes(nxC[0]) || nxC === "ts")) {
        culHz = 1480.0; oralSeal = 0.88; locF2 = 1740.0;
      } else if (nxC && "kg".includes(nxC[0])) {
        culHz = 1240.0; oralSeal = 0.86; locF2 = 1420.0;
      }
      // Sober Assist #1A: 22ms anticipatory F2 closing glide into `ん` place of articulation (Astra Talk MC nasal_f2!)
      const preNasalLead = 0.008 + 0.016 * Math.min(1.0, vr);
      if (locF2 > 0.0 && vr > 1e-3) {
        setRange(seg.t0 - preNasalLead, seg.t0, (i, t) => {
          const u = clamp((t - (seg.t0 - preNasalLead)) / preNasalLead, 0.0, 1.0);
          const w = 0.42 * Math.min(1.0, vr) * (0.5 - 0.5 * Math.cos(Math.PI * u));
          if (w > msLocW[i]) {
            msLocW[i] = w;
            msLocF1[i] = 300.0 * P.tractScale;
            msLocF2[i] = locF2 * P.tractScale;
            msLocF3[i] = 2620.0 * P.tractScale;
          }
        });
      }
      setRange(seg.t0, seg.t1, (i, t) => {
        const edgeIn = clamp((t - seg.t0) / 0.012, 0.0, 1.0);
        const edgeOut = clamp((seg.t1 - t) / 0.010, 0.0, 1.0);
        const w = Math.min(edgeIn, edgeOut);
        msNasalMix[i] = Math.max(msNasalMix[i], 0.90 * w);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - oralSeal * w);
        msNasalZeroHz[i] = culHz * P.tractScale;
        if (locF2 > 0.0 && w * 0.55 > msLocW[i]) {
          msLocW[i] = w * 0.55;
          msLocF1[i] = 280.0 * P.tractScale;
          msLocF2[i] = locF2 * P.tractScale;
          msLocF3[i] = 2620.0 * P.tractScale;
        }
      });
      continue;
    }

    if (seg.kind !== "cv") continue;
    const cStr = seg.c || "";
    const vKey = seg.v || "a";
    const loc = evalConsonantLocus(cStr, vKey);

    // Sober Assist #1B: Anticipatory V-to-C closing transition (expands from 8 ms -> 22 ms before consonant closure
    // when vr > 0, leaving the preceding vowel's middle 65% nucleus 100% pure and rock-steady!)
    const isVlPlosive = cStr && "ptk".includes(cStr[0]);
    const unvoicedVot = !isVlPlosive ? 0.0 : cStr[0] === "p" ? 0.011 : cStr[0] === "t" ? 0.014 : 0.019;
    const tPlosiveBurst = isVlPlosive ? Math.max(seg.t0 + 0.022, seg.tVow - unvoicedVot) : seg.tVow;
    if (loc) {
      const l1 = loc.f1 * P.tractScale;
      const l2 = loc.f2 * P.tractScale;
      const l3 = loc.f3 * P.tractScale;
      const prevSeg = sIdx > 0 ? timeline[sIdx - 1] : null;
      const prevHasVowel = prevSeg && (prevSeg.kind === "cv" || prevSeg.kind === "nasal") && !prevSeg.devoiced;
      const preLead = prevHasVowel ? (0.008 + 0.015 * Math.min(1.0, vr)) : 0.008;
      const effTau = isVlPlosive ? loc.tau + unvoicedVot * 0.55 : loc.tau;
      const tGlideStart = isVlPlosive ? tPlosiveBurst : seg.tVow;
      const postSpan = effTau * 3.1;
      setRange(seg.t0 - preLead, Math.min(seg.t1 + 0.010, tGlideStart + postSpan), (i, t) => {
        let w = 0.0;
        if (t < seg.t0) {
          const u = clamp((t - (seg.t0 - preLead)) / preLead, 0.0, 1.0);
          // Smooth cubic closing curve so preceding vowel core stays untouched until final 20ms!
          w = loc.pull * u * u * (3.0 - 2.0 * u);
        } else if (t <= tGlideStart) {
          w = loc.pull;
        } else {
          w = loc.pull * Math.exp(-(t - tGlideStart) / effTau);
        }
        if (w > msLocW[i]) {
          msLocW[i] = w;
          msLocF1[i] = l1;
          msLocF2[i] = l2;
          msLocF3[i] = l3;
        }
      });
    }

    // Sober Assist #2: Hombert, Ohala & Ewan (1979) Consonant-Voicing Intrinsic Micro-F0 Cue (+/-0.30 st, 24ms)
    if (cStr && !seg.devoiced && vr > 1e-3) {
      const cf0PeakSt = VOICELESS_SET.has(cStr) ? +0.32 * vr : VOICED_OBST_SET.has(cStr) ? -0.28 * vr : 0.0;
      if (Math.abs(cf0PeakSt) > 1e-3) {
        setRange(seg.tVow, Math.min(seg.t1, seg.tVow + 0.068), (i, t) => {
          msCf0St[i] = cf0PeakSt * Math.exp(-(t - seg.tVow) / 0.022);
        });
      }
    }

    if (!cStr) continue;
    const cDur = Math.max(0.012, seg.cDur);

    if (seg.devoiced) {
      const isStop = "ptk".includes(cStr[0]);
      const isAffr = cStr === "ts" || cStr === "ch";
      if (isStop || isAffr) {
        const sealEnd = seg.t0 + cDur * (isAffr ? 0.44 : 0.70);
        setRange(seg.t0, sealEnd, (i, t) => {
          const fi = clamp((t - seg.t0) / 0.004, 0.0, 1.0);
          msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - fi);
        });
        if (isStop) {
          const bTau = cStr[0] === "p" ? 0.004 : cStr[0] === "t" ? 0.005 : 0.007;
          const bf1 = cStr[0] === "p" ? 850 : cStr[0] === "t" ? 3950 : (loc ? loc.f2 * P.tractScale : 2100);
          const bf2 = cStr[0] === "p" ? 1750 : cStr[0] === "t" ? 6300 : bf1 * 1.48;
          setRange(sealEnd, sealEnd + 0.016, (i, t) => {
            const dt = t - sealEnd;
            msBurstAmp[i] = Math.max(msBurstAmp[i], 0.40 * consClarity * Math.exp(-dt / bTau));
            msBurstF1[i] = bf1;
            msBurstF2[i] = bf2;
            msBurstBw[i] = cStr[0] === "k" ? 780 : 1400;
          });
          setRange(sealEnd + 0.002, seg.t1 - 0.006, (i, t) => {
            const u = clamp((t - sealEnd) / Math.max(0.015, seg.t1 - sealEnd), 0.0, 1.0);
            msTractAspir[i] = Math.max(msTractAspir[i], 0.42 * consClarity * Math.sin(Math.PI * u));
          });
        } else {
          setRange(sealEnd, seg.t1 - 0.005, (i, t) => {
            const u = clamp((t - sealEnd) / Math.max(0.015, seg.t1 - 0.005 - sealEnd), 0.0, 1.0);
            const env = Math.pow(clamp(u / 0.08, 0.0, 1.0), 0.7) * Math.sin((Math.PI * 0.5) * clamp((1.0 - u) / 0.35, 0.0, 1.0));
            if (cStr === "ts") msSibS[i] = Math.max(msSibS[i], 0.68 * consClarity * env);
            else msSibSh[i] = Math.max(msSibSh[i], 0.64 * consClarity * env);
          });
        }
      } else if (cStr === "s" || cStr === "sh") {
        setRange(seg.t0, seg.t1 - 0.005, (i, t) => {
          const u = clamp((t - seg.t0) / Math.max(0.018, seg.t1 - 0.005 - seg.t0), 0.0, 1.0);
          const env = Math.sin(Math.PI * Math.pow(u, 0.78));
          if (cStr === "s") msSibS[i] = Math.max(msSibS[i], 0.68 * consClarity * env);
          else msSibSh[i] = Math.max(msSibSh[i], 0.62 * consClarity * env);
          if (u > 0.55) msTractAspir[i] = Math.max(msTractAspir[i], 0.22 * consClarity * Math.sin(Math.PI * ((u - 0.55) / 0.45)));
        });
      } else {
        setRange(seg.t0, seg.t1 - 0.005, (i, t) => {
          const u = clamp((t - seg.t0) / Math.max(0.018, seg.t1 - 0.005 - seg.t0), 0.0, 1.0);
          const env = Math.sin(Math.PI * u);
          msFricPal[i] = Math.max(msFricPal[i], 0.44 * consClarity * env);
          msFricPalFreq[i] = cStr === "hy" ? 3250.0 : 1650.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.36 * consClarity * env);
        });
      }
      continue;
    }

    if ("ptk".includes(cStr[0])) {
      const prevGem = sIdx > 0 && timeline[sIdx - 1]?.kind === "geminate";
      const gemBoost = prevGem ? 1.12 : 1.0;
      const tBurst = tPlosiveBurst;
      const postVoiceTail = cStr[0] === "p" ? 0.006 : cStr[0] === "t" ? 0.008 : 0.011;
      setRange(seg.t0 - 0.004, tBurst, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.004)) / 0.004, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - fi);
      });
      setRange(tBurst, tBurst + 0.012, (i, t) => {
        const u = clamp((t - tBurst) / 0.012, 0.0, 1.0);
        msOralOpen[i] = 0.5 - 0.5 * Math.cos(Math.PI * u);
      });

      const bTau = cStr[0] === "p" ? 0.0038 : cStr[0] === "t" ? 0.0048 : 0.0068;
      const bAmp = (cStr[0] === "p" ? 0.40 : cStr[0] === "t" ? 0.52 : 0.52) * consClarity * gemBoost;
      const pinchHz = loc ? loc.f2 * P.tractScale : 2100.0;
      const bf1 = cStr[0] === "p" ? 820.0 : cStr[0] === "t" ? 3950.0 : pinchHz;
      const bf2 = cStr[0] === "p" ? 1720.0 : cStr[0] === "t" ? 6350.0 : clamp(pinchHz * 1.45, 1850.0, 4400.0);

      setRange(tBurst, tBurst + 0.020, (i, t) => {
        const dt = t - tBurst;
        const velarDouble = cStr[0] === "k" ? (1.0 + 0.38 * Math.exp(-Math.pow((dt - 0.0028) / 0.0011, 2))) : 1.0;
        const env = bAmp * Math.exp(-dt / bTau) * velarDouble;
        if (env > msBurstAmp[i]) {
          msBurstAmp[i] = env;
          msBurstF1[i] = bf1;
          msBurstF2[i] = bf2;
          msBurstBw[i] = cStr[0] === "k" ? 720.0 : 1350.0;
        }
      });

      setRange(tBurst, seg.tVow + postVoiceTail, (i, t) => {
        const u = clamp((t - tBurst) / Math.max(0.010, seg.tVow + postVoiceTail - tBurst), 0.0, 1.0);
        const env = Math.pow(1.0 - u, 0.72) * clamp(u / 0.14, 0.0, 1.0);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.48 * consClarity * env);
      });
    } else if ("bdg".includes(cStr[0])) {
      const tBurst = Math.max(seg.t0 + 0.014, seg.tVow - 0.003);
      setRange(seg.t0 - 0.004, tBurst, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.004)) / 0.005, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.96 * fi);
        msVoiceBar[i] = Math.max(msVoiceBar[i], 0.85 * fi);
      });
      setRange(tBurst, tBurst + 0.013, (i, t) => {
        const u = clamp((t - tBurst) / 0.013, 0.0, 1.0);
        const sCurve = 0.5 - 0.5 * Math.cos(Math.PI * u);
        msOralOpen[i] = 0.06 + 0.94 * sCurve;
        msVoiceBar[i] = 0.85 * (1.0 - sCurve);
      });
      const pinchHz = loc ? loc.f2 * P.tractScale : 2050.0;
      const bf1 = cStr[0] === "b" ? 780.0 : cStr[0] === "d" ? 3750.0 : pinchHz;
      const bf2 = cStr[0] === "b" ? 1620.0 : cStr[0] === "d" ? 5900.0 : clamp(pinchHz * 1.42, 1800.0, 4200.0);
      setRange(tBurst, tBurst + 0.012, (i, t) => {
        const dt = t - tBurst;
        const env = 0.24 * consClarity * Math.exp(-dt / 0.0038);
        if (env > msBurstAmp[i]) {
          msBurstAmp[i] = env;
          msBurstF1[i] = bf1;
          msBurstF2[i] = bf2;
          msBurstBw[i] = cStr[0] === "g" ? 760.0 : 1350.0;
        }
      });
    } else if (cStr === "ts" || cStr === "ch") {
      const tRel = seg.t0 + cDur * 0.44;
      setRange(seg.t0 - 0.004, tRel, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.004)) / 0.004, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - fi);
      });
      setRange(tRel, seg.tVow + 0.004, (i, t) => {
        const u = clamp((t - tRel) / Math.max(0.012, seg.tVow + 0.004 - tRel), 0.0, 1.0);
        const atk = clamp(u / 0.11, 0.0, 1.0);
        const rel = Math.sin((Math.PI * 0.5) * clamp((1.0 - u) / 0.30, 0.0, 1.0));
        const env = atk * rel * consClarity;
        if (cStr === "ts") msSibS[i] = Math.max(msSibS[i], 0.63 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.58 * env);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.16 * env);
      });
    } else if (cStr === "s" || cStr === "sh") {
      setRange(seg.t0 - 0.003, seg.tVow, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.003)) / 0.006, 0.0, 1.0);
        const fo = clamp((seg.tVow - t) / 0.006, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.94 * Math.min(fi, fo));
      });
      setRange(seg.t0, seg.tVow + 0.004, (i, t) => {
        const u = clamp((t - seg.t0) / Math.max(0.015, seg.tVow + 0.004 - seg.t0), 0.0, 1.0);
        const env = Math.sin(Math.PI * Math.pow(u, 0.72)) * consClarity;
        if (cStr === "s") msSibS[i] = Math.max(msSibS[i], 0.62 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.60 * env);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.16 * env);
      });
    } else if (cStr === "z" || cStr === "j") {
      const tRel = seg.t0 + Math.min(0.018, cDur * 0.34);
      setRange(seg.t0 - 0.003, seg.tVow, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.003)) / 0.005, 0.0, 1.0);
        const fo = clamp((seg.tVow - t) / 0.006, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.88 * Math.min(fi, fo));
        msVoiceBar[i] = Math.max(msVoiceBar[i], 0.78 * Math.min(fi, fo));
      });
      setRange(tRel, seg.tVow + 0.004, (i, t) => {
        const u = clamp((t - tRel) / Math.max(0.012, seg.tVow + 0.004 - tRel), 0.0, 1.0);
        const atk = clamp(u / 0.14, 0.0, 1.0);
        const rel = Math.sin((Math.PI * 0.5) * clamp((1.0 - u) / 0.32, 0.0, 1.0));
        const env = atk * rel * consClarity;
        msVoicedFricMod[i] = 1.0;
        if (cStr === "z") msSibS[i] = Math.max(msSibS[i], 0.48 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.46 * env);
      });
    } else if (cStr === "h" || cStr === "hy" || cStr === "f") {
      setRange(seg.t0, seg.tVow + 0.012, (i, t) => {
        const u = clamp((t - seg.t0) / Math.max(0.015, seg.tVow + 0.012 - seg.t0), 0.0, 1.0);
        const env = Math.sin(Math.PI * Math.pow(u, 0.76)) * consClarity;
        if (cStr === "h") {
          msTractAspir[i] = Math.max(msTractAspir[i], 0.54 * env);
        } else if (cStr === "hy") {
          msFricPal[i] = Math.max(msFricPal[i], 0.50 * env);
          msFricPalFreq[i] = 3350.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.30 * env);
        } else {
          msFricPal[i] = Math.max(msFricPal[i], 0.42 * env);
          msFricPalFreq[i] = 1580.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.34 * env);
        }
      });
    } else if (cStr[0] === "m" || cStr[0] === "n") {
      const culHz = (cStr[0] === "m" ? 860.0 : cStr === "ny" ? 2150.0 : 1480.0) * P.tractScale;
      setRange(seg.t0 - 0.004, seg.tVow, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.004)) / 0.006, 0.0, 1.0);
        const fo = clamp((seg.tVow - t) / 0.005, 0.0, 1.0);
        const w = Math.min(fi, fo);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.92 * w);
        msNasalMix[i] = Math.max(msNasalMix[i], 0.95 * w);
        msNasalZeroHz[i] = culHz;
      });
    } else if (cStr[0] === "r") {
      setRange(seg.t0, seg.tVow, (i, t) => {
        const u = clamp((t - seg.t0) / Math.max(0.012, seg.tVow - seg.t0), 0.0, 1.0);
        const tap = Math.sin(Math.PI * u);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.84 * tap);
        msVoiceBar[i] = Math.max(msVoiceBar[i], 0.65 * tap);
      });
    } else if (cStr === "w" || cStr === "y") {
      setRange(seg.t0, seg.tVow, (i, t) => {
        const u = clamp((t - seg.t0) / Math.max(0.012, seg.tVow - seg.t0), 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - 0.36 * Math.sin(Math.PI * u));
      });
    }
  }

  // ==========================================================================
  // 5. Sample-by-Sample 48 kHz Synthesis
  // ==========================================================================
  const lrQ1 = 0.5411961, lrQ2 = 1.3065630;
  const c1 = makeBiquadLpHp(P.silkFreq, sr, lrQ1);
  const c2 = makeBiquadLpHp(P.silkFreq, sr, lrQ2);
  const lrLpState = new Float64Array(16);
  const lrHpState = new Float64Array(16);
  const silkHpState = new Float64Array(16);

  const ap1 = makeAllpass(780.0, sr, 0.65);
  const ap2 = makeAllpass(2150.0, sr, 0.65);
  const apState = new Float64Array(8);

  const farFieldHp = makeBiquadLpHp(480.0, sr, 0.7071);
  const farHpState = new Float64Array(4);
  const sJetHp = makeBiquadLpHp(3700.0, sr, 0.7071);
  const sJetHpState = new Float64Array(4);
  const shJetHp = makeBiquadLpHp(2100.0, sr, 0.7071);
  const shJetHpState = new Float64Array(4);
  const burstHp = makeBiquadLpHp(520.0, sr, 0.7071);
  const burstHpState = new Float64Array(4);
  const velvetAirLp = makeBiquadLpHp(10200.0, sr, 0.7071);
  const airLpState = new Float64Array(4);
  const consLpState = new Float64Array(4);

  // 5 Subtle Sober Biquad Sections:
  //   0..1: Nasal-only velar warmth (<= 2.2 dB strictly adjacent to ん/ま/な; 0.0 dB everywhere else!)
  //   2..4: Upper-timbre (> 3.2 kHz ONLY, <= 3.2 dB) speaker's ring (3.35k), piriform zero (4.35-5.15k), lip air (6.5k)
  const cascCoeffs = new Float64Array(5 * 5);
  const cascState = new Float64Array(5 * 4);
  for (let s = 0; s < 5; s++) setPeakingCoeffs(cascCoeffs, s, 3000.0, sr, 2.2, 0.0);

  const loY1 = new Float64Array(3), loY2 = new Float64Array(3);
  const pY1 = new Float64Array(6), pY2 = new Float64Array(6);
  const consY1 = new Float64Array(8), consY2 = new Float64Array(8);
  const vbarY1 = new Float64Array(1), vbarY2 = new Float64Array(1);
  const chestY1 = new Float64Array(1), chestY2 = new Float64Array(1);
  let nasY1 = 0.0, nasY2 = 0.0, nasCulY1 = 0.0, nasCulY2 = 0.0;

  const tiltDeltaDb = clamp(P.tiltDbPerOct - -6.0, -6.5, 4.0);
  const hfTiltScale = Math.pow(10.0, (tiltDeltaDb * 1.85) / 20.0);
  const consSoftTilt = tiltDeltaDb < -1.5 ? Math.pow(10.0, (tiltDeltaDb * 0.24) / 20.0) : 1.0;
  const consTiltScale = (0.44 + 0.56 * Math.min(1.12, hfTiltScale)) * consSoftTilt;
  const burstTiltMatch = tiltDeltaDb < -1.5 ? Math.pow(10.0, (tiltDeltaDb * 0.62) / 20.0) : 1.0;

  const silkAirLin = Math.pow(10.0, P.silkAirDb / 20.0);
  const pauseFloorLin = Math.pow(10.0, P.pauseFloorDb / 20.0) * 0.96;
  const aAtk = 1.0 - Math.exp(-1.0 / (Math.max(3.5, P.softAttackMs) * 0.001 * sr));
  const aRel = 1.0 - Math.exp(-1.0 / (0.022 * sr));

  let smoothVoiced = 0.0;
  let smoothEff = 0.0;
  let phase = 0.0;
  let cycleParity = 0;
  let jitCur = 0.0, shimCur = 0.0, jitTarget = 0.0, shimTarget = 0.0;
  let prevWn = 0.0;
  let prevHarmIn = 0.0;
  let prevSilkIn = 0.0;
  let prevAspirIn = 0.0;

  const stepLpResonator = (x, fHz, bwHz, idx, arr1, arr2) => {
    const r = Math.exp((-Math.PI * bwHz) / sr);
    const w0 = (2.0 * Math.PI * fHz) / sr;
    const a1 = 2.0 * r * Math.cos(w0);
    const a2 = -r * r;
    const g = 1.0 - a1 - a2;
    const y = g * x + a1 * arr1[idx] + a2 * arr2[idx];
    arr2[idx] = arr1[idx];
    arr1[idx] = y;
    return y;
  };

  const stepUnityPeakResonator = (xDiff, fHz, bwHz, idx, arr1, arr2) => {
    const r = Math.exp((-Math.PI * bwHz) / sr);
    const w0 = (2.0 * Math.PI * fHz) / sr;
    const a1 = 2.0 * r * Math.cos(w0);
    const a2 = -r * r;
    const g = (1.0 - r) * Math.max(0.22, Math.sin(w0));
    const y = g * xDiff + a1 * arr1[idx] + a2 * arr2[idx];
    arr2[idx] = arr1[idx];
    arr1[idx] = y;
    return y;
  };

  const ts = P.tractScale;

  for (let n = 0; n < N; n++) {
    const tSec = n / sr;
    const cPos = tSec * CTRL_HZ;
    const c0 = clamp(cPos | 0, 0, nCtrl - 2);
    const cf = cPos - c0;
    const om = 1.0 - cf;

    const mPos = tSec * MS_HZ;
    const m0 = clamp(mPos | 0, 0, nMs - 2);
    const mf = mPos - m0;
    const mom = 1.0 - mf;

    const oralOpen = msOralOpen[m0] * mom + msOralOpen[m0 + 1] * mf;
    const voiceBarMix = msVoiceBar[m0] * mom + msVoiceBar[m0 + 1] * mf;
    const nasMix = msNasalMix[m0] * mom + msNasalMix[m0 + 1] * mf;
    const nasCulHz = msNasalZeroHz[m0] * mom + msNasalZeroHz[m0 + 1] * mf;
    const tractAspir = msTractAspir[m0] * mom + msTractAspir[m0 + 1] * mf;
    const sibSAmp = msSibS[m0] * mom + msSibS[m0 + 1] * mf;
    const sibShAmp = msSibSh[m0] * mom + msSibSh[m0 + 1] * mf;
    const fricPalAmp = msFricPal[m0] * mom + msFricPal[m0 + 1] * mf;
    const fricPalHz = msFricPalFreq[m0] * mom + msFricPalFreq[m0 + 1] * mf;
    const burstAmp = msBurstAmp[m0] * mom + msBurstAmp[m0 + 1] * mf;
    const vFricMod = msVoicedFricMod[m0] * mom + msVoicedFricMod[m0 + 1] * mf;
    const cf0St = msCf0St[m0] * mom + msCf0St[m0 + 1] * mf;

    const f0Base = (smF0[c0] * om + smF0[c0 + 1] * cf) * (cf0St !== 0.0 ? Math.pow(2.0, cf0St / 12.0) : 1.0);
    const tVoiced = ctrlVoiced[c0] * om + ctrlVoiced[c0 + 1] * cf;
    const tEff = ctrlEffort[c0] * om + ctrlEffort[c0 + 1] * cf;
    const edge = smEdge[c0] * om + smEdge[c0 + 1] * cf;
    const openA = smOpenA[c0] * om + smOpenA[c0 + 1] * cf;

    const nasTouch = (smNasalTouch[c0] * om + smNasalTouch[c0 + 1] * cf) * (1.0 - nasMix);
    const larRing  = smLarynxRing[c0] * om + smLarynxRing[c0 + 1] * cf;
    const atrPir   = smAtrPir[c0] * om + smAtrPir[c0 + 1] * cf;
    const lipAir   = smLipAir[c0] * om + smLipAir[c0 + 1] * cf;

    const effAtk = tVoiced > smoothVoiced ? aAtk : (oralOpen < 0.25 && tVoiced < 0.1 ? 0.012 : aRel);
    smoothVoiced += effAtk * (tVoiced - smoothVoiced);
    smoothEff += (tEff > smoothEff ? aAtk : aRel) * (tEff - smoothEff);

    const wn = rng();
    const velvetWn = 0.74 * wn + 0.26 * prevWn;
    prevWn = wn;
    const farAir = stepBiquad(
      velvetWn,
      farFieldHp.hpB0,
      farFieldHp.hpB1,
      farFieldHp.hpB0,
      farFieldHp.a1,
      farFieldHp.a2,
      farHpState,
      0
    );

    const tsuyaGloss = clamp(P.tsuyaGloss ?? 0.0, 0.0, 1.5);
    let f0Mod = 1.0 + jitCur;
    if (tsuyaGloss > 1e-3) {
      // 有機的な遅延マイクロビブラート（2周波のゆらぎ、定常部〜余韻にだけそっと乗る）
      const tSec = n / sr;
      const vibGate = smoothVoiced * clamp((smoothEff - 0.35) * 1.4, 0.0, 1.0);
      const vibSemi = 0.14 * tsuyaGloss * vibGate * (0.65 * Math.sin(2.0 * Math.PI * 5.25 * tSec) + 0.35 * Math.sin(2.0 * Math.PI * 3.7 * tSec));
      f0Mod *= Math.pow(2.0, vibSemi / 12.0);
    }
    const f0Inst = clamp(f0Base * f0Mod, 75.0, 720.0);
    phase += f0Inst / sr;
    if (phase >= 1.0) {
      phase -= 1.0;
      cycleParity ^= 1;
      const jitAmp = 0.0092 + 0.048 * edge;
      const shimAmp = 0.0110 + 0.160 * edge;
      jitTarget = rng() * jitAmp;
      shimTarget = rng() * shimAmp;
    }
    jitCur += 0.16 * (jitTarget - jitCur);
    shimCur += 0.15 * (shimTarget - shimCur);

    const creakyEdge = clamp(P.creakyEdge ?? 0.0, 0.0, 1.5);
    const chestBloom = clamp(P.chestBloom ?? 0.0, 0.0, 1.5);
    const edgeRdBoost = P.edgeRdBoost ?? 0.26;
    // 艶の動的Rdコントラスト: 母音の芯(smoothEff高・edge低)でキュッと締まって張りが出て、語尾(edge高)で吐息へほどける
    const coreTight = tsuyaGloss > 1e-3 ? clamp((smoothEff - 0.68) * 3.0, 0.0, 1.0) * (1.0 - edge) : 0.0;
    const rdInst = clamp(
      P.rdCore - 0.22 * tsuyaGloss * coreTight + edgeRdBoost * edge + 0.15 * (1.0 - smoothEff),
      LF_RD_MIN,
      LF_RD_MAX
    );
    // 語尾の極薄声帯粘り（エッジボイス手前の濡れた2周期ゆらぎ）
    const creakMod = creakyEdge > 1e-3 && edge > 0.30
      ? 1.0 + (cycleParity ? 1.0 : -1.0) * 0.075 * creakyEdge * clamp((edge - 0.30) / 0.70, 0.0, 1.0)
      : 1.0;
    let lfSig = sampleLfTable(lfTab, rdInst, phase) * (1.0 + shimCur) * creakMod * smoothVoiced * smoothEff;

    lfSig = stepBiquad(lfSig, ap1.b0, ap1.b1, 1.0, ap1.a1, ap1.a2, apState, 0);
    lfSig = stepBiquad(lfSig, ap2.b0, ap2.b1, 1.0, ap2.a1, ap2.a2, apState, 1);

    // LR8 Crystal-to-Silk Crossover (-48 dB/oct!)
    let crystalLo = lfSig;
    crystalLo = stepBiquad(crystalLo, c1.lpB0, c1.lpB1, c1.lpB0, c1.a1, c1.a2, lrLpState, 0);
    crystalLo = stepBiquad(crystalLo, c2.lpB0, c2.lpB1, c2.lpB0, c2.a1, c2.a2, lrLpState, 1);
    crystalLo = stepBiquad(crystalLo, c1.lpB0, c1.lpB1, c1.lpB0, c1.a1, c1.a2, lrLpState, 2);
    crystalLo = stepBiquad(crystalLo, c2.lpB0, c2.lpB1, c2.lpB0, c2.a1, c2.a2, lrLpState, 3);

    let lfHi = lfSig;
    lfHi = stepBiquad(lfHi, c1.hpB0, c1.hpB1, c1.hpB0, c1.a1, c1.a2, lrHpState, 0);
    lfHi = stepBiquad(lfHi, c2.hpB0, c2.hpB1, c2.hpB0, c2.a1, c2.a2, lrHpState, 1);
    lfHi = stepBiquad(lfHi, c1.hpB0, c1.hpB1, c1.hpB0, c1.a1, c1.a2, lrHpState, 2);
    lfHi = stepBiquad(lfHi, c2.hpB0, c2.hpB1, c2.hpB0, c2.a1, c2.a2, lrHpState, 3);

    const openEnv = phase < 0.62 ? 0.60 + 0.74 * Math.sin((Math.PI * phase) / 0.62) : 0.36;
    const e24OffsetGuard = tVoiced < 0.15 ? smoothVoiced : 1.0;
    const talkASilkLift = 1.0 + 0.24 * openA + 0.35 * tsuyaGloss * edge;
    let silkNoise =
      farAir *
      openEnv *
      silkAirLin *
      talkASilkLift *
      e24OffsetGuard *
      (0.66 + 0.56 * edge) *
      smoothVoiced *
      (0.50 + 0.50 * smoothEff);
    silkNoise = stepBiquad(silkNoise, c1.hpB0, c1.hpB1, c1.hpB0, c1.a1, c1.a2, silkHpState, 0);
    silkNoise = stepBiquad(silkNoise, c2.hpB0, c2.hpB1, c2.hpB0, c2.a1, c2.a2, silkHpState, 1);
    silkNoise = stepBiquad(silkNoise, c1.hpB0, c1.hpB1, c1.hpB0, c1.a1, c1.a2, silkHpState, 2);
    silkNoise = stepBiquad(silkNoise, c2.hpB0, c2.hpB1, c2.hpB0, c2.a1, c2.a2, silkHpState, 3);

    let f1 = smF[0][c0] * om + smF[0][c0 + 1] * cf;
    let f2 = smF[1][c0] * om + smF[1][c0 + 1] * cf;
    let f3 = smF[2][c0] * om + smF[2][c0 + 1] * cf;
    const f4 = smF[3][c0] * om + smF[3][c0 + 1] * cf;
    const f5 = smF[4][c0] * om + smF[4][c0 + 1] * cf;

    const lw = msLocW[m0] * mom + msLocW[m0 + 1] * mf;
    if (lw > 1e-3) {
      const lf1 = msLocF1[m0] * mom + msLocF1[m0 + 1] * mf;
      const lf2 = msLocF2[m0] * mom + msLocF2[m0 + 1] * mf;
      const lf3 = msLocF3[m0] * mom + msLocF3[m0 + 1] * mf;
      f1 = f1 * (1.0 - lw) + lf1 * lw;
      f2 = f2 * (1.0 - lw) + lf2 * lw;
      f3 = f3 * (1.0 - lw) + lf3 * lw;
    }

    const bwGloss = 1.0 + 0.17 * tsuyaGloss;
    const b1 = (smBw[0][c0] * om + smBw[0][c0 + 1] * cf) * bwGloss;
    const b2 = (smBw[1][c0] * om + smBw[1][c0 + 1] * cf) * bwGloss;
    const b3 = smBw[2][c0] * om + smBw[2][c0 + 1] * cf;
    const b4 = smBw[3][c0] * om + smBw[3][c0 + 1] * cf;
    const b5 = smBw[4][c0] * om + smBw[4][c0 + 1] * cf;

    // Update 5 subtle, sober studio-grade nuances (0 dB mid-band honk; <= 4.2 dB > 3.3 kHz mouth space)
    if (vr > 1e-3 && (n & 7) === 0) {
      const vrEdgeSafe = vr * (1.0 - 0.65 * edge);
      // Nasal-only gentle anticipation/carryover (max +1.8 / -2.2 dB strictly next to ん/ま/な; 0.0 dB elsewhere!)
      setPeakingCoeffs(cascCoeffs, 0, 340.0 * ts, sr, 2.0,  1.8 * vr * nasTouch);
      setPeakingCoeffs(cascCoeffs, 1, 940.0 * ts, sr, 2.2, -2.2 * vr * nasTouch);
      // > 3.3 kHz 3D mouth space: pitch-coupled 3.42 kHz speaker's ring, moving 4.28..5.22 kHz piriform notch, 8.4 kHz Flanagan lip-aperture radiation
      const glossRingLift = 1.8 * tsuyaGloss * coreTight;
      setPeakingCoeffs(cascCoeffs, 2, (3420.0 + 130.0 * larRing) * ts, sr, 2.4, (3.4 * vrEdgeSafe * larRing) + glossRingLift);
      setPeakingCoeffs(cascCoeffs, 3, (4750.0 - 470.0 * atrPir) * ts, sr, 3.0, -4.2 * Math.min(1.1, vrEdgeSafe));
      setPeakingCoeffs(cascCoeffs, 4, (8350.0 + 450.0 * lipAir) * ts, sr, 1.8, (3.6 + 1.2 * tsuyaGloss * coreTight) * vrEdgeSafe * (0.65 * lipAir + 0.35 * openA));
    }

    let crystalShaped = crystalLo;
    if (vr > 1e-3 && nasTouch > 1e-3) {
      crystalShaped = stepPeakingCascade(crystalShaped, cascCoeffs, cascState, 0);
      crystalShaped = stepPeakingCascade(crystalShaped, cascCoeffs, cascState, 1);
    }

    const aspirSrc = tractAspir > 1e-4 ? farAir * tractAspir * 0.28 : 0.0;
    const aspirDiff = aspirSrc - 0.75 * prevAspirIn;
    prevAspirIn = aspirSrc;

    // A. Undifferentiated Oral Crystal Cascade (F1 -> F2 -> F3) gated by oralOpen!
    let oralLo = crystalShaped + aspirSrc * 0.55;
    oralLo = stepLpResonator(oralLo, f1, b1, 0, loY1, loY2);
    oralLo = stepLpResonator(oralLo, f2, b2, 1, loY1, loY2);
    oralLo = stepLpResonator(oralLo, f3, b3, 2, loY1, loY2);

    // B. Constructive Cascade-Aligned Upper Formants & Silk Sheen (F2..F5)
    const adductionGain = 0.36 + 1.18 * Math.pow(clamp(smoothEff, 0.0, 1.15), 1.55);
    const harmIn = (0.95 * crystalLo + 1.65 * lfHi) * adductionGain + aspirDiff * 1.45;
    const harmDiff = harmIn - 0.86 * prevHarmIn;
    prevHarmIn = harmIn;

    const silkIn = 2.65 * silkNoise + aspirDiff * 1.10;
    const silkDiff = silkIn - 0.82 * prevSilkIn;
    prevSilkIn = silkIn;

    const p2 = stepUnityPeakResonator(harmDiff, f2, b2 * 0.95, 0, pY1, pY2);
    const p3 = stepUnityPeakResonator(harmDiff + 0.90 * silkDiff, f3, b3, 1, pY1, pY2);
    const p4 = stepUnityPeakResonator(0.64 * harmDiff + 1.08 * silkDiff, f4, b4, 2, pY1, pY2);
    const p5 = stepUnityPeakResonator(0.42 * harmDiff + 1.14 * silkDiff, f5, b5, 3, pY1, pY2);
    const f6 = (6220.0 + 380.0 * lipAir + 140.0 * larRing) * ts;
    const f7 = (7920.0 + 440.0 * lipAir - 210.0 * atrPir) * ts;
    const p6 = vr > 1e-3 ? stepUnityPeakResonator(0.30 * harmDiff + 0.85 * silkDiff, f6, 460.0, 4, pY1, pY2) : 0.0;
    const p7 = vr > 1e-3 ? stepUnityPeakResonator(0.22 * harmDiff + 0.70 * silkDiff, f7, 580.0, 5, pY1, pY2) : 0.0;
    const upperHarmPresence = Math.min(1.0, vr) * (0.65 + 0.35 * clamp(0.5 + 0.5 * lipAir, 0.0, 1.0));

    const aGainP2 = 1.35 * (1.0 + 0.18 * openA);
    const aGainP4 = 1.38 * (1.0 + 0.20 * openA);
    const oralNorm = 0.88 * (1.0 - 0.07 * openA);

    let upperRaw = -aGainP2 * p2 + hfTiltScale * (2.10 * p3 - aGainP4 * p4 + 0.56 * p5 - 0.34 * upperHarmPresence * p6 + 0.24 * upperHarmPresence * p7);
    if (vr > 1e-3) {
      upperRaw = stepPeakingCascade(upperRaw, cascCoeffs, cascState, 2);
      upperRaw = stepPeakingCascade(upperRaw, cascCoeffs, cascState, 3);
      upperRaw = stepPeakingCascade(upperRaw, cascCoeffs, cascState, 4);
    }

    const upperOut = stepBiquad(
      upperRaw,
      velvetAirLp.lpB0,
      velvetAirLp.lpB1,
      velvetAirLp.lpB0,
      velvetAirLp.a1,
      velvetAirLp.a2,
      airLpState,
      0
    );

    const oralLoGate = oralOpen * (0.35 + 0.65 * oralOpen);
    const oralHiGate = oralOpen * oralOpen;
    let voicedOut = oralNorm * oralLo * oralLoGate + 2.15 * upperOut * oralHiGate;

    if (chestBloom > 1e-3) {
      const yChest = stepLpResonator(crystalLo, 230.0, 145.0, 0, chestY1, chestY2);
      voicedOut += yChest * 0.24 * chestBloom * oralLoGate;
    }

    if (voiceBarMix > 1e-3) {
      const yVb = stepLpResonator(crystalLo, 215.0, 145.0, 0, vbarY1, vbarY2);
      voicedOut += yVb * voiceBarMix * 0.34;
    }

    if (nasMix > 1e-3) {
      const rN = Math.exp((-Math.PI * 155.0) / sr);
      const wN = (2.0 * Math.PI * 270.0) / sr;
      const a1N = 2.0 * rN * Math.cos(wN), a2N = -rN * rN;
      const yN = (1.0 - a1N - a2N) * crystalLo + a1N * nasY1 + a2N * nasY2;
      nasY2 = nasY1;
      nasY1 = yN;

      const rC = Math.exp((-Math.PI * 320.0) / sr);
      const wC = (2.0 * Math.PI * clamp(nasCulHz, 650.0, 2600.0)) / sr;
      const a1C = 2.0 * rC * Math.cos(wC), a2C = -rC * rC;
      const yCul = (1.0 - rC) * crystalLo + a1C * nasCulY1 + a2C * nasCulY2;
      nasCulY2 = nasCulY1;
      nasCulY1 = yCul;

      voicedOut += (0.54 * yN - 0.16 * yCul) * nasMix;
    }

    // C. High-Precision Obstacle-Jet Sibilants, Palatal/Bilabial Fricatives & Plosive Release Bursts!
    let rawCons = 0.0;
    const glotMod = vFricMod > 0.05 ? 1.0 - vFricMod + vFricMod * (0.42 + 0.78 * openEnv) : 1.0;

    if (sibSAmp > 1e-4) {
      const sJet = stepBiquad(
        wn,
        sJetHp.hpB0,
        sJetHp.hpB1,
        sJetHp.hpB0,
        sJetHp.a1,
        sJetHp.a2,
        sJetHpState,
        0
      );
      const s1 = stepUnityPeakResonator(sJet, 5650.0, 1450.0, 0, consY1, consY2);
      const s2 = stepUnityPeakResonator(sJet, 7450.0, 1650.0, 1, consY1, consY2);
      rawCons += (0.62 * s1 + 0.85 * s2) * sibSAmp * glotMod * 1.95;
    }

    if (sibShAmp > 1e-4) {
      const shJet = stepBiquad(
        velvetWn,
        shJetHp.hpB0,
        shJetHp.hpB1,
        shJetHp.hpB0,
        shJetHp.a1,
        shJetHp.a2,
        shJetHpState,
        0
      );
      const sh1 = stepUnityPeakResonator(shJet, 2880.0, 980.0, 2, consY1, consY2);
      const sh2 = stepUnityPeakResonator(shJet, 4480.0, 1350.0, 3, consY1, consY2);
      rawCons += (0.82 * sh1 + 0.68 * sh2) * sibShAmp * glotMod * 1.85;
    }

    if (fricPalAmp > 1e-4) {
      const fp1 = stepUnityPeakResonator(farAir, fricPalHz, 1050.0, 4, consY1, consY2);
      const fp2 = stepUnityPeakResonator(farAir, clamp(fricPalHz * 1.55, 2200.0, 5800.0), 1300.0, 5, consY1, consY2);
      rawCons += (0.78 * fp1 + 0.45 * fp2) * fricPalAmp * 1.65;
    }

    if (burstAmp > 1e-4) {
      const bNoise = stepBiquad(
        wn,
        burstHp.hpB0,
        burstHp.hpB1,
        burstHp.hpB0,
        burstHp.a1,
        burstHp.a2,
        burstHpState,
        0
      );
      const bf1 = msBurstF1[m0] * mom + msBurstF1[m0 + 1] * mf;
      const bf2 = msBurstF2[m0] * mom + msBurstF2[m0 + 1] * mf;
      const bbw = msBurstBw[m0] * mom + msBurstBw[m0 + 1] * mf;
      const b1Out = stepUnityPeakResonator(bNoise, bf1, bbw, 6, consY1, consY2);
      const b2Out = stepUnityPeakResonator(bNoise, bf2, bbw * 1.25, 7, consY1, consY2);
      rawCons += (0.85 * b1Out + 0.60 * b2Out) * burstAmp * burstTiltMatch * 2.35;
    }

    let consOut = 0.0;
    if (Math.abs(rawCons) > 1e-8 || Math.abs(consLpState[2]) > 1e-8) {
      consOut = stepBiquad(
        rawCons * consTiltScale,
        velvetAirLp.lpB0,
        velvetAirLp.lpB1,
        velvetAirLp.lpB0,
        velvetAirLp.a1,
        velvetAirLp.a2,
        consLpState,
        0
      );
    }

    const roomAir = farAir * pauseFloorLin * 2.35;
    out[n] = voicedOut * 0.54 + consOut + roomAir;
  }

  let maxAbs = 1e-6;
  const hist = new Uint32Array(256);
  for (let i = 0; i < N; i++) {
    const a = Math.abs(out[i]);
    if (a > maxAbs) maxAbs = a;
  }
  for (let i = 0; i < N; i++) {
    const b = Math.min(255, Math.floor((Math.abs(out[i]) / maxAbs) * 255));
    hist[b]++;
  }
  let acc = 0;
  const targetCnt = Math.floor(N * 0.9985);
  let p998Bin = 255;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= targetCnt) {
      p998Bin = Math.max(32, b);
      break;
    }
  }
  const refPeak = maxAbs * (p998Bin / 255.0);
  const gain = 0.74 / Math.max(1e-6, refPeak);
  const fade = Math.min(Math.round(0.015 * sr), N >> 3);
  for (let i = 0; i < N; i++) {
    let w = 1.0;
    if (i < fade) w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
    else if (N - 1 - i < fade) w = 0.5 - 0.5 * Math.cos((Math.PI * (N - 1 - i)) / fade);
    const v = out[i] * gain * w;
    out[i] = Math.abs(v) > 0.82 ? Math.sign(v) * (0.82 + 0.16 * Math.tanh((Math.abs(v) - 0.82) / 0.16)) : v;
  }

  return {
    samples: out,
    sr,
    sampleRate: sr,
    preset: presetKey,
    wav: encodeWav(out, sr),
  };
}
