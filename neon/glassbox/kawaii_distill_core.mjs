/**
 * neon/glassbox/kawaii_distill_core.mjs — Glassbox Kawaii Core (v4.1)
 *
 * 0-Byte Recordings / 0-Byte Neural Weights / 0 solo02 / 0 Unit-Selection Atlas.
 * Pure-JS 6-axis physical articulatory core compiling Japanese kana directly to
 * standard 52 B / 10 ms hop FS01 scores, decoded by Sparkless v2.
 */
import {
  buildFs01Bytes,
  FS01_RES_BIN_RANGES,
  FS01_SR,
} from "../fs01/fs01_codec.mjs";
import { decodeFs01Sparkless } from "../real_dsp/akina_real_dsp.mjs";

const TWO_PI = 2 * Math.PI;

// --- 1. 蒸留プリセット（たった数個の物理パラメータで声質を制御） ---
export const KAWAII_DISTILL_PRESETS = Object.freeze({
  akina_silk: Object.freeze({
    id: "akina_silk",
    label: "蒸留・明菜シルク v4（低め×開声門×短い女性声道F2/F3）",
    baseF0: 214.0,       // 低めでも確実に女声に聴こえる乙女アルト帯
    pitchSpanSt: 5.6,    // しなやかな女性抑揚レンジ
    vtlScale: 1.07,      // 若年女性の短い声道長 (~12.9 cm)
    h1h2Db: 12.2,        // 実効 H1-H2 ~ +15 dB (透明感と女声の芯)
    ribSlopeDb: 3.8,     // F2/F3 (1.6-3.6 kHz) を澄んで立たせる
    f23LiftDb: 3.8,      // 女性声道の決め手 (F2/F3) を上品に浮き上がらせる
    breathDome: 1.08,    // 2.0–6.6 kHz の絹の息漏れ響きドーム
    oqBase: 0.46,        // 基本開放率
    oqEdgeBoost: 0.34,   // 語尾・低ピッチでの息漏れ増し
    tempo: 0.95,         // 少しゆったり落ち着いた間
  }),
  otome_bright: Object.freeze({
    id: "otome_bright",
    label: "蒸留・乙女ブライト v4（脱・中性的／明るく澄んだ乙女声）",
    baseF0: 278.0,       // 明るく華やかな乙女レンジ
    pitchSpanSt: 6.6,    // 弾む乙女の抑揚レンジ
    vtlScale: 1.13,      // 短く明るい笑顔の乙女声道 (~12.4 cm)
    h1h2Db: 10.2,        // 実効 H1-H2 ~ +13 dB (透明感と明るい抜けの両立)
    ribSlopeDb: 3.3,     // 上倍音のキラキラした女声感
    f23LiftDb: 4.8,      // F2/F3 笑顔フォルマントの輝き
    breathDome: 0.82,    // 澄んだ絹のツヤ
    oqBase: 0.35,
    oqEdgeBoost: 0.28,
    tempo: 1.05,         // 軽やかなテンポ
  }),
});

// --- 2. 若年女性（笑顔・短声道）5母音フォルマント目標 (Hz) と帯域幅 (Hz) ---
const VOWEL_TARGETS = {
  a: { f1: 930, f2: 1640, f3: 3120, f4: 4320, b1: 90,  b2: 120, b3: 175, amp: 1.00 },
  i: { f1: 355, f2: 2820, f3: 3580, f4: 4480, b1: 72,  b2: 138, b3: 195, amp: 0.86 },
  u: { f1: 415, f2: 1660, f3: 2920, f4: 4150, b1: 78,  b2: 130, b3: 180, amp: 0.84 },
  e: { f1: 590, f2: 2440, f3: 3280, f4: 4350, b1: 82,  b2: 128, b3: 185, amp: 0.94 },
  o: { f1: 585, f2: 1160, f3: 2960, f4: 4180, b1: 86,  b2: 118, b3: 180, amp: 0.94 },
  N: { f1: 355, f2: 1480, f3: 2780, f4: 4050, b1: 108, b2: 185, b3: 235, amp: 0.74, nasal: 1.0 },
};

