/**
 * src/engines/karui.mjs — 「かるい (Karui)」超軽量・ゼロ依存 48 kHz 日本語 TTS エンジン
 *
 * TTS-LABO の知見（Fant LF 風声門源・Delattre ローカス遷移・4段フォルマント声道・
 * 藤崎風ピッチ曲線・MIMI クリーン滑らか子音包絡）を約 350 行の純粋 JS に凝縮した
 * ミニマル音声合成プロトタイプ。
 *
 * 外部依存ゼロ / 学習重み 0 Byte / 録音素片 0 Byte / Node.js & ブラウザ両対応。
 */

import { encodeWav } from "../wav.mjs";

export const KARUI_SR = 48000;

export const KARUI_PRESETS = Object.freeze({
  karui: {
    id: "karui",
    label: "かるい (標準・澄み声)",
    baseF0: 270,
    tractScale: 1.0,
    breathiness: 0.08,
    tempo: 1.0,
    tilt: 0.24,
  },
  sotto: {
    id: "sotto",
    label: "そっと (柔らか・息多め)",
    baseF0: 235,
    tractScale: 0.96,
    breathiness: 0.15,
    tempo: 0.88,
    tilt: 0.38,
  },
  kibi: {
    id: "kibi",
    label: "きびきび (明るめ・軽快)",
    baseF0: 305,
    tractScale: 1.05,
    breathiness: 0.06,
    tempo: 1.12,
    tilt: 0.18,
  },
  tsuya: {
    id: "tsuya",
    label: "つや (艶・張り＋3.35kHzリング＋潤い息)",
    baseF0: 262,
    tractScale: 0.99,
    breathiness: 0.095,
    tempo: 0.94,
    tilt: 0.17,
    lfTe: 0.52,
    lfTa: 0.042,
    ringHz: 3350,
    ringQ: 4.5,
    ringGain: 0.28,
    scoopSt: -0.75,
    vibDepth: 0.0075,
  },
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function makeRng(seed = 2026) {
  let a = ((seed | 0) ^ 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return -1 + 2 * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  };
}

// ============================================================================
// 1. テキスト正規化（ローマ字・カタカナ → ひらがな）とモーラ分解
// ============================================================================
const ROMA_TABLE = [
  ["sha", "しゃ"], ["shi", "し"], ["shu", "しゅ"], ["she", "しぇ"], ["sho", "しょ"],
  ["cha", "ちゃ"], ["chi", "ち"], ["chu", "ちゅ"], ["che", "ちぇ"], ["cho", "ちょ"],
  ["tsu", "つ"], ["kya", "きゃ"], ["kyu", "きゅ"], ["kyo", "きょ"],
  ["gya", "ぎゃ"], ["gyu", "ぎゅ"], ["gyo", "ぎょ"],
  ["sya", "しゃ"], ["syu", "しゅ"], ["syo", "しょ"],
  ["zya", "じゃ"], ["zyu", "じゅ"], ["zyo", "じょ"],
  ["jya", "じゃ"], ["jyu", "じゅ"], ["jyo", "じょ"],
  ["tya", "ちゃ"], ["tyu", "ちゅ"], ["tyo", "ちょ"],
  ["nya", "にゃ"], ["nyu", "にゅ"], ["nyo", "にょ"],
  ["hya", "ひゃ"], ["hyu", "ひゅ"], ["hyo", "ひょ"],
  ["bya", "びゃ"], ["byu", "びゅ"], ["byo", "びょ"],
  ["pya", "ぴゃ"], ["pyu", "ぴゅ"], ["pyo", "ぴょ"],
  ["mya", "みゃ"], ["myu", "みゅ"], ["myo", "みょ"],
  ["rya", "りゃ"], ["ryu", "りゅ"], ["ryo", "りょ"],
  ["fa", "ふぁ"], ["fi", "ふぃ"], ["fu", "ふ"], ["fe", "ふぇ"], ["fo", "ふぉ"],
  ["ja", "じゃ"], ["ji", "じ"], ["ju", "じゅ"], ["je", "じぇ"], ["jo", "じょ"],
  ["ka", "か"], ["ki", "き"], ["ku", "く"], ["ke", "け"], ["ko", "こ"],
  ["sa", "さ"], ["si", "し"], ["su", "す"], ["se", "せ"], ["so", "そ"],
  ["ta", "た"], ["ti", "ち"], ["tu", "つ"], ["te", "て"], ["to", "と"],
  ["na", "な"], ["ni", "に"], ["nu", "ぬ"], ["ne", "ね"], ["no", "の"],
  ["ha", "は"], ["hi", "ひ"], ["hu", "ふ"], ["he", "へ"], ["ho", "ほ"],
  ["ma", "ま"], ["mi", "み"], ["mu", "む"], ["me", "め"], ["mo", "も"],
  ["ya", "や"], ["yu", "ゆ"], ["yo", "よ"],
  ["ra", "ら"], ["ri", "り"], ["ru", "る"], ["re", "れ"], ["ro", "ろ"],
  ["wa", "わ"], ["wo", "を"],
  ["ga", "が"], ["gi", "ぎ"], ["gu", "ぐ"], ["ge", "げ"], ["go", "ご"],
  ["za", "ざ"], ["zi", "じ"], ["zu", "ず"], ["ze", "ぜ"], ["zo", "ぞ"],
  ["da", "だ"], ["di", "ぢ"], ["du", "づ"], ["de", "で"], ["do", "ど"],
  ["ba", "ば"], ["bi", "び"], ["bu", "ぶ"], ["be", "べ"], ["bo", "ぼ"],
  ["pa", "ぱ"], ["pi", "ぴ"], ["pu", "ぷ"], ["pe", "ぺ"], ["po", "ぽ"],
  ["a", "あ"], ["i", "い"], ["u", "う"], ["e", "え"], ["o", "お"],
];

export function toHiragana(text) {
  let s = String(text || "").normalize("NFKC");
  // カタカナ → ひらがな
  s = s.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  if (!/[a-zA-Z]/.test(s)) return s;
  const low = s.toLowerCase();
  let out = "";
  let i = 0;
  while (i < low.length) {
    const ch = low[i];
    if (ch < "a" || ch > "z") {
      out += ch === "-" && out.length ? "ー" : s[i];
      i++;
      continue;
    }
    if (ch === "n") {
      const nx = low[i + 1] || "";
      if (nx === "n") { out += "ん"; i += 2; continue; }
      if (nx === "'") { out += "ん"; i += 2; continue; }
      if (!/[aiueoy]/.test(nx)) { out += "ん"; i++; continue; }
    }
    if (ch === low[i + 1] && !"aiueon".includes(ch)) {
      out += "っ";
      i++;
      continue;
    }
    let matched = false;
    for (const [rom, kana] of ROMA_TABLE) {
      if (low.startsWith(rom, i)) {
        out += kana;
        i += rom.length;
        matched = true;
        break;
      }
    }
    if (!matched) i++;
  }
  return out;
}

const KANA_MAP = {
  あ: ["", "a"], い: ["", "i"], う: ["", "u"], え: ["", "e"], お: ["", "o"],
  か: ["k", "a"], き: ["k", "i"], く: ["k", "u"], け: ["k", "e"], こ: ["k", "o"],
  さ: ["s", "a"], し: ["sh", "i"], す: ["s", "u"], せ: ["s", "e"], そ: ["s", "o"],
  た: ["t", "a"], ち: ["ch", "i"], つ: ["ts", "u"], て: ["t", "e"], と: ["t", "o"],
  な: ["n", "a"], に: ["n", "i"], ぬ: ["n", "u"], ね: ["n", "e"], の: ["n", "o"],
  は: ["h", "a"], ひ: ["h", "i"], ふ: ["f", "u"], へ: ["h", "e"], ほ: ["h", "o"],
  ま: ["m", "a"], み: ["m", "i"], む: ["m", "u"], め: ["m", "e"], も: ["m", "o"],
  や: ["y", "a"], ゆ: ["y", "u"], よ: ["y", "o"],
  ら: ["r", "a"], り: ["r", "i"], る: ["r", "u"], れ: ["r", "e"], ろ: ["r", "o"],
  わ: ["w", "a"], を: ["", "o"],
  が: ["g", "a"], ぎ: ["g", "i"], ぐ: ["g", "u"], げ: ["g", "e"], ご: ["g", "o"],
  ざ: ["z", "a"], じ: ["j", "i"], ず: ["z", "u"], ぜ: ["z", "e"], ぞ: ["z", "o"],
  だ: ["d", "a"], ぢ: ["j", "i"], づ: ["z", "u"], で: ["d", "e"], ど: ["d", "o"],
  ば: ["b", "a"], び: ["b", "i"], ぶ: ["b", "u"], べ: ["b", "e"], ぼ: ["b", "o"],
  ぱ: ["p", "a"], ぴ: ["p", "i"], ぷ: ["p", "u"], ぺ: ["p", "e"], ぽ: ["p", "o"],
  ん: ["N", "N"],
};

const SMALL_VOWEL = { ゃ: "a", ゅ: "u", ょ: "o", ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o" };

function parseMoras(text) {
  const hira = toHiragana(text);
  const moras = [];
  let lastVowel = "a";
  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    if (ch === "、" || ch === "," || ch === " " || ch === "　") {
      moras.push({ type: "pause", durMs: 140, rising: false });
      continue;
    }
    if (ch === "。" || ch === "." || ch === "!" || ch === "！" || ch === "?" || ch === "？") {
      const rising = ch === "?" || ch === "？";
      if (rising && moras.length > 0) {
        for (let k = moras.length - 1; k >= 0; k--) {
          if (moras[k].type === "mora") { moras[k].rising = true; break; }
        }
      }
      moras.push({ type: "pause", durMs: 260, rising: false });
      continue;
    }
    if (ch === "っ") {
      moras.push({ type: "sokuon", durMs: 75 });
      continue;
    }
    if (ch === "ー") {
      moras.push({ type: "mora", c: "", v: lastVowel, durMs: 110, isLong: true });
      continue;
    }
    const base = KANA_MAP[ch];
    if (!base) continue;
    let [c, v] = base;
    const nx = hira[i + 1];
    if (nx && SMALL_VOWEL[nx]) {
      const sv = SMALL_VOWEL[nx];
      if (c === "s" || c === "sh") c = "sh";
      else if (c === "t" || c === "ch") c = "ch";
      else if (c === "z" || c === "j") c = "j";
      else if (c !== "f" && c !== "" && (nx === "ゃ" || nx === "ゅ" || nx === "ょ")) {
        // 拗音（きゃ/にゃ/みゃ等）は口蓋化フラグで i 経由のわたりを作る
        v = sv;
        moras.push({ type: "mora", c, v, palatal: true, durMs: 135 });
        lastVowel = v;
        i++;
        continue;
      }
      v = sv;
      i++;
    }
    const durMs = v === "N" ? 115 : c ? 130 : 115;
    moras.push({ type: "mora", c, v, palatal: false, durMs });
    if (v !== "N") lastVowel = v;
  }
  return moras;
}

// ============================================================================
// 2. 音響テーブル（日本語5母音＋撥音フォルマント、子音ローカス＆ノイズ特性）
// ============================================================================
// [F1, F2, F3, F4, B1, B2, B3, B4] (若年女性クリア声道・シラフ単母音幅)
const VOWELS = {
  a: [810, 1430, 2900, 3950, 115, 165, 240, 340],
  i: [340, 2500, 3350, 4200, 95,  175, 250, 340],
  u: [390, 1380, 2680, 3850, 105, 165, 235, 330],
  e: [540, 2140, 3020, 4050, 105, 165, 240, 340],
  o: [560, 1040, 2750, 3900, 110, 160, 240, 330],
  N: [350, 1260, 2550, 3750, 145, 220, 270, 350],
};

// 子音定義: kind, durMs, locusF1, locusF2, noiseHz, noiseQ, noiseGain, voiced
const CONS = {
  p:  { kind: "stop", dur: 46, f1: 250, f2: 860,  nhz: 1500, nq: 1.1, ng: 0.07, voiced: false },
  b:  { kind: "stop", dur: 40, f1: 250, f2: 860,  nhz: 1300, nq: 1.1, ng: 0.03, voiced: true },
  t:  { kind: "stop", dur: 46, f1: 270, f2: 1800, nhz: 2700, nq: 1.4, ng: 0.07, voiced: false },
  d:  { kind: "stop", dur: 38, f1: 270, f2: 1800, nhz: 2500, nq: 1.4, ng: 0.03, voiced: true },
  k:  { kind: "stop", dur: 50, f1: 290, f2: 1920, nhz: 2200, nq: 1.5, ng: 0.08, voiced: false },
  g:  { kind: "stop", dur: 40, f1: 290, f2: 1920, nhz: 2000, nq: 1.5, ng: 0.03, voiced: true },
  s:  { kind: "fric", dur: 70, f1: 320, f2: 1800, nhz: 4900, nq: 2.0, ng: 0.06, voiced: false },
  sh: { kind: "fric", dur: 74, f1: 310, f2: 2220, nhz: 3100, nq: 1.9, ng: 0.08, voiced: false },
  z:  { kind: "fric", dur: 58, f1: 320, f2: 1800, nhz: 4400, nq: 2.0, ng: 0.04, voiced: true },
  j:  { kind: "fric", dur: 62, f1: 310, f2: 2220, nhz: 3000, nq: 1.9, ng: 0.05, voiced: true },
  ts: { kind: "affr", dur: 70, f1: 280, f2: 1800, nhz: 4700, nq: 2.0, ng: 0.06, voiced: false },
  ch: { kind: "affr", dur: 74, f1: 280, f2: 2220, nhz: 3200, nq: 1.9, ng: 0.08, voiced: false },
  h:  { kind: "asp",  dur: 56, f1: 480, f2: 1650, nhz: 2000, nq: 1.0, ng: 0.09, voiced: false },
  f:  { kind: "fric", dur: 62, f1: 340, f2: 1120, nhz: 2100, nq: 1.2, ng: 0.08, voiced: false },
  m:  { kind: "nas",  dur: 52, f1: 290, f2: 1050, nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
  n:  { kind: "nas",  dur: 50, f1: 310, f2: 1700, nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
  r:  { kind: "tap",  dur: 28, f1: 350, f2: 1680, nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
  y:  { kind: "glid", dur: 46, f1: 330, f2: 2450, nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
  w:  { kind: "glid", dur: 46, f1: 380, f2: 920,  nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
  N:  { kind: "nas",  dur: 0,  f1: 340, f2: 1250, nhz: 0,    nq: 1.0, ng: 0.0,  voiced: true },
};

// ============================================================================
// 3. 軽量 DSP 部品（2次共振器・BPF・LF風声門源）
// ============================================================================
function makeResonator() {
  return { y1: 0, y2: 0, a1: 0, a2: 0, g: 1 };
}

function setResonator(r, freq, bw, sr) {
  const f = clamp(freq, 80, sr * 0.44);
  const b = clamp(bw, 35, 1400);
  const rad = Math.exp(-Math.PI * b / sr);
  const cosw = Math.cos((2 * Math.PI * f) / sr);
  r.a1 = 2 * rad * cosw;
  r.a2 = -rad * rad;
  r.g = 1 - r.a1 - r.a2;
}

function stepResonator(r, x) {
  const y = r.g * x + r.a1 * r.y1 + r.a2 * r.y2;
  r.y2 = r.y1;
  r.y1 = y;
  return y;
}

function makeBpf() {
  return { x1: 0, x2: 0, y1: 0, y2: 0, b0: 0, b2: 0, a1: 0, a2: 0 };
}

function setBpf(f, freq, q, sr) {
  const w0 = (2 * Math.PI * clamp(freq, 200, sr * 0.42)) / sr;
  const alpha = Math.sin(w0) / (2 * Math.max(0.5, q));
  const invA0 = 1 / (1 + alpha);
  f.b0 = alpha * invA0;
  f.b2 = -alpha * invA0;
  f.a1 = (-2 * Math.cos(w0)) * invA0;
  f.a2 = (1 - alpha) * invA0;
}

function stepBpf(f, x) {
  const y = f.b0 * x + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1; f.x1 = x;
  f.y2 = f.y1; f.y1 = y;
  return y;
}

/**
 * 軽量 Fant LF 風 微分声門パルス（位相 p in [0, 1)、面積近似ゼロ）
 * 開大相（0..te）の滑らかな膨らみと、閉鎖点 te での負のインパルスのあと
 * 指数復帰相（te..1）で滑らかに戻る。
 */
function lfPulse(p, te = 0.56, ta = 0.055) {
  if (p < te) {
    const u = p / te;
    // 0 -> 正の山 -> te で -1.0 へ落ち込む滑らか曲線
    const wave = Math.sin(Math.PI * u) * Math.exp(1.35 * (u - 0.72)) - 1.0 * Math.pow(u, 6);
    return wave;
  }
  const d = (p - te) / ta;
  return -Math.exp(-d) * (1 - (p - te) / (1 - te + 1e-6));
}

// ============================================================================
// 4. メイン合成関数 synthKarui
// ============================================================================
export function synthKarui(text, opts = {}) {
  const presetName = opts.preset && KARUI_PRESETS[opts.preset] ? opts.preset : "karui";
  const p = { ...KARUI_PRESETS[presetName], ...opts };
  const sr = opts.sr || KARUI_SR;
  const rng = makeRng(opts.seed ?? 2026);

  const moras = parseMoras(text);
  if (moras.length === 0) {
    const silence = new Float32Array(Math.round(sr * 0.1));
    return { samples: silence, sr, wav: encodeWav(silence, sr), moras: [] };
  }

  // フレーズ単位の総時間とピッチ設計（藤崎風：句頭立ち上がり + 自然下降）
  const tempo = clamp(p.tempo || 1.0, 0.5, 2.0);
  const segs = [];
  let phraseMoraCount = 0;
  let totalMs = 60; // 先頭マージン
  segs.push({ type: "pause", startMs: 0, endMs: 60 });

  // 句の長さを数える
  const phraseLens = [];
  let curLen = 0;
  for (const m of moras) {
    if (m.type === "pause") { phraseLens.push(Math.max(1, curLen)); curLen = 0; }
    else if (m.type === "mora") curLen++;
  }
  phraseLens.push(Math.max(1, curLen));

  let phraseIdx = 0;
  for (let i = 0; i < moras.length; i++) {
    const m = moras[i];
    const dur = m.durMs / tempo;
    const startMs = totalMs;
    const endMs = totalMs + dur;
    if (m.type === "pause") {
      segs.push({ ...m, startMs, endMs });
      phraseIdx++;
      phraseMoraCount = 0;
    } else if (m.type === "sokuon") {
      segs.push({ ...m, startMs, endMs });
    } else {
      const pLen = phraseLens[phraseIdx] || 1;
      const frac = phraseMoraCount / Math.max(1, pLen - 1);
      // 1モーラ目は低めから立ち上がり、2モーラ目でピーク、以後ゆるやかに下降
      const accentSt = phraseMoraCount === 0 ? -0.9 : phraseMoraCount === 1 ? 1.8 : 1.4 - 3.6 * frac;
      segs.push({ ...m, startMs, endMs, accentSt, isPhraseStart: phraseMoraCount === 0 });
      phraseMoraCount++;
    }
    totalMs = endMs;
  }
  // 末尾マージン
  segs.push({ type: "pause", startMs: totalMs, endMs: totalMs + 100 });
  totalMs += 100;

  const totalSamples = Math.max(1, Math.round((totalMs / 1000) * sr));
  const out = new Float32Array(totalSamples);

  // 4段カスケードフォルマント共振器 + 子音BPF + 3.35kHz艶リングBPF + 息ノイズHPF + ティルトLPF
  const res = [makeResonator(), makeResonator(), makeResonator(), makeResonator()];
  const consBpf = makeBpf();
  const ringBpf = makeBpf();
  let phase = 0;
  let curF = [...VOWELS.a];
  let curF0 = p.baseF0;
  let voiceEnv = 0;
  let noiseEnv = 0;
  let dcPrevX = 0, dcPrevY = 0;
  let tiltY = 0;
  let breathHpPrev = 0;
  let silkLp = 0;
  let segIdx = 0;
  const ctrlStep = Math.round(sr / 1000); // 1ms ごとにフィルタ係数更新
  const tractScale = p.tractScale || 1.0;
  const lfTe = p.lfTe ?? 0.56;
  const lfTa = p.lfTa ?? 0.072;
  const ringGain = p.ringGain || 0;
  const scoopSt = p.scoopSt || 0;
  const vibDepth = p.vibDepth ?? 0.004;

  // 初期係数
  for (let k = 0; k < 4; k++) setResonator(res[k], curF[k] * tractScale, curF[k + 4], sr);
  setBpf(consBpf, 3500, 2.0, sr);
  setBpf(ringBpf, p.ringHz || 3350, p.ringQ || 4.2, sr);

  let activeConsNoiseGain = 0;

  for (let n = 0; n < totalSamples; n++) {
    const tMs = (n / sr) * 1000;
    while (segIdx < segs.length - 1 && tMs >= segs[segIdx].endMs) segIdx++;
    const seg = segs[segIdx];

    if (n % ctrlStep === 0) {
      let targetV = 0;
      let targetN = 0;
      let targetF = curF;
      let targetF0 = p.baseF0;
      let smoothF = 0.22; // 1ms あたりのフォルマント追従速度

      if (seg.type === "mora") {
        const localMs = tMs - seg.startMs;
        const durMs = seg.endMs - seg.startMs;
        const cInfo = seg.c ? CONS[seg.c] : null;
        const vFmt = VOWELS[seg.v] || VOWELS.a;
        const cDur = cInfo ? Math.min(cInfo.dur / tempo, durMs * 0.55) : 0;

        // ピッチ曲線（句内アクセント＋句頭すくい上げ＋疑問上昇＋微小ビブラート）
        let st = seg.accentSt;
        if (scoopSt !== 0 && seg.isPhraseStart && localMs < 55) {
          st += scoopSt * Math.exp(-localMs / 18);
        }
        if (seg.rising && localMs > durMs * 0.45) {
          st += 4.5 * ((localMs - durMs * 0.45) / (durMs * 0.55));
        }
        targetF0 = p.baseF0 * Math.pow(2, st / 12) * (1 + vibDepth * Math.sin(2 * Math.PI * 5.4 * (tMs / 1000)));

        if (cInfo && localMs < cDur) {
          const u = localMs / Math.max(1, cDur);
          // 子音ローカスを目標フォルマントに設定（Delattre 1955）
          targetF = [cInfo.f1, cInfo.f2, vFmt[2], vFmt[3], vFmt[4] * 1.2, vFmt[5] * 1.2, vFmt[6], vFmt[7]];
          smoothF = 0.32;

          if (cInfo.kind === "stop") {
            // 閉鎖相（0..0.72）→ 滑らかバースト（0.72..1.0）
            targetV = cInfo.voiced ? 0.25 : 0.0;
            if (u > 0.70) {
              const bu = (u - 0.70) / 0.30;
              targetN = Math.sin(Math.PI * bu) * cInfo.ng;
              setBpf(consBpf, cInfo.nhz, cInfo.nq, sr);
            }
          } else if (cInfo.kind === "fric") {
            // 滑らか山形包絡（MIMI の突発高域スパイクを防ぐ）
            targetV = cInfo.voiced ? 0.42 : 0.0;
            targetN = Math.pow(Math.sin(Math.PI * u), 1.35) * cInfo.ng;
            setBpf(consBpf, cInfo.nhz, cInfo.nq, sr);
          } else if (cInfo.kind === "affr") {
            targetV = 0.0;
            if (u > 0.35) {
              const fu = (u - 0.35) / 0.65;
              targetN = Math.pow(Math.sin(Math.PI * fu), 1.35) * cInfo.ng;
              setBpf(consBpf, cInfo.nhz, cInfo.nq, sr);
            }
          } else if (cInfo.kind === "asp") {
            targetV = 0.08 * u;
            targetN = Math.pow(Math.sin(Math.PI * u), 1.2) * cInfo.ng;
            setBpf(consBpf, vFmt[1], 1.2, sr);
          } else if (cInfo.kind === "nas") {
            targetV = 0.62;
            targetF = [cInfo.f1, cInfo.f2, 2500, 3700, 140, 220, 260, 340];
          } else if (cInfo.kind === "tap") {
            // ラ行 28ms 舌先タップ
            targetV = 0.45 + 0.35 * Math.abs(2 * u - 1);
            targetF = [cInfo.f1, cInfo.f2, 2350, 3800, 110, 155, 220, 300];
          } else if (cInfo.kind === "glid") {
            targetV = 0.85;
            smoothF = 0.16;
          }
        } else {
          // 母音定常部（シラフな単母音コアを保つ）
          const vLocal = localMs - cDur;
          const vDur = Math.max(1, durMs - cDur);
          const vu = vLocal / vDur;
          // 拗音（きゃ等）は母音前半で /i/ からの滑らかなわたりを入れる
          if (seg.palatal && vu < 0.32) {
            const blend = vu / 0.32;
            targetF = VOWELS.i.map((val, idx) => val * (1 - blend) + vFmt[idx] * blend);
          } else {
            targetF = vFmt;
          }
          // 語尾やポーズ前は滑らかにフェードアウト
          const nextSeg = segs[segIdx + 1];
          const tailFade = (nextSeg && nextSeg.type !== "mora" && vu > 0.78)
            ? 1 - (vu - 0.78) / 0.22
            : 1.0;
          targetV = (seg.v === "N" ? 0.68 : 0.95) * clamp(tailFade, 0.05, 1.0);
          targetN = 0;
          smoothF = 0.20;
        }
      }

      // 1ms 平滑化
      curF0 += (targetF0 - curF0) * 0.18;
      for (let k = 0; k < 8; k++) curF[k] += (targetF[k] - curF[k]) * smoothF;
      for (let k = 0; k < 4; k++) {
        setResonator(res[k], curF[k] * tractScale, curF[k + 4], sr);
      }
      // 包絡目標
      voiceEnv += (targetV - voiceEnv) * (targetV > voiceEnv ? 0.20 : 0.14);
      noiseEnv += (targetN - noiseEnv) * 0.18;
      activeConsNoiseGain = noiseEnv;
    }

    // サンプル単位の発振と声道通過
    const white = rng();
    const jitter = 1 + 0.002 * white;
    phase += (curF0 * jitter) / sr;
    if (phase >= 1) phase -= 1;

    // 声門源：LF 風パルス（つやモードは閉鎖エッジを引き締める）+ 帯域同期高域シルク気息
    const breathHp = white - 0.88 * breathHpPrev;
    breathHpPrev = white;
    const glottal = lfPulse(phase, lfTe, lfTa) + (p.breathiness || 0.08) * 0.5 * breathHp;

    // スペクトル傾斜（声の温かみ）
    const tiltAlpha = clamp(p.tilt ?? 0.24, 0.05, 0.8);
    tiltY = (1 - tiltAlpha) * glottal + tiltAlpha * tiltY;

    // 4段カスケード声道共振器
    const glottalVoiced = tiltY * voiceEnv;
    let sig = glottalVoiced;
    sig = stepResonator(res[0], sig);
    sig = stepResonator(res[1], sig);
    sig = stepResonator(res[2], sig);
    sig = stepResonator(res[3], sig);

    // 3.35 kHz Speaker's Ring（声門源から並列抽出し、F1/F2 を汚さずに表面の艶・光沢を宿す）
    const ringSig = ringGain > 0 ? stepBpf(ringBpf, glottalVoiced) * ringGain : 0;

    // 母音包絡に同期した高域シルク息（3-7 kHz のみ通して Link 01 同期と Air-Caress 滑らかさを両立）
    silkLp = 0.45 * breathHp + 0.55 * silkLp;
    const syncSilk = silkLp * voiceEnv * (p.breathiness || 0.08) * 0.28;
    const consSig = stepBpf(consBpf, white) * activeConsNoiseGain * 1.15;

    // DC 除去ハイパス（~35 Hz）
    const raw = (sig + ringSig) * 0.55 + syncSilk + consSig;
    const dcOut = raw - dcPrevX + 0.995 * dcPrevY;
    dcPrevX = raw;
    dcPrevY = dcOut;

    out[n] = dcOut;
  }

  // ピーク正規化＋ソフトリミッタ（音割れ防止）
  let peak = 1e-6;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const gain = 0.82 / peak;
  for (let i = 0; i < totalSamples; i++) {
    out[i] = Math.tanh(out[i] * gain);
  }

  return {
    samples: out,
    sr,
    wav: encodeWav(out, sr),
    moras,
    preset: presetName,
  };
}
