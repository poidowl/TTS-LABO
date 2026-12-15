#!/usr/bin/env node
/**
 * kuda.mjs — 0バイト純粋物理・分岐声道管デジタルウェーブガイド音声合成エンジン (管 / KUDA)
 *
 * 100% 純JS・ゼロ依存・0バイト重み・ゼロEQ・ゼロ別系統フォルマントバンクの物理声道管シンセサイザ。
 * 5極カスケードIIRの構造限界 (母音/子音分断・固定笛・高RQA停滞・低CPP・2kHz鼻声山) を
 * 真の分岐声道デジタルウェーブガイド (Kelly-Lochbaum) により根本から突破しつつ、
 * Dual-ASR (ReazonSpeech-k2-v2 + SenseVoice-Small) と 130本音響X線の両輪で調音物理を鍛え上げた版。
 *
 * 物理構造:
 *   1. M=31 若年女性主声道管 (L=12.4cm @ 88.2kHz 2倍速 Kelly-Lochbaum 散乱格子)
 *      - 解剖学的5母音断面積ペンタゴン (a/i/u/e/o 0.22〜5.9cm² 狭窄コントラスト) + 6種全身調音姿勢 (CPOST)
 *      - Titze & Story (1997) 動的軟粘膜喉頭管カラー (j=0..3)
 *      - Dang, Honda & Suzuki (1994) 4.0cm 閉端副鼻腔側枝 (MS=10 @ SIN_J=15, 現実的結合面積 0.18cm²)
 *      - 解剖学的鼻道管 (MN=23 @ VEL_J=14) + 連続軟口蓋ゲート (velGate: クリックゼロ)
 *      - 浅い若年梨状窩側枝 (MP=3 @ PIR_J=4) + Flanagan (1972) 円形ピストン放射インピーダンス × √(A_exit)
 *      - 非両唇子音時の口唇開離 (lipPart) ＋ 硬口蓋歯擦音舌下前腔 (sibPalCav: し/しゃ/しょ/ち/じ均等4.4kHz)
 *   2. Fant-LF 滑らか2段指数リターン相 + 複合 Bernoulli-OpenChink 声門流 + 粘膜弾性(ta1/tp/jit微小ゆらぎ):
 *      - Klatt & Klatt (1990) 3極温息・後部声門間隙気流 + 語頭生理的ソフトオンセット (偽/p/破裂ゼロ)
 *      - 物理4系統分離ダイポール乱流 (歯茎歯擦 6.5kHz / 若年女性口蓋歯擦 4.4kHz / 広帯域破裂 / 声門気息: 相互リークゼロ)
 *      - 2段三角 C¹ 平滑歯擦エンベロープ + 日本語本来の VOT 分離 (k/t/p, g/d/b, 有声摩擦 z/j) + 軟組織3D位相分散
 *      - 日本語音韻規則 (助詞「は」→ワ、長音「おう/えい」→ー、無声子音間のみの狭母音無声化)
 *   3. Butterworth アンチエイリアシング・リサンプラ (24kHz / 44.1kHz 等に対応)
 * 動作環境:
 *   Node.js / ブラウザ両対応の完全1ファイル独立 ESM (外部 import ゼロ)。
 *   - ESM: `import { synthKuda } from "./kuda.mjs"; const { wav, samples, sr } = synthKuda("こんにちは");`
 *   - CLI: `node kuda.mjs [--preset kawaii|amae|genki|clear|astra] [--sr 24000|44100] [--flat Hz] [--seed N] -o out.wav "テキスト"`
 */
export const SR = 44100;
const FP = 5.0;

export function makeRng(seed) {
  let a = (Math.trunc(seed) ^ 0x6d2b79f5) >>> 0;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296.0;
  };
  return { random, uniform: (lo, hi) => lo + (hi - lo) * random() };
}

const ROMA3 = {
  sha: "シャ", shi: "シ", shu: "シュ", she: "シェ", sho: "ショ",
  cha: "チャ", chi: "チ", chu: "チュ", che: "チェ", cho: "チョ",
  tsu: "ツ", tsa: "ツァ", tsi: "ツィ", tse: "ツェ", tso: "ツォ",
  kya: "キャ", kyi: "キ", kyu: "キュ", kye: "キェ", kyo: "キョ",
  gya: "ギャ", gyi: "ギ", gyu: "ギュ", gye: "ギェ", gyo: "ギョ",
  sya: "シャ", syi: "シ", syu: "シュ", sye: "シェ", syo: "ショ",
  zya: "ジャ", zyi: "ジ", zyu: "ジュ", zye: "ジェ", zyo: "ジョ",
  jya: "ジャ", jyi: "ジ", jyu: "ジュ", jye: "ジェ", jyo: "ジョ",
  tya: "チャ", tyi: "チ", tyu: "チュ", tye: "チェ", tyo: "チョ",
  cya: "チャ", cyi: "チ", cyu: "チュ", cye: "チェ", cyo: "チョ",
  dya: "ヂャ", dyi: "ヂ", dyu: "ヂュ", dye: "ヂェ", dyo: "ヂョ",
  nya: "ニャ", nyi: "ニ", nyu: "ニュ", nye: "ニェ", nyo: "ニョ",
  hya: "ヒャ", hyi: "ヒ", hyu: "ヒュ", hye: "ヒェ", hyo: "ヒョ",
  bya: "ビャ", byi: "ビ", byu: "ビュ", bye: "ビェ", byo: "ビョ",
  pya: "ピャ", pyi: "ピ", pyu: "ピュ", pye: "ピェ", pyo: "ピョ",
  mya: "ミャ", myi: "ミ", myu: "ミュ", mye: "ミェ", myo: "ミョ",
  rya: "リャ", ryi: "リ", ryu: "リュ", rye: "リェ", ryo: "リョ",
  fya: "フャ", fyu: "フュ", fyo: "フョ", vya: "ヴャ", vyu: "ヴュ", vyo: "ヴョ",
  pha: "ファ", phi: "フィ", phu: "フ", phe: "フェ", pho: "フォ", phy: "フィ",
  thi: "ティ", dhi: "ディ", twu: "トゥ", dwu: "ドゥ", dzu: "ヅ", dzi: "ヂ",
  tha: "サ", thu: "ス", the: "ゼ", tho: "ソ",
  wha: "ワ", whi: "ウィ", whu: "ウ", whe: "ウェ", who: "ウォ",
  kwa: "クァ", gwa: "グァ", xtu: "ッ", xya: "ャ", xyu: "ュ", xyo: "ョ",
};
const ROMA2 = {
  ka: "カ", ki: "キ", ku: "ク", ke: "ケ", ko: "コ",
  sa: "サ", si: "シ", su: "ス", se: "セ", so: "ソ",
  ta: "タ", ti: "チ", tu: "ツ", te: "テ", to: "ト",
  na: "ナ", ni: "ニ", nu: "ヌ", ne: "ネ", no: "ノ",
  ha: "ハ", hi: "ヒ", hu: "フ", he: "ヘ", ho: "ホ",
  ma: "マ", mi: "ミ", mu: "ム", me: "メ", mo: "モ",
  ya: "ヤ", yi: "イ", yu: "ユ", ye: "イェ", yo: "ヨ",
  ra: "ラ", ri: "リ", ru: "ル", re: "レ", ro: "ロ",
  wa: "ワ", wi: "ウィ", wu: "ウ", we: "ウェ", wo: "ヲ",
  ga: "ガ", gi: "ギ", gu: "グ", ge: "ゲ", go: "ゴ",
  za: "ザ", zi: "ジ", zu: "ズ", ze: "ゼ", zo: "ゾ",
  da: "ダ", di: "ヂ", du: "ヅ", de: "デ", do: "ド",
  ba: "バ", bi: "ビ", bu: "ブ", be: "ベ", bo: "ボ",
  pa: "パ", pi: "ピ", pu: "プ", pe: "ペ", po: "ポ",
  ja: "ジャ", ji: "ジ", ju: "ジュ", je: "ジェ", jo: "ジョ",
  fa: "ファ", fi: "フィ", fu: "フ", fe: "フェ", fo: "フォ",
  va: "ヴァ", vi: "ヴィ", vu: "ヴ", ve: "ヴェ", vo: "ヴォ",
  ca: "カ", ci: "シ", cu: "ク", ce: "セ", co: "コ",
  qa: "クァ", qi: "クィ", qu: "ク", qe: "クェ", qo: "クォ",
  xa: "ァ", xi: "ィ", xu: "ゥ", xe: "ェ", xo: "ォ",
};
const ROMA1 = { a: "ア", i: "イ", u: "ウ", e: "エ", o: "オ" };
const CONS_FB = {
  t: "ト", d: "ド", k: "ク", c: "ク", g: "グ", s: "ス", z: "ズ",
  p: "プ", b: "ブ", v: "ブ", f: "フ", m: "ム", r: "ル", j: "ジ",
  w: "ウ", y: "イ", q: "ク", x: "クス",
};
const MACRON = { ā: "a-", ī: "i-", ū: "u-", ē: "e-", ō: "o-", â: "a-", î: "i-", û: "u-", ê: "e-", ô: "o-" };

export function romajiToKata(s) {
  let str = String(s || "");
  if (!/[A-Za-z-āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/.test(str)) return str;
  if (/[āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/.test(str)) str = str.replace(/[āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/g, (c) => MACRON[c.toLowerCase()] || c);
  const low = str.toLowerCase().replace(/l/g, "r");
  let out = "", i = 0;
  const n = str.length;
  while (i < n) {
    const ch = low[i];
    if (ch < "a" || ch > "z") {
      if (ch === "-" && out.length && !/[、。，．,.!！?？… 　/|]/.test(out[out.length - 1])) out += "ー";
      else out += str[i];
      i++;
      continue;
    }
    if (low.startsWith("xtsu", i)) { out += "ッ"; i += 4; continue; }
    if (ch === "n") {
      const nx = low[i + 1] || "", nx2 = low[i + 2] || "";
      if (nx === "n") { out += "ン"; i += /[aiueoy]/.test(nx2) ? 1 : 2; continue; }
      if ((nx === "'" || nx === "’") && /[aiueoy]/.test(nx2)) { out += "ン"; i += 2; continue; }
      if (!/[aiueoy]/.test(nx)) { out += "ン"; i++; continue; }
    }
    if (ch === "m" && (low[i + 1] === "b" || low[i + 1] === "p")) { out += "ン"; i++; continue; }
    if (low.startsWith("tch", i) || low.startsWith("ck", i)) { out += "ッ"; i++; continue; }
    if (ch === low[i + 1] && !/[aiueon]/.test(ch)) {
      if (ch === "r" || ch === "h" || ch === "w" || ch === "y") { i++; continue; }
      out += "ッ"; i++; continue;
    }
    const s3 = low.slice(i, i + 3);
    if (ROMA3[s3]) { out += ROMA3[s3]; i += 3; continue; }
    const s2 = low.slice(i, i + 2);
    if (ROMA2[s2]) { out += ROMA2[s2]; i += 2; continue; }
    if (ROMA1[ch]) { out += ROMA1[ch]; i++; continue; }
    if (s2 === "ch") { out += "チ"; i += 2; continue; }
    if (s2 === "sh") { out += "シュ"; i += 2; continue; }
    if (s2 === "ts") { out += "ツ"; i += 2; continue; }
    if (s2 === "th") { out += "ス"; i += 2; continue; }
    if (s2 === "ph") { out += "フ"; i += 2; continue; }
    if (ch === "h") { out += (out.length && /[ァ-ヶ]$/.test(out)) ? "ー" : "フ"; i++; continue; }
    if (CONS_FB[ch]) { out += CONS_FB[ch]; i++; continue; }
    i++;
  }
  return out;
}

export function toKata(s) {
  const src = romajiToKata(s);
  let out = "";
  for (const ch of src) {
    const code = ch.codePointAt(0);
    out += (code >= 0x3041 && code <= 0x3096) ? String.fromCodePoint(code + 0x60) : ch;
  }
  return out;
}

export function smooth1(x, ms) {
  const n = x.length;
  const out = new Float64Array(n);
  const k = Math.max(1, Math.trunc(ms / FP));
  if (k <= 1 || n === 0) {
    for (let i = 0; i < n; i++) out[i] = x[i];
    return out;
  }
  const N = n + 2 * k;
  const a = new Float64Array(N);
  const x0 = x[0], xLast = x[n - 1];
  for (let i = 0; i < k; i++) { a[i] = x0; a[k + n + i] = xLast; }
  for (let i = 0; i < n; i++) a[k + i] = x[i];
  const off = Math.floor((k - 1) / 2);
  const inv = 1.0 / k;
  const startBase = k + off - (k - 1);
  let sum = 0.0;
  for (let m = 0; m < k; m++) sum += a[startBase + m];
  out[0] = sum * inv;
  for (let i = 1; i < n; i++) {
    sum += a[startBase + i + k - 1] - a[startBase + i - 1];
    out[i] = sum * inv;
  }
  return out;
}

export function encodeWav(samples, sampleRate = SR) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), view = new DataView(buf);
  const writeAscii = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeAscii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(Math.max(-1.0, Math.min(1.0, samples[i])) * 32767.0), true);
  return new Uint8Array(buf);
}

const M = 31;
const MN = 23;
const MS = 10;
const MP = 3;
const VEL_J = 14;
const SIN_J = 15;
const PIR_J = 4;

const kawaii = { hz: 296.0, smile: 0.54, rd_base: 1.40, rd_tail: 2.14, scoop: 1.54, asp: 0.044, aspMid: 0.178, rate: 1.00 };
export const KUDA_PRESETS = {
  kawaii,
  astra: { ...kawaii, oralGlideMs: 55, velumGlideMs: 95, clearArtic: true, voiceAttackMs: 80, softHandoff: true, accentLung: 0.055, epiLen: 5, epiArea: 0.34, closureSharpness: 1.4, returnTimeScale: 0.88 },
  clear: {
    ...kawaii,
    epiLen: 6, epiArea: 0.30, pharOpen: 1.35, mpLen: 5, sinOnNasal: true,
    wallLoss: 0.9996, cheekLoss: 0.9995, epiLoss: 0.9996,
    fleshYield: 0.095, neckRad: 0.072,
    rgClosed: 0.958, rgOpenDrop: 0.145,
    rd_base: 1.24, rd_tail: 1.92, oqFloor: 0.61,
    closureSharpness: 2.46, returnTimeScale: 0.67,
    chinkScale: 0.24, asp: 0.013, aspMid: 0.030, syncAsp: true,
    jitterScale: 0.24, epiSway: 0.026,
    accentLung: 0.098, agcDepth: 0.10,
    mucosalRing: true, mucosalDirect: 0.50, mucosalDrive: 0.24, mucosalFb: 0.265,
    mucosalCutoffHz: 2350, mucosalOctave: 0.12, mucosalThird: 0.085, mucosalAttackMs: 46,
    chestBody: 1.52, voiceAttackMs: 74,
    viscAlpha: 0.79, roomScale: 0.05,
    vowelContrast: 1.02, clearArtic: true,
  },
  amae:   { hz: 286.0, smile: 0.48, rd_base: 1.54, rd_tail: 2.28, scoop: 1.68, asp: 0.050, aspMid: 0.195, rate: 1.08 },
  genki:  { hz: 306.0, smile: 0.60, rd_base: 1.38, rd_tail: 2.06, scoop: 1.35, asp: 0.044, aspMid: 0.182, rate: 0.95 },
  manzai_mac: {
    ...kawaii,
    hz: 244.0, tractScale: 0.96, smile: 0.54, scoop: 0.65, pau_s: 0.14, preSec: 0.24, postSec: 0.20,
    epiLen: 4, epiArea: 0.33, pharOpen: 1.08, mpLen: 3, sinOnNasal: false,
    wallLoss: 0.9982, cheekLoss: 0.9973, epiLoss: 0.9984,
    fleshYield: 0.03, neckRad: 0.02,
    rgClosed: 0.928, rgOpenDrop: 0.132,
    rd_base: 1.34, rd_tail: 2.02, oqFloor: 0.64,
    closureSharpness: 1.28, returnTimeScale: 0.90,
    chinkScale: 0.65, asp: 0.028, aspMid: 0.110, syncAsp: true,
    jitterScale: 0.55, epiSway: 0.045,
    accentLung: 0.065, agcDepth: 0.22,
    mucosalRing: false, chestBody: 0.35, voiceAttackMs: 0,
    viscAlpha: 0.62, roomScale: 0.12,
    vowelContrast: 1.03, clearArtic: true, manzaiArtic: true,
  },
  manzai_pc: {
    ...kawaii,
    hz: 162.0, tractScale: 0.87, smile: 0.42, scoop: 0.48, pau_s: 0.15, preSec: 0.24, postSec: 0.20,
    epiLen: 5, epiArea: 0.33, pharOpen: 1.18, mpLen: 4, sinOnNasal: false,
    wallLoss: 0.9984, cheekLoss: 0.9975, epiLoss: 0.9985,
    fleshYield: 0.04, neckRad: 0.035,
    rgClosed: 0.932, rgOpenDrop: 0.134,
    rd_base: 1.28, rd_tail: 1.94, oqFloor: 0.62,
    closureSharpness: 1.38, returnTimeScale: 0.86,
    chinkScale: 0.55, asp: 0.024, aspMid: 0.095, syncAsp: true,
    jitterScale: 0.45, epiSway: 0.035,
    accentLung: 0.065, agcDepth: 0.22,
    mucosalRing: false, chestBody: 0.95, voiceAttackMs: 0,
    viscAlpha: 0.66, roomScale: 0.12,
    vowelContrast: 1.03, clearArtic: true, manzaiArtic: true,
  },
  manzai_mc: {
    ...kawaii,
    hz: 232.0, tractScale: 0.95, smile: 0.50, scoop: 0.85, pau_s: 0.18, preSec: 0.14, postSec: 0.16,
    epiLen: 5, epiArea: 0.31, pharOpen: 1.32, mpLen: 4, sinOnNasal: false,
    wallLoss: 0.9994, cheekLoss: 0.9992, epiLoss: 0.9994,
    fleshYield: 0.085, neckRad: 0.068,
    rgClosed: 0.952, rgOpenDrop: 0.140,
    rd_base: 1.28, rd_tail: 1.92, oqFloor: 0.62,
    closureSharpness: 2.20, returnTimeScale: 0.72,
    chinkScale: 0.26, asp: 0.016, aspMid: 0.040, syncAsp: true,
    jitterScale: 0.24, epiSway: 0.024,
    accentLung: 0.085, agcDepth: 0.12,
    mucosalRing: false, chestBody: 1.05, voiceAttackMs: 0,
    viscAlpha: 0.82, roomScale: 0.06,
    vowelContrast: 1.03, clearArtic: true, manzaiArtic: true,
  },
};