// --- 3. 子音の物理モデル（調音点ローカス・閉鎖度・摩擦帯域・有声性・標準長 ms） ---
const CONS_PHYS = {
  "":  { voiced: 1, durMs: 0,  stop: 0, fric: 0, nasal: 0, f1L: null, f2L: null, f3L: null, fCenter: 4000, fBw: 2000 },
  k:   { voiced: 0, durMs: 52, stop: 0.92, fric: 0.35, nasal: 0, f1L: 240, f2L: 2150, f3L: 2850, fCenter: 2800, fBw: 1400 },
  g:   { voiced: 1, durMs: 42, stop: 0.68, fric: 0.14, nasal: 0, f1L: 240, f2L: 2150, f3L: 2850, fCenter: 2600, fBw: 1300 },
  s:   { voiced: 0, durMs: 78, stop: 0.0,  fric: 0.95, nasal: 0, f1L: 280, f2L: 1820, f3L: 2950, fCenter: 6800, fBw: 2200 },
  sh:  { voiced: 0, durMs: 84, stop: 0.0,  fric: 0.95, nasal: 0, f1L: 280, f2L: 2350, f3L: 3150, fCenter: 4200, fBw: 1800 },
  z:   { voiced: 1, durMs: 56, stop: 0.0,  fric: 0.58, nasal: 0, f1L: 280, f2L: 1820, f3L: 2950, fCenter: 6200, fBw: 2200 },
  j:   { voiced: 1, durMs: 58, stop: 0.25, fric: 0.62, nasal: 0, f1L: 280, f2L: 2350, f3L: 3150, fCenter: 4000, fBw: 1800 },
  t:   { voiced: 0, durMs: 46, stop: 0.95, fric: 0.32, nasal: 0, f1L: 240, f2L: 1850, f3L: 3000, fCenter: 4600, fBw: 1900 },
  d:   { voiced: 1, durMs: 38, stop: 0.72, fric: 0.12, nasal: 0, f1L: 240, f2L: 1850, f3L: 3000, fCenter: 4200, fBw: 1800 },
  ch:  { voiced: 0, durMs: 72, stop: 0.85, fric: 0.82, nasal: 0, f1L: 260, f2L: 2380, f3L: 3180, fCenter: 4300, fBw: 1800 },
  ts:  { voiced: 0, durMs: 74, stop: 0.85, fric: 0.88, nasal: 0, f1L: 260, f2L: 1860, f3L: 3000, fCenter: 6600, fBw: 2200 },
  n:   { voiced: 1, durMs: 46, stop: 0.0,  fric: 0.0,  nasal: 0.95, f1L: 280, f2L: 1780, f3L: 2850, fCenter: 3000, fBw: 1500 },
  m:   { voiced: 1, durMs: 48, stop: 0.0,  fric: 0.0,  nasal: 0.95, f1L: 260, f2L: 1120, f3L: 2650, fCenter: 2600, fBw: 1500 },
  h:   { voiced: 0, durMs: 56, stop: 0.0,  fric: 0.55, nasal: 0, f1L: null, f2L: null, f3L: null, fCenter: 3200, fBw: 2400 },
  f:   { voiced: 0, durMs: 62, stop: 0.0,  fric: 0.65, nasal: 0, f1L: 300, f2L: 1180, f3L: 2700, fCenter: 4600, fBw: 2600 },
  p:   { voiced: 0, durMs: 48, stop: 0.96, fric: 0.25, nasal: 0, f1L: 220, f2L: 1060, f3L: 2650, fCenter: 2400, fBw: 1600 },
  b:   { voiced: 1, durMs: 38, stop: 0.72, fric: 0.10, nasal: 0, f1L: 220, f2L: 1060, f3L: 2650, fCenter: 2200, fBw: 1500 },
  r:   { voiced: 1, durMs: 28, stop: 0.35, fric: 0.08, nasal: 0, f1L: 340, f2L: 1760, f3L: 2720, fCenter: 3200, fBw: 1600 },
  y:   { voiced: 1, durMs: 44, stop: 0.0,  fric: 0.04, nasal: 0, f1L: 300, f2L: 2560, f3L: 3350, fCenter: 3400, fBw: 1600 },
  w:   { voiced: 1, durMs: 44, stop: 0.0,  fric: 0.04, nasal: 0, f1L: 340, f2L: 920,  f3L: 2680, fCenter: 2800, fBw: 1500 },
};

