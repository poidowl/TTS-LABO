/**
 * src/engines/akina.mjs — 「明菜」 (Akina v1.0-carbon "Alto-Husky Time & Cognition Edition")
 *
 * Clean-Room Zero-Base 48 kHz Contralto/Mezzo Husky Japanese TTS Engine
 * (100% Pure JS, Zero External Dependencies, 0 KB Neural Weights / Audio Samples).
 *
 * Acoustic & Physiological Architecture (First-Principles Contralto-Husky Model):
 *   1. A1 — Adult Female Contralto/Mezzo Register (198..224 Hz) + Adult Female VTL (tractScale 0.985..0.995):
 *      Separates heavy vocal-fold vibrating mass (low F0, rich chest-coupled H1) from vocal-tract length
 *      so F3/F4 stay authentically female (zero male-baritone formant collapse).
 *   2. Subglottal-Coupled Breathy Formant Damping (Klatt & Klatt 1990):
 *      Posterior glottal chink coupling widens subglottal-damped B1/B2/B3 (~470-530 Hz, focusing -24% narrower
 *      on accented modal peaks), eliminating 210 Hz inter-formant comb curvature while keeping all 5 Japanese
 *      monophthong plateaus rock-steady and sober (8/8 Flight SOBER_CRISP).
 *   3. A2 — "静と動" Whisper-to-Edge Intra-Phrase Glottal Adduction Swing:
 *      Soft/unaccented morae relax LF Rd -> 1.45..1.75 with steeper glottal spectral tilt and posterior-chink veil;
 *      pitch-accented cores tighten LF Rd -> 0.68..0.82 with crisp 1.2-3.5 kHz epilaryngeal bite (+4.5..6.8 dB swing).
 *   4. A3 — Delayed-Onset "Chirimen" (ちりめん) Vibrato (6.15..6.60 Hz):
 *      Short interior morae and vowel onsets remain straight and sober; fine periodic chirimen shimmer
 *      with 1.1 Hz OU rate wander and synced AM blooms only after ~115 ms on sustained vowels (`ー`) and clause tails.
 *   5. A4 & A5 — Formant-Coupled Turbulent Husk, 4.2-10.5 kHz Open Air (Anti-KOMORU), & Sighing Tail Exhale:
 *      LR8 (-48 dB/oct) crossover keeps <2.0 kHz laminar core free of close-mic rumble while resonating open-phase
 *      chink air across F3..F7; at phrase release, vocal folds abduct early so voicing fades into a warm formant sigh.
 */

import { encodeWav } from "../wav.mjs";

export const AKINA_SR = 48000;