const K2V = {};
for (const [row, cons] of [
  ["アイウエオ", ""], ["カキクケコ", "k"], ["サシスセソ", "s"], ["タチツテト", "t"], ["ナニヌネノ", "n"], ["ハヒフヘホ", "h"],
  ["マミムメモ", "m"], ["ヤ・ユ・ヨ", "y"], ["ラリルレロ", "r"], ["ワ・・・ヲ", "w"], ["ガギグゲゴ", "g"], ["ザジズゼゾ", "z"],
  ["ダヂヅデド", "d"], ["バビブベボ", "b"], ["パピプペポ", "p"],
]) {
  const chars = Array.from(row);
  const vs = ["a", "i", "u", "e", "o"];
  for (let i = 0; i < 5; i++) if (chars[i] !== "・") K2V[chars[i]] = [cons, vs[i]];
}
Object.assign(K2V, {
  "シ": ["sh", "i"], "チ": ["ch", "i"], "ツ": ["ts", "u"], "ジ": ["j", "i"], "ヂ": ["j", "i"], "ヅ": ["z", "u"],
  "フ": ["f", "u"], "ヴ": ["b", "u"], "ヲ": ["", "o"],
});
const SMALL = { "ャ": "a", "ュ": "u", "ョ": "o", "ァ": "a", "ィ": "i", "ゥ": "u", "ェ": "e", "ォ": "o" };
const PALC = { s: "sh", z: "j", t: "ch", d: "j" };
const PAUSE = new Set(Array.from("、。，．,.!！?？… 　"));
const PLACE = {
  p: "lab", b: "lab", m: "lab", f: "lab", w: "lab",
  t: "alv", d: "alv", n: "alv", s: "alv", z: "alv", ts: "alv", r: "alv",
  sh: "pal", ch: "pal", j: "pal", y: "pal",
  k: "vel", g: "vel", h: "glot", "": null,
};
const MANNER = {
  p: "stop", b: "stop", t: "stop", d: "stop", k: "stop", g: "stop",
  m: "nas", n: "nas",
  s: "fric", z: "fric", sh: "fric", j: "fric", f: "fric",
  ch: "affr", ts: "affr", h: "h", r: "tap", y: "glide", w: "glide", "": null,
};
const VOICELESS = new Set(["k", "s", "sh", "t", "ch", "ts", "h", "f", "p"]);
const VOICED_OBS = new Set(["g", "d", "b", "z", "j"]);
const ALV_SIB = new Set(["s", "z", "ts"]);
const PAL_SIB = new Set(["sh", "j", "ch"]);
const SPECIAL = new Set(["ン", "ッ", "ー"]);
const PART = new Set(Array.from("モニガヲデヘテ"));
const LONGV = { a: "ア", i: "イ", u: "ウ", e: "エイ", o: "オウ" };
const HA_LEXICAL_END = new Set(["ハハ", "チチハハ", "コノハ", "ソノハ", "アノハ", "ドノハ", "イロハ", "アロハ", "ヤマハ", "ナハ"]);
const NO_TO_MO_U_RE = /^(?:ウエ(?![ンイ])|ウチ|ウシロ|ウラ|ウミ|ウタ(?![ンイ])|ウン|ウワサ|ウワギ|ウゴキ|ウサギ|ウナギ)/;
const NO_ONLY_U_RE = /^(?:ウデ|ウソ|ウマ|ウシ)/;

export const ACCENT_KAWAII = {
  reg: 335.0, rng: 9.2, jump: 4.8, fall: 5.2, sag: 1.0, lag: 1.0, rlag: 0.5,
  ds: 1.7, ds_h: 0.4, reset: 0.72, decl: 0.9, fin: 0.55, qrise: 5.8, sm: 32.0,
};

function splitMarked(text) {
  const out = [];
  for (const ch of toKata(text)) {
    if (ch === "⟪" || ch === "⟫" || ch === "\uE010" || ch === "\uE011" || ch === "\uE012" || ch === "‹" || ch === "›" || ch === "˘") continue;
    if (ch === "'" || ch === "’") out.push("'");
    else if (ch === " " || ch === "/" || ch === "|") {
      if (out.length && out[out.length - 1] !== "/" && out[out.length - 1] !== "、") out.push("/");
    } else if (ch === "?" || ch === "？") {
      if (out.length && (out[out.length - 1] === "/" || out[out.length - 1] === "、")) out[out.length - 1] = "?";
      else if (out.length) out.push("?");
    } else if (PAUSE.has(ch)) {
      if (out.length && out[out.length - 1] === "/") out[out.length - 1] = "、";
      else if (out.length && out[out.length - 1] !== "、" && out[out.length - 1] !== "?") out.push("、");
    } else if (SMALL[ch] && out.length && !["、", "ッ", "ン", "ー", "'", "/"].includes(out[out.length - 1])) {
      out[out.length - 1] += ch;
    } else if (K2V[ch] || ch === "ッ" || ch === "ン" || ch === "ー" || ch === "#") {
      out.push(ch);
    }
  }
  while (out.length && (out[out.length - 1] === "、" || out[out.length - 1] === "/")) out.pop();
  return out;
}

export function annotate(text) {
  const toks = splitMarked(String(text || "").replace(/0/g, "#"));
  const clean = [], phr = [];
  let cur = null, k = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === "、" || t === "/" || t === "?") {
      if (t === "?" && cur !== null) cur[3] = 1;
      if (t === "、" || (t === "?" && i + 1 < toks.length)) clean.push("、");
      cur = null;
      continue;
    }
    if (t === "#") { if (cur !== null && cur[2] === null) cur[2] = 0; continue; }
    if (t === "'") { if (cur !== null) cur[2] = k - cur[0]; continue; }
    if (cur === null) { cur = [k, 0, null, 0]; phr.push(cur); }
    cur[1] += 1;
    clean.push(t);
    k += 1;
  }
  return [clean.join(""), phr];
}

function guessPhrases(moras) {
  const chunks = [], qs = [];
  let cur = [];
  for (const m of moras) {
    const t = typeof m === "object" ? m.t : m;
    if (t === "'" || t === "/") continue;
    if (t === "、" || t === "?") {
      if (cur.length) { chunks.push(cur); qs.push(t === "?"); cur = []; }
      else if (t === "?" && qs.length) qs[qs.length - 1] = true;
    } else cur.push(t);
  }
  if (cur.length) { chunks.push(cur); qs.push(false); }
  const phr = [];
  let k = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const seg = chunks[ci], L = seg.length;
    const W = L - ((PART.has(seg[L - 1]) && L > 2) ? 1 : 0);
    let acc = W >= 3 ? Math.max(1, W - 2) : 1;
    while (acc > 1 && SPECIAL.has(seg[acc - 1])) acc--;
    phr.push([k, L, acc, qs[ci] ? 1 : 0]);
    k += L;
  }
  return phr;
}

function heavy(m1, m2) {
  return SPECIAL.has(m2.t) || (m1.v != null && (LONGV[m1.v] || "").includes(m2.t));
}

function smoothTri(x, k) {
  if (k <= 1 || !x.length) return x.slice();
  let cur = x.slice();
  for (let p = 0; p < 2; p++) {
    const hl = p === 0 ? Math.floor(k / 2) : (k - 1 - Math.floor(k / 2));
    const hr = k - 1 - hl, n = cur.length;
    const pad = new Float64Array(hl + n + hr), c = new Float64Array(pad.length + 1);
    for (let i = 0; i < hl; i++) pad[i] = cur[0];
    for (let i = 0; i < n; i++) pad[hl + i] = cur[i];
    for (let i = 0; i < hr; i++) pad[hl + n + i] = cur[n - 1];
    for (let i = 0; i < pad.length; i++) c[i + 1] = c[i] + pad[i];
    const nx = new Array(n);
    for (let i = 0; i < n; i++) nx[i] = (c[i + k] - c[i]) / k;
    cur = nx;
  }
  return cur;
}

export function f0Rule(moras, n, opts = {}) {
  const {
    phrases: inPhr = null, question = false, reg = 340.0, rng = 8.0, jump = 4.0, fall = 5.0,
    sag = 1.0, lag = 1.0, rlag = 0.5, ds = 2.0, ds_h = 0.5, reset = 0.6, decl = 1.2, fin = 2.5, qrise = 5.0,
    sm = 35.0, fp_ms = 5.0, fit_range = true,
  } = opts;
  const ml = moras.slice();
  let phrases;
  if (!inPhr) {
    phrases = guessPhrases(ml);
  } else {
    const nonPau = ml.filter((m) => m.kind !== "pau").map((m) => m.t);
    phrases = inPhr.map((p) => (p[2] != null ? p.slice() : [p[0], p[1], guessPhrases(nonPau.slice(p[0], p[0] + p[1]))[0][2], ...p.slice(3)]));
  }
  const idx = [];
  for (let j = 0; j < ml.length; j++) if (ml[j].kind !== "pau") idx.push(j);
  const lv = new Array(ml.length).fill(null);
  if (idx.length && phrases.length) {
    let top = 0.0;
    for (let pi = 0; pi < phrases.length; pi++) {
      const [s, L, acc, qf] = phrases[pi];
      if (pi > 0) {
        const [ps, pL, pacc] = phrases[pi - 1];
        const prevEnd = idx[ps + pL - 1], thisStart = idx[s];
        top -= pacc ? ds : ds_h;
        let hasPau = false;
        for (let j = prevEnd + 1; j < thisStart; j++) if (ml[j].kind === "pau") { hasPau = true; break; }
        if (hasPau) top *= (1 - reset);
      }
      const H = top, Lo = top - jump;
      const weak = L > 1 && heavy(ml[idx[s]], ml[idx[s + 1]]);
      for (let q = 0; q < L; q++) {
        const j = idx[s + q], pos = q + 1;
        let a, b;
        if (acc === 1 && pos === 1) { a = b = H; }
        else if (acc && pos > acc) {
          const d = fall + sag * (pos - acc - 1);
          a = b = H - d;
          if (pos === acc + 1) a = H - fall * (1 - lag);
        } else if (pos === 1) {
          a = b = weak ? (H - jump * 0.45) : Lo;
          if (L === 1) a = b = H - 1.0;
        } else {
          a = b = H;
          if (pos === 2 && !weak) a = H - jump * rlag;
        }
        lv[j] = [a, b];
      }
      if (qf) {
        const j = idx[s + L - 1];
        lv[j][1] = lv[j][0] + qrise;
      }
    }
    const last = idx[idx.length - 1];
    if (question) lv[last][1] = lv[last][0] + qrise;
    else if (!phrases[phrases.length - 1][3]) {
      lv[last][1] = lv[last][0] - fin;
      if (idx.length > 1) lv[idx[idx.length - 2]][1] -= fin * 0.25;
    }
  }
  const kt = [], kv = [];
  for (let i = 0; i < ml.length; i++) {
    if (lv[i] === null) continue;
    let b = ml[i].b, e = ml[i].e;
    if (e - b < 0.02) b = ml[i].a;
    kt.push(b, e);
    kv.push(lv[i][0], lv[i][1]);
  }
  if (!kt.length) return new Array(n).fill(0.0);
  const t0 = kt[0];
  for (let i = 0; i < kv.length; i++) kv[i] -= decl * (kt[i] - t0);
  const fp = fp_ms / 1000.0;
  let st = new Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = i * fp;
    if (t <= kt[0]) { st[i] = kv[0]; continue; }
    if (t >= kt[kt.length - 1]) { st[i] = kv[kv.length - 1]; continue; }
    while (kt[j + 1] < t) j++;
    const a = kt[j], b = kt[j + 1];
    const w = b <= a ? 0.0 : (t - a) / (b - a);
    st[i] = kv[j] + w * (kv[j + 1] - kv[j]);
  }
  st = smoothTri(st, Math.max(1, Math.trunc(sm / fp_ms)));
  const vs = st.slice().sort((a, b) => a - b);
  if (fit_range && rng) {
    const lo = vs[Math.trunc(0.05 * (vs.length - 1))];
    const hi = vs[Math.trunc(0.95 * (vs.length - 1))];
    const k = (hi - lo > 1e-6) ? (rng / (hi - lo)) : 1.0;
    for (let i = 0; i < n; i++) st[i] *= k;
    for (let i = 0; i < vs.length; i++) vs[i] *= k;
  }
  let sum = 0.0;
  for (let i = 0; i < vs.length; i++) sum += vs[i];
  const mu = sum / vs.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = reg * Math.pow(2.0, (st[i] - mu) / 12.0);
  return out;
}

function parseMorasWithMeta(text) {
  const s = toKata(String(text || ""))
    .replace(/([アカサタナハマヤラワガザダバパ])ァ/g, "$1ー").replace(/([イキシチニヒミリギジヂビピ])ィ/g, "$1ー")
    .replace(/([ウクスツヌフムユルグズヅブプ])ゥ/g, "$1ー").replace(/([エケセテネヘメレゲゼデベペ])ェ/g, "$1ー")
    .replace(/([オコソトノホモヨロゴゾドボポ])ォ/g, "$1ー");
  const ms = [];
  const inLex = [];
  const isCoda = [];
  let lexOpen = false;
  let hasAnyLex = false;
  const cuts = new Set();
  let mOrd = 0;
  for (const ch of s) {
    if (ch === "⟪" || ch === "\uE010" || ch === "‹") { lexOpen = true; hasAnyLex = true; continue; }
    if (ch === "⟫" || ch === "\uE011" || ch === "›") { lexOpen = false; continue; }
    if (ch === "\uE012" || ch === "˘") { if (isCoda.length) isCoda[isCoda.length - 1] = true; continue; }
    if (ch === "'" || ch === "’" || ch === "0" || ch === "#") continue;
    if (ch === "/" || ch === "|") { if (mOrd > 0) cuts.add(mOrd); continue; }
    if (PAUSE.has(ch)) {
      if (ch === " " || ch === "　") { if (mOrd > 0) cuts.add(mOrd); continue; }
      if (ms.length && ms[ms.length - 1] !== "、") { ms.push("、"); inLex.push(false); isCoda.push(false); }
    } else if (SMALL[ch] && ms.length && !["、", "ッ", "ン", "ー"].includes(ms[ms.length - 1])) {
      ms[ms.length - 1] += ch;
    } else if (K2V[ch] || ch === "ッ" || ch === "ン" || ch === "ー") {
      ms.push(ch);
      inLex.push(lexOpen);
      isCoda.push(false);
      mOrd++;
    }
  }
  while (ms.length && ms[0] === "、") { ms.shift(); inLex.shift(); isCoda.shift(); }
  while (ms.length && ms[ms.length - 1] === "、") { ms.pop(); inLex.pop(); isCoda.pop(); }

  const chunks = [];
  let cur = [], ord = 0;
  for (let i = 0; i < ms.length; i++) {
    if (ms[i] === "、") { if (cur.length) { chunks.push(cur); cur = []; } continue; }
    if (cuts.has(ord) && cur.length) { chunks.push(cur); cur = []; }
    cur.push(i); ord++;
  }
  if (cur.length) chunks.push(cur);
  for (const idxs of chunks) {
    if (idxs.length >= 2 && ms[idxs[idxs.length - 1]] === "ハ") {
      const prev = ms[idxs[idxs.length - 2]];
      const chunkStr = idxs.map((i) => ms[i]).join("");
      const lastIdx = idxs[idxs.length - 1];
      if (prev !== "ッ" && !(hasAnyLex && inLex[lastIdx]) && !HA_LEXICAL_END.has(chunkStr)) ms[lastIdx] = "ワ";
    }
    let pv = null;
    for (let k = 0; k < idxs.length; k++) {
      const idx = idxs[k], t = ms[idx];
      if (t === "ウ" && pv === "o") {
        const prev = k > 0 ? ms[idxs[k - 1]] : "", prev2 = k > 1 ? ms[idxs[k - 2]] : "";
        const tail = idxs.slice(k).map((i) => ms[i]).join("");
        const blocked = prev === "ヲ" || (k >= 2 && (
          (prev === "ノ" && (NO_TO_MO_U_RE.test(tail) || NO_ONLY_U_RE.test(tail))) ||
          (prev2 !== "ン" && (prev === "ト" || prev === "モ") && NO_TO_MO_U_RE.test(tail))
        ));
        if (!blocked) ms[idx] = "ー";
      } else if (t === "イ" && pv === "e") {
        ms[idx] = "ー";
      }
      const d = decodeMora(ms[idx]);
      pv = (d.kind === "Q" || d.kind === "N") ? null : (d.v || pv);
    }
  }
  return { ms, inLex, isCoda, hasAnyLex };
}