// --- 4. ひらがな/カタカナ → モーラ列パーサ（アクセント記号 ' 対応） ---
const KANA_MAP = {};
for (const [row, c] of [
  ["あいうえお", ""], ["かきくけこ", "k"], ["さしすせそ", "s"], ["たちつてと", "t"],
  ["なにぬねの", "n"], ["はひふへほ", "h"], ["まみむめも", "m"], ["や・ゆ・よ", "y"],
  ["らりるれろ", "r"], ["わ・・・を", "w"], ["がぎぐげご", "g"], ["ざじずぜぞ", "z"],
  ["だぢづでど", "d"], ["ばびぶべぼ", "b"], ["ぱぴぷぺぽ", "p"],
]) {
  const vs = ["a", "i", "u", "e", "o"];
  [...row].forEach((ch, i) => { if (ch !== "・") KANA_MAP[ch] = [c, vs[i]]; });
}
Object.assign(KANA_MAP, {
  "し": ["sh", "i"], "ち": ["ch", "i"], "つ": ["ts", "u"],
  "じ": ["j", "i"], "ぢ": ["j", "i"], "づ": ["z", "u"],
  "ふ": ["f", "u"], "を": ["", "o"],
});
const SMALL_Y = { "ゃ": "a", "ゅ": "u", "ょ": "o", "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o" };

function toHiragana(str) {
  return String(str).replace(/[\u30a1-\u30f6]/g, (m) => String.fromCharCode(m.charCodeAt(0) - 0x60));
}

export function parseJapanese(text) {
  const s = toHiragana(text);
  const tokens = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" || ch === "’") {
      if (tokens.length && tokens[tokens.length - 1].kind === "mora") {
        tokens[tokens.length - 1].accentDrop = true;
      }
      continue;
    }
    if ("、，, ".includes(ch)) {
      tokens.push({ kind: "pause", durMs: 170, breath: true });
      continue;
    }
    if ("。．.!！?？".includes(ch)) {
      tokens.push({ kind: "pause", durMs: 260, breath: false, question: ch === "?" || ch === "？" });
      continue;
    }
    if (ch === "ー") {
      const prev = tokens[tokens.length - 1];
      if (prev && prev.kind === "mora") tokens.push({ kind: "mora", c: "", v: prev.v, pal: false, long: true });
      continue;
    }
    if (ch === "ん") {
      tokens.push({ kind: "mora", c: "", v: "N", pal: false });
      continue;
    }
    if (ch === "っ") {
      tokens.push({ kind: "geminate", durMs: 70 });
      continue;
    }
    const base = KANA_MAP[ch];
    if (!base) continue;
    let [c, v] = base;
    let pal = false;
    const nxt = s[i + 1];
    if (nxt && SMALL_Y[nxt]) {
      v = SMALL_Y[nxt];
      pal = true;
      if (c === "s") c = "sh";
      else if (c === "t") c = "ch";
      else if (c === "z" || c === "d") c = "j";
      i++;
    }
    tokens.push({ kind: "mora", c, v, pal });
  }
  return tokens;
}