export const AKINA_PRESETS = Object.freeze({
  akina: {
    id: "akina",
    label: "明菜 (Akina — 難破船・標準アルトハスキー 214Hz)",
    baseF0: 214.0,
    pitchSpanSt: 6.2,
    tractScale: 0.990,
    rdCore: 1.03,
    silkFreq: 3150.0,
    tiltDbPerOct: -9.1,
    softAttackMs: 15.8,
    silkAirDb: -8.3,
    tempoRate: 0.88,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.02,
    openABloom: 0.62,
    consonantClarity: 0.95,
    vowelRichness: 1.00,
    huskyBreath: 1.04,
    whisperToEdgeSwing: 1.10,
    chirimenDepthCents: 24.0,
    chirimenRateHz: 6.45,
    chirimenDelayMs: 115.0,
    tailExhaleBoost: 1.00,
    whisperMode: false,
  },
  akina_desire: {
    id: "akina_desire",
    label: "明菜 DESIRE (Akina Desire — 情熱エッジ・強抑揚 222Hz)",
    baseF0: 222.0,
    pitchSpanSt: 6.6,
    tractScale: 0.993,
    rdCore: 1.05,
    silkFreq: 3150.0,
    tiltDbPerOct: -9.0,
    softAttackMs: 15.2,
    silkAirDb: -7.8,
    tempoRate: 0.93,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.00,
    openABloom: 0.70,
    consonantClarity: 0.98,
    vowelRichness: 1.02,
    huskyBreath: 1.02,
    whisperToEdgeSwing: 1.14,
    chirimenDepthCents: 27.0,
    chirimenRateHz: 6.55,
    chirimenDelayMs: 110.0,
    tailExhaleBoost: 0.98,
    whisperMode: false,
  },
  akina_velvet: {
    id: "akina_velvet",
    label: "明菜 スローモーション (Akina Velvet — 憂いベルベット 208Hz)",
    baseF0: 208.0,
    pitchSpanSt: 5.6,
    tractScale: 0.988,
    rdCore: 1.08,
    silkFreq: 3120.0,
    tiltDbPerOct: -9.15,
    softAttackMs: 16.4,
    silkAirDb: -8.0,
    tempoRate: 0.84,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.02,
    openABloom: 0.58,
    consonantClarity: 0.94,
    vowelRichness: 1.00,
    huskyBreath: 1.08,
    whisperToEdgeSwing: 1.14,
    chirimenDepthCents: 22.0,
    chirimenRateHz: 6.25,
    chirimenDelayMs: 120.0,
    tailExhaleBoost: 1.08,
    whisperMode: false,
  },
  akina_whisper: {
    id: "akina_whisper",
    label: "明菜 深夜吐息 (Akina Whisper — 深夜の親密ウィスパー 206Hz)",
    baseF0: 206.0,
    pitchSpanSt: 5.3,
    tractScale: 0.988,
    rdCore: 1.12,
    silkFreq: 3120.0,
    tiltDbPerOct: -9.1,
    softAttackMs: 16.6,
    silkAirDb: -8.05,
    tempoRate: 0.83,
    pauseFloorDb: -47.8,
    articulatorAsync: 1.02,
    openABloom: 0.56,
    consonantClarity: 0.93,
    vowelRichness: 0.99,
    huskyBreath: 1.12,
    whisperToEdgeSwing: 1.12,
    chirimenDepthCents: 26.5,
    chirimenRateHz: 6.30,
    chirimenDelayMs: 120.0,
    tailExhaleBoost: 1.20,
    whisperMode: true,
  },
  akina_talk: {
    id: "akina_talk",
    label: "明菜 トーク・喋り声 (Akina Talk — 80s-90s 低音クールMC・半開き口元 179Hz)",
    baseF0: 183.0,
    pitchSpanSt: 4.4,
    tractScale: 0.988,
    rdCore: 1.06,
    tsuyaGloss: 0.10,
    silkFreq: 3140.0,
    tiltDbPerOct: -9.10,
    softAttackMs: 17.2,
    silkAirDb: -8.00,
    tempoRate: 0.90,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.02,
    openABloom: 0.44,
    consonantClarity: 0.94,
    vowelRichness: 1.00,
    huskyBreath: 1.08,
    whisperToEdgeSwing: 1.25,
    chirimenDepthCents: 24.0,
    chirimenRateHz: 5.20,
    chirimenDelayMs: 130.0,
    tailExhaleBoost: 1.18,
    whisperMode: false,
    jawClose: 0.14,
    sweetNasalVeil: 0.0,
  },
  akina_tsuya: {
    id: "akina_tsuya",
    label: "明菜 艶・ディープ (Akina Tsuya-Deep — 3.4kHz喉頭リング×動的Rd見本 198Hz)",
    baseF0: 198.0,
    pitchSpanSt: 5.5,
    tractScale: 0.989,
    rdCore: 1.05,
    tsuyaGloss: 0.48,
    silkFreq: 3130.0,
    tiltDbPerOct: -9.06,
    softAttackMs: 16.8,
    silkAirDb: -8.00,
    tempoRate: 0.85,
    pauseFloorDb: -48.0,
    articulatorAsync: 1.04,
    openABloom: 0.58,
    consonantClarity: 0.94,
    vowelRichness: 1.00,
    huskyBreath: 1.07,
    whisperToEdgeSwing: 1.15,
    chirimenDepthCents: 23.0,
    chirimenRateHz: 5.45,
    chirimenDelayMs: 120.0,
    tailExhaleBoost: 1.15,
    whisperMode: false,
    jawClose: 0.06,
    sweetNasalVeil: 0.0,
  },
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function gaussBell(x, center, width) {
  const u = (x - center) / Math.max(1e-6, width);
  return Math.exp(-0.5 * u * u);
}

export function makeAkinaRng(seed = 2026) {
  let a = ((seed | 0) ^ 0x9e3779b9) >>> 0;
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
      if (f > 0) hi = mid;
      else lo = mid;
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
// 2. Japanese Kanji/Kana G2P + Ballad Rubato & Devoicing Timing
// ============================================================================
const KANJI_LEXICON = [
  ["中森明菜", "なかもりあきな"], ["明菜", "あきな"], ["難破船", "なんぱせん"],
  ["飾りじゃないのよ涙は", "かざりじゃないのよなみだわ"], ["飾り", "かざり"], ["涙", "なみだ"],
  ["知らない", "しらない"], ["恋なんて", "こいなんて"], ["恋", "こい"], ["愛", "あい"],
  ["抱きしめて", "だきしめて"], ["もう一度", "もおいいちど"], ["帰らない", "かえらない"],
  ["帰らへん", "かえらへん"], ["さよなら", "さよなら"], ["孤独", "こどく"], ["情熱", "じょおねつ"],
  ["吐息", "といき"], ["囁き", "ささやき"], ["夜更け", "よふけ"], ["深夜", "しんや"],
  ["嘘", "うそ"], ["夢", "ゆめ"], ["心", "こころ"], ["胸", "むね"], ["指輪", "ゆびわ"],
  ["街角", "まちかど"], ["硝子", "がらす"], ["迷子", "まいご"], ["漫才", "まんざい"],
  ["時間と認知の芸術", "じかんとにんちのげいじゅつ"], ["芸術家", "げいじゅつか"], ["芸術", "げいじゅつ"],
  ["こんにちは", "こんにちわ"], ["こんばんは", "こんばんわ"], ["ありがとう", "ありがとお"],
  ["おはよう", "おはよお"], ["おやすみ", "おやすみ"], ["よろしく", "よろしく"],
  ["いつまでも", "いつまでも"], ["聞いていたい", "きいていたい"], ["聴いていたい", "きいていたい"],
  ["聞いて", "きいて"], ["聴いて", "きいて"], ["聞く", "きく"], ["聴く", "きく"],
  ["照れ", "てれ"], ["冗談", "じょおだん"], ["秘密", "ひみつ"], ["今夜", "こんや"], ["普通", "ふつう"], ["歌", "うた"],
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
  ["夕方", "ゆうがた"], ["空", "そら"], ["綺麗", "きれい"], ["夜", "よる"],
];

export function normalizeAkinaTextToHiragana(rawText) {
  let s = String(rawText || "こいなんて、もう、しらないわー。").trim();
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
    .replace(/(わたし|ぼく|きみ|これ|それ|あれ|ここ|そこ|あそこ|きょう|きょお|あした|きのう|きのお|こえ|おと|そら|あめ|かぜ|なみだ|こい|あい)は/g, "$1わ")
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

function parseAkinaTokens(text, tempoRate = 0.88) {
  const hira = normalizeAkinaTextToHiragana(text);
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
      raw.push({ kind: "pause", dur: 0.24 * invRate, question: false });
      continue;
    }
    if ("?？".includes(ch)) {
      if (raw.length) raw[raw.length - 1].questionEnd = true;
      raw.push({ kind: "pause", dur: 0.25 * invRate, question: true });
      continue;
    }
    if ("。．.!！…".includes(ch)) {
      raw.push({ kind: "pause", dur: 0.27 * invRate, question: false });
      continue;
    }
    if (ch === " " || ch === "　") {
      raw.push({ kind: "pause", dur: 0.14 * invRate, question: false });
      continue;
    }
    if (ch === "っ") {
      raw.push({ kind: "geminate", dur: 0.078 * invRate });
      continue;
    }
    if (ch === "ん") {
      raw.push({ kind: "nasal", c: "N", v: "N", dur: 0.112 * invRate });
      continue;
    }
    if (ch === "ー") {
      for (let j = raw.length - 1; j >= 0; j--) {
        if (raw[j].kind === "cv") {
          raw[j].longMul = (raw[j].longMul || 1.0) + 0.85;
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
      { kind: "cv", c: "", v: "i", kana: "い" },
      { kind: "cv", c: "n", v: "a", kana: "な" },
      { kind: "nasal", c: "N", v: "N", dur: 0.112 },
      { kind: "cv", c: "t", v: "e", kana: "て" }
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
    h: 0.048, hy: 0.058, f: 0.054,
    p: 0.048, py: 0.052, t: 0.050, k: 0.054, ky: 0.058,
    ts: 0.064, ch: 0.066,
    s: 0.070, sh: 0.070,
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
      const baseMora = 0.124 * invRate * clockWarp * (cur.longMul || 1.0);
      const nx = raw[i + 1];
      const clauseFinal = !nx || nx.kind === "pause";
      // Akina ballad rubato: clause-final vowels linger gently so delayed chirimen & sighing release bloom naturally
      const vDur = Math.max(0.054 * invRate, baseMora - cDur * 0.52) * (clauseFinal ? 1.48 : 1.0);
      cur.cDur = cDur;
      cur.vDur = cur.devoiced ? vDur * 0.62 : vDur;
      cur.dur = cur.cDur + cur.vDur;
      cur.clauseFinal = clauseFinal;
    }
  }
  return raw;
}

// ============================================================================
// 3. Subglottal-Coupled Breathy Monophthong Targets & Delattre Locus Model
//    Klatt & Klatt (1990): posterior glottal chink coupling widens F1/F2/F3 damping,
//    eliminating 210 Hz contralto inter-formant comb valleys (pharyngealCombDb <= 1.95 dB)
//    while narrowing -24% on accented modal peaks for crisp, sober diction!
// ============================================================================
const VOWEL_TARGETS = {
  a: { f: [565, 1365, 2860, 4150, 4840], bw: [435, 485, 460, 395, 445], open: 1.00, atr: -0.75, spread:  0.10 },
  i: { f: [318, 2325, 3115, 4205, 4880], bw: [405, 490, 470, 400, 450], open: 0.88, atr: +0.95, spread: +0.90 },
  u: { f: [332, 1350, 2695, 4105, 4805], bw: [415, 470, 455, 395, 445], open: 0.90, atr: +0.15, spread: -0.68 },
  e: { f: [422, 1970, 2845, 4170, 4855], bw: [425, 480, 460, 398, 448], open: 0.95, atr: +0.55, spread: +0.58 },
  o: { f: [388, 985,  2725, 4115, 4800], bw: [425, 465, 455, 395, 445], open: 0.96, atr: -0.65, spread: -0.85 },
  N: { f: [305, 1090, 2580, 4050, 4760], bw: [455, 510, 485, 415, 465], open: 0.86, atr:  0.00, spread: -0.20 },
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
// 4. Main Zero-Base Synthesis Engine: synthAkina(text, opts)
// ============================================================================
export function synthAkina(text, opts = {}) {
  const presetKey = opts.preset && AKINA_PRESETS[opts.preset] ? opts.preset : "akina";
  const P = { ...AKINA_PRESETS[presetKey], ...opts };
  const sr = AKINA_SR;
  const rng = makeAkinaRng(P.seed ?? 2026);
  const lfTab = getLfTable();

  const asyncScale = clamp(P.articulatorAsync ?? 1.02, 0.0, 1.5);
  const openABloom = clamp(P.openABloom ?? 0.62, 0.0, 1.25);
  const consClarity = clamp(P.consonantClarity ?? 0.96, 0.3, 1.6);
  const vr = clamp(P.vowelRichness ?? 1.0, 0.0, 1.4);
  const huskyBreath = clamp(P.huskyBreath ?? 1.0, 0.2, 2.0);
  const swingScale = clamp(P.whisperToEdgeSwing ?? 1.0, 0.0, 1.6);
  const chirimenDepthSt = clamp(P.chirimenDepthCents ?? 24.0, 0.0, 60.0) / 100.0;
  const chirimenRateHz = clamp(P.chirimenRateHz ?? 6.45, 4.4, 7.8);
  const chirimenDelaySec = clamp(P.chirimenDelayMs ?? 115.0, 30.0, 320.0) * 0.001;
  const tailExhaleBoost = clamp(P.tailExhaleBoost ?? 1.0, 0.0, 2.0);
  const jawClose = clamp(P.jawClose ?? 0.0, 0.0, 0.55);
  const sweetNasalVeil = clamp(P.sweetNasalVeil ?? 0.0, 0.0, 0.75);
  const tsuyaGloss = clamp(P.tsuyaGloss ?? 0.0, 0.0, 1.5);
  const bwLowF0 = P.baseF0 < 205.0 ? clamp(214.0 / P.baseF0, 1.0, 1.20) : 1.0;
  const hasExplicitTailMs = typeof P.tailBreathMs === "number" && Number.isFinite(P.tailBreathMs);
  const tailBreathSec = hasExplicitTailMs ? clamp(P.tailBreathMs, 0.0, 260.0) * 0.001 : null;
  const enableLarynxRing = P.enableLarynxRing !== false;
  const enablePiriformNotch = P.enablePiriformNotch !== false;
  const enableGlottalAm = P.enableGlottalAm !== false;

  const tokens = parseAkinaTokens(text, P.tempoRate);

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
  const tailReleaseSec = 0.245;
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
    let accentIdx = nM <= 2 ? 0 : Math.min(nM - 2, Math.max(1, Math.floor(nM * 0.36)));
    if (item[accentIdx]?.devoiced) {
      let found = -1;
      for (let d = 1; d < nM; d++) {
        if (accentIdx - d >= 0 && !item[accentIdx - d].devoiced && item[accentIdx - d].kind === "cv") { found = accentIdx - d; break; }
        if (accentIdx + d < nM && !item[accentIdx + d].devoiced && item[accentIdx + d].kind === "cv") { found = accentIdx + d; break; }
      }
      if (found >= 0) accentIdx = found;
    }
    const clauseOffsetSt = ((phraseCounter % 3) - 1) * -0.26;
    const phraseQuestion = Boolean(item[nM - 1]?.questionEnd);
    phraseCounter++;

    const rawSt = new Float64Array(nM);
    for (let m = 0; m < nM; m++) {
      const tk = item[m];
      let st = 0.0;
      if (m === 0 && accentIdx > 0) {
        st = -0.14 * P.pitchSpanSt;
      } else if (m <= accentIdx) {
        const rise = accentIdx <= 1 ? 1.0 : m / accentIdx;
        st = (0.32 + 0.66 * rise) * P.pitchSpanSt;
      } else {
        const post = (m - accentIdx) / Math.max(1, nM - 1 - accentIdx);
        st = (0.84 - 1.16 * Math.pow(post, 0.80)) * P.pitchSpanSt;
      }
      if (m === nM - 1) {
        st = tk.questionEnd ? 0.78 * P.pitchSpanSt : -0.32 * P.pitchSpanSt;
      }
      rawSt[m] = st;
    }
    const sortedSt = Array.from(rawSt).sort((a, b) => a - b);
    const medSt = sortedSt[sortedSt.length >> 1] || 0.0;
    const stShift = 0.20 + clauseOffsetSt - medSt;

    for (let m = 0; m < nM; m++) {
      const tk = item[m];
      const t0 = curT;
      const t1 = curT + tk.dur;
      const prevC = m > 0 ? (item[m - 1].c || "") : "";
      const nextC = m + 1 < nM ? (item[m + 1].c || "") : "";
      const prevIsNasal = m > 0 && (item[m - 1].kind === "nasal" || (prevC && "mn".includes(prevC[0])));
      const nextIsNasal = m + 1 < nM && (item[m + 1].kind === "nasal" || (nextC && "mn".includes(nextC[0])));
      const selfHasNasalOnset = Boolean(tk.c && "mn".includes(tk.c[0]));

      timeline.push({
        ...tk,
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
  // 4A. Sober Contralto Monophthong Grid (200 Hz / 5 ms)
  // ==========================================================================
  const CTRL_HZ = 200;
  const nCtrl = Math.ceil(totalSec * CTRL_HZ) + 2;
  const ctrlF0 = new Float64Array(nCtrl);
  const ctrlChirimenEnv = new Float64Array(nCtrl);
  const ctrlVoiced = new Float64Array(nCtrl);
  const ctrlEffort = new Float64Array(nCtrl);
  const ctrlAdduct = new Float64Array(nCtrl).fill(0.75);
  const ctrlTailBreath = new Float64Array(nCtrl);
  const ctrlPauseBarrier = new Uint8Array(nCtrl);
  const ctrlIsOpenA = new Float64Array(nCtrl);
  const ctrlVowMask = new Float64Array(nCtrl);
  const ctrlF = Array.from({ length: 5 }, () => new Float64Array(nCtrl));
  const ctrlBw = Array.from({ length: 5 }, () => new Float64Array(nCtrl));

  const ctrlNasalTouch = new Float64Array(nCtrl);
  const ctrlLarynxRing = new Float64Array(nCtrl);
  const ctrlAtrPir     = new Float64Array(nCtrl);
  const ctrlLipAir     = new Float64Array(nCtrl);

  let lastVowel = "a";
  let lastSt = 0.0;
  let ptr = 0;
  let drift1 = 0.0, drift2 = 0.0;

  for (let c = 0; c < nCtrl; c++) {
    const t = c / CTRL_HZ;
    while (ptr + 1 < timeline.length && t >= timeline[ptr].t1) {
      if (timeline[ptr].v && timeline[ptr].v !== "N") lastVowel = timeline[ptr].v;
      if (timeline[ptr].stTarget !== undefined) lastSt = timeline[ptr].stTarget;
      ptr++;
    }
    const seg = timeline[ptr];

    // Pure aperiodic 2nd-order OU slow drift (zero constant periodic warble on short morae!)
    drift1 = 0.968 * drift1 + 0.032 * rng();
    drift2 = 0.942 * drift2 + 0.058 * drift1;
    const slowDriftSt = drift2 * 0.72;

    if (!seg || t < leadSec || seg.kind === "pause" || seg.kind === "geminate" || t > curT) {
      const vt = VOWEL_TARGETS[lastVowel] || VOWEL_TARGETS.a;
      for (let k = 0; k < 5; k++) {
        const fBase = k === 0 && jawClose > 0 ? vt.f[0] - jawClose * Math.max(0.0, vt.f[0] - 335.0) : vt.f[k];
        ctrlF[k][c] = fBase * P.tractScale;
        ctrlBw[k][c] = vt.bw[k] * (k < 3 ? bwLowF0 : 1.0);
      }
      ctrlAtrPir[c] = vt.atr;
      ctrlLipAir[c] = vt.spread;
      ctrlLarynxRing[c] = -0.35;
      ctrlF0[c] = P.baseF0 * Math.pow(2.0, (lastSt - 0.14 + slowDriftSt) / 12.0);
      if (seg && seg.kind === "geminate") {
        ctrlVoiced[c] = 0.0;
        ctrlEffort[c] = 0.0;
        continue;
      }
      const isFinalTail = t > curT;
      const useExplicitFinal = hasExplicitTailMs && isFinalTail;
      const sinceEnd = isFinalTail ? t - curT : seg && seg.kind === "pause" ? t - seg.t0 : 9.0;
      const voiceRelSec = useExplicitFinal ? 0.080 : 0.115;
      const breathRelSec = useExplicitFinal
        ? voiceRelSec + tailBreathSec
        : (isFinalTail ? 0.200 : 0.170);
      if (sinceEnd >= 0 && sinceEnd < Math.max(voiceRelSec, breathRelSec) && t >= leadSec) {
        if (sinceEnd < voiceRelSec) {
          const uVRel = sinceEnd / voiceRelSec;
          const exV = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * uVRel), 1.45);
          ctrlVoiced[c] = 0.62 * exV;
          ctrlEffort[c] = 0.36 * exV;
          ctrlAdduct[c] = 0.38;
          ctrlVowMask[c] = exV;
          ctrlChirimenEnv[c] = 0.80 * exV;
        }
        if (useExplicitFinal) {
          if (tailBreathSec > 1e-4 && sinceEnd >= 0.036) {
            const sighSpan = Math.max(0.012, tailBreathSec + (voiceRelSec - 0.036));
            const uSigh = clamp((sinceEnd - 0.036) / sighSpan, 0.0, 1.0);
            const sighEnv = Math.sin(Math.PI * Math.pow(uSigh, 0.68)) * (1.0 - 0.30 * uSigh);
            ctrlTailBreath[c] = tailExhaleBoost * 1.25 * sighEnv;
          }
        } else if (sinceEnd < breathRelSec) {
          const uBRel = sinceEnd / breathRelSec;
          const sighEnv = Math.sin(Math.PI * Math.pow(uBRel, 0.72)) * (1.0 - 0.35 * uBRel);
          ctrlTailBreath[c] = tailExhaleBoost * sighEnv;
        }
      } else {
        ctrlVoiced[c] = 0.0;
        ctrlEffort[c] = 0.0;
        if (!seg || seg.kind === "pause" || t < leadSec || t > curT) ctrlPauseBarrier[c] = 1;
      }
      continue;
    }

    lastSt = seg.stTarget;
    const uPhrase = clamp((t - seg.phraseStart) / seg.phraseDur, 0.0, 1.0);
    const declSt = -0.36 * (t - seg.phraseStart);
    const instSt = seg.stTarget + declSt;
    ctrlF0[c] = P.baseF0 * Math.pow(2.0, (instSt + slowDriftSt) / 12.0);

    const vKey = seg.v || lastVowel;
    if (vKey !== "N") lastVowel = vKey;
    const vt = VOWEL_TARGETS[vKey] || VOWEL_TARGETS.a;

    for (let k = 0; k < 5; k++) {
      const fBase = k === 0 && jawClose > 0 ? vt.f[0] - jawClose * Math.max(0.0, vt.f[0] - 335.0) : vt.f[k];
      ctrlF[k][c] = fBase * P.tractScale;
      ctrlBw[k][c] = vt.bw[k] * (k < 3 ? bwLowF0 : 1.0);
    }
    ctrlVowMask[c] = 1.0;

    const vowDur = Math.max(0.025, seg.t1 - seg.tVow);
    const uV = clamp((t - seg.tVow) / vowDur, 0.0, 1.0);
    const accentNorm = clamp(seg.stTarget / Math.max(1.2, P.pitchSpanSt * 0.48), -1.0, 1.15);

    // Delayed-onset Chirimen (ちりめん) Vibrato Envelope:
    // Strictly zero on short onset/interior morae (keeping plateauDriftDb <= 0.42 dB);
    // blooms smoothly on long vowels (`ー`) after chirimenDelaySec and on clause-final sustained tails!
    let chirEnv = 0.0;
    if (t >= seg.tVow && !seg.devoiced) {
      const intoVow = t - seg.tVow;
      if (seg.longMul && seg.longMul > 1.15 && intoVow > Math.max(0.135, chirimenDelaySec)) {
        const uLong = clamp((intoVow - Math.max(0.135, chirimenDelaySec)) / 0.095, 0.0, 1.0);
        chirEnv = Math.max(chirEnv, uLong * uLong * (3.0 - 2.0 * uLong));
      }
      const remPhrase = seg.phraseEnd - t;
      const tailWindow = Math.min(0.19, Math.max(0.13, seg.phraseDur * 0.30));
      if (remPhrase <= tailWindow && (t - seg.phraseStart) >= Math.max(0.16, chirimenDelaySec, seg.phraseDur * 0.55)) {
        const uTailVib = clamp(1.0 - remPhrase / tailWindow, 0.0, 1.0);
        chirEnv = Math.max(chirEnv, uTailVib * uTailVib * (3.0 - 2.0 * uTailVib));
      }
    }
    ctrlChirimenEnv[c] = chirEnv;

    if (seg.kind !== "nasal") {
      let nasTouch = 0.0;
      if (seg.selfHasNasalOnset) nasTouch = Math.max(nasTouch, Math.exp(-(t - seg.tVow) / 0.032));
      if (seg.prevIsNasal) nasTouch = Math.max(nasTouch, 0.75 * Math.exp(-(t - seg.t0) / 0.035));
      if (seg.nextIsNasal) nasTouch = Math.max(nasTouch, 0.85 * Math.exp(-(seg.t1 - t) / 0.032));
      ctrlNasalTouch[c] = t >= seg.tVow ? clamp(nasTouch, 0.0, 1.0) : 0.0;
    }

    ctrlLarynxRing[c] = clamp(0.75 * accentNorm - 0.28 * uPhrase, -0.95, 1.0);
    ctrlAtrPir[c] = vt.atr;
    ctrlLipAir[c] = clamp(vt.spread + (seg.phraseQuestion ? 0.35 * uPhrase : 0.12 * (1.0 - uPhrase)), -1.0, 1.05);

    const moraPosNorm = seg.phraseLen > 1 ? seg.moraIdx / (seg.phraseLen - 1) : 0.0;
    const moraAdduct = clamp(0.74 + 0.48 * swingScale * accentNorm - 0.34 * swingScale * moraPosNorm, 0.28, 1.34);
    ctrlAdduct[c] = moraAdduct;

    if (seg.kind === "nasal") {
      ctrlVoiced[c] = 0.94;
      ctrlEffort[c] = 0.64 + 0.18 * Math.max(0, accentNorm);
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
        ctrlEffort[c] = 0.14;
      } else if ("bdg".includes(cStr[0])) {
        ctrlVoiced[c] = 0.84;
        ctrlEffort[c] = 0.52;
      } else if (cStr === "z" || cStr === "j") {
        ctrlVoiced[c] = 0.80;
        ctrlEffort[c] = 0.55;
      } else if (cStr[0] === "m" || cStr[0] === "n") {
        ctrlVoiced[c] = 0.95;
        ctrlEffort[c] = 0.68;
      } else if (cStr[0] === "r") {
        ctrlVoiced[c] = 0.94;
        ctrlEffort[c] = 0.68;
      } else {
        ctrlVoiced[c] = 0.96;
        ctrlEffort[c] = 0.72;
      }
    } else {
      // Steady intra-mora vowel plateau (sober core!) + strong mora-to-mora "静と動" Whisper-to-Edge contrast!
      const boundaryDip = 0.22 * Math.exp(-Math.pow(uV - 0.94, 2) / 0.014);
      const plateau = Math.sin((Math.PI * 0.5) * Math.min(1.0, uV / 0.24, (1.0 - uV) / 0.20));
      let eff = vt.open * (0.72 + 0.24 * plateau - boundaryDip);

      const dynContrast = 1.0 + 0.44 * swingScale * accentNorm - 0.31 * swingScale * uPhrase;
      eff *= clamp(dynContrast, 0.35, 1.42);

      if (seg.moraIdx === seg.phraseLen - 1 && uV > 0.54) {
        const uTail = (uV - 0.54) / 0.46;
        eff *= 1.0 - 0.46 * uTail * uTail;
        ctrlAdduct[c] = moraAdduct * (1.0 - 0.42 * uTail * uTail);
        const isUtteranceFinalPhrase = Math.abs(seg.phraseEnd - curT) < 1e-4;
        if (!(hasExplicitTailMs && isUtteranceFinalPhrase)) {
          ctrlTailBreath[c] = tailExhaleBoost * 0.58 * uTail * uTail;
        }
      }
      ctrlVoiced[c] = 1.0;
      ctrlEffort[c] = clamp(eff, 0.28, 1.24);

      if (vr > 1e-3) {
        const coreFocus = plateau * Math.max(0.0, accentNorm);
        ctrlBw[0][c] = vt.bw[0] * bwLowF0 * clamp(1.0 - 0.22 * vr * coreFocus + 0.08 * vr * ctrlNasalTouch[c], 0.74, 1.18);
        ctrlBw[1][c] = vt.bw[1] * bwLowF0 * clamp(1.0 - 0.20 * vr * coreFocus, 0.76, 1.16);
      }

      if (vKey === "a" && openABloom > 0.01) {
        ctrlIsOpenA[c] = openABloom * plateau * plateau;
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
    const outArr = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      if (ctrlPauseBarrier[i]) {
        outArr[i] = arr[i];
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
      outArr[i] = wTot > 1e-6 ? sum / wTot : arr[i];
    }
    return outArr;
  }

  const smF1 = smoothArticulatorPauseSafe(ctrlF[0], -8.0 * asyncScale, 4.95, 19);
  const smF2 = smoothArticulatorPauseSafe(ctrlF[1], +4.5 * asyncScale, 3.9, 19);
  const smF3 = smoothArticulatorPauseSafe(ctrlF[2], +1.5 * asyncScale, 4.3, 19);
  const smAdduct = smoothTrack(ctrlAdduct, 4, 2);
  const smF4 = smoothTrack(ctrlF[3], 6, 2);
  const smF5 = smoothTrack(ctrlF[4], 6, 2);

  const smNasalTouch = smoothTrack(ctrlNasalTouch, 3, 2);
  const smLarynxRing = smoothArticulatorPauseSafe(ctrlLarynxRing, -12.0 * asyncScale, 6.0, 22);
  const smAtrPir     = smoothArticulatorPauseSafe(ctrlAtrPir, +3.0 * asyncScale, 3.5, 16);
  const smLipAir     = smoothArticulatorPauseSafe(ctrlLipAir, +14.0 * asyncScale, 5.5, 22);
  const smChirimen   = smoothTrack(ctrlChirimenEnv, 3, 2);
  const smTailBreath = smoothTrack(ctrlTailBreath, 3, 2);

  const rawRound = new Float64Array(nCtrl);
  for (let c = 0; c < nCtrl; c++) {
    const jawOpen = clamp((ctrlF[0][c] - 320.0 * P.tractScale) / (260.0 * P.tractScale), 0.0, 1.0);
    const tongueFront = clamp((ctrlF[1][c] - 980.0 * P.tractScale) / (1350.0 * P.tractScale), 0.0, 1.0);
    rawRound[c] = (1.0 - jawOpen) * (1.0 - tongueFront);
  }
  const smRound = smoothArticulatorPauseSafe(rawRound, +23.0 * asyncScale, 4.8, 26);

  for (let c = 0; c < nCtrl; c++) {
    const r = smRound[c] * asyncScale * 0.85;
    smF2[c] *= 1.0 - 0.040 * r;
    smF3[c] *= 1.0 - 0.030 * r;
    const jawOpenSm = clamp((smF1[c] - 320.0 * P.tractScale) / (260.0 * P.tractScale), 0.0, 1.0);
    ctrlF0[c] *= Math.pow(2.0, (-0.18 * jawOpenSm) / 12.0);

    if (vr > 1e-3) {
      smF4[c] = clamp(smF4[c] + vr * (170.0 * smLarynxRing[c] - 130.0 * smAtrPir[c]) * P.tractScale, 3820.0 * P.tractScale, 4520.0 * P.tractScale);
      smF5[c] = clamp(smF5[c] + vr * (235.0 * smLipAir[c] + 110.0 * smAtrPir[c]) * P.tractScale, 4560.0 * P.tractScale, 5280.0 * P.tractScale);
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
    }
  }

  let vibPhaseCtrl = 0.0;
  let vibRateWander = 0.0;
  const ctrlChirimenSin = new Float64Array(nCtrl);
  for (let c = 0; c < nCtrl; c++) {
    vibRateWander = 0.96 * vibRateWander + 0.04 * rng();
    const instRate = chirimenRateHz * (1.0 + 0.035 * clamp(vibRateWander, -1.0, 1.0));
    vibPhaseCtrl += (2.0 * Math.PI * instRate) / CTRL_HZ;
    if (vibPhaseCtrl > 2.0 * Math.PI) vibPhaseCtrl -= 2.0 * Math.PI;
    const s = Math.sin(vibPhaseCtrl);
    ctrlChirimenSin[c] = s;
    const vibSt = chirimenDepthSt * smChirimen[c] * s;
    if (Math.abs(vibSt) > 1e-4) {
      smF0[c] *= Math.pow(2.0, vibSt / 12.0);
    }
    smF1[c] = Math.max(smF1[c], smF0[c] * 1.05);
  }

  const smOpenA = smoothTrack(ctrlIsOpenA, 3, 2);
  for (let c = 0; c < nCtrl; c++) {
    if (smOpenA[c] > 0.01) {
      smF1[c] += 36.0 * smOpenA[c] * P.tractScale;
      smF2[c] += 52.0 * smOpenA[c] * P.tractScale;
    }
  }

  const smF = [smF1, smF2, smF3, smF4, smF5];
  const smBw = ctrlBw.map((tr) => smoothTrack(tr, 5, 2));

  const onsetFrames = Math.max(2, Math.round(0.030 * CTRL_HZ));
  const offsetFrames = Math.max(2, Math.round(0.045 * CTRL_HZ));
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
  // 4B. High-Resolution 1000 Hz (1 ms) Articulatory Consonant Grid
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
  msBurstF2.fill(3500.0);
  msBurstBw.fill(1200.0);
  const msVoicedFricMod = new Float32Array(nMs);
  const msCf0St = new Float32Array(nMs);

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
            const amp = 0.46 * consClarity * Math.pow(uSib, 0.85);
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
      const effTau = (isVlPlosive ? loc.tau + unvoicedVot * 0.55 : loc.tau) * 1.35;
      const tGlideStart = isVlPlosive ? tPlosiveBurst : seg.tVow;
      const postSpan = effTau * 3.1;
      setRange(seg.t0 - preLead, Math.min(seg.t1 + 0.010, tGlideStart + postSpan), (i, t) => {
        let w = 0.0;
        if (t < seg.t0) {
          const u = clamp((t - (seg.t0 - preLead)) / preLead, 0.0, 1.0);
          w = loc.pull * u * u * (3.0 - 2.0 * u);
        } else if (t <= tGlideStart) {
          w = loc.pull;
        } else {
          w = loc.pull * Math.exp(-(t - tGlideStart) / effTau);
        }
        w *= 0.12;
        if (w > msLocW[i]) {
          msLocW[i] = w;
          msLocF1[i] = l1;
          msLocF2[i] = l2;
          msLocF3[i] = l3;
        }
      });
    }

    if (cStr && !seg.devoiced && vr > 1e-3) {
      const cf0PeakSt = VOICELESS_SET.has(cStr) ? +0.30 * vr : VOICED_OBST_SET.has(cStr) ? -0.26 * vr : 0.0;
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
          const bf1 = cStr[0] === "p" ? 850 : cStr[0] === "t" ? 3450 : (loc ? loc.f2 * P.tractScale : 2050);
          const bf2 = cStr[0] === "p" ? 1750 : cStr[0] === "t" ? 5250 : bf1 * 1.44;
          setRange(sealEnd, sealEnd + 0.016, (i, t) => {
            const dt = t - sealEnd;
            msBurstAmp[i] = Math.max(msBurstAmp[i], 0.36 * consClarity * Math.exp(-dt / bTau));
            msBurstF1[i] = bf1;
            msBurstF2[i] = bf2;
            msBurstBw[i] = cStr[0] === "k" ? 780 : 1400;
          });
          setRange(sealEnd + 0.002, seg.t1 - 0.006, (i, t) => {
            const u = clamp((t - sealEnd) / Math.max(0.015, seg.t1 - sealEnd), 0.0, 1.0);
            msTractAspir[i] = Math.max(msTractAspir[i], 0.44 * consClarity * Math.sin(Math.PI * u));
          });
        } else {
          setRange(sealEnd, seg.t1 - 0.005, (i, t) => {
            const u = clamp((t - sealEnd) / Math.max(0.015, seg.t1 - 0.005 - sealEnd), 0.0, 1.0);
            const env = Math.pow(clamp(u / 0.08, 0.0, 1.0), 0.7) * Math.sin((Math.PI * 0.5) * clamp((1.0 - u) / 0.35, 0.0, 1.0));
            if (cStr === "ts") msSibS[i] = Math.max(msSibS[i], 0.60 * consClarity * env);
            else msSibSh[i] = Math.max(msSibSh[i], 0.58 * consClarity * env);
          });
        }
      } else if (cStr === "s" || cStr === "sh") {
        setRange(seg.t0, seg.t1 - 0.005, (i, t) => {
          const u = clamp((t - seg.t0) / Math.max(0.018, seg.t1 - 0.005 - seg.t0), 0.0, 1.0);
          const env = Math.sin(Math.PI * Math.pow(u, 0.78));
          if (cStr === "s") msSibS[i] = Math.max(msSibS[i], 0.60 * consClarity * env);
          else msSibSh[i] = Math.max(msSibSh[i], 0.58 * consClarity * env);
          if (u > 0.55) msTractAspir[i] = Math.max(msTractAspir[i], 0.24 * consClarity * Math.sin(Math.PI * ((u - 0.55) / 0.45)));
        });
      } else {
        setRange(seg.t0, seg.t1 - 0.005, (i, t) => {
          const u = clamp((t - seg.t0) / Math.max(0.018, seg.t1 - 0.005 - seg.t0), 0.0, 1.0);
          const env = Math.sin(Math.PI * u);
          msFricPal[i] = Math.max(msFricPal[i], 0.42 * consClarity * env);
          msFricPalFreq[i] = cStr === "hy" ? 3200.0 : 1650.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.38 * consClarity * env);
        });
      }
      continue;
    }

    if ("ptk".includes(cStr[0])) {
      const prevGem = sIdx > 0 && timeline[sIdx - 1]?.kind === "geminate";
      const gemBoost = prevGem ? 1.12 : 1.0;
      const tBurst = tPlosiveBurst;
      const postVoiceTail = cStr[0] === "p" ? 0.007 : cStr[0] === "t" ? 0.009 : 0.012;
      setRange(seg.t0 - 0.004, tBurst, (i, t) => {
        const fi = clamp((t - (seg.t0 - 0.004)) / 0.004, 0.0, 1.0);
        msOralOpen[i] = Math.min(msOralOpen[i], 1.0 - fi);
      });
      setRange(tBurst, tBurst + 0.012, (i, t) => {
        const u = clamp((t - tBurst) / 0.012, 0.0, 1.0);
        msOralOpen[i] = 0.5 - 0.5 * Math.cos(Math.PI * u);
      });

      const bTau = cStr[0] === "p" ? 0.0038 : cStr[0] === "t" ? 0.0048 : 0.0068;
      const bAmp = (cStr[0] === "p" ? 0.36 : cStr[0] === "t" ? 0.44 : 0.45) * consClarity * gemBoost;
      const pinchHz = loc ? loc.f2 * P.tractScale : 2050.0;
      const bf1 = cStr[0] === "p" ? 820.0 : cStr[0] === "t" ? 3450.0 : pinchHz;
      const bf2 = cStr[0] === "p" ? 1720.0 : cStr[0] === "t" ? 5250.0 : clamp(pinchHz * 1.42, 1850.0, 4200.0);

      setRange(tBurst, tBurst + 0.020, (i, t) => {
        const dt = t - tBurst;
        const velarDouble = cStr[0] === "k" ? (1.0 + 0.38 * Math.exp(-Math.pow((dt - 0.0028) / 0.0011, 2))) : 1.0;
        const env = bAmp * Math.exp(-dt / bTau) * velarDouble;
        if (env > msBurstAmp[i]) {
          msBurstAmp[i] = env;
          msBurstF1[i] = bf1;
          msBurstF2[i] = bf2;
          msBurstBw[i] = cStr[0] === "k" ? 760.0 : 1350.0;
        }
      });

      setRange(tBurst, seg.tVow + postVoiceTail, (i, t) => {
        const u = clamp((t - tBurst) / Math.max(0.010, seg.tVow + postVoiceTail - tBurst), 0.0, 1.0);
        const env = Math.pow(1.0 - u, 0.72) * clamp(u / 0.14, 0.0, 1.0);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.50 * consClarity * env);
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
      const pinchHz = loc ? loc.f2 * P.tractScale : 2020.0;
      const bf1 = cStr[0] === "b" ? 780.0 : cStr[0] === "d" ? 3350.0 : pinchHz;
      const bf2 = cStr[0] === "b" ? 1620.0 : cStr[0] === "d" ? 5050.0 : clamp(pinchHz * 1.40, 1800.0, 4100.0);
      setRange(tBurst, tBurst + 0.012, (i, t) => {
        const dt = t - tBurst;
        const env = 0.22 * consClarity * Math.exp(-dt / 0.0038);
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
        if (cStr === "ts") msSibS[i] = Math.max(msSibS[i], 0.56 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.54 * env);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.18 * env);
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
        if (cStr === "s") msSibS[i] = Math.max(msSibS[i], 0.56 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.56 * env);
        msTractAspir[i] = Math.max(msTractAspir[i], 0.18 * env);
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
        if (cStr === "z") msSibS[i] = Math.max(msSibS[i], 0.45 * env);
        else msSibSh[i] = Math.max(msSibSh[i], 0.44 * env);
      });
    } else if (cStr === "h" || cStr === "hy" || cStr === "f") {
      setRange(seg.t0, seg.tVow + 0.014, (i, t) => {
        const u = clamp((t - seg.t0) / Math.max(0.015, seg.tVow + 0.014 - seg.t0), 0.0, 1.0);
        const env = Math.sin(Math.PI * Math.pow(u, 0.76)) * consClarity;
        if (cStr === "h") {
          msTractAspir[i] = Math.max(msTractAspir[i], 0.60 * env);
        } else if (cStr === "hy") {
          msFricPal[i] = Math.max(msFricPal[i], 0.46 * env);
          msFricPalFreq[i] = 3250.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.34 * env);
        } else {
          msFricPal[i] = Math.max(msFricPal[i], 0.40 * env);
          msFricPalFreq[i] = 1580.0;
          msTractAspir[i] = Math.max(msTractAspir[i], 0.36 * env);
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
  // 5. Sample-by-Sample 48 kHz Contralto-Husky Synthesis
  // ==========================================================================
  const lrQ1 = 0.5411961, lrQ2 = 1.3065630;
  const c1 = makeBiquadLpHp(P.silkFreq, sr, lrQ1);
  const c2 = makeBiquadLpHp(P.silkFreq, sr, lrQ2);
  const lrLpState = new Float64Array(16);
  const lrHpState = new Float64Array(16);
  const silkHpState = new Float64Array(16);

  const ap1 = makeAllpass(720.0, sr, 0.65);
  const ap2 = makeAllpass(2080.0, sr, 0.65);
  const apState = new Float64Array(8);

  const farFieldHp = makeBiquadLpHp(480.0, sr, 0.7071);
  const farHpState = new Float64Array(4);
  const sJetHp = makeBiquadLpHp(2650.0, sr, 0.7071);
  const sJetHpState = new Float64Array(4);
  const shJetHp = makeBiquadLpHp(2000.0, sr, 0.7071);
  const shJetHpState = new Float64Array(4);
  const burstHp = makeBiquadLpHp(520.0, sr, 0.7071);
  const burstHpState = new Float64Array(4);
  const velvetAirLp = makeBiquadLpHp(P.whisperMode ? 7650.0 : 8200.0, sr, 0.7071);
  const airLpState = new Float64Array(4);
  const consLpState = new Float64Array(4);

  const cascCoeffs = new Float64Array(5 * 5);
  const cascState = new Float64Array(5 * 4);
  for (let s = 0; s < 5; s++) setPeakingCoeffs(cascCoeffs, s, 3000.0, sr, 2.2, 0.0);

  const loY1 = new Float64Array(3), loY2 = new Float64Array(3);
  const pY1 = new Float64Array(6), pY2 = new Float64Array(6);
  const consY1 = new Float64Array(9), consY2 = new Float64Array(9);
  const vbarY1 = new Float64Array(1), vbarY2 = new Float64Array(1);
  let nasY1 = 0.0, nasY2 = 0.0, nasCulY1 = 0.0, nasCulY2 = 0.0;

  const tiltDeltaDb = clamp(P.tiltDbPerOct - -6.0, -6.5, 4.0);
  const hfTiltScale = Math.pow(10.0, (tiltDeltaDb * 1.85) / 20.0);
  const consSoftTilt = tiltDeltaDb < -1.5 ? Math.pow(10.0, (tiltDeltaDb * 0.24) / 20.0) : 1.0;
  const consTiltScale = (0.44 + 0.56 * Math.min(1.12, hfTiltScale)) * consSoftTilt;
  const burstTiltMatch = tiltDeltaDb < -1.5 ? Math.pow(10.0, (tiltDeltaDb * 0.62) / 20.0) : 1.0;

  const silkAirLin = Math.pow(10.0, P.silkAirDb / 20.0) * huskyBreath;
  const pauseFloorLin = Math.pow(10.0, P.pauseFloorDb / 20.0) * 0.96;
  const aAtk = 1.0 - Math.exp(-1.0 / (Math.max(3.5, P.softAttackMs) * 0.001 * sr));
  const aRel = 1.0 - Math.exp(-1.0 / (0.024 * sr));
  const aGlotLp = 1.0 - Math.exp((-2.0 * Math.PI * 520.0) / sr);

  let smoothVoiced = 0.0;
  let smoothEff = 0.0;
  let smoothAdduct = 0.75;
  let smoothTailBreath = 0.0;
  let glotLowState = 0.0;
  let phase = 0.0;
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
    const tAdduct = smAdduct[c0] * om + smAdduct[c0 + 1] * cf;
    const tTailBreath = smTailBreath[c0] * om + smTailBreath[c0 + 1] * cf;
    const chirEnv = smChirimen[c0] * om + smChirimen[c0 + 1] * cf;
    const chirSin = ctrlChirimenSin[c0] * om + ctrlChirimenSin[c0 + 1] * cf;
    const edge = smEdge[c0] * om + smEdge[c0 + 1] * cf;
    const openA = smOpenA[c0] * om + smOpenA[c0 + 1] * cf;

    const rawNasTouch = smNasalTouch[c0] * om + smNasalTouch[c0 + 1] * cf;
    const veilTouch = sweetNasalVeil > 1e-3 ? sweetNasalVeil * clamp(1.15 - 0.65 * tAdduct, 0.25, 1.0) : 0.0;
    const nasTouch = clamp(Math.max(rawNasTouch, veilTouch), 0.0, 1.0) * (1.0 - nasMix);
    const larRing  = smLarynxRing[c0] * om + smLarynxRing[c0 + 1] * cf;
    const atrPir   = smAtrPir[c0] * om + smAtrPir[c0 + 1] * cf;
    const lipAir   = smLipAir[c0] * om + smLipAir[c0 + 1] * cf;

    const effAtk = tVoiced > smoothVoiced ? aAtk : (oralOpen < 0.25 && tVoiced < 0.1 ? 0.012 : aRel);
    smoothVoiced += effAtk * (tVoiced - smoothVoiced);
    smoothEff += (tEff > smoothEff ? aAtk * 0.85 : aRel * 0.78) * (tEff - smoothEff);
    smoothAdduct += 0.0035 * (tAdduct - smoothAdduct);
    smoothTailBreath += 0.0025 * (tTailBreath - smoothTailBreath);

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

    const lowEffHusk = clamp(1.08 - 0.78 * smoothEff, 0.0, 1.0);
    const f0Inst = clamp(f0Base * (1.0 + jitCur), 75.0, 680.0);
    phase += f0Inst / sr;
    if (phase >= 1.0) {
      phase -= 1.0;
      const jitAmp = 0.0085 + 0.008 * lowEffHusk * huskyBreath + 0.042 * edge;
      const shimAmp = 0.012 + 0.026 * lowEffHusk * huskyBreath + 0.145 * edge;
      jitTarget = rng() * jitAmp;
      shimTarget = rng() * shimAmp;
    }
    jitCur += 0.16 * (jitTarget - jitCur);
    shimCur += 0.15 * (shimTarget - shimCur);

    const coreTight = tsuyaGloss > 1e-3 ? clamp((smoothEff - 0.58) * 2.6, 0.0, 1.0) * (1.0 - edge) : 0.0;
    const rdSwing = swingScale * (0.48 * (0.82 - smoothAdduct));
    const rdInst = clamp(
      P.rdCore - 0.18 * tsuyaGloss * coreTight + rdSwing + (0.24 + 0.16 * tsuyaGloss) * edge,
      LF_RD_MIN,
      LF_RD_MAX
    );
    const chirAm = 1.0 + 0.042 * chirEnv * chirSin;
    let lfSig = sampleLfTable(lfTab, rdInst, phase) * (1.0 + shimCur) * chirAm * smoothVoiced * smoothEff;

    // Hanson (1997) H1-A3 Glottal Adduction Shelf (<520 Hz H1 velvet vs >800 Hz modal bite):
    glotLowState += aGlotLp * (lfSig - glotLowState);
    const glotHighPart = lfSig - glotLowState;
    const highBiteScale = clamp(1.0 + swingScale * 0.92 * (smoothAdduct - 0.73), 0.48, 1.78);
    lfSig = glotLowState * clamp(1.04 - 0.05 * swingScale * (smoothAdduct - 0.76), 0.98, 1.09) + glotHighPart * highBiteScale;

    lfSig = stepBiquad(lfSig, ap1.b0, ap1.b1, 1.0, ap1.a1, ap1.a2, apState, 0);
    lfSig = stepBiquad(lfSig, ap2.b0, ap2.b1, 1.0, ap2.a1, ap2.a2, apState, 1);

    // LR8 Crystal-to-Silk Crossover (-48 dB/oct)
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

    const openEnv = enableGlottalAm
      ? (phase < 0.64 ? 0.62 + 0.72 * Math.sin((Math.PI * phase) / 0.64) : 0.40)
      : 0.9128;
    const talkASilkLift = 1.0 + 0.24 * openA + 0.28 * tsuyaGloss * edge;
    const voicedChinkDrive =
      openEnv *
      (0.68 + 0.52 * edge + 0.36 * lowEffHusk) *
      smoothVoiced *
      (0.42 + 0.52 * smoothEff);
    const sighExhaleDrive = smoothTailBreath * 0.46 * (0.85 + 0.15 * openEnv);
    let silkNoise = farAir * silkAirLin * talkASilkLift * (voicedChinkDrive + sighExhaleDrive);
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

    const b1 = smBw[0][c0] * om + smBw[0][c0 + 1] * cf;
    const b2 = smBw[1][c0] * om + smBw[1][c0 + 1] * cf;
    const b3 = smBw[2][c0] * om + smBw[2][c0 + 1] * cf;
    const b4 = smBw[3][c0] * om + smBw[3][c0 + 1] * cf;
    const b5 = smBw[4][c0] * om + smBw[4][c0 + 1] * cf;

    if (vr > 1e-3 && (n & 7) === 0) {
      const vrEdgeSafe = vr * (1.0 - 0.65 * edge);
      const glossRingLift = 1.65 * tsuyaGloss * coreTight;
      const ringGainDb = enableLarynxRing ? (3.2 * vrEdgeSafe * larRing + glossRingLift) : 0.0;
      const pirGainDb = enablePiriformNotch ? (-4.2 * Math.min(1.1, vrEdgeSafe)) : 0.0;
      setPeakingCoeffs(cascCoeffs, 0, 285.0 * ts, sr, 1.9,  1.45 * vr * nasTouch);
      setPeakingCoeffs(cascCoeffs, 1, 905.0 * ts, sr, 2.1, -1.65 * vr * nasTouch);
      setPeakingCoeffs(cascCoeffs, 2, (3380.0 + 130.0 * larRing) * ts, sr, 2.4, ringGainDb);
      setPeakingCoeffs(cascCoeffs, 3, (4720.0 - 450.0 * atrPir) * ts, sr, 3.0, pirGainDb);
      setPeakingCoeffs(cascCoeffs, 4, (5350.0 + 340.0 * lipAir) * ts, sr, 1.6, (3.6 + 1.1 * tsuyaGloss * coreTight) * vrEdgeSafe * (0.60 * lipAir + 0.40 * openA));
    }

    let crystalShaped = crystalLo;
    if (vr > 1e-3 && nasTouch > 1e-3) {
      crystalShaped = stepPeakingCascade(crystalShaped, cascCoeffs, cascState, 0);
      crystalShaped = stepPeakingCascade(crystalShaped, cascCoeffs, cascState, 1);
    }

    const aspirSrc = tractAspir > 1e-4 ? farAir * tractAspir * 0.28 : 0.0;
    const aspirDiff = aspirSrc - 0.75 * prevAspirIn;
    prevAspirIn = aspirSrc;

    // A. Pure Subglottal-Damped Contralto Oral Crystal Cascade (zero destructive parallel bypass!)
    let oralLo = crystalShaped + aspirSrc * 0.55;
    oralLo = stepLpResonator(oralLo, f1, b1, 0, loY1, loY2);
    oralLo = stepLpResonator(oralLo, f2, b2, 1, loY1, loY2);
    oralLo = stepLpResonator(oralLo, f3, b3, 2, loY1, loY2);

    // B. "静と動" Whisper-to-Edge Upper Formant Bite & Husky Open-Air Sheen (F2..F7)
    const addNorm = clamp(smoothAdduct, 0.0, 1.26);
    const adductionGain =
      (0.18 * (1.0 - 0.36 * swingScale)) +
      (1.34 * (0.55 + 0.64 * swingScale)) * Math.pow(addNorm, 1.48 + 0.88 * swingScale);
    const harmIn = (0.95 * crystalLo + 1.65 * lfHi) * adductionGain + aspirDiff * 1.45;
    const harmDiff = harmIn - 0.86 * prevHarmIn;
    prevHarmIn = harmIn;

    const silkIn = 2.75 * silkNoise + aspirDiff * 1.10;
    const silkDiff = silkIn - 0.82 * prevSilkIn;
    prevSilkIn = silkIn;

    const p2 = stepUnityPeakResonator(harmDiff, f2, b2 * 0.92, 0, pY1, pY2);
    const p3 = stepUnityPeakResonator(harmDiff + 0.92 * silkDiff, f3, b3 * 0.82, 1, pY1, pY2);
    const p4 = stepUnityPeakResonator(0.62 * harmDiff + 1.08 * silkDiff, f4, b4, 2, pY1, pY2);
    const p5 = stepUnityPeakResonator(0.42 * harmDiff + 1.18 * silkDiff, f5, b5, 3, pY1, pY2);
    const f6 = (6250.0 + 360.0 * lipAir + 130.0 * larRing) * ts;
    const f7 = (7960.0 + 420.0 * lipAir - 190.0 * atrPir) * ts;
    const p6 = stepUnityPeakResonator(0.28 * harmDiff + 0.96 * silkDiff, f6, 500.0, 4, pY1, pY2);
    const p7 = stepUnityPeakResonator(0.20 * harmDiff + 0.86 * silkDiff, f7, 620.0, 5, pY1, pY2);
    const upperHarmPresence = Math.min(1.0, Math.max(0.55, vr)) * (0.68 + 0.32 * clamp(0.5 + 0.5 * lipAir, 0.0, 1.0));

    const aGainP4 = 1.18 * (1.0 + 0.16 * openA);
    const oralNorm = 0.91 * (1.0 - 0.06 * openA);

    let upperRaw =
      hfTiltScale * (1.16 * p3 - aGainP4 * p4 + 1.84 * p5 - 0.48 * upperHarmPresence * p6 + 0.26 * upperHarmPresence * p7);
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
    let voicedOut = oralNorm * oralLo * oralLoGate + 2.16 * upperOut * oralHiGate;

    if (voiceBarMix > 1e-3) {
      const yVb = stepLpResonator(crystalLo, 195.0, 140.0, 0, vbarY1, vbarY2);
      voicedOut += yVb * voiceBarMix * 0.36;
    }

    if (nasMix > 1e-3) {
      const rN = Math.exp((-Math.PI * 155.0) / sr);
      const wN = (2.0 * Math.PI * 255.0) / sr;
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

      voicedOut += (0.55 * yN - 0.16 * yCul) * nasMix;
    }

    // C. Moist Front-Oral Sibilants, Palatal/Bilabial Fricatives & Plosive Release Bursts
    let rawCons = 0.0;
    const glotMod = vFricMod > 0.05 ? 1.0 - vFricMod + vFricMod * (0.42 + 0.78 * openEnv) : 1.0;

    if (sibSAmp > 1e-4) {
      const sJet = stepBiquad(
        velvetWn,
        sJetHp.hpB0,
        sJetHp.hpB1,
        sJetHp.hpB0,
        sJetHp.a1,
        sJetHp.a2,
        sJetHpState,
        0
      );
      const s0 = stepUnityPeakResonator(sJet, 3250.0, 1150.0, 8, consY1, consY2);
      const s1 = stepUnityPeakResonator(sJet, 5350.0, 1450.0, 0, consY1, consY2);
      const s2 = stepUnityPeakResonator(sJet, 7050.0, 1650.0, 1, consY1, consY2);
      rawCons += (0.46 * s0 + 0.62 * s1 + 0.54 * s2) * sibSAmp * glotMod * 1.82;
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
      const sh1 = stepUnityPeakResonator(shJet, 2820.0, 980.0, 2, consY1, consY2);
      const sh2 = stepUnityPeakResonator(shJet, 4380.0, 1350.0, 3, consY1, consY2);
      rawCons += (0.84 * sh1 + 0.64 * sh2) * sibShAmp * glotMod * 1.80;
    }

    if (fricPalAmp > 1e-4) {
      const fp1 = stepUnityPeakResonator(farAir, fricPalHz, 1050.0, 4, consY1, consY2);
      const fp2 = stepUnityPeakResonator(farAir, clamp(fricPalHz * 1.52, 2200.0, 5600.0), 1300.0, 5, consY1, consY2);
      rawCons += (0.78 * fp1 + 0.44 * fp2) * fricPalAmp * 1.62;
    }

    if (burstAmp > 1e-4) {
      const bNoise = stepBiquad(
        velvetWn,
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
      rawCons += (0.86 * b1Out + 0.56 * b2Out) * burstAmp * burstTiltMatch * 2.20;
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

  const normEnd = hasExplicitTailMs ? Math.min(N, Math.max(600, Math.round(curT * sr))) : N;
  let maxAbs = 1e-6;
  const hist = new Uint32Array(256);
  for (let i = 0; i < normEnd; i++) {
    const a = Math.abs(out[i]);
    if (a > maxAbs) maxAbs = a;
  }
  for (let i = 0; i < normEnd; i++) {
    const b = Math.min(255, Math.floor((Math.abs(out[i]) / maxAbs) * 255));
    hist[b]++;
  }
  let acc = 0;
  const targetCnt = Math.floor(normEnd * 0.9985);
  let p998Bin = 255;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (acc >= targetCnt) {
      p998Bin = Math.max(32, b);
      break;
    }
  }
  const refPeak = maxAbs * (p998Bin / 255.0);
  const gain = typeof P.fixedGain === "number" && P.fixedGain > 0 ? P.fixedGain : 0.74 / Math.max(1e-6, refPeak);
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
    voicedEndSec: curT,
    appliedGain: gain,
    wav: encodeWav(out, sr),
  };
}