function parseMoras(text) {
  return parseMorasWithMeta(text).ms;
}

function decodeMora(m) {
  if (m === "、") return { kind: "pau", c: "", v: null, pal: false };
  if (m === "ッ") return { kind: "Q", c: "", v: null, pal: false };
  if (m === "ン") return { kind: "N", c: "", v: null, pal: false };
  if (m === "ー") return { kind: "long", c: "", v: null, pal: false };
  if (m.length === 2 && SMALL[m[1]] && K2V[m[0]]) {
    const [c0] = K2V[m[0]];
    const v = SMALL[m[1]];
    if (c0 === "sh" || c0 === "ch" || c0 === "j") return { kind: "CV", c: c0, v, pal: false };
    if ("ャュョ".includes(m[1])) {
      if (PALC[c0]) return { kind: "CV", c: PALC[c0], v, pal: false };
      return { kind: "CV", c: c0, v, pal: true };
    }
    return { kind: "CV", c: c0 || (m[0] === "イ" ? "y" : "w"), v, pal: false };
  }
  const [c, v] = K2V[m] || ["", "a"];
  return { kind: "CV", c, v, pal: false };
}

export function buildVowelArea(v, smile = 0.52, contrast = 1, epiLen = 4, epiArea = 0.33, pharOpen = 1) {
  const extraEpi = epiLen - 4;
  const M_cur = M + extraEpi;
  const A = new Float64Array(M_cur);
  const g = (j, c, w) => Math.exp(-0.5 * Math.pow((j - c) / w, 2));
  const sm = Math.max(0, Math.min(1.5, smile));
  const epiScale = v === "a" ? 0.88 : v === "e" ? 0.92 : v === "i" ? 0.95 : v === "u" ? 1.04 : v === "o" ? 1.04 : 1.0;
  for (let jFull = 0; jFull < M_cur; jFull++) {
    let a = 2.40;
    if (jFull < epiLen) {
      const je = (epiLen === 4) ? jFull : (3.0 * jFull / Math.max(1, epiLen - 1));
      a = (epiArea + 0.054 * je) * epiScale;
    } else if (jFull === epiLen) {
      a = 1.82 * (0.62 + 0.38 * epiScale);
    } else {
      const j = jFull - extraEpi;
      if (v === "a") {
        a = 2.50 - 2.12 * g(j, 9.6, 3.6) + 3.05 * g(j, 21.5, 4.5) + (0.72 + 0.25 * sm) * g(j, 30.0, 2.2);
      } else if (v === "i") {
        a = 2.60 + 3.15 * g(j, 10.5, 4.2) - 2.38 * g(j, 23.0, 3.6) + (1.45 + 0.24 * sm) * g(j, 30.2, 1.8);
      } else if (v === "u") {
        a = 2.40 + 2.80 * g(j, 8.6, 3.5) - 2.24 * g(j, 16.2, 3.1) + 1.75 * g(j, 24.0, 2.8) - (2.10 - 0.18 * sm) * g(j, 29.8, 2.5);
      } else if (v === "e") {
        a = 2.30 + 1.80 * g(j, 11.0, 4.0) - 1.48 * g(j, 19.2, 3.2) + (0.62 + 0.24 * sm) * g(j, 29.8, 2.2);
      } else if (v === "o") {
        a = 2.50 - 2.08 * g(j, 12.0, 3.3) + 3.45 * g(j, 22.5, 3.4) - (1.98 - 0.15 * sm) * g(j, 29.6, 2.3);
      } else {
        a = 2.35;
      }
      if (contrast !== 1 && v) a = 2.35 * Math.pow(a / 2.35, contrast);
      if (pharOpen !== 1) a *= 1.0 + (pharOpen - 1.0) * g(j, 7.2, 2.4);
    }
    if (jFull === epiLen && pharOpen !== 1) a *= 0.5 + 0.5 * pharOpen;
    A[jFull] = Math.max(0.22, a);
  }
  return A;
}

function buildConsPostures(epiLen = 4, epiArea = 0.36, clearArtic = false) {
  const extraEpi = epiLen - 4;
  const M_cur = M + extraEpi;
  const g = (j, c, w) => Math.exp(-0.5 * Math.pow((j - c) / w, 2));
  const out = {};
  for (const pl of ["lab", "alv", "pal", "vel", "velA", "velF", "r"]) {
    const A = new Float64Array(M_cur);
    for (let jFull = 0; jFull < M_cur; jFull++) {
      if (jFull < epiLen) {
        const je = (epiLen === 4) ? jFull : (3.0 * jFull / Math.max(1, epiLen - 1));
        A[jFull] = epiArea + 0.055 * je;
      } else if (jFull === epiLen) {
        A[jFull] = 1.82;
      } else {
        const j = jFull - extraEpi;
        if (pl === "lab") {
          A[jFull] = Math.max(0.24, 2.50 - 2.08 * g(j, 12.0, 3.3) + 3.45 * g(j, 22.5, 3.4) - 2.60 * g(j, 29.6, 2.3));
        } else if (pl === "alv") {
          A[jFull] = Math.max(0.55, 2.35 + 0.35 * g(j, 12.0, 4.0) - 1.15 * g(j, 26.5, 2.0) + 0.65 * g(j, 30.2, 1.8));
        } else if (pl === "pal") {
          A[jFull] = Math.max(0.26, 2.55 + 2.95 * g(j, 10.5, 4.2) - 2.30 * g(j, 22.8, 3.5) + 1.25 * g(j, 30.2, 1.8));
        } else if (pl === "vel") {
          A[jFull] = clearArtic
            ? Math.max(0.22, 2.40 + 2.45 * g(j, 8.6, 3.1) - 2.28 * g(j, 15.6, 2.5) + 2.15 * g(j, 22.8, 2.9) - 1.68 * g(j, 29.8, 2.3))
            : Math.max(0.30, 2.40 + 2.05 * g(j, 8.8, 3.2) - 2.05 * g(j, 15.8, 2.8) + 1.45 * g(j, 23.5, 3.0) - 1.32 * g(j, 29.8, 2.2));
        } else if (pl === "velA") {
          A[jFull] = clearArtic
            ? Math.max(0.22, 2.25 + 1.85 * g(j, 9.0, 3.2) - 2.18 * g(j, 17.0, 2.4) + 2.35 * g(j, 23.8, 2.7) + 0.35 * g(j, 30.0, 2.0))
            : Math.max(0.30, 2.35 + 1.20 * g(j, 9.5, 3.4) - 1.95 * g(j, 17.8, 2.6) + 1.65 * g(j, 24.8, 3.0) + 0.45 * g(j, 30.0, 2.0));
        } else if (pl === "velF") {
          A[jFull] = Math.max(0.32, 2.40 + 1.85 * g(j, 10.5, 4.0) - 1.75 * g(j, 20.0, 3.2) + 0.85 * g(j, 29.8, 2.2));
        } else if (pl === "r") {
          A[jFull] = Math.max(0.30, 2.20 + 0.50 * g(j, 10.0, 3.5) + 2.10 * g(j, 20.5, 2.8) - 2.05 * g(j, 26.8, 1.8) + 1.10 * g(j, 30.2, 1.5));
        }
      }
    }
    out[pl] = A;
  }
  return out;
}

const CONS_LOC = {
  lab:  { c: 28.9, w: 0.95, inj: 29 },
  alv:  { c: 26.5, w: 1.10, inj: 27 },
  pal:  { c: 23.0, w: 1.35, inj: 24 },
  velF: { c: 19.8, w: 1.55, inj: 20 },
  velA: { c: 17.8, w: 1.55, inj: 18 },
  vel:  { c: 16.4, w: 1.65, inj: 17 },
  uvl:  { c: 14.5, w: 1.75, inj: 15 },
};

function effPlace(c, v, pal) {
  const pl = PLACE[c];
  if (pl === "vel" && (v === "i" || v === "e" || pal)) return "velF";
  if (pl === "vel" && v === "a") return "velA";
  if (c === "h" && (v === "i" || pal)) return "pal";
  return pl;
}