// --- 5. 日本語アクセント曲線 & 6物理軸の連続軌道生成 (10 ms hop) ---
function buildPhysicsTrajectory(tokens, P) {
  // フレーズ分割
  const phrases = [[]];
  for (const tk of tokens) {
    if (tk.kind === "pause") {
      if (tk.question && phrases[phrases.length - 1].length) {
        phrases[phrases.length - 1].question = true;
      }
      phrases.push(tk);
      phrases.push([]);
    } else {
      phrases[phrases.length - 1].push(tk);
    }
  }

  // セグメント（時間軸上の物理目標）を並べる
  const segs = [];
  let curMs = 50; // 先頭 50 ms 無音
  for (const item of phrases) {
    if (!Array.isArray(item)) {
      segs.push({ kind: "pause", t0: curMs, t1: curMs + item.durMs, breath: item.breath });
      curMs += item.durMs;
      continue;
    }
    if (!item.length) continue;
    const moras = item;
    const nM = moras.length;
    // 明示的アクセント核があればそれを使用、なければ自然な東京式デフォルト核
    let dropIdx = moras.findIndex((m) => m.accentDrop);
    if (dropIdx < 0) dropIdx = nM <= 2 ? 0 : Math.min(nM - 2, Math.max(1, Math.floor(nM * 0.42)));

    for (let m = 0; m < nM; m++) {
      const tk = moras[m];
      if (tk.kind === "geminate") {
        const d = tk.durMs / P.tempo;
        segs.push({ kind: "geminate", t0: curMs, t1: curMs + d });
        curMs += d;
        continue;
      }
      const cp = CONS_PHYS[tk.c] || CONS_PHYS[""];
      const cDur = (cp.durMs * (tk.pal ? 1.12 : 1.0)) / P.tempo;
      const isLast = m === nM - 1;
      const vBase = tk.long ? 92 : isLast ? 148 : 96;
      const vDur = vBase / P.tempo;

      // 東京式高低アクセント (semitones relative to baseF0)
      let st = 0;
      if (m === 0 && dropIdx > 0) {
        st = -1.6; // 句頭 L
      } else if (m <= dropIdx) {
        // 高原 H（緩やかな下降傾斜）
        const u = dropIdx > 0 ? m / dropIdx : 0;
        st = 2.6 - 0.6 * u;
      } else {
        // 核後の下降 L
        const after = m - dropIdx;
        st = -1.2 - 0.55 * Math.min(4, after - 1);
      }
      if (isLast && moras.question) st += 3.8;
      // 抑揚スケール反映
      const stScaled = st * (P.pitchSpanSt / 5.5);

      // 無声化判定（狭母音 i/u が無声子音に挟まれたとき軽く弱める）
      const nextTk = moras[m + 1];
      const nextCp = nextTk && nextTk.kind === "mora" ? (CONS_PHYS[nextTk.c] || CONS_PHYS[""]) : null;
      const devoiced =
        (tk.v === "i" || tk.v === "u") &&
        cp.voiced === 0 &&
        nextCp &&
        nextCp.voiced === 0 &&
        !isLast;

      const t0 = curMs;
      const tC = curMs + cDur;
      const t1 = tC + vDur;
      segs.push({
        kind: "mora",
        c: tk.c,
        v: tk.v,
        pal: tk.pal,
        cp,
        t0,
        tC,
        t1,
        st: stScaled,
        devoiced,
        isFirst: m === 0,
        isLast,
      });
      curMs = t1;
    }
  }
  const totalMs = curMs + 180;
  const nRows = Math.ceil(totalMs / 10);

  // 10 ms ごとの 6 物理軸を 2次慣性系 + 先読み共調音で積分
  const frames = new Array(nRows);
  let f1 = 550, f2 = 1650, f3 = 3000, f4 = 4150;
  let b1 = 90, b2 = 130, b3 = 190;
  let vf1 = 0, vf2 = 0, vf3 = 0; // 2次慣性速度
  let f0St = 0, vf0 = 0;
  let pSub = 0, oq = P.oqBase;

  const dt = 0.010; // 10 ms
  for (let r = 0; r < nRows; r++) {
    const tMs = r * 10 + 5;
    // 現在と直後のセグメントを特定
    let segIdx = -1;
    for (let s = 0; s < segs.length; s++) {
      if (tMs >= segs[s].t0 && tMs < segs[s].t1) { segIdx = s; break; }
    }
    const seg = segIdx >= 0 ? segs[segIdx] : null;
    // 先読み: 次の母音セグメントを探す (Anticipatory Coarticulation)
    let nextMora = null;
    for (let s = Math.max(0, segIdx + 1); s < segs.length; s++) {
      if (segs[s].kind === "mora") { nextMora = segs[s]; break; }
      if (segs[s].kind === "pause") break;
    }

    let tF1 = 550, tF2 = 1650, tF3 = 3000, tF4 = 4150;
    let tB1 = 90, tB2 = 135, tB3 = 195;
    let tSt = f0St;
    let tPsub = 0;
    let tOq = P.oqBase + 0.15;
    let voiced = 0;
    let stopDepth = 0;
    let fricAmt = 0;
    let fricCenter = 4500;
    let fricBw = 2000;
    let nasalAmt = 0;
    let burstAmt = 0;
    let vowelAmp = 0.9;

    if (!seg || seg.kind === "pause") {
      // 休止中でも直後に発話が来る 20 ms 手前からプリ・アスピレーション開始
      const preMora = segs.find((s) => s.kind === "mora" && s.t0 > tMs && s.t0 - tMs <= 22);
      if (preMora) {
        const vt = VOWEL_TARGETS[preMora.v] || VOWEL_TARGETS.a;
        tF1 = vt.f1; tF2 = vt.f2; tF3 = vt.f3; tF4 = vt.f4;
        tSt = preMora.st;
        tPsub = 0.22 * (1 - (preMora.t0 - tMs) / 22);
        tOq = 0.85;
        fricAmt = 0.14;
      } else if (seg && seg.kind === "pause" && seg.breath && tMs - seg.t0 < 70) {
        // 読点直後の柔らかい息の余韻（ゼロ真空の防止）
        tPsub = 0.18 * Math.exp(-(tMs - seg.t0) / 32);
        tOq = 0.88;
        fricAmt = 0.10;
      }
    } else if (seg.kind === "geminate") {
      // 促音（閉鎖保持）：次の子音へ声道だけ先読み移動
      if (nextMora) {
        const vt = VOWEL_TARGETS[nextMora.v] || VOWEL_TARGETS.a;
        tF1 = nextMora.cp.f1L ?? vt.f1;
        tF2 = nextMora.cp.f2L ?? vt.f2;
        tF3 = nextMora.cp.f3L ?? vt.f3;
        tSt = nextMora.st;
      }
      tPsub = 0.04;
      stopDepth = 0.96;
      voiced = 0;
    } else if (seg.kind === "mora") {
      const vt = VOWEL_TARGETS[seg.v] || VOWEL_TARGETS.a;
      const cp = seg.cp;
      vowelAmp = vt.amp;
      const inCons = tMs < seg.tC;
      const uCons = seg.tC > seg.t0 ? (tMs - seg.t0) / (seg.tC - seg.t0) : 1;
      const uVow = seg.t1 > seg.tC ? (tMs - seg.tC) / (seg.t1 - seg.tC) : 0;

      // 次の母音への先読みブレンド (母音後半 65% からじわっと次の音へ渡り始める)
      let lookW = 0;
      let nVt = vt;
      if (!inCons && nextMora && uVow > 0.62) {
        lookW = 0.38 * ((uVow - 0.62) / 0.38);
        nVt = VOWEL_TARGETS[nextMora.v] || vt;
      }

      if (inCons) {
        // 子音区間：調音点ローカス → 母音ターゲットへ滑らかに遷移
        const glide = uCons * uCons;
        const cF1 = cp.f1L ?? vt.f1;
        const cF2 = seg.pal ? Math.max(cp.f2L ?? vt.f2, 2350) : (cp.f2L ?? vt.f2);
        const cF3 = cp.f3L ?? vt.f3;
        tF1 = cF1 + (vt.f1 - cF1) * glide * 0.65;
        tF2 = cF2 + (vt.f2 - cF2) * glide * 0.65;
        tF3 = cF3 + (vt.f3 - cF3) * glide * 0.65;
        tF4 = vt.f4;
        tB1 = vt.b1 * 1.15; tB2 = vt.b2 * 1.15; tB3 = vt.b3 * 1.15;

        // 破裂音は前半閉鎖→後半 25% で鋭いバースト解放
        if (cp.stop > 0.5) {
          if (uCons < 0.72) {
            stopDepth = cp.stop;
            fricAmt = cp.voiced ? 0.06 : 0.04;
            tPsub = cp.voiced ? 0.35 : 0.08;
            voiced = cp.voiced ? 0.55 : 0.0;
          } else {
            stopDepth = 0.15;
            burstAmt = cp.voiced ? 0.45 : 0.90;
            fricAmt = cp.fric * 1.25;
            tPsub = 0.72;
            voiced = cp.voiced ? 0.80 : 0.15;
          }
        } else {
          // 摩擦音・鼻音・半母音・弾き音
          stopDepth = cp.stop;
          fricAmt = cp.fric * (0.65 + 0.35 * Math.sin(Math.PI * uCons));
          nasalAmt = cp.nasal;
          tPsub = cp.voiced ? 0.76 : 0.68;
          voiced = cp.voiced ? 0.92 : 0.05;
        }
        fricCenter = cp.fCenter;
        fricBw = cp.fBw;
        // 子音固有の微細 F0 キュー (無声子音直後は +0.35 st, 有声阻害音は -0.25 st)
        tSt = seg.st + (cp.voiced === 0 ? 0.35 : cp.stop > 0.4 ? -0.25 : 0);
        tOq = cp.voiced === 0 ? 0.85 : P.oqBase + 0.14;
      } else {
        // 母音核区間：明瞭な女性フォルマント + 先読みわたり + 語尾の柔らかい抜き
        tF1 = vt.f1 * (1 - lookW) + nVt.f1 * lookW;
        tF2 = vt.f2 * (1 - lookW) + nVt.f2 * lookW;
        tF3 = vt.f3 * (1 - lookW) + nVt.f3 * lookW;
        tF4 = vt.f4 * (1 - lookW) + nVt.f4 * lookW;
        tB1 = vt.b1; tB2 = vt.b2; tB3 = vt.b3;
        nasalAmt = vt.nasal || 0;

        // 語尾の抜き（最後のモーラの後半で P_sub が柔らかく落ち、OQ が上がって息漏れ響きへ）
        let edgeFade = 1.0;
        let edgeOq = 0.0;
        if (seg.isLast && uVow > 0.52) {
          const eU = (uVow - 0.52) / 0.48;
          edgeFade = Math.max(0.10, 1.0 - 0.85 * eU * eU);
          edgeOq = P.oqEdgeBoost * eU;
        }
        // 無声化母音（例: おつかれさま の「ツ」→「カ」）
        // 中途半端な voiced=0.12 の唸りや 1.7kHz 中域の濁りを完全排除し、
        // 先行子音の澄んだ高域気流をスッと減衰させて次の無声閉鎖へクリーンに渡す
        if (seg.devoiced) {
          voiced = 0.0;
          const decay = Math.exp(-3.4 * uVow);
          fricAmt = (cp.fric > 0.5 ? 0.36 : 0.18) * decay;
          fricCenter = Math.max(3800, cp.fCenter);
          fricBw = 2100;
          tPsub = 0.24 * decay * edgeFade;
          tOq = 0.90;
        } else {
          voiced = 1.0;
          tPsub = (0.92 + 0.08 * Math.sin(Math.PI * uVow)) * edgeFade;
          // 低いピッチや語尾で自然に声門が開く（明菜の息漏れ響き）
          const lowPitchBoost = Math.max(0, -seg.st * 0.04);
          tOq = Math.min(0.92, P.oqBase + edgeOq + lowPitchBoost);
          fricAmt = 0.0;
        }
        // 語尾の優しい落ち
        tSt = seg.st - (seg.isLast && uVow > 0.65 ? 1.4 * ((uVow - 0.65) / 0.35) : 0);
      }
    }

    // 2次臨界減衰バネ・ダンパで声道フォルマントと F0 を連続積分（ゼロ不連続）
    const wnF = 2 * Math.PI * 10.5; // 声道応答速度 (~15ms)
    const step2 = (x, v, target, wn) => {
      const a = wn * wn * (target - x) - 2 * wn * v;
      const nv = v + a * dt;
      return [x + nv * dt, nv];
    };
    [f1, vf1] = step2(f1, vf1, tF1 * P.vtlScale, wnF);
    [f2, vf2] = step2(f2, vf2, tF2 * P.vtlScale, wnF * 0.92);
    [f3, vf3] = step2(f3, vf3, tF3 * P.vtlScale, wnF * 0.85);
    f4 += (tF4 * P.vtlScale - f4) * 0.35;
    b1 += (tB1 - b1) * 0.40;
    b2 += (tB2 - b2) * 0.40;
    b3 += (tB3 - b3) * 0.40;

    const wnP = 2 * Math.PI * 6.5; // ピッチ慣性（自然な滑らかさ、ビブラートゼロ）
    [f0St, vf0] = step2(f0St, vf0, tSt, wnP);
    pSub += (tPsub - pSub) * (tPsub > pSub ? 0.58 : 0.36);
    oq += (tOq - oq) * 0.32;

    frames[r] = {
      f0: P.baseF0 * Math.pow(2, f0St / 12),
      f1, f2, f3, f4,
      b1, b2, b3,
      pSub, oq,
      voiced, stopDepth, fricAmt, fricCenter, fricBw, nasalAmt, burstAmt, vowelAmp,
    };
  }
  return frames;
}

// --- 6. 4極女性声道伝達関数 (カスケード共振 + 鼻音反共振 + 自然なピーク圧縮) ---
function tractGain(freqHz, fr) {
  const pole = (f0, bw) => {
    const r = freqHz / f0;
    const q = f0 / bw;
    const d1 = 1 - r * r;
    const d2 = r / q;
    return 1 / Math.sqrt(d1 * d1 + d2 * d2 + 1e-9);
  };
  let g =
    pole(fr.f1, fr.b1 * 1.18) *
    pole(fr.f2, fr.b2 * 1.22) *
    pole(fr.f3, fr.b3 * 1.25) *
    pole(fr.f4, 340);
  // 鼻音反共振（1100–1600 Hz の柔らかいノッチ）
  if (fr.nasalAmt > 0.05) {
    const rn = freqHz / 1350;
    const notch = Math.sqrt((1 - rn * rn) ** 2 + (rn / 2.2) ** 2);
    g *= 1 - fr.nasalAmt * 0.55 + fr.nasalAmt * 0.55 * Math.min(1.2, notch);
  }
  // 唇放射 (+6 dB/oct 相当の自然な立ち上がり、高域は穏やかに飽和)
  const rad = (freqHz / 500) / Math.sqrt(1 + (freqHz / 2600) ** 2);
  // 鋭すぎる機械的ピークを丸めて生声の柔らかいフォルマント山にする
  return Math.pow(Math.max(1e-6, g * rad), 0.68);
}