function buildScore(text, opts = {}) {
  const {
    rate = 1.0,
    pau_s = 0.24,
    flatHz = null,
    uta_hz = null,
    hz = 296.0,
    smile = 0.52,
    rd_base = 1.40,
    rd_tail = 2.14,
    scoop = 1.54,
    flatTiming = false,
    seed = 2024,
  } = opts;

  const manzaiArtic = Boolean(opts.manzaiArtic);
  const parsedMeta = parseMorasWithMeta(text);
  const rawMs = parsedMeta.ms;
  const dec = rawMs.map((m, idx) => ({
    raw: m,
    ...decodeMora(m),
    idx,
    inLex: parsedMeta.inLex[idx] || false,
    isCoda: parsedMeta.isCoda[idx] || false,
  }));
  const fastP = manzaiArtic ? Math.max(0.0, Math.min(1.0, (0.94 - rate) / 0.40)) : 0.0;

  const CDUR = { "": 0, k: 0.072, g: 0.054, s: 0.106, z: 0.092, sh: 0.106, j: 0.094, t: 0.061, d: 0.055, ch: 0.104, ts: 0.098, n: 0.056, h: 0.074, f: 0.072, m: 0.058, y: 0.038, r: 0.032, w: 0.048, b: 0.048, p: 0.070 };
  const VDUR = { a: 0.094, e: 0.090, i: 0.086, o: 0.096, u: 0.086 };

  const phraseLen = new Int32Array(dec.length);
  for (let i = 0; i < dec.length; ) {
    if (dec[i].kind === "pau") { i++; continue; }
    let j = i;
    while (j < dec.length && dec[j].kind !== "pau") j++;
    for (let q = i; q < j; q++) phraseLen[q] = j - i;
    i = j;
  }

  const pre = opts.preSec ?? 0.42, post = opts.postSec ?? 0.36;
  let curT = pre;
  const events = [];

  for (let i = 0; i < dec.length; i++) {
    const d = dec[i];
    const prev = dec[i - 1];
    const nxt = dec[i + 1];
    const nxt2 = dec[i + 2];
    const isPhraseStart = !prev || prev.kind === "pau";
    const isPhraseEnd = !nxt || nxt.kind === "pau";
    const isUttEnd = i === dec.length - 1;
    const pLen = phraseLen[i];

    if (d.kind === "pau") {
      const prevLen = i > 0 ? phraseLen[i - 1] : 3;
      const nextLen = i + 1 < dec.length ? phraseLen[i + 1] : 3;
      const rawPau = (prevLen <= 1 && nextLen <= 1) ? Math.min(0.17, pau_s) : ((prevLen <= 1 || nextLen <= 1) ? Math.min(0.16, pau_s) : pau_s);
      const dur = manzaiArtic ? Math.max(0.084, rawPau * Math.pow(Math.min(1.15, rate), 0.78)) : rawPau;
      events.push({ ...d, a: curT, cEnd: curT, e: curT + dur, pLen: 0, isPhraseStart: false, isPhraseEnd: false, isUttEnd: false });
      curT += dur;
      continue;
    }
    if (d.kind === "Q") {
      const dur = manzaiArtic ? Math.max(0.044, 0.082 * rate) : (0.084 * rate);
      const nextPlace = nxt ? effPlace(nxt.c, nxt.v, nxt.pal) : "alv";
      events.push({ ...d, a: curT, cEnd: curT + dur, e: curT + dur, pLen, nextPlace: nextPlace || "alv", isPhraseStart: false, isPhraseEnd: false, isUttEnd: false });
      curT += dur;
      continue;
    }
    if (d.kind === "N") {
      const dur = (flatTiming ? 0.098 : (isPhraseEnd && pLen >= 2 ? 0.118 : 0.096)) * rate;
      const nextPlace = nxt && nxt.kind === "CV" ? effPlace(nxt.c, nxt.v, nxt.pal) : null;
      const nPlace = (nextPlace === "lab" || nextPlace === "alv" || nextPlace === "pal" || nextPlace === "vel" || nextPlace === "velA" || nextPlace === "velF") ? nextPlace : "uvl";
      events.push({ ...d, a: curT, cEnd: curT, e: curT + dur, pLen, nPlace, isPhraseStart, isPhraseEnd, isUttEnd });
      curT += dur;
      continue;
    }
    if (d.kind === "long") {
      const prevV = [...events].reverse().find(e => e.v)?.v || "a";
      const dur = (flatTiming ? 0.098 : 0.100) * rate;
      events.push({ ...d, v: prevV, a: curT, cEnd: curT, e: curT + dur, pLen, isPhraseStart, isPhraseEnd, isUttEnd });
      curT += dur;
      continue;
    }

    let cd = (flatTiming ? (d.c ? 0.072 : 0.0) : (CDUR[d.c] || 0.0)) * rate;
    let vd = (flatTiming ? 0.092 : (VDUR[d.v] || 0.088)) * rate;
    if (!flatTiming && isPhraseStart && pLen >= 2) vd *= (d.c ? 0.94 : (manzaiArtic ? 1.24 : 0.94));
    if (isUttEnd) vd *= (manzaiArtic ? (1.42 - 0.18 * fastP) : 1.48);
    else if (isPhraseEnd && pLen >= 2) vd *= (manzaiArtic ? (1.24 - 0.10 * fastP) : 1.28);
    else if (isPhraseEnd && pLen === 1) vd *= (manzaiArtic ? 1.65 : 2.05);

    // True Japanese devoicing: only before voiceless obstruent or geminate+voiceless (NOT すっぞ!)
    const nextVL = nxt && (
      (nxt.kind === "CV" && VOICELESS.has(nxt.c)) ||
      (nxt.kind === "Q" && nxt2 && nxt2.kind === "CV" && VOICELESS.has(nxt2.c))
    );
    const prevDev = events.length > 0 && events[events.length - 1].devoiced;
    const isFinalSu = isUttEnd && (d.c === "s" || d.c === "sh") && (d.v === "u" || d.v === "i");
    // At Ultra-Hayakuchi (fastP > 0.35), suppress devoicing before palatal/velar clusters (東京特許許可局) so short vowels stay crystal-clear!
    const blockFastDev = manzaiArtic && fastP > 0.25 && (d.c === "k" || d.c === "t" || d.pal) && !isFinalSu;
    let devoiced = !flatTiming && !prevDev && !blockFastDev && (d.v === "i" || d.v === "u") && VOICELESS.has(d.c) && (isFinalSu || nextVL);
    if (d.isCoda) {
      // Compact epenthesis-free English coda release (`get`, `fetch`, `encodeWav16Bit`, `parse`)
      cd = Math.max(0.028, cd * 0.78);
      vd = VOICELESS.has(d.c) ? Math.max(0.014, 0.020 * rate) : Math.max(0.022, 0.032 * rate);
      if (VOICELESS.has(d.c)) devoiced = true;
    } else if (devoiced) {
      vd = Math.min(vd, 0.044 * rate);
    } else if (manzaiArtic && d.c) {
      // Constant-tempo CV rebalance + articulatory consonant floors!
      const totMora = cd + vd;
      const mn = MANNER[d.c];
      if (mn === "nas") {
        // Protect >= 34ms nasal murmur so /n, m/ never shrinks to a 20ms /r/ flap!
        const cTarget = Math.max(0.034, cd);
        const shift = Math.min(Math.max(0, cTarget - cd), Math.max(0, vd - 0.036));
        cd += shift; vd -= shift;
      } else if (mn === "tap") {
        // Keep /r/ tap 25-28ms so it never vanishes (`処理する` != `しょいする`) while staying briefer than >=36ms /n/!
        const cOpt = Math.max(0.025, Math.min(0.029, cd));
        if (cd > cOpt) { vd += (cd - cOpt); cd = cOpt; }
        else if (cd < 0.025 && vd > 0.038) { const sh = Math.min(0.025 - cd, vd - 0.035); cd += sh; vd -= sh; }
      } else if (mn === "affr") {
        // Compress bloated slow affricates while protecting >= 42ms stop+jet floor
        const cOpt = Math.max(0.042, cd * (1.0 - 0.20 * fastP));
        if (cd > cOpt) { vd += (cd - cOpt); cd = cOpt; }
        else if (cd < 0.042 && vd > 0.040) { const sh = Math.min(0.042 - cd, vd - 0.036); cd += sh; vd -= sh; }
      } else if (mn === "fric" || mn === "h") {
        const cOpt = Math.max(0.036, cd * (1.0 - 0.24 * fastP));
        if (cd > cOpt) { vd += (cd - cOpt); cd = cOpt; }
      } else if (mn === "stop") {
        // Protect >= 33ms stop closure+VOT/burst so /k, ky, g, p, t/ never blur at 1.85x!
        const cFloor = (d.c === "g" || d.c === "k") ? 0.034 : 0.031;
        if (cd < cFloor && vd > 0.038) {
          const sh = Math.min(cFloor - cd, vd - 0.035);
          cd += sh; vd -= sh;
        }
      }
      // ensure totMora preserved when no floor clamp needed
      void totMora;
    }

    events.push({ ...d, a: curT, cEnd: curT + cd, e: curT + cd + vd, pLen, devoiced, isPhraseStart, isPhraseEnd, isUttEnd });
    curT += cd + vd;
  }

  if (manzaiArtic && parsedMeta.hasAnyLex && fastP > 0.02) {
    let savedGlue = 0.0;
    let lexWeightSum = 0.0;
    const glueShrink = 0.14 * fastP;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind !== "CV" || ev.devoiced || ev.isCoda) continue;
      const vDur = ev.e - ev.cEnd;
      if (!ev.inLex && !ev.isUttEnd) {
        const minV = 0.033;
        if (vDur > minV) {
          const cut = Math.min(vDur * glueShrink, vDur - minV);
          ev._vDelta = -cut;
          savedGlue += cut;
        }
      } else if (ev.inLex) {
        ev._lexW = vDur;
        lexWeightSum += vDur;
      }
    }
    if (savedGlue > 1e-4 && lexWeightSum > 1e-4) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev._lexW) ev._vDelta = savedGlue * (ev._lexW / lexWeightSum);
      }
      let tRun = pre;
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const cDur = ev.cEnd - ev.a;
        const vDur = Math.max(0.0, (ev.e - ev.cEnd) + (ev._vDelta || 0.0));
        ev.a = tRun;
        ev.cEnd = tRun + cDur;
        ev.e = tRun + cDur + vDur;
        tRun = ev.e;
      }
      curT = tRun;
    }
  }
  const totalT = curT + post;
  const fpz = FP / 1000.0;
  const n = Math.max(1, Math.ceil(totalT / fpz));

  const epiLen = opts.epiLen ?? 4;
  const extraEpi = epiLen - 4;
  const M_cur = M + extraEpi;
  const chinkScale = opts.chinkScale ?? 1.0;
  const clearArtic = Boolean(opts.clearArtic);
  const VAREA = {};
  for (const v of ["a", "i", "u", "e", "o", ""]) VAREA[v] = buildVowelArea(v, smile, opts.vowelContrast, epiLen, opts.epiArea ?? 0.33, opts.pharOpen ?? 1);
  const CPOST = buildConsPostures(epiLen, (opts.epiArea ?? 0.33) + 0.03, clearArtic);

  const A_tr = Array.from({ length: n }, () => new Float64Array(M_cur));
  const vel_tr = new Float64Array(n);
  const vo_tr = new Float64Array(n);
  const rd_tr = new Float64Array(n);
  const chink_tr = new Float64Array(n);
  const pLung_tr = new Float64Array(n);
  const fric_tr = new Float64Array(n);
  const sibAlvFric_tr = new Float64Array(n);
  const sibPalFric_tr = new Float64Array(n);
  const broadFric_tr = new Float64Array(n);
  const glotFric_tr = new Float64Array(n);
  const burst_tr = new Float64Array(n);
  const labPop_tr = new Float64Array(n);
  const fricJ_tr = new Int32Array(n).fill(-1);
  const stop_tr = new Float64Array(n);
  const sigh_tr = new Float64Array(n);
  const scoop_tr = new Float64Array(n);
  const lipPart_tr = new Float64Array(n);
  const sibPalCav_tr = new Float64Array(n);
  const voicedBool = new Array(n).fill(false);

  // Precompute O(N + E) frame-to-event index and nearest-vowel lookups (eliminates O(N*E) scans)
  const nEv = events.length;
  const evIdx = new Int32Array(n).fill(-1);
  const nextVFrom = new Array(nEv + 1).fill(null);
  const prevVUpTo = new Array(nEv + 1).fill(null);
  for (let i = nEv - 1; i >= 0; i--) nextVFrom[i] = events[i].v ? events[i].v : nextVFrom[i + 1];
  for (let i = 0; i < nEv; i++) prevVUpTo[i + 1] = events[i].v ? events[i].v : prevVUpTo[i];
  const nextStartIdx = new Int32Array(n);
  {
    let ei = 0;
    for (let t = 0; t < n; t++) {
      const sec = (t + 0.5) * fpz;
      while (ei < nEv && events[ei].e <= sec) ei++;
      evIdx[t] = (ei < nEv && sec >= events[ei].a) ? ei : -1;
      nextStartIdx[t] = ei;
    }
  }

  const rawA = Array.from({ length: M_cur }, () => new Float64Array(n));
  for (let t = 0; t < n; t++) {
    const sec = (t + 0.5) * fpz;
    const ei = evIdx[t];
    const ev = ei >= 0 ? events[ei] : null;
    let v = "a";
    let cPostKey = null;
    let cPostW = 0.0;
    let palW = 0.0;

    if (ev) {
      if (ev.v) v = ev.v;
      else if (ev.kind === "Q" || ev.kind === "N") {
        const nxt = events[ei + 1];
        const prv = events[ei - 1];
        v = nxt?.v || prv?.v || "a";
        if (ev.kind === "N" && ev.nPlace && CPOST[ev.nPlace]) {
          cPostKey = ev.nPlace;
          cPostW = 0.72;
        }
      } else {
        v = nextVFrom[ei + 1] || prevVUpTo[ei] || "a";
      }

      if (ev.kind === "CV" && ev.c) {
        const pl = effPlace(ev.c, ev.v, ev.pal);
        const mn = MANNER[ev.c];
        if (ev.c === "y") {
          cPostKey = "pal";
          cPostW = sec < ev.cEnd ? 0.90 : Math.max(0, 0.90 * (1.0 - (sec - ev.cEnd) / 0.034));
        } else if (ev.c === "w") {
          cPostKey = "lab";
          cPostW = sec < ev.cEnd ? 1.0 : Math.max(0, 1.0 - (sec - ev.cEnd) / 0.042);
        } else if (mn === "tap") {
          cPostKey = "r";
          cPostW = sec < ev.cEnd ? 0.85 : Math.max(0, 0.78 * Math.pow(Math.max(0, 1.0 - (sec - ev.cEnd) / 0.032), 1.3));
        } else if (pl && pl !== "glot" && CPOST[pl]) {
          cPostKey = pl;
          const isAlv = pl === "alv";
          const isVelP = clearArtic && (pl === "vel" || pl === "velA" || pl === "velF");
          const transDur = isAlv ? 0.026 : (isVelP ? 0.048 : ((mn === "stop" || mn === "nas") ? 0.036 : 0.028));
          const peakW = isAlv ? 0.55 : (isVelP ? 0.88 : ((mn === "stop" || mn === "nas") ? 0.76 : 0.62));
          if (sec < ev.cEnd) {
            cPostW = peakW;
          } else {
            const u = (sec - ev.cEnd) / transDur;
            cPostW = u < 1.0 ? peakW * Math.pow(1.0 - u, 1.35) : 0.0;
          }
        }
        if (ev.pal) {
          const alreadyPal = pl === "pal";
          const isBack = ev.v === "u" || ev.v === "o";
          if (sec < ev.cEnd) palW = (ev.c === "r") ? 0.28 : (alreadyPal && isBack ? 0.65 : 0.86);
          else {
            const pDur = alreadyPal ? (isBack ? 0.026 : 0.048) : 0.034;
            const pPeak = alreadyPal ? (isBack ? 0.50 : 0.88) : 0.82;
            const u = (sec - ev.cEnd) / pDur;
            palW = u < 1.0 ? pPeak * Math.pow(1.0 - u, 1.25) : 0.0;
          }
        }
      }
    } else {
      const ni = nextStartIdx[t];
      const nextEv = ni < nEv ? events[ni] : null;
      void nextEv;
      v = nextVFrom[ni] || prevVUpTo[ni] || "a";
    }

    const base = VAREA[v];
    const cp = cPostKey ? CPOST[cPostKey] : null;
    const isPureLab = clearArtic && !manzaiArtic && cPostKey === "lab" && !(ev && ev.c === "w");
    for (let j = 0; j < M_cur; j++) {
      let val = base[j];
      if (cp && cPostW > 0.001) {
        const wLab = isPureLab ? Math.max(0.0, Math.min(1.0, (j - (24.0 + extraEpi)) / 3.5)) : 1.0;
        const wEff = cPostW * wLab;
        if (wEff > 0.001) val = val * (1.0 - wEff) + cp[j] * wEff;
      }
      if (palW > 0.001) val = val * (1.0 - palW) + VAREA.i[j] * palW;
      rawA[j][t] = val;
    }
  }

  for (let j = 0; j < M_cur; j++) {
    const baseGlide = opts.oralGlideMs ?? 18;
    const effGlide = manzaiArtic ? Math.max(9.0, baseGlide * Math.min(1.0, rate * 1.05)) : baseGlide;
    const sm = smooth1(rawA[j], effGlide);
    const jRef = Math.max(0, j - extraEpi);
    for (let t = 0; t < n; t++) {
      const sec = t * fpz;
      const eSw = opts.epiSway ?? 0.095;
      const sway = 1.0 + (j <= epiLen ? eSw : 0.030) * Math.sin(2 * Math.PI * (0.65 + 0.032 * jRef) * sec + jRef * 0.72);
      A_tr[t][j] = Math.max(0.20, sm[t] * sway);
    }
  }

  const consKeys = Object.keys(CONS_LOC);
  const consAmt = {};
  const consMinA = {};
  for (const k of consKeys) {
    consAmt[k] = new Array(n).fill(0);
    consMinA[k] = new Array(n).fill(2.0);
  }

  // Keep open /a/ cleanly loudest so RQA LAM bestT stays on open /a/ (LAM <= 8%)!
  const V_PLUNG = { a: 1.12, o: 1.02, u: 1.06, i: 1.02, e: 1.08 };

  rd_tr.fill(rd_base);
  chink_tr.fill(0.36 * chinkScale);
  for (let t = 0; t < n; t++) {
    const sec = (t + 0.5) * fpz;
    const ei = evIdx[t];
    const ev = ei >= 0 ? events[ei] : null;
    if (!ev || ev.kind === "pau") {
      vo_tr[t] = 0.0;
      pLung_tr[t] = 0.02;
      rd_tr[t] = rd_tail;
      continue;
    }

    pLung_tr[t] = 0.95 + 0.05 * Math.sin(2 * Math.PI * 0.9 * sec);

    if (ev.kind === "Q") {
      vo_tr[t] = 0.0;
      stop_tr[t] = 1.0;
      const pl = ev.nextPlace;
      if (pl && CONS_LOC[pl]) {
        consAmt[pl][t] = 1.0;
        consMinA[pl][t] = 0.010;
        fricJ_tr[t] = CONS_LOC[pl].inj;
        if (pl !== "lab") lipPart_tr[t] = 1.0;
      } else {
        fricJ_tr[t] = 2;
      }
      continue;
    }

    if (ev.kind === "N") {
      const uN = (sec - ev.a) / Math.max(0.01, ev.e - ev.a);
      const nextIsNas = manzaiArtic && ei + 1 < events.length && (events[ei + 1].c === "n" || events[ei + 1].c === "m");
      const nDip = (nextIsNas && uN > 0.78) ? (0.45 + 0.55 * (1.0 - (uN - 0.78) / 0.22)) : 1.0;
      vo_tr[t] = (manzaiArtic ? 0.94 : 0.86) * nDip;
      if (manzaiArtic) pLung_tr[t] *= 1.18;
      voicedBool[t] = true;
      vel_tr[t] = manzaiArtic ? 2.35 : 1.85;
      const npl = ev.nPlace || "uvl";
      consAmt[npl][t] = 1.0;
      consMinA[npl][t] = 0.010;
      if (npl === "alv") lipPart_tr[t] = 0.8;
      rd_tr[t] = rd_base + 0.14;
      pLung_tr[t] *= 1.14;
      continue;
    }

    const inCons = sec < ev.cEnd;
    const pl = effPlace(ev.c, ev.v, ev.pal);
    const mn = MANNER[ev.c];
    const isAlvSib = ALV_SIB.has(ev.c);
    const isPalSib = PAL_SIB.has(ev.c);

    if (inCons && pl) {
      const u = (sec - ev.a) / Math.max(0.005, ev.cEnd - ev.a);
      if (isPalSib) sibPalCav_tr[t] = 1.0;
      const isRoundedVel = clearArtic && pl === "vel" && (ev.v === "o" || ev.v === "u");
      if (pl !== "lab" && pl !== "glot" && !isRoundedVel) lipPart_tr[t] = 1.0;

      if (pl === "glot") {
        vo_tr[t] = u > 0.78 ? (u - 0.78) / 0.22 : 0.0;
        rd_tr[t] = 2.35;
        const hf = 0.90 * Math.pow(Math.sin(Math.PI * Math.min(1, u)), 1.55);
        fric_tr[t] = hf;
        glotFric_tr[t] = hf;
        fricJ_tr[t] = 2;
      } else if (ev.c === "h" && pl === "pal") {
        vo_tr[t] = u > 0.72 ? Math.pow((u - 0.72) / 0.28, 1.35) : 0.0;
        consAmt.pal[t] = 0.36 * Math.sin(Math.PI * Math.min(1, u));
        consMinA.pal[t] = 0.50;
        const hf = 0.56 * Math.pow(Math.sin(Math.PI * Math.min(1, u)), 1.85);
        fric_tr[t] = hf;
        sibPalFric_tr[t] = hf * 0.45;
        glotFric_tr[t] = hf * 0.65;
        sibPalCav_tr[t] = 0.45;
        fricJ_tr[t] = CONS_LOC.pal.inj;
      } else if (mn === "stop") {
        const isVL = VOICELESS.has(ev.c);
        const isVel = pl === "vel" || pl === "velA" || pl === "velF";
        const afterQ = ei > 0 && events[ei - 1].kind === "Q";
        const holdEnd = isVL ? (isVel ? 0.50 : 0.56) : (clearArtic && isVel ? 0.54 : 0.60);
        if (u < holdEnd) {
          vo_tr[t] = isVL ? 0.0 : (manzaiArtic ? 0.72 : 0.32);
          if (!isVL) { voicedBool[t] = true; pLung_tr[t] *= 0.86; }
          consAmt[pl][t] = 1.0;
          consMinA[pl][t] = manzaiArtic ? (isVL ? 0.003 : (isVel ? 0.014 : 0.010)) : 0.005;
          stop_tr[t] = 1.0;
          fricJ_tr[t] = CONS_LOC[pl].inj;
        } else {
          const rel = (u - holdEnd) / (1.0 - holdEnd);
          const vlStart = manzaiArtic ? 0.96 : (isVel ? (clearArtic ? 0.76 : 0.70) : 0.66);
          const vdWait = (clearArtic && isVel) ? 0.28 : 0.15;
          vo_tr[t] = isVL
            ? (rel > vlStart ? (rel - vlStart) / (1.0 - vlStart) : 0.0)
            : (rel < vdWait ? 0.34 : (0.34 + 0.66 * Math.min(1.0, (rel - vdWait) / (1.0 - vdWait))));
          if (!isVL || rel > vlStart) voicedBool[t] = true;
          const relRate = (clearArtic && isVel) ? 1.24 : 1.85;
          consAmt[pl][t] = Math.max(0.0, 1.0 - relRate * rel);
          consMinA[pl][t] = (clearArtic && isVel) ? (0.10 + 0.48 * rel) : (0.18 + 0.68 * rel);
          const bEnv = Math.sin(Math.PI * Math.min(1.0, rel * (clearArtic && isVel ? 1.02 : 1.18)));
          if (pl === "lab") {
            lipPart_tr[t] = manzaiArtic ? 0.0 : Math.min(0.70, rel * 1.18);
            const popBase = manzaiArtic ? (isVL ? (afterQ ? 0.88 : 0.82) : 0.50) : (clearArtic ? (isVL ? 0.52 : 0.38) : 0.44);
            labPop_tr[t] = popBase * bEnv;
            if (isVL && rel < vlStart) glotFric_tr[t] = (manzaiArtic ? 0.52 : 0.38) * bEnv;
          } else {
            const bAmp = isVL
              ? (pl === "alv" ? 0.96 : (manzaiArtic ? 0.92 : (clearArtic ? 0.82 : 0.70)))
              : (pl === "alv" ? (manzaiArtic ? 0.44 : 0.86) : (manzaiArtic ? 0.62 : (clearArtic ? 0.74 : 0.56)));
            burst_tr[t] = bAmp * bEnv;
            if (manzaiArtic && isVL && rel < vlStart) {
              glotFric_tr[t] = Math.max(glotFric_tr[t], 0.36 * bEnv);
            }
          }
          fricJ_tr[t] = CONS_LOC[pl].inj;
        }
      } else if (mn === "affr") {
        vo_tr[t] = 0.0;
        const holdAffr = clearArtic ? (isAlvSib ? 0.44 : (ev.v === "i" ? 0.28 : 0.35)) : 0.14;
        if (u < holdAffr) {
          consAmt[pl][t] = 1.0;
          consMinA[pl][t] = clearArtic ? 0.005 : 0.010;
          stop_tr[t] = clearArtic ? 1.0 : 0.85;
          if (!clearArtic) {
            const toe = 0.26 * Math.pow(u / 0.14, 1.4);
            fric_tr[t] = toe;
            if (isAlvSib) sibAlvFric_tr[t] = toe;
            else sibPalFric_tr[t] = toe;
          }
        } else {
          const fr = (u - holdAffr) / (1.0 - holdAffr);
          consAmt[pl][t] = 0.94 - 0.16 * fr;
          consMinA[pl][t] = 0.08 + 0.05 * fr;
          if (clearArtic) {
            if (fr < 0.24) burst_tr[t] = (isAlvSib ? 0.76 : 0.46) * Math.sin(Math.PI * (fr / 0.24));
            const af = (isAlvSib ? 1.18 : 1.08) * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, fr), isAlvSib ? 0.46 : 0.58)), 1.25);
            fric_tr[t] = af;
            if (isAlvSib) sibAlvFric_tr[t] = af;
            else sibPalFric_tr[t] = af;
          } else {
            const af = 0.26 * Math.max(0, 1.0 - fr * 2.5) + 0.96 * Math.pow(Math.sin(Math.PI * Math.min(1, fr)), 1.75);
            fric_tr[t] = af;
            if (isAlvSib) sibAlvFric_tr[t] = af;
            else sibPalFric_tr[t] = af;
          }
        }
        fricJ_tr[t] = CONS_LOC[pl].inj;
      } else if (mn === "fric") {
        const isVL = VOICELESS.has(ev.c);
        const prevEv = ei > 0 ? events[ei - 1] : undefined;
        const isDzu = clearArtic && ev.raw && (ev.raw[0] === "ヅ" || ev.raw[0] === "ヂ");
        const isAffrStart = !isVL && (clearArtic ? (ev.c === "j" || isDzu || !prevEv || prevEv.kind === "pau" || prevEv.kind === "N") : (!prevEv || prevEv.kind === "pau" || prevEv.kind === "N"));
        const affrCut = clearArtic ? ((ev.c === "j" || isDzu) ? ((!prevEv || prevEv.kind === "pau" || prevEv.kind === "N") ? 0.34 : 0.25) : 0.24) : ((ev.c === "j") ? 0.22 : 0.14);
        if (isAffrStart && u < affrCut) {
          vo_tr[t] = 0.34;
          pLung_tr[t] *= 0.80;
          voicedBool[t] = true;
          consAmt[pl][t] = 1.0;
          consMinA[pl][t] = 0.008;
          stop_tr[t] = clearArtic ? 1.0 : 0.90;
          fricJ_tr[t] = CONS_LOC[pl].inj;
        } else {
          const fu = isAffrStart ? (u - affrCut) / (1.0 - affrCut) : u;
          vo_tr[t] = isVL ? 0.0 : (manzaiArtic ? 0.60 : 0.33);
          if (!isVL) voicedBool[t] = true;
          if (clearArtic && isAffrStart && fu < 0.24) burst_tr[t] = 0.44 * Math.sin(Math.PI * (fu / 0.24));
          const envF = isVL ? Math.pow(Math.sin(Math.PI * Math.min(1, fu)), 1.75) : Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, fu), clearArtic && isAffrStart ? 0.65 : 1.0)), 1.40);
          consAmt[pl][t] = 0.96;
          consMinA[pl][t] = (ev.c === "f") ? 0.16 : 0.08;
          const fv = (isVL ? (ev.c === "f" ? (manzaiArtic ? 1.15 : 0.70) : 1.00) : 1.24) * envF;
          fric_tr[t] = fv;
          if (ev.c === "f") {
            lipPart_tr[t] = manzaiArtic ? 0.0 : 0.45;
            labPop_tr[t] = manzaiArtic ? 0.0 : 0.18 * envF;
            broadFric_tr[t] = fv;
          } else if (isAlvSib) {
            sibAlvFric_tr[t] = fv;
          } else if (isPalSib) {
            sibPalFric_tr[t] = fv;
          } else {
            broadFric_tr[t] = fv;
          }
          fricJ_tr[t] = CONS_LOC[pl].inj;
        }
      } else if (mn === "nas") {
        const soft = ev.isPhraseStart
          ? (manzaiArtic ? (0.86 + 0.14 * Math.min(1, (sec - ev.a) / 0.012)) : (0.35 + 0.65 * Math.min(1, (sec - ev.a) / 0.024)))
          : 1.0;
        vo_tr[t] = (manzaiArtic ? 0.94 : 0.84) * soft;
        voicedBool[t] = true;
        vel_tr[t] = manzaiArtic ? 2.35 : 1.85;
        consAmt[pl][t] = (manzaiArtic && u > 0.80) ? (1.0 - 0.65 * ((u - 0.80) / 0.20)) : 1.0;
        consMinA[pl][t] = manzaiArtic ? 0.004 : 0.010;
        rd_tr[t] = rd_base + 0.14;
        pLung_tr[t] *= (manzaiArtic ? 1.22 : 1.14) * soft;
      } else if (mn === "tap") {
        const flap = Math.sin(Math.PI * u);
        const soft = ev.isPhraseStart ? (0.35 + 0.65 * Math.min(1, (sec - ev.a) / 0.022)) : 1.0;
        vo_tr[t] = (0.92 - 0.44 * flap) * soft;
        pLung_tr[t] *= (1.00 - 0.38 * flap) * soft;
        voicedBool[t] = true;
        consAmt[pl][t] = Math.min(1.0, flap * (clearArtic ? 1.12 : 1.04));
        consMinA[pl][t] = manzaiArtic ? 0.026 : (clearArtic ? 0.042 : 0.060);
      } else if (mn === "glide") {
        const soft = ev.isPhraseStart ? (0.28 + 0.72 * Math.min(1, (sec - ev.a) / 0.028)) : 1.0;
        vo_tr[t] = 0.92 * soft;
        pLung_tr[t] *= 0.94 * soft;
        voicedBool[t] = true;
      }
    } else {
      const vU = (sec - ev.cEnd) / Math.max(0.01, ev.e - ev.cEnd);
      if (ev.devoiced) {
        vo_tr[t] = 0.0;
        if (isPalSib) sibPalCav_tr[t] = 0.90;
        if (pl !== "lab" && pl !== "glot") lipPart_tr[t] = 0.85;
        const df = ((isAlvSib || isPalSib) ? 0.74 : 0.55) * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * vU)), 1.7);
        fric_tr[t] = df;
        if (isAlvSib) sibAlvFric_tr[t] = df;
        else if (isPalSib) sibPalFric_tr[t] = df;
        else glotFric_tr[t] = df;
        fricJ_tr[t] = (pl && CONS_LOC[pl]) ? CONS_LOC[pl].inj : 2;
        rd_tr[t] = 2.25;
      } else {
        const bareStart = ev.isPhraseStart && !ev.c;
        // Post-nasal velopharyngeal carryover (prevents oral pressure pop [d/b] at /n, m/ release!)
        if (manzaiArtic && (ev.c === "n" || ev.c === "m")) {
          const sinceRel = sec - ev.cEnd;
          if (sinceRel < 0.028) {
            vel_tr[t] = Math.max(vel_tr[t], 1.65 * (1.0 - sinceRel / 0.028));
          }
        }
        // Anticipatory velopharyngeal opening before upcoming /n, m, N/
        if (manzaiArtic && ei + 1 < events.length) {
          const nx = events[ei + 1];
          if ((nx.kind === "N" || nx.c === "n" || nx.c === "m") && (ev.e - sec) < 0.022) {
            vel_tr[t] = Math.max(vel_tr[t], 1.15 * (1.0 - (ev.e - sec) / 0.022));
          }
        }
        const votHoldSec = (manzaiArtic && (ev.c === "k" || ev.c === "t" || ev.c === "p")) ? (ev.c === "k" ? (ev.pal ? 0.018 : 0.015) : 0.011) : 0.0;
        const inVotAsp = votHoldSec > 0 && (sec - ev.cEnd) < votHoldSec && (ev.e - ev.cEnd) > 0.028;
        const bareSpan = Math.max(0.016, Math.min(0.042, 0.38 * (ev.e - ev.a)));
        const bareU = bareStart ? Math.min(1.0, Math.max(0.0, (sec - ev.a) / bareSpan)) : 1.0;
        const softOn = bareStart
          ? (manzaiArtic ? (0.5 - 0.5 * Math.cos(Math.PI * bareU)) : (0.30 + 0.70 * Math.min(1.0, (sec - ev.a) / 0.022)))
          : 1.0;
        vo_tr[t] = inVotAsp
          ? 0.0
          : (bareStart
            ? (manzaiArtic ? (0.5 - 0.5 * Math.cos(Math.PI * bareU)) : Math.min(1.0, 0.35 + 0.65 * ((sec - ev.a) / 0.020)))
            : 1.0);
        if (inVotAsp) {
          const votEnv = 1.0 - (sec - ev.cEnd) / votHoldSec;
          glotFric_tr[t] = Math.max(glotFric_tr[t], 0.52 * votEnv);
          broadFric_tr[t] = Math.max(broadFric_tr[t], 0.32 * votEnv);
          if (ev.pal) sibPalFric_tr[t] = Math.max(sibPalFric_tr[t], 0.28 * votEnv);
          fric_tr[t] = Math.max(fric_tr[t], 0.45 * votEnv);
          fricJ_tr[t] = (pl && CONS_LOC[pl]) ? CONS_LOC[pl].inj : 2;
        }
        voicedBool[t] = !inVotAsp;
        const longEnd = ev.isUttEnd || (ev.isPhraseEnd && ev.pLen >= 2);
        let sTail = 0.0;
        if (longEnd && vU > 0.52) {
          sTail = Math.pow((vU - 0.52) / 0.48, 1.35) * (ev.isUttEnd ? 1.0 : 0.45);
        }
        // Organic phrase-final cute scoop (smooth power 1.65 avoids sharp whip-induced early EOS on commas)
        if (longEnd && (ev.e - sec) < 0.105) {
          const scU = 1.0 - Math.max(0, ev.e - sec) / 0.105;
          scoop_tr[t] = Math.pow(scU, 1.65) * (ev.isUttEnd ? 1.0 : 0.76);
        }
        const edge = Math.max(0, 1.0 - vU * 4.5) * 0.16 + (vU > 0.82 ? (vU - 0.82) / 0.18 * 0.18 : 0);
        sigh_tr[t] = sTail;
        rd_tr[t] = rd_base + (rd_tail - rd_base) * sTail + 0.18 * edge + ((manzaiArtic && bareStart) ? 0.52 * (1.0 - bareU) : 0.0);

        const afterVL = VOICELESS.has(ev.c);
        const afterSoftC = ev.c === "h" || ev.c === "f";
        const afterGlide = ev.c === "w" || ev.c === "y";
        const onsetRamp = afterSoftC ? Math.min(1.0, 0.45 + 1.45 * vU) : (afterVL ? Math.min(1.0, 0.66 + 1.40 * vU) : (afterGlide && ev.isPhraseStart ? Math.min(0.92, 0.72 + 0.35 * vU) : Math.min(1.0, 0.90 + 0.30 * vU)));
        const nucShape = Math.sin(Math.PI * Math.pow(Math.max(0, Math.min(1, vU)), 0.80));
        const lexRelief = (manzaiArtic && parsedMeta.hasAnyLex) ? (ev.inLex ? (1.0 + 0.05 * fastP) : (1.0 - 0.06 * fastP)) : 1.0;
        pLung_tr[t] *= softOn * onsetRamp * (0.87 + 0.19 * nucShape) * (V_PLUNG[ev.v] || 1.06) * lexRelief;

        if (ev.v === "a") {
          chink_tr[t] = 0.24 * chinkScale;
          rd_tr[t] -= 0.10;
        } else {
          chink_tr[t] = 0.36 * chinkScale;
        }
        if (longEnd && vU > 0.58) {
          pLung_tr[t] *= 1.0 - (ev.isUttEnd ? 0.42 : 0.20) * ((vU - 0.58) / 0.42);
        }
      }
    }
  }

  const lipPartSm = smooth1(Array.from(lipPart_tr), 14);
  const sibPalCavSm = smooth1(Array.from(sibPalCav_tr), 14);
  for (let t = 0; t < n; t++) {
    const lp = lipPartSm[t];
    if (lp > 0.01) {
      for (let j = 27 + extraEpi; j < M_cur; j++) {
        const target = Math.max(A_tr[t][j], 2.15);
        A_tr[t][j] = A_tr[t][j] * (1.0 - lp) + target * lp;
      }
    }
    const scv = sibPalCavSm[t];
    if (scv > 0.01) {
      // Young-female anatomical sublingual cavity (1.85 cm²): uniform 4.2-4.6 kHz across し/しゃ/しゅ/しょ/ち/じ!
      for (let j = 25 + extraEpi; j <= 27 + extraEpi; j++) A_tr[t][j] = A_tr[t][j] * (1.0 - scv) + 1.85 * scv;
      for (let j = 28 + extraEpi; j < M_cur; j++) A_tr[t][j] = A_tr[t][j] * (1.0 - scv) + 2.15 * scv;
    }
  }

  const velJCur = VEL_J + extraEpi;
  for (const pl of consKeys) {
    const smAmt = smooth1(consAmt[pl], manzaiArtic ? 5.5 : 10);
    const loc = CONS_LOC[pl];
    const locC = (manzaiArtic && pl === "uvl") ? (velJCur + 2.4) : (loc.c + extraEpi);
    const locW = (manzaiArtic && pl === "uvl") ? 1.15 : loc.w;
    const isVelPl = pl === "vel" || pl === "velA" || pl === "velF";
    for (let t = 0; t < n; t++) {
      const a = smAmt[t];
      if (a <= 0.005) continue;
      const targetMin = consMinA[pl][t];
      for (let j = 5 + extraEpi; j < M_cur; j++) {
        if (manzaiArtic && (vel_tr[t] > 0.12 || pl === "uvl") && j <= velJCur) continue;
        const g = Math.exp(-0.5 * Math.pow((j - locC) / locW, 2));
        const isVoicedVel = manzaiArtic && isVelPl && voicedBool[t];
        const effMin = isVoicedVel ? Math.max(0.028, targetMin) : targetMin;
        const sealBoost = (manzaiArtic && !isVoicedVel && effMin <= 0.025) ? 1.22 : 1.0;
        const w = Math.min(1.0, sealBoost * a * g);
        if (w > 0.001) A_tr[t][j] = A_tr[t][j] * (1.0 - w) + effMin * w;
      }
    }
  }

  const velSm = smooth1(Array.from(vel_tr), opts.velumGlideMs ?? (manzaiArtic ? 10 : 16));
  const voSm = smooth1(Array.from(vo_tr), manzaiArtic ? 7 : 12);
  if (manzaiArtic) {
    for (let t = 0; t < n; t++) {
      if (!voicedBool[t] && (stop_tr[t] > 0.5 || vo_tr[t] === 0.0)) {
        const ei = evIdx[t];
        const ev = ei >= 0 ? events[ei] : null;
        if (ev && (ev.kind === "Q" || (ev.c && VOICELESS.has(ev.c) && (t + 0.5) * fpz < ev.cEnd + ((ev.c === "k" || ev.c === "t" || ev.c === "p") && (ev.e - ev.cEnd) > 0.030 ? 0.010 : -0.002)))) {
          voSm[t] = 0.0;
        }
      }
    }
  }
  const rdSm = smooth1(Array.from(rd_tr), 26);
  const chinkSm = smooth1(Array.from(chink_tr), 26);
  const pLungSm = smooth1(Array.from(pLung_tr), 16);
  // Nearest-neighbor fill for fricJ_tr so smooth 46ms sibilant ramps always inject at the exact constriction!
  {
    const filled = new Int32Array(fricJ_tr);
    for (let t = 0; t < n; t++) {
      if (filled[t] >= 0) continue;
      let best = 27, bestD = 9999;
      for (let d = 1; d <= 12; d++) {
        if (t + d < n && fricJ_tr[t + d] >= 0) { best = fricJ_tr[t + d]; bestD = d; break; }
        if (t - d >= 0 && fricJ_tr[t - d] >= 0) { best = fricJ_tr[t - d]; bestD = d; break; }
      }
      filled[t] = bestD < 9999 ? best : 27;
    }
    for (let t = 0; t < n; t++) fricJ_tr[t] = filled[t] > 4 ? (filled[t] + extraEpi) : filled[t];
  }

  const fricSm = smooth1(Array.from(fric_tr), 46);
  const sibAlvFricSm = smooth1(smooth1(Array.from(sibAlvFric_tr), 32), 32);
  const sibPalFricSm = smooth1(smooth1(Array.from(sibPalFric_tr), 36), 36);
  const broadFricSm = smooth1(Array.from(broadFric_tr), 36);
  const glotFricSm = smooth1(Array.from(glotFric_tr), 38);
  const burstSm = smooth1(Array.from(burst_tr), clearArtic ? 10 : 14);
  const labPopSm = smooth1(Array.from(labPop_tr), clearArtic ? 10 : 14);
  const stopSm = smooth1(Array.from(stop_tr), clearArtic ? 8 : 10);
  if (clearArtic) {
    for (let t = 0; t < n; t++) {
      const openGate = Math.max(0.0, Math.min(1.0, (0.78 - stopSm[t]) / 0.48));
      sibAlvFricSm[t] *= openGate;
      sibPalFricSm[t] *= openGate;
      if (!manzaiArtic) {
        broadFricSm[t] *= openGate;
        fricSm[t] *= openGate;
      }
    }
  }
  const sighSm = smooth1(Array.from(sigh_tr), 30);
  const scoopSm = smooth1(Array.from(scoop_tr), 16);

  let f0_fr;
  const morasForRule = events.map(e => ({ t: e.raw, kind: e.kind, c: e.c || "", v: e.v, a: e.a, b: e.cEnd, e: e.e }));
  if (flatHz) {
    f0_fr = new Array(n).fill(flatHz);
  } else if (uta_hz && uta_hz.length) {
    f0_fr = new Array(n).fill(uta_hz[0]);
    const nonPau = events.filter(e => e.kind !== "pau");
    for (let t = 0; t < n; t++) {
      const sec = (t + 0.5) * fpz;
      let val = uta_hz[0];
      for (let i = 0; i < nonPau.length; i++) {
        if (sec >= nonPau[i].a && sec <= nonPau[i].e) { val = uta_hz[Math.min(i, uta_hz.length - 1)]; break; }
        if (sec > nonPau[i].e) val = uta_hz[Math.min(i, uta_hz.length - 1)];
      }
      f0_fr[t] = val;
    }
    f0_fr = smooth1(f0_fr, 45);
  } else {
    const [, phrases] = annotate(text);
    const accentKw = { phrases, question: /[?？]$/.test(String(text || "").trim()) };
    f0_fr = f0Rule(morasForRule, n, Object.assign({}, ACCENT_KAWAII, { reg: hz }, accentKw));
  }

  {
    const rngF0 = makeRng(seed + 7919);
    const microSt = new Array(n).fill(0.0);
    let cf0 = 0.0, mu1 = 0.0, mu2 = 0.0;
    const decay = Math.exp(-fpz / 0.030);
    for (let t = 0; t < n; t++) {
      const vNow = voicedBool[t] ? 1 : 0;
      const vPrev = t > 0 && voicedBool[t - 1] ? 1 : 0;
      const sec = (t + 0.5) * fpz;
      const ei = evIdx[t];
      const ev = ei >= 0 ? events[ei] : null;
      if (vNow && !vPrev) {
        if (ev && ev.isPhraseStart) cf0 = (manzaiArtic && !ev.c) ? 0.0 : (flatHz ? -2.00 : -0.50);
        else cf0 = (ev && VOICED_OBS.has(ev.c)) ? -1.15 : (flatHz ? 1.80 : 1.25);
      } else {
        cf0 *= decay;
      }
      const g = (rngF0.random() + rngF0.random() + rngF0.random() - 1.5) * 0.82;
      const muNew = 0.80 * mu1 - 0.28 * mu2 + 0.31 * g;
      mu2 = mu1; mu1 = muNew;
      const microVib = 0.40 * Math.sin(2 * Math.PI * 5.6 * sec + 0.4) + mu1;
      const scLift = scoop * scoopSm[t];
      microSt[t] = cf0 + microVib + scLift;
    }
    const smMicro = smooth1(microSt, 6);
    for (let t = 0; t < n; t++) f0_fr[t] *= Math.pow(2.0, smMicro[t] / 12.0);
  }

  // Titze (1989) Subglottal Common-Cause Coupling: respiratory drive (pLung) & vocal-fold adduction (rd) co-vary with pitch-accent effort!
  if (opts.accentLung) {
    const aLung = opts.accentLung;
    const vF0 = [];
    for (let t = 0; t < n; t++) if (voicedBool[t] && sighSm[t] < 0.25) vF0.push(f0_fr[t]);
    vF0.sort((a, b) => a - b);
    const medF0 = vF0.length ? vF0[Math.floor(vF0.length * 0.45)] : hz;
    for (let t = 0; t < n; t++) {
      if (!voicedBool[t]) continue;
      const st = Math.max(-4.5, Math.min(6.0, 12.0 * Math.log2(Math.max(70, f0_fr[t]) / Math.max(70, medF0))));
      pLungSm[t] *= 1.0 + aLung * st;
      rdSm[t] = Math.max(0.88, rdSm[t] - 0.028 * st);
    }
  }

  return {
    n, fpz, M_cur, epiLen, pirJ: PIR_J + extraEpi, velJ: VEL_J + extraEpi, sinJ: SIN_J + extraEpi, A_tr,
    velSm, voSm, rdSm, chinkSm, pLungSm, fricSm, sibAlvFricSm, sibPalFricSm, broadFricSm, glotFricSm,
    burstSm, labPopSm, fricJ_tr: Int32Array.from(fricJ_tr), stopSm, sighSm,
    f0_fr: f0_fr instanceof Float64Array ? f0_fr : Float64Array.from(f0_fr),
    voicedBool: Uint8Array.from(voicedBool, v => v ? 1 : 0),
    events
  };
}