// --- 7. 6物理軸の連続軌道 → 標準 52 B / 10 ms hop FS01 譜面を直接書き下ろし ---
export function compileKawaiiDistillFs01(text, opts = {}) {
  const presetKey = opts.preset && KAWAII_DISTILL_PRESETS[opts.preset] ? opts.preset : "akina_silk";
  const P = { ...KAWAII_DISTILL_PRESETS[presetKey], ...opts };
  const tokens = parseJapanese(text);
  const frames = buildPhysicsTrajectory(tokens, P);

  // 決定的 PRNG (無声子音のピーク配置 + 微細な有機的息揺らぎ)
  let state = (opts.seed ?? 202612) >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };

  const rows = [];
  const phases = new Float64Array(20);
  let smoothVoiced = 0;
  let smoothFric = 0;
  let smoothBurst = 0;
  let breathLfo = 0;

  for (let t = 0; t < frames.length; t++) {
    const fr = frames[t];
    // 縦スパッ切り（クリック）を防ぐ滑らかな有声・摩擦・破裂エンベロープ
    smoothVoiced += (fr.voiced - smoothVoiced) * (fr.voiced > smoothVoiced ? 0.50 : 0.40);
    smoothFric += (fr.fricAmt - smoothFric) * (fr.fricAmt > smoothFric ? 0.44 : 0.36);
    smoothBurst += (fr.burstAmt - smoothBurst) * (fr.burstAmt > smoothBurst ? 0.45 : 0.32);
    // 有機的な息の揺らぎ (ゆっくり動く有色ランダムウォーク)
    breathLfo = breathLfo * 0.72 + (rand() - 0.5) * 0.56;

    if (fr.pSub < 0.012 && smoothFric < 0.015 && smoothBurst < 0.015) {
      rows.push({ atoms: [], resLevels: Array(12).fill(0) });
      phases.fill(0);
      continue;
    }

    const atoms = [];
    const resLevels = new Array(12).fill(0);

    // A) 有声倍音リブ（10アトム）：Real Akina WTW の実測分布に整合
    //    H1 が圧倒的に澄んで立ち、H2 で -13..-17 dB 落ち、H3..H12 は繊細で柔らかい絹の横縞
    if (smoothVoiced > 0.12 && fr.pSub > 0.015) {
      const f0 = fr.f0;
      const envGain = fr.pSub * smoothVoiced * fr.vowelAmp * (1 - fr.stopDepth * 0.65);
      const h1Base = 0.28 * envGain;
      // 動的 H1-H2 開き（OQ が上がるほど開声門の透明感が増す）
      const dynH1H2 = P.h1h2Db + (fr.oq - P.oqBase) * 7.2;
      const h2Drop = Math.pow(10, -dynH1H2 / 20);

      const maxH = Math.min(18, Math.floor(3800 / f0));
      const cands = [];
      const refTract = Math.max(0.25, tractGain(fr.f1, fr) * 0.85);

      for (let h = 1; h <= maxH; h++) {
        const fh = h * f0;
        let mag;
        if (h === 1) {
          const g1 = Math.min(1.25, Math.max(0.75, tractGain(fh, fr) / (refTract * 1.1)));
          mag = h1Base * (0.84 + 0.16 * g1);
        } else {
          // H2 で開声門ドロップ、H3 以降は穏やかな傾斜 × 柔らかい4極女性声道伝達関数
          const slope = Math.pow(fh / (2 * f0), -P.ribSlopeDb / 6.0);
          const tg = Math.min(2.8, tractGain(fh, fr) / refTract);
          // 女声の決め手 (1.5–3.8 kHz の F2/F3 帯域) だけクリーンに浮かせて中性的を払拭（胸声帯は増やさない！）
          const f23Bell = Math.exp(-0.5 * Math.pow((Math.log2(fh / 2450)) / 0.65, 2));
          const f23Lift = Math.pow(10, ((P.f23LiftDb ?? 4.5) * f23Bell) / 20);
          const nasAtt = fr.nasalAmt > 0.1 ? Math.pow(Math.min(1, 1300 / fh), fr.nasalAmt * 1.3) : 1.0;
          const hiRoll = fh > 3300 ? Math.exp(-Math.pow((fh - 3300) / 950, 2)) : 1.0;
          mag = h1Base * h2Drop * slope * tg * f23Lift * nasAtt * hiRoll * 0.74;
        }
        const prio = h === 1 ? 1e9 : mag * (1 + 0.45 * Math.exp(-Math.pow((fh - 2550) / 1150, 2)));
        cands.push({ h, fh, mag, prio });
      }
      cands.sort((a, b) => b.prio - a.prio);
      const picked = cands.slice(0, 10).sort((a, b) => a.h - b.h);
      for (const c of picked) {
        phases[c.h] = (phases[c.h] + TWO_PI * c.fh * 0.010) % TWO_PI;
        if (c.mag > 1e-5) {
          atoms.push({ freqHz: c.fh, mag: c.mag, phaseRad: phases[c.h] });
        }
      }
    } else if (smoothFric > 0.12 || smoothBurst > 0.12) {
      // 無声子音アトム：角を立てない柔らかい高域粒子
      for (let k = 0; k < 4; k++) {
        const fh = Math.max(900, Math.min(9000, fr.fricCenter + (rand() - 0.5) * fr.fricBw));
        const mag = 0.0072 * (smoothFric * 0.65 + smoothBurst * 0.60) * (0.65 + 0.35 * rand());
        atoms.push({ freqHz: fh, mag, phaseRad: TWO_PI * rand() });
      }
    }

    // B) 12バンド残差：炎のように呼吸する有機的な「2.0–6.6 kHz 息漏れドーム」
    const prevP = t > 0 ? frames[t - 1].pSub : 0;
    const nextP = t + 1 < frames.length ? frames[t + 1].pSub : 0;
    const edgeFlux = Math.min(1.0, Math.abs(fr.pSub - prevP) * 3.2 + Math.abs(nextP - fr.pSub) * 2.4);
    const vowelOpen = Math.max(0.18, Math.min(1.15, (fr.f1 - 240) / 560));
    const organicMod = Math.max(0.12, Math.min(2.2, (0.25 + 1.35 * vowelOpen * fr.oq * fr.oq + 0.95 * edgeFlux) * (1 + breathLfo)));
    const breathDrive = Math.pow(fr.pSub, 1.35) * organicMod * P.breathDome;

    for (let b = 0; b < 12; b++) {
      const bins = FS01_RES_BIN_RANGES[b];
      const fMid = 0.5 * (bins[0] + bins[bins.length - 1]) * 50;

      // 1) 有声「息漏れ響きドーム」(b06..b09: 2.0–6.6 kHz がピーク、低域は超クリーン)
      let dome = 0;
      if (fMid >= 1450) {
        const logF = Math.log2(fMid / 3400);
        const envDome = Math.exp(-0.5 * (logF / 0.76) ** 2);
        const hiTaper = fMid > 6200 ? Math.exp(-Math.pow((fMid - 6200) / 2900, 2)) : 1.0;
        const tractSculpt = Math.min(1.9, Math.max(0.25, tractGain(fMid, fr) * 0.62));
        dome = 0.0052 * breathDrive * envDome * hiTaper * (0.35 + 0.65 * tractSculpt);
      } else {
        dome = 0.00028 * breathDrive;
      }

      // 2) 子音摩擦・破裂バースト（クリックを出さない滑らかな立ち上がり）
      let consNoise = 0;
      if (smoothFric > 0.015 || smoothBurst > 0.015) {
        const dF = (fMid - fr.fricCenter) / Math.max(650, fr.fricBw * 0.68);
        const shape = Math.exp(-0.5 * dF * dF);
        consNoise = 0.019 * smoothFric * shape + 0.016 * smoothBurst * (0.30 + 0.70 * shape);
        if (fMid < 1200) consNoise *= 0.14;
      }

      resLevels[b] = Math.hypot(dome, consNoise);
    }

    rows.push({ atoms, resLevels });
  }

  return {
    fs01: buildFs01Bytes(rows),
    rows: rows.length,
    preset: presetKey,
  };
}

export function synthKawaiiDistill(text, opts = {}) {
  const { fs01, rows, preset } = compileKawaiiDistillFs01(text, opts);
  const raw = decodeFs01Sparkless(fs01, { restartAfterRest: true });
  // 穏やかなピーク正規化
  let pk = 1e-9;
  for (let i = 0; i < raw.length; i++) pk = Math.max(pk, Math.abs(raw[i]));
  const g = 0.78 / pk;
  const samples = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) samples[i] = raw[i] * g;
  return { samples, sr: FS01_SR, fs01, rows, preset };
}