function applyAntiAliasLpf(buf, srIn, cutoffHz) {
  // 4th-order zero-ringing Linkwitz-Riley LPF (24 dB/oct, 2 cascaded Q=1/sqrt(2) biquads)
  const w0 = 2.0 * Math.PI * cutoffHz / srIn;
  const cosW = Math.cos(w0), sinW = Math.sin(w0);
  const alpha = sinW / Math.SQRT2;
  const b0 = (1 - cosW) * 0.5, b1 = 1 - cosW, b2 = b0;
  const a0 = 1 + alpha, a1 = -2 * cosW, a2 = 1 - alpha;
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0, na1 = a1 / a0, na2 = a2 / a0;
  let src = buf;
  for (let stage = 0; stage < 2; stage++) {
    const out = new Float32Array(src.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < src.length; i++) {
      const x0 = src[i];
      const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0;
      out[i] = y0;
    }
    src = out;
  }
  return src;
}

// Precomputed 2048-point trig LUTs & 20-stage static allpass coefficients
const LUT_N = 2048;
const COS_HALF_PI_LUT = new Float64Array(LUT_N + 1);
const SIN_PI_LUT = new Float64Array(LUT_N + 1);
for (let i = 0; i <= LUT_N; i++) {
  const x = i / LUT_N;
  COS_HALF_PI_LUT[i] = 0.5 * (1.0 - Math.cos(Math.PI * x));
  SIN_PI_LUT[i] = Math.sin(Math.PI * x);
}
const EXP_N = 4096, EXP_SCALE = EXP_N / 4.0;
const EXP_NEG_LUT = new Float64Array(EXP_N + 2);
for (let i = 0; i <= EXP_N + 1; i++) EXP_NEG_LUT[i] = Math.exp(-i / EXP_SCALE);

const AP_B0 = new Float64Array(20), AP_B1 = new Float64Array(20);
for (let s = 0; s < 20; s++) {
  const fc = 650.0 * Math.pow(5800.0 / 650.0, s / 19.0);
  const Q = 1.5 + 0.6 * (((s * 7) % 5) / 4.0);
  const w0 = 2.0 * Math.PI * fc / SR;
  const alpha = Math.sin(w0) / (2.0 * Q);
  const a0 = 1.0 + alpha;
  AP_B0[s] = (1.0 - alpha) / a0;
  AP_B1[s] = (-2.0 * Math.cos(w0)) / a0;
}

const NASAL_A = new Float64Array(MN);
const NASAL_K = new Float64Array(MN - 1);
for (let q = 0; q < MN; q++) NASAL_A[q] = q < 4 ? 1.3 : q < 11 ? 2.4 : q < 17 ? 1.8 : 0.55;
for (let q = 0; q < MN - 1; q++) NASAL_K[q] = (NASAL_A[q] - NASAL_A[q + 1]) / (NASAL_A[q] + NASAL_A[q + 1]);
const NASAL_J6_INV = 2.0 / (NASAL_A[6] + NASAL_A[7] + 0.18);
const NOS_RAD_GAIN = Math.sqrt(NASAL_A[MN - 1] / 3.0) * 1.15;
const A_NOS_CONST = Math.exp(-2.0 * Math.PI * 5600.0 / (2 * SR));

const CLOSURE_CACHE = new Map();
function getClosureLut(expVal) {
  const key = Math.round(expVal * 10000);
  let lut = CLOSURE_CACHE.get(key);
  if (!lut) {
    lut = new Float64Array(LUT_N + 1);
    const e = key / 10000.0;
    for (let i = 0; i <= LUT_N; i++) lut[i] = 1.0 - Math.pow(i / LUT_N, e);
    CLOSURE_CACHE.set(key, lut);
  }
  return lut;
}

const CANONICAL_OPTS = {
  preset: "kawaii", hz: 296.0, flatHz: null, smile: 0.54, rd_base: 1.40, rd_tail: 2.14, scoop: 1.54,
  asp: 0.044, aspMid: 0.178, rate: 1.00, seed: 2024, srOut: 24000, bernS: 3.58,
  epiLen: 4, epiArea: 0.33, pharOpen: 1.0, mpLen: MP, sinOnNasal: false,
  wallLoss: 0.9980, cheekLoss: 0.9970, epiLoss: 0.9982,
  fleshYield: 0.0, neckRad: 0.0, rgClosed: 0.920, rgOpenDrop: 0.130, oqFloor: 0.66,
  closureSharpness: 1.0, returnTimeScale: 1.0, chinkScale: 1.0, syncAsp: false,
  jitterScale: 1.0, epiSway: 0.0, accentLung: 0.0, agcDepth: 0.26,
  mucosalRing: false, mucosalDirect: 0.50, mucosalDrive: 0.24, mucosalFb: 0.265,
  mucosalCutoffHz: 2350.0, mucosalOctave: 0.12, mucosalThird: 0.085, mucosalAttackMs: 46.0,
  chestBody: 0.0, voiceAttackMs: 0.0, viscAlpha: 0.50, roomScale: 1.0,
  vowelContrast: 1.0, clearArtic: false, manzaiArtic: false, tractScale: 1.0, preSec: 0.42, postSec: 0.36, _score: null,
};

// Single-loop monomorphic 88.2kHz waveguide kernel with frame-interpolated k[j] + exact sharpTract consonant fallback
function runWaveguideLoop(sc, AFlat, cfg, closureLut, rawOut) {
  const N = rawOut.length;
  const n = sc.n, M_cur = sc.M_cur;
  const extraEpi = sc.epiLen - 4;
  const pirJ = sc.pirJ, velJ = sc.velJ, sinJ = sc.sinJ;
  const velSm = sc.velSm, voSm = sc.voSm, rdSm = sc.rdSm, chinkSm = sc.chinkSm, pLungSm = sc.pLungSm;
  const sibAlvFricSm = sc.sibAlvFricSm, sibPalFricSm = sc.sibPalFricSm, broadFricSm = sc.broadFricSm, glotFricSm = sc.glotFricSm;
  const burstSm = sc.burstSm, labPopSm = sc.labPopSm, fricJ_tr = sc.fricJ_tr, stopSm = sc.stopSm, sighSm = sc.sighSm, f0_fr = sc.f0_fr;

  let rngA = ((cfg[0] | 0) ^ 0x6d2b79f5) >>> 0;
  const asp = cfg[1], aspMid = cfg[2], returnTimeScale = cfg[3];
  const wallLoss = cfg[4], cheekLoss = cfg[5], epiLoss = cfg[6];
  const rgClosed = cfg[7], rgOpenDrop = cfg[8], oqFloor = cfg[9];
  const jitterScale = cfg[10], viscAlpha = cfg[11], fleshYield = cfg[12], neckRad = cfg[13];
  const syncAsp = cfg[14] > 0.5, sinOnNasal = cfg[15] > 0.5, mpLen = cfg[16] | 0;
  const mucosalRing = cfg[17] > 0.5, mucosalDirect = cfg[18], mucosalDrive = cfg[19], mucosalFb = cfg[20];
  const mucosalCutoffHz = cfg[21], mucosalOctave = cfg[22], mucosalThird = cfg[23], mucosalAttackMs = cfg[24];
  const chestBody = cfg[25], voiceAttackMs = cfg[26];
  const softHandoff = cfg[27] > 0;
  const srInt = cfg[28] > 4000 ? cfg[28] : SR;

  let R = new Float64Array(M_cur), L = new Float64Array(M_cur);
  let Rn = new Float64Array(M_cur), Ln = new Float64Array(M_cur);
  let nR = new Float64Array(MN), nL = new Float64Array(MN);
  let nRn = new Float64Array(MN), nLn = new Float64Array(MN);

  const sinDelayLen = 2 * MS - 1;
  const sinRing = new Float64Array(sinDelayLen);
  let sinIdx = 0;
  const sinRoundGain = Math.pow(0.992, 2 * MS - 1) * 0.90;

  const pirDelayLen = 2 * mpLen - 1;
  const pirRing = new Float64Array(pirDelayLen);
  let pirIdx = 0;
  const pStep = mpLen > 3 ? 0.965 : 0.95;
  const pEnd = mpLen > 3 ? 0.88 : 0.85;
  const pirRoundGain = Math.pow(pStep, 2 * mpLen - 1) * pEnd;

  const A = new Float64Array(M_cur);
  const dA = new Float64Array(M_cur);
  const k = new Float64Array(M_cur - 1), cycR = new Float64Array(10);
  const kBase = new Float64Array(M_cur - 1);
  const dk = new Float64Array(M_cur - 1);

  let ph = 0.0, lpRet1 = 0.0, lpRet2 = 0.0;
  let cycJit = 0.0, cycShim = 0.0, cycMuc = 0.0, cycTp = 0.0;
  let radLipState = 0.0, radNosState = 0.0, nasalWake = 0, viscLp1 = 0.0, viscLp2 = 0.0;
  let hp1 = 0.0, hp2 = 0.0, lpA1 = 0.0, lpA2 = 0.0, wPrev = 0.0, hp1Prev = 0.0;
  let mHp = 0.0, mWPrev = 0.0, mLp1 = 0.0, mLp2 = 0.0, mLp3 = 0.0;
  let pOral = 0.0;
  let sH1 = 0.0, sH2 = 0.0, sH3 = 0.0, sW0 = 0.0, sW1 = 0.0, sW2 = 0.0, sL1 = 0.0, sL2 = 0.0;
  let pH1 = 0.0, pH2 = 0.0, pH3 = 0.0, pW0 = 0.0, pW1 = 0.0, pW2 = 0.0, pL1 = 0.0, pL2 = 0.0;
  let bHp = 0.0, bWPrev = 0.0, bLp1 = 0.0, bLp2 = 0.0;
  let wallLp1 = 0.0, wallLp2 = 0.0;
  let fleshPhar = 0.0, fleshOral = 0.0, fleshSubPh = 0.0, fleshSubOr = 0.0;

  const nasalLoss = 0.9920;
  const wgSR = 2 * srInt;
  const frameStepInv = 1.0 / (sc.fpz * srInt);
  const aNosConst = srInt === SR ? A_NOS_CONST : Math.exp(-2.0 * Math.PI * 5600.0 / wgSR);
  const oneMinusANos = 1.0 - aNosConst;
  const oneMinusVisc = 1.0 - viscAlpha;
  const twoPiOverWg = -2.0 * Math.PI / wgSR;

  const mucBuf = new Float64Array(4096);
  let mucWrite = 0, mucLast = 0.0, mucLp = 0.0, mucExcEnv = 0.0, mucDelaySm = 0.0;
  const mucAlpha = mucosalRing ? (1.0 - Math.exp(-2.0 * Math.PI * mucosalCutoffHz / wgSR)) : 0.0;
  const mucFilterDelay = mucosalRing ? Math.min(12.0, 0.15 + (1.0 - mucAlpha) / Math.max(0.08, mucAlpha)) : 0.0;
  const mucExcRise = mucosalAttackMs > 0.0 ? (1.0 / (mucosalAttackMs * 0.001 * wgSR)) : 1.0;
  let bodyLow = 0.0;
  const bodyAlpha = chestBody > 0.0 ? (1.0 - Math.exp(-2.0 * Math.PI * 510.0 / wgSR)) : 0.0;
  let attackPhase = voiceAttackMs > 0.0 ? 0.0 : 1.0;
  const attackRise = voiceAttackMs > 0.0 ? (1.0 / (voiceAttackMs * 0.001 * wgSR)) : 1.0;

  let curF0Idx = -1, rowOff = 0, sharpTract = true;
  let f0Base = 0, df0 = 0, voBase = 0, dvo = 0, rdBase = 0, drd = 0;
  let chinkBase = 0, dchink = 0, pLungBase = 0, dpLung = 0, velBase = 0, dvel = 0;
  let sibAlvBase = 0, dsibAlv = 0, sibPalBase = 0, dsibPal = 0;
  let broadBase = 0, dbroad = 0, glotBase = 0, dglot = 0;
  let burstBase = 0, dburst = 0, labPopBase = 0, dlabPop = 0;
  let stopBase = 0, dstop = 0, sighBase = 0, dsigh = 0;
  let fJ = 0, aRBase = 0, daR = 0, lipGainBase = 0, dlipGain = 0;

  const jSplitPhar = 10 + extraEpi, jSplitOral = 24 + extraEpi, jBurstFront = 27 + extraEpi;
  const jFleshPh = 8 + extraEpi, jFleshOr = 20 + extraEpi, jWallPh = 5 + extraEpi;

  for (let i = 0; i < N; i++) {
    const fPos = i * frameStepInv;
    let f0Idx = fPos | 0;
    if (f0Idx >= n) f0Idx = n - 1;
    const frac = fPos - f0Idx;

    if (f0Idx !== curF0Idx) {
      curF0Idx = f0Idx;
      const f1Idx = f0Idx + 1 < n ? f0Idx + 1 : n - 1;
      rowOff = f0Idx * M_cur;
      const row1Off = f1Idx * M_cur;
      sharpTract = false;
      for (let j = 0; j < M_cur; j++) {
        const a0 = AFlat[rowOff + j], a1 = AFlat[row1Off + j];
        const diff = a1 - a0;
        dA[j] = diff;
        if (Math.abs(diff) > 0.10 * (a0 + a1) || a0 < 0.08 || a1 < 0.08) sharpTract = true;
      }
      if (!sharpTract) {
        for (let j = 0; j < M_cur - 1; j++) {
          const a0a = AFlat[rowOff + j], a0b = AFlat[rowOff + j + 1];
          const a1a = AFlat[row1Off + j], a1b = AFlat[row1Off + j + 1];
          const k0 = (a0a - a0b) / (a0a + a0b);
          kBase[j] = k0;
          dk[j] = ((a1a - a1b) / (a1a + a1b)) - k0;
        }
      }
      const lip0 = AFlat[rowOff + M_cur - 1] > 0.015 ? AFlat[rowOff + M_cur - 1] : 0.015;
      const lip1 = AFlat[row1Off + M_cur - 1] > 0.015 ? AFlat[row1Off + M_cur - 1] : 0.015;
      lipGainBase = Math.sqrt(lip0 / 3.0);
      dlipGain = Math.sqrt(lip1 / 3.0) - lipGainBase;
      const rLip0 = Math.sqrt(lip0 / Math.PI), rLip1 = Math.sqrt(lip1 / Math.PI);
      const fRad0 = Math.min(18000.0, 4100.0 / (rLip0 > 0.24 ? rLip0 : 0.24));
      const fRad1 = Math.min(18000.0, 4100.0 / (rLip1 > 0.24 ? rLip1 : 0.24));
      aRBase = Math.exp(twoPiOverWg * fRad0);
      daR = Math.exp(twoPiOverWg * fRad1) - aRBase;

      f0Base = f0_fr[f0Idx]; df0 = f0_fr[f1Idx] - f0Base;
      voBase = voSm[f0Idx]; dvo = voSm[f1Idx] - voBase;
      rdBase = rdSm[f0Idx]; drd = rdSm[f1Idx] - rdBase;
      chinkBase = chinkSm[f0Idx]; dchink = chinkSm[f1Idx] - chinkBase;
      pLungBase = pLungSm[f0Idx]; dpLung = pLungSm[f1Idx] - pLungBase;
      velBase = velSm[f0Idx]; dvel = velSm[f1Idx] - velBase;
      sibAlvBase = sibAlvFricSm[f0Idx]; dsibAlv = sibAlvFricSm[f1Idx] - sibAlvBase;
      sibPalBase = sibPalFricSm[f0Idx]; dsibPal = sibPalFricSm[f1Idx] - sibPalBase;
      broadBase = broadFricSm[f0Idx]; dbroad = broadFricSm[f1Idx] - broadBase;
      glotBase = glotFricSm[f0Idx]; dglot = glotFricSm[f1Idx] - glotBase;
      burstBase = burstSm[f0Idx]; dburst = burstSm[f1Idx] - burstBase;
      labPopBase = labPopSm[f0Idx]; dlabPop = labPopSm[f1Idx] - labPopBase;
      stopBase = stopSm[f0Idx]; dstop = stopSm[f1Idx] - stopBase;
      sighBase = sighSm[f0Idx]; dsigh = sighSm[f1Idx] - sighBase;
      fJ = fricJ_tr[f0Idx];
    }

    if (sharpTract) {
      for (let j = 0; j < M_cur; j++) A[j] = AFlat[rowOff + j] + dA[j] * frac;
      for (let j = 0; j < M_cur - 1; j++) k[j] = (A[j] - A[j + 1]) / (A[j] + A[j + 1]);
    } else {
      A[pirJ] = AFlat[rowOff + pirJ] + dA[pirJ] * frac;
      A[pirJ + 1] = AFlat[rowOff + pirJ + 1] + dA[pirJ + 1] * frac;
      A[velJ] = AFlat[rowOff + velJ] + dA[velJ] * frac;
      A[velJ + 1] = AFlat[rowOff + velJ + 1] + dA[velJ + 1] * frac;
      A[sinJ] = AFlat[rowOff + sinJ] + dA[sinJ] * frac;
      A[sinJ + 1] = AFlat[rowOff + sinJ + 1] + dA[sinJ + 1] * frac;
      for (let j = 0; j < M_cur - 1; j++) k[j] = kBase[j] + dk[j] * frac;
    }

    const f0 = f0Base + df0 * frac;
    const vo = voBase + dvo * frac;
    const rd = rdBase + drd * frac;
    const chinkAmp = chinkBase + dchink * frac;
    const pLung = pLungBase + dpLung * frac;
    const velA = velBase + dvel * frac;
    const sibAlvF = sibAlvBase + dsibAlv * frac;
    const sibPalF = sibPalBase + dsibPal * frac;
    const broadF  = broadBase + dbroad * frac;
    const glotF   = glotBase + dglot * frac;
    const burst   = burstBase + dburst * frac;
    const labPop  = labPopBase + dlabPop * frac;
    const stopW   = stopBase + dstop * frac;
    const sigh    = sighBase + dsigh * frac;

    pOral = pOral * (1.0 - 0.008 * stopW - 0.025 * (1.0 - stopW)) + 0.008 * stopW * (pLung < 1.0 ? pLung : 1.0);
    const burstDrive = burst * 0.48 + (1.0 - stopW) * pOral * 0.06;

    let oq = 0.49 + 0.16 * rd;
    if (oq < oqFloor) oq = oqFloor; else if (oq > 0.86) oq = 0.86;
    let rkp = (22.0 + 13.0 * rd) * 0.01;
    if (rkp < 0.32) rkp = 0.32; else if (rkp > 0.55) rkp = 0.55;
    const te = oq;
    const taBase = 0.0096 + 0.0092 * (rd > 1.1 ? rd - 1.1 : 0.0) + 0.022 * sigh;

    const aR = aRBase + daR * frac;
    const oneMinusAR = 1.0 - aR;
    const lipGain = lipGainBase + dlipGain * frac;
    const velPos = velA > 0.0 ? velA : 0.0;
    const velGate = velPos < 0.12 ? (velPos / 0.12) : 1.0;

    const pirDenomInv = 2.0 / (A[pirJ] + A[pirJ + 1] + 0.25);
    const velDenomInv = 2.0 / (A[velJ] + A[velJ + 1] + velPos);
    const sinDenomInv = 2.0 / (A[sinJ] + A[sinJ + 1] + 0.18);

    let tp = (oq / (1.0 + rkp)) * (1.0 + 0.10 * jitterScale * cycTp);
    if (tp < 0.28) tp = 0.28; else if (tp > oq - 0.08) tp = oq - 0.08;
    let ta1 = taBase * (1.0 + 0.34 * jitterScale * cycMuc);
    if (ta1 < 0.0090) ta1 = 0.0090; else if (ta1 > 0.046) ta1 = 0.046;
    let f0Jit = f0 * (1.0 + 0.0148 * jitterScale * cycJit);
    if (f0Jit < 70.0) f0Jit = 70.0;
    let periodTicks = wgSR / f0Jit;
    const xE1 = EXP_SCALE / (ta1 * returnTimeScale * periodTicks);
    let aTa1 = xE1 < EXP_N ? (EXP_NEG_LUT[xE1 | 0] + (EXP_NEG_LUT[(xE1 | 0) + 1] - EXP_NEG_LUT[xE1 | 0]) * (xE1 - (xE1 | 0))) : Math.exp(-xE1 / EXP_SCALE);
    const xE2 = EXP_SCALE / (0.0049 * returnTimeScale * periodTicks);
    let aTa2 = xE2 < EXP_N ? (EXP_NEG_LUT[xE2 | 0] + (EXP_NEG_LUT[(xE2 | 0) + 1] - EXP_NEG_LUT[xE2 | 0]) * (xE2 - (xE2 | 0))) : Math.exp(-xE2 / EXP_SCALE);

    const breathMult = 1.0 + 2.1 * sigh + 0.34 * (rd > 1.45 ? rd - 1.45 : 0.0);
    const fwdFrac = (sibAlvF + sibPalF) > 0.15 ? 0.95 : 0.72;
    const hasTurb = fJ > pirJ ? 0.50 : 0.0;
    const injValid = (fJ >= 0 && fJ < M_cur - 1) ? 1.0 : 0.0;
    const injJ = (fJ >= 0 && fJ < M_cur - 1) ? fJ : 0;

    let sampleOut = 0.0;

    for (let sub = 0; sub < 2; sub++) {
      ph += 1.0 / periodTicks;
      if (ph >= 1.0) {
        ph -= 1.0;
        for (let m = 0; m < 10; m++) {
          rngA = (rngA + 0x6d2b79f5) | 0;
          let tr = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
          tr = (tr + Math.imul(tr ^ (tr >>> 7), 61 | tr)) ^ tr;
          cycR[m] = ((tr ^ (tr >>> 14)) >>> 0) * 2.3283064365386963e-10;
        }
        cycJit = 0.40 * cycJit + 0.91 * ((cycR[0] + cycR[1] + cycR[2] - 1.5) * 0.85);
        cycMuc = 0.30 * cycMuc + 0.95 * ((cycR[3] + cycR[4] + cycR[5] - 1.5) * 0.85);
        cycTp  = 0.30 * cycTp  + 0.95 * ((cycR[6] + cycR[7] + cycR[8] - 1.5) * 0.85);
        cycShim = 0.46 * cycShim + 0.88 * (cycR[9] - 0.5) * 0.068;

        tp = (oq / (1.0 + rkp)) * (1.0 + 0.10 * jitterScale * cycTp);
        if (tp < 0.28) tp = 0.28; else if (tp > oq - 0.08) tp = oq - 0.08;
        ta1 = taBase * (1.0 + 0.34 * jitterScale * cycMuc);
        if (ta1 < 0.0090) ta1 = 0.0090; else if (ta1 > 0.046) ta1 = 0.046;
        f0Jit = f0 * (1.0 + 0.0148 * jitterScale * cycJit);
        if (f0Jit < 70.0) f0Jit = 70.0;
        periodTicks = wgSR / f0Jit;
        const xR1 = EXP_SCALE / (ta1 * returnTimeScale * periodTicks);
        aTa1 = xR1 < EXP_N ? (EXP_NEG_LUT[xR1 | 0] + (EXP_NEG_LUT[(xR1 | 0) + 1] - EXP_NEG_LUT[xR1 | 0]) * (xR1 - (xR1 | 0))) : Math.exp(-xR1 / EXP_SCALE);
        const xR2 = EXP_SCALE / (0.0049 * returnTimeScale * periodTicks);
        aTa2 = xR2 < EXP_N ? (EXP_NEG_LUT[xR2 | 0] + (EXP_NEG_LUT[(xR2 | 0) + 1] - EXP_NEG_LUT[xR2 | 0]) * (xR2 - (xR2 | 0))) : Math.exp(-xR2 / EXP_SCALE);
      }

      let attEnv = 1.0;
      if (voiceAttackMs > 0.0) {
        const deltaAtt = (vo > 0.28 && stopW < 0.42) ? attackRise : -(softHandoff ? 1.0 : 4.2) * attackRise;
        attackPhase += deltaAtt;
        if (attackPhase > 1.0) attackPhase = 1.0; else if (attackPhase < 0.0) attackPhase = 0.0;
        attEnv = attackPhase * attackPhase * (3.0 - 2.0 * attackPhase);
      }

      let gp = 0.0;
      if (ph < te) {
        let bern = 0.0;
        if (ph < tp) {
          const xLut = (ph / tp) * LUT_N;
          const idxL = xLut | 0;
          bern = COS_HALF_PI_LUT[idxL] + (COS_HALF_PI_LUT[idxL + 1] - COS_HALF_PI_LUT[idxL]) * (xLut - idxL);
        } else {
          const denom = te - tp;
          const u = (ph - tp) / (denom > 1e-6 ? denom : 1e-6);
          const xCl = u * LUT_N;
          const idxC = xCl < LUT_N ? (xCl | 0) : LUT_N - 1;
          const modalBern = closureLut[idxC] + (closureLut[idxC + 1] - closureLut[idxC]) * (xCl - idxC);
          bern = voiceAttackMs > 0.0 ? ((1.0 - u * u) * (1.0 - attEnv) + modalBern * attEnv) : modalBern;
        }
        const xSin = (ph / te) * LUT_N;
        const idxS = xSin | 0;
        gp = bern + chinkAmp * (SIN_PI_LUT[idxS] + (SIN_PI_LUT[idxS + 1] - SIN_PI_LUT[idxS]) * (xSin - idxS));
      }
      // While voicing settles, let the glottal return round the first few pulses.
      const softReturn = softHandoff ? 1 - attEnv : 0;
      const onsetTa = aTa1 + softReturn * (0.96 - aTa1);
      lpRet1 = (1.0 - onsetTa) * gp + onsetTa * lpRet1;
      lpRet2 = (1.0 - aTa2) * lpRet1 + aTa2 * lpRet2;

      const lx = L[0] * 1.3;
      const lxCl = lx > 3.0 ? 3.0 : (lx < -3.0 ? -3.0 : lx);
      const lx2 = lxCl * lxCl;
      const pLoad = lxCl * (27.0 + lx2) / (27.0 + 9.0 * lx2);
      const onsetScale = voiceAttackMs > 0.0 ? (softHandoff ? 0.30 + 0.70 * attEnv : 0.14 + 0.86 * attEnv) : 1.0;
      const uGlot = vo * onsetScale * pLung * (1.0 + jitterScale * cycShim) * lpRet2 * (1.0 - 0.08 * pLoad);

      let t = 0;
      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const w = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const h1 = 0.72 * (hp1 + w - wPrev); wPrev = w; hp1 = h1;
      const h2 = 0.72 * (hp2 + h1 - hp1Prev); hp1Prev = h1; hp2 = h2;
      lpA1 = 0.14 * h2 + 0.86 * lpA1;
      lpA2 = 0.14 * lpA1 + 0.86 * lpA2;

      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const wm = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const mh = 0.92 * (mHp + wm - mWPrev); mWPrev = wm; mHp = mh;
      mLp1 = 0.14 * mh + 0.86 * mLp1;
      mLp2 = 0.14 * mLp1 + 0.86 * mLp2;
      mLp3 = 0.14 * mLp2 + 0.86 * mLp3;

      const openMod = syncAsp ? (0.03 + 0.97 * (lpRet2 < 1.3 ? lpRet2 : 1.3)) : (0.26 + 0.74 * (lpRet2 < 1.4 ? lpRet2 : 1.4));
      const glotH = (1.0 - vo) * glotF * 1.50 * (0.72 * mLp3 + 0.28 * lpA2);
      const glotJet = (vo * pLung * openMod * breathMult * (asp * lpA2 * 0.44 + aspMid * mLp3 * 0.78) + glotH);

      let srcFlow = uGlot + glotJet;
      if (mucosalRing) {
        const f0Clamp = f0 > 70.0 ? f0 : 70.0;
        let targetD1 = (wgSR / f0Clamp) * 0.996 - mucFilterDelay;
        if (targetD1 < 8.0) targetD1 = 8.0; else if (targetD1 > 4000.0) targetD1 = 4000.0;
        mucDelaySm = mucDelaySm > 0.0 ? (mucDelaySm + 0.008 * (targetD1 - mucDelaySm)) : targetD1;
        const d1 = mucDelaySm;

        const pos1 = mucWrite + 4096.0 - d1;
        const fl1 = pos1 | 0, i1a = fl1 & 4095;
        const t1 = mucBuf[i1a] + (mucBuf[(i1a + 1) & 4095] - mucBuf[i1a]) * (pos1 - fl1);

        const pos2 = mucWrite + 4096.0 - d1 * 0.5;
        const fl2 = pos2 | 0, i2a = fl2 & 4095;
        const t2 = mucBuf[i2a] + (mucBuf[(i2a + 1) & 4095] - mucBuf[i2a]) * (pos2 - fl2);

        const pos3 = mucWrite + 4096.0 - d1 * 0.3333333333333333;
        const fl3 = pos3 | 0, i3a = fl3 & 4095;
        const t3 = mucBuf[i3a] + (mucBuf[(i3a + 1) & 4095] - mucBuf[i3a]) * (pos3 - fl3);

        const ret = t1 + mucosalOctave * (t2 - t1) + mucosalThird * (t3 - t1);
        const vib = 0.85 * ret + 0.15 * mucLast;
        mucLast = ret;
        mucLp += mucAlpha * (vib - mucLp);
        mucExcEnv += (vo > 0.16 && stopW < 0.5) ? mucExcRise : -4.0 * mucExcRise;
        if (mucExcEnv > 1.0) mucExcEnv = 1.0; else if (mucExcEnv < 0.0) mucExcEnv = 0.0;
        const fb = 0.68 + mucosalFb * (vo < 1.0 ? vo : 1.0) * (1.0 - stopW);
        mucBuf[mucWrite] = mucosalDrive * srcFlow * mucExcEnv + fb * mucLp;
        mucWrite = (mucWrite + 1) & 4095;
        srcFlow = mucosalDirect * srcFlow + mucLp;
      }
      if (chestBody > 0.0) {
        bodyLow += bodyAlpha * (srcFlow - bodyLow);
        srcFlow += chestBody * (vo < 1.0 ? vo : 1.0) * (1.0 - 0.5 * stopW) * bodyLow;
      }
      const rg = rgClosed - rgOpenDrop * vo * (lpRet2 < 1.2 ? lpRet2 : 1.2);
      Rn[0] = srcFlow + rg * L[0];

      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const tw = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const sy1 = 0.67 * (sH1 + tw - sW0); sW0 = tw; sH1 = sy1;
      const sy2 = 0.67 * (sH2 + sy1 - sW1); sW1 = sy1; sH2 = sy2;
      const sy3 = 0.67 * (sH3 + sy2 - sW2); sW2 = sy2; sH3 = sy3;
      sL1 = 0.26 * sy3 + 0.74 * sL1;
      sL2 = 0.26 * sL1 + 0.74 * sL2;

      const py1 = 0.75 * (pH1 + tw - pW0); pW0 = tw; pH1 = py1;
      const py2 = 0.75 * (pH2 + py1 - pW1); pW1 = py1; pH2 = py2;
      const py3 = 0.75 * (pH3 + py2 - pW2); pW2 = py2; pH3 = py3;
      pL1 = 0.20 * py3 + 0.80 * pL1;
      pL2 = 0.20 * pL1 + 0.80 * pL2;

      const bh = 0.94 * (bHp + tw - bWPrev); bWPrev = tw; bHp = bh;
      bLp1 = 0.11 * bh + 0.89 * bLp1;
      bLp2 = 0.15 * bLp1 + 0.85 * bLp2;

      const sibDip = sibAlvF * (sL2 * 1.22) + sibPalF * (pL2 * 1.28);
      const burstNoise = (fJ === jBurstFront) ? (bLp2 * 0.88 + pL2 * 0.24 + sL2 * 0.14) : (bLp2 * 1.22);
      const turbDipole = hasTurb * (sibDip + broadF * (bLp2 * 1.85) + burstDrive * burstNoise) * injValid;

      for (let j = 0; j < pirJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * epiLoss;
        Ln[j] = (L[j + 1] + wS) * epiLoss;
      }
      {
        const pa = R[pirJ], pb = L[pirJ + 1], pc = pirRing[pirIdx];
        const PJ = (A[pirJ] * pa + A[pirJ + 1] * pb + 0.25 * pc) * pirDenomInv;
        Ln[pirJ] = (PJ - pa) * wallLoss;
        Rn[pirJ + 1] = (PJ - pb) * wallLoss;
        pirRing[pirIdx] = (PJ - pc) * pirRoundGain;
        pirIdx++;
        if (pirIdx === pirDelayLen) pirIdx = 0;
      }
      for (let j = pirJ + 1; j < jSplitPhar; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * wallLoss;
        Ln[j] = (L[j + 1] + wS) * wallLoss;
      }
      for (let j = jSplitPhar; j < velJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * cheekLoss;
        Ln[j] = (L[j + 1] + wS) * cheekLoss;
      }
      {
        const pa = R[velJ], pb = L[velJ + 1], pc = nL[0];
        const PJ = (A[velJ] * pa + A[velJ + 1] * pb + velPos * pc) * velDenomInv;
        Ln[velJ] = (PJ - pa) * cheekLoss;
        Rn[velJ + 1] = (PJ - pb) * cheekLoss;
        nRn[0] = velGate * (PJ - pc) * nasalLoss;
      }
      if (!sinOnNasal) {
        const pa = R[sinJ], pb = L[sinJ + 1], pc = sinRing[sinIdx];
        const PJ = (A[sinJ] * pa + A[sinJ + 1] * pb + 0.18 * pc) * sinDenomInv;
        Ln[sinJ] = (PJ - pa) * cheekLoss;
        Rn[sinJ + 1] = (PJ - pb) * cheekLoss;
        sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
        sinIdx++;
        if (sinIdx === sinDelayLen) sinIdx = 0;
      } else {
        const wS = k[sinJ] * (R[sinJ] - L[sinJ + 1]);
        Rn[sinJ + 1] = (R[sinJ] + wS) * cheekLoss;
        Ln[sinJ] = (L[sinJ + 1] + wS) * cheekLoss;
      }
      for (let j = sinJ + 1; j <= jSplitOral; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * cheekLoss;
        Ln[j] = (L[j + 1] + wS) * cheekLoss;
      }
      for (let j = jSplitOral + 1; j < M_cur - 1; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * wallLoss;
        Ln[j] = (L[j + 1] + wS) * wallLoss;
      }
      Rn[injJ + 1] += fwdFrac * turbDipole;
      Ln[injJ] -= (1.0 - fwdFrac) * turbDipole;

      let pRadNos = 0.0;
      if (velGate > 0.0) nasalWake = 2800;
      if (nasalWake > 0) {
        nasalWake--;
        if (sinOnNasal) {
          for (let q = 0; q < 6; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss;
            nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
          {
            const pa = nR[6], pb = nL[7], pc = sinRing[sinIdx];
            const PJ = (NASAL_A[6] * pa + NASAL_A[7] * pb + 0.18 * pc) * NASAL_J6_INV;
            nLn[6] = (PJ - pa) * nasalLoss;
            nRn[7] = (PJ - pb) * nasalLoss;
            sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
            sinIdx++;
            if (sinIdx === sinDelayLen) sinIdx = 0;
          }
          for (let q = 7; q < MN - 1; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss;
            nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
        } else {
          for (let q = 0; q < MN - 1; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss;
            nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
        }
        const nInc = nR[MN - 1];
        radNosState = oneMinusANos * nInc + aNosConst * radNosState;
        const nRefl = -0.988 * radNosState;
        nLn[MN - 1] = nRefl;
        pRadNos = (nInc + nRefl) * NOS_RAD_GAIN;
        const r1 = nR, l1 = nL; nR = nRn; nRn = r1; nL = nLn; nLn = l1;
      }

      const pInc = R[M_cur - 1];
      radLipState = oneMinusAR * pInc + aR * radLipState;
      const pRefl = -0.992 * radLipState;
      Ln[M_cur - 1] = pRefl;
      const pRadLip = (pInc + pRefl) * lipGain + labPop * bLp2 * 0.30;

      if (fleshYield > 0.0) {
        const pPh = 0.5 * (R[jFleshPh] + L[jFleshPh]);
        const pOr = 0.5 * (R[jFleshOr] + L[jFleshOr]);
        fleshPhar = 0.074 * pPh + 0.926 * fleshPhar;
        fleshSubPh = 0.025 * pPh + 0.975 * fleshSubPh;
        fleshOral = 0.074 * pOr + 0.926 * fleshOral;
        fleshSubOr = 0.025 * pOr + 0.975 * fleshSubOr;
        const dPh = fleshYield * (fleshPhar - fleshSubPh);
        const dOr = fleshYield * (fleshOral - fleshSubOr);
        Rn[jFleshPh] -= dPh; Ln[jFleshPh] -= dPh;
        Rn[jFleshOr] -= dOr; Ln[jFleshOr] -= dOr;
      }
      const pPhar = 0.5 * (R[jWallPh] + L[jWallPh]);
      wallLp1 = 0.020 * pPhar + 0.980 * wallLp1;
      wallLp2 = 0.020 * wallLp1 + 0.980 * wallLp2;
      const pWall = (stopW * 0.048 + neckRad * (1.0 - stopW)) * vo * wallLp2;

      const r0 = R, l0 = L; R = Rn; Rn = r0; L = Ln; Ln = l0;

      const pTot = pRadLip + pRadNos + pWall;
      viscLp1 = viscAlpha * pTot + oneMinusVisc * viscLp1;
      viscLp2 = viscAlpha * viscLp1 + oneMinusVisc * viscLp2;
      sampleOut += 0.5 * viscLp2;
    }

    rawOut[i] = sampleOut;
  }
  return rngA;
}

// Single-loop functions (1 loop per function = zero post-OSR uninitialized-feedback bailouts!)
function runAllpassGroup4(rawOut, base, withDc) {
  const N = rawOut.length;
  const c0 = AP_B0[base], d0 = AP_B1[base], c1 = AP_B0[base + 1], d1 = AP_B1[base + 1];
  const c2 = AP_B0[base + 2], d2 = AP_B1[base + 2], c3 = AP_B0[base + 3], d3 = AP_B1[base + 3];
  let dcX = 0.0, dcY = 0.0;
  let x0_1 = 0, x0_2 = 0, y0_1 = 0, y0_2 = 0;
  let x1_1 = 0, x1_2 = 0, y1_1 = 0, y1_2 = 0;
  let x2_1 = 0, x2_2 = 0, y2_1 = 0, y2_2 = 0;
  let x3_1 = 0, x3_2 = 0, y3_1 = 0, y3_2 = 0;
  const dcOn = withDc ? 1.0 : 0.0;
  for (let i = 0; i < N; i++) {
    const rx = rawOut[i];
    const dcVal = rx - dcX + 0.993 * dcY;
    dcX = rx; dcY = dcVal;
    const v0 = rx + dcOn * (dcVal - rx);
    const v1 = c0 * (v0 - y0_2) + d0 * (x0_1 - y0_1) + x0_2; x0_2 = x0_1; x0_1 = v0; y0_2 = y0_1; y0_1 = v1;
    const v2 = c1 * (v1 - y1_2) + d1 * (x1_1 - y1_1) + x1_2; x1_2 = x1_1; x1_1 = v1; y1_2 = y1_1; y1_1 = v2;
    const v3 = c2 * (v2 - y2_2) + d2 * (x2_1 - y2_1) + x2_2; x2_2 = x2_1; x2_1 = v2; y2_2 = y2_1; y2_1 = v3;
    const v4 = c3 * (v3 - y3_2) + d3 * (x3_1 - y3_1) + x3_2; x3_2 = x3_1; x3_1 = v3; y3_2 = y3_1; y3_1 = v4;
    rawOut[i] = v4;
  }
}

function computeSlidingRms(rawOut, win) {
  const N = rawOut.length;
  const rmsArr = new Float64Array(N);
  let sqSum = 0.0;
  for (let i = 0; i < N; i++) {
    const v = rawOut[i];
    sqSum += v * v;
    if (i >= win) { const old = rawOut[i - win]; sqSum -= old * old; }
    rmsArr[i] = Math.sqrt((sqSum > 0.0 ? sqSum : 0.0) / (i + 1 < win ? i + 1 : win));
  }
  return rmsArr;
}

function applyAgcGain(rawOut, rmsArr, voSm, fricSm, sighSm, n, frameStepInv, refRms, agcDepth, statsOut) {
  const N = rawOut.length;
  let gSm = 1.0, pk = 0.0, sq = 0.0;
  for (let i = 0; i < N; i++) {
    let fIdx = (i * frameStepInv) | 0;
    if (fIdx >= n) fIdx = n - 1;
    let act = voSm[fIdx] + 0.85 * fricSm[fIdx];
    if (act > 1.0) act = 1.0;
    const active = act * (1.0 - 0.72 * sighSm[fIdx]);
    let ratio = refRms / (rmsArr[i] + 0.24 * refRms);
    if (ratio > 1.65) ratio = 1.65; else if (ratio < 0.76) ratio = 0.76;
    gSm = 0.9985 * gSm + 0.0015 * (1.0 + agcDepth * active * (ratio - 1.0));
    const y = rawOut[i] * gSm;
    rawOut[i] = y;
    const a = Math.abs(y);
    if (a > pk) pk = a;
    sq += y * y;
  }
  statsOut[0] = pk;
  statsOut[1] = sq;
}

function applyNormAndRoom(rawOut, gNorm, roomScale, edgeFade, rngA) {
  const N = rawOut.length;
  const out44 = new Float32Array(N);
  let roomLp1 = 0.0, roomLp2 = 0.0;
  for (let i = 0; i < N; i++) {
    rngA = (rngA + 0x6d2b79f5) | 0;
    let t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rn = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
    roomLp1 = 0.90 * roomLp1 + 0.10 * rn;
    roomLp2 = 0.82 * roomLp2 + 0.18 * roomLp1;
    const wRoom = i < edgeFade ? (i / edgeFade) : (N - 1 - i < edgeFade ? ((N - 1 - i) / edgeFade) : 1.0);
    out44[i] = rawOut[i] * gNorm + 0.0018 * roomScale * wRoom * roomLp2;
  }
  return out44;
}

function resampleLinear(src, N, srOut, srIn = SR) {
  const nOut = Math.max(1, Math.round(N * srOut / srIn));
  const samples = new Float32Array(nOut);
  const ratio = srIn / srOut;
  for (let i = 0; i < nOut; i++) {
    const p = i * ratio;
    const k0 = p | 0;
    const k1 = k0 + 1 < N ? k0 + 1 : N - 1;
    samples[i] = src[k0] + (src[k1] - src[k0]) * (p - k0);
  }
  return samples;
}

export function synthKuda(text, opts = {}) {
  if (text && typeof text === "object" && typeof text.kudaText === "string") text = text.kudaText;
  const presetObj = KUDA_PRESETS[opts.preset || "kawaii"] || KUDA_PRESETS.kawaii;
  const merged = Object.assign({}, CANONICAL_OPTS, presetObj, opts);
  const srOut = merged.srOut;
  const closureExponent = merged.bernS * merged.closureSharpness;
  const tScale = Math.max(0.75, Math.min(1.20, Number(merged.tractScale) || 1.0));
  const srInt = tScale === 1.0 ? SR : Math.round(SR * tScale);
  const sc = merged._score || buildScore(text, merged);
  const n = sc.n, M_cur = sc.M_cur;
  const N = Math.max(1, Math.trunc(n * sc.fpz * srInt));

  const AFlat = new Float64Array(n * M_cur);
  for (let t = 0; t < n; t++) AFlat.set(sc.A_tr[t], t * M_cur);

  const cfg = new Float64Array(29);
  cfg[0]  = merged.seed;
  cfg[1]  = merged.asp;
  cfg[2]  = merged.aspMid;
  cfg[3]  = merged.returnTimeScale;
  cfg[4]  = merged.wallLoss;
  cfg[5]  = merged.cheekLoss;
  cfg[6]  = merged.epiLoss;
  cfg[7]  = merged.rgClosed;
  cfg[8]  = merged.rgOpenDrop;
  cfg[9]  = merged.oqFloor;
  cfg[10] = merged.jitterScale;
  cfg[11] = merged.viscAlpha;
  cfg[12] = merged.fleshYield;
  cfg[13] = merged.neckRad;
  cfg[14] = merged.syncAsp ? 1.0 : 0.0;
  cfg[15] = merged.sinOnNasal ? 1.0 : 0.0;
  cfg[16] = merged.mpLen;
  cfg[17] = merged.mucosalRing ? 1.0 : 0.0;
  cfg[18] = merged.mucosalDirect;
  cfg[19] = merged.mucosalDrive;
  cfg[20] = merged.mucosalFb;
  cfg[21] = merged.mucosalCutoffHz;
  cfg[22] = merged.mucosalOctave;
  cfg[23] = merged.mucosalThird;
  cfg[24] = merged.mucosalAttackMs;
  cfg[25] = merged.chestBody;
  cfg[26] = merged.voiceAttackMs;
  cfg[27] = merged.softHandoff ? 1 : 0;
  cfg[28] = srInt;

  const closureLut = getClosureLut(closureExponent);
  const rawOut = new Float32Array(N);
  const rngAfter = runWaveguideLoop(sc, AFlat, cfg, closureLut, rawOut);
  for (let grp = 0; grp < 5; grp++) runAllpassGroup4(rawOut, grp * 4, grp === 0);

  const win = Math.trunc(0.065 * srInt);
  const rmsArr = computeSlidingRms(rawOut, win);
  const vRmsList = [];
  for (let t = 0; t < n; t++) {
    if (sc.voicedBool[t] && sc.sighSm[t] < 0.2) vRmsList.push(rmsArr[Math.min(N - 1, Math.trunc((t + 0.5) * sc.fpz * srInt))]);
  }
  vRmsList.sort((a, b) => a - b);
  const refRms = vRmsList.length ? vRmsList[Math.floor(vRmsList.length * 0.65)] : 0.1;
  const stats = new Float64Array(2);
  applyAgcGain(rawOut, rmsArr, sc.voSm, sc.fricSm, sc.sighSm, n, 1.0 / (sc.fpz * srInt), refRms, merged.agcDepth, stats);
  const pk = stats[0], rawRms = Math.sqrt(stats[1] / N);
  const gNorm = pk > 1e-9 ? Math.min(0.85 / pk, 0.082 / Math.max(1e-6, rawRms)) : 0.0;
  const edgeFade = Math.min(Math.trunc(0.15 * srInt), Math.floor(N / 4));
  const out44 = applyNormAndRoom(rawOut, gNorm, merged.roomScale, edgeFade, rngAfter);
  const samples = srOut !== srInt
    ? resampleLinear(srOut < srInt ? applyAntiAliasLpf(out44, srInt, srOut * 0.46) : out44, N, srOut, srInt)
    : out44;

  return { samples, sr: srOut, wav: encodeWav(samples, srOut), sc };
}

export function warmKuda() {
  if (warmKuda._done) return;
  warmKuda._done = true;
  for (const wp of ["kawaii", "clear"]) {
    const m = Object.assign({}, CANONICAL_OPTS, KUDA_PRESETS[wp]);
    const baseSc = buildScore("しゃん", m);
    const len = Math.min(baseSc.n, 16);
    const step = Math.max(1, Math.floor(baseSc.n / len));
    const subA = [];
    const pickF = (arr) => { const o = new Float64Array(len); for (let k = 0; k < len; k++) o[k] = arr[Math.min(baseSc.n - 1, k * step)]; return o; };
    for (let k = 0; k < len; k++) subA.push(baseSc.A_tr[Math.min(baseSc.n - 1, k * step)]);
    const fj = new Int32Array(len), vb = new Uint8Array(len);
    for (let k = 0; k < len; k++) { const idx = Math.min(baseSc.n - 1, k * step); fj[k] = baseSc.fricJ_tr[idx]; vb[k] = baseSc.voicedBool[idx]; }
    const miniSc = {
      n: len, fpz: baseSc.fpz, M_cur: baseSc.M_cur, epiLen: baseSc.epiLen,
      pirJ: baseSc.pirJ, velJ: baseSc.velJ, sinJ: baseSc.sinJ, A_tr: subA,
      velSm: pickF(baseSc.velSm), voSm: pickF(baseSc.voSm), rdSm: pickF(baseSc.rdSm),
      chinkSm: pickF(baseSc.chinkSm), pLungSm: pickF(baseSc.pLungSm), fricSm: pickF(baseSc.fricSm),
      sibAlvFricSm: pickF(baseSc.sibAlvFricSm), sibPalFricSm: pickF(baseSc.sibPalFricSm),
      broadFricSm: pickF(baseSc.broadFricSm), glotFricSm: pickF(baseSc.glotFricSm),
      burstSm: pickF(baseSc.burstSm), labPopSm: pickF(baseSc.labPopSm),
      fricJ_tr: fj, stopSm: pickF(baseSc.stopSm), sighSm: pickF(baseSc.sighSm),
      f0_fr: pickF(baseSc.f0_fr), voicedBool: vb, events: baseSc.events,
    };
    for (let r = 0; r < 2; r++) synthKuda("しゃん", { preset: wp, srOut: 24000, _score: miniSc });
  }
}

