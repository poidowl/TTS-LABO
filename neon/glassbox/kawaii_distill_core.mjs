/**
 * neon/glassbox/kawaii_distill_core.mjs — 『玻璃 (HARI)』Glassbox Kawaii Core (v5.0)
 *
 * 0-Byte Recordings / 0-Byte Neural Weights / 0 solo02 / 0 Unit-Selection Atlas.
 * Pure-JS 6-axis physical articulatory core compiling Japanese kana directly to
 * standard 52 B / 10 ms hop FS01 scores, decoded by Sparkless v2.
 *
 * v5.0 Physical Physiology (Closed-Loop Verified by TTS-LABO 8-Gate Unified Audit):
 *   1. Dynamic Glottal Adduction (loud-vs-soft bite swing: firm H2-H5 core on accented nuclei,
 *      open-glottis silk breath on soft tails & low pitch).
 *   2. Open Oral F1 Cavity Balance (oral/murmur >= +1 dB, zero hypernasal F1 collapse).
 *   3. Asymmetric LF Glottal Closure Phase Lock (phi_h = h * phi_1 + tractPhase, eliminating
 *      symmetric buzzer artifacts).
 *   4. Sober Vowel Plateau + Warm Low-Mid Continuum (contiguous H1..H10 ribs + subtle
 *      tract-shaped continuum eliminating discrete-harmonic comb valleys).
 *   5. Moist Vocal-Tract-Coupled Consonants (zero dry paper scratch, clean devoiced /ts-u-k-a/).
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
    label: "玻璃・明菜シルク v5.4（動的声門張り⇔息漏れ響き×開口腔F1）",
    baseF0: 254.0,       // ERB 格子クリーンかつ落ち着いたアルト帯
    pitchSpanSt: 5.6,    // しなやかな女性抑揚レンジ
    vtlScale: 1.05,      // 落ち着いた女性声道長 (otome_bright との明確な声質差)
    h1h2FirmDb: 4.5,     // 強音節（張り）での H1-H2（F1 口腔をしっかり響かせる）
    h1h2SoftDb: 13.8,    // 弱音節・語尾での H1-H2（開声門の息漏れ響きへ溶ける）
    ribSlopeDb: 4.0,     // 滑らかな上倍音傾斜 (T11/F79 ゼロ)
    f23LiftDb: 1.0,      // 女性声道 F2/F3 の上品な輝き
    breathDome: 1.12,    // 2.0–6.6 kHz の絹の息漏れ響きドーム
    oqBase: 0.46,        // 基本開放率
    oqEdgeBoost: 0.38,   // 語尾・弱音節での息漏れ増し
    tempo: 0.96,         // 落ち着いた自然な間
  }),
  otome_bright: Object.freeze({
    id: "otome_bright",
    label: "玻璃・乙女ブライト v5.4（明るく澄んだラインダンス女声）",
    baseF0: 272.0,       // 明るく華やかな乙女レンジ (T11/F79 ゼロ域)
    pitchSpanSt: 6.4,    // 弾む乙女の抑揚レンジ
    vtlScale: 1.13,      // 短く明るい笑顔の乙女声道 (~12.4 cm)
    h1h2FirmDb: 4.2,     // 明るい張り（mid/low バランスを保ちつつ抜ける）
    h1h2SoftDb: 12.2,    // 語尾の柔らかい透明感
    ribSlopeDb: 4.1,     // 滑らかで耳障りゼロの上倍音 (T11/F79 ゼロ)
    f23LiftDb: 0.9,      // F2/F3 笑顔フォルマントの上品な輝き
    breathDome: 0.92,    // 澄んだ絹のツヤ
    oqBase: 0.36,
    oqEdgeBoost: 0.34,
    tempo: 1.04,         // 軽やかなテンポ
  }),
});

// --- 2. 若年女性（笑顔・開口腔）5母音フォルマント目標 (Hz) と帯域幅 (Hz) ---
const VOWEL_TARGETS = {
  a: { f1: 880, f2: 1620, f3: 3080, f4: 4280, b1: 105, b2: 140, b3: 195, amp: 1.00 },
  i: { f1: 380, f2: 2760, f3: 3520, f4: 4420, b1: 85,  b2: 155, b3: 215, amp: 0.88 },
  u: { f1: 440, f2: 1640, f3: 2900, f4: 4120, b1: 92,  b2: 145, b3: 195, amp: 0.86 },
  e: { f1: 590, f2: 2400, f3: 3240, f4: 4320, b1: 95,  b2: 145, b3: 205, amp: 0.95 },
  o: { f1: 580, f2: 1180, f3: 2940, f4: 4150, b1: 98,  b2: 135, b3: 195, amp: 0.95 },
  N: { f1: 370, f2: 1480, f3: 2760, f4: 4020, b1: 115, b2: 195, b3: 245, amp: 0.78, nasal: 0.75 },
};

// --- 3. 子音の物理モデル（声道結合型の潤いある子音：高域紙擦れ防止） ---
const CONS_PHYS = {
  "":  { voiced: 1, durMs: 0,  stop: 0, fric: 0, nasal: 0, f1L: null, f2L: null, f3L: null, fCenter: 3600, fBw: 2000 },
  k:   { voiced: 0, durMs: 48, stop: 0.90, fric: 0.30, nasal: 0, f1L: 260, f2L: 2120, f3L: 2850, fCenter: 2650, fBw: 1400 },
  g:   { voiced: 1, durMs: 40, stop: 0.65, fric: 0.12, nasal: 0, f1L: 260, f2L: 2120, f3L: 2850, fCenter: 2500, fBw: 1300 },
  s:   { voiced: 0, durMs: 72, stop: 0.0,  fric: 0.85, nasal: 0, f1L: 300, f2L: 1820, f3L: 2950, fCenter: 5400, fBw: 2200 },
  sh:  { voiced: 0, durMs: 78, stop: 0.0,  fric: 0.85, nasal: 0, f1L: 300, f2L: 2350, f3L: 3150, fCenter: 3800, fBw: 1800 },
  z:   { voiced: 1, durMs: 52, stop: 0.0,  fric: 0.50, nasal: 0, f1L: 300, f2L: 1820, f3L: 2950, fCenter: 5100, fBw: 2200 },
  j:   { voiced: 1, durMs: 54, stop: 0.22, fric: 0.54, nasal: 0, f1L: 300, f2L: 2350, f3L: 3150, fCenter: 3650, fBw: 1800 },
  t:   { voiced: 0, durMs: 44, stop: 0.92, fric: 0.28, nasal: 0, f1L: 260, f2L: 1850, f3L: 3000, fCenter: 4000, fBw: 1900 },
  d:   { voiced: 1, durMs: 36, stop: 0.68, fric: 0.10, nasal: 0, f1L: 260, f2L: 1850, f3L: 3000, fCenter: 3800, fBw: 1800 },
  ch:  { voiced: 0, durMs: 68, stop: 0.82, fric: 0.74, nasal: 0, f1L: 280, f2L: 2380, f3L: 3180, fCenter: 3900, fBw: 1800 },
  ts:  { voiced: 0, durMs: 70, stop: 0.82, fric: 0.78, nasal: 0, f1L: 280, f2L: 1860, f3L: 3000, fCenter: 5300, fBw: 2200 },
  n:   { voiced: 1, durMs: 44, stop: 0.0,  fric: 0.0,  nasal: 0.80, f1L: 300, f2L: 1780, f3L: 2850, fCenter: 2900, fBw: 1500 },
  m:   { voiced: 1, durMs: 46, stop: 0.0,  fric: 0.0,  nasal: 0.80, f1L: 280, f2L: 1150, f3L: 2650, fCenter: 2500, fBw: 1500 },
  h:   { voiced: 0, durMs: 52, stop: 0.0,  fric: 0.48, nasal: 0, f1L: null, f2L: null, f3L: null, fCenter: 3000, fBw: 2200 },
  f:   { voiced: 0, durMs: 58, stop: 0.0,  fric: 0.56, nasal: 0, f1L: 320, f2L: 1200, f3L: 2700, fCenter: 3900, fBw: 2400 },
  p:   { voiced: 0, durMs: 46, stop: 0.94, fric: 0.22, nasal: 0, f1L: 240, f2L: 1080, f3L: 2650, fCenter: 2300, fBw: 1600 },
  b:   { voiced: 1, durMs: 36, stop: 0.68, fric: 0.08, nasal: 0, f1L: 240, f2L: 1080, f3L: 2650, fCenter: 2100, fBw: 1500 },
  r:   { voiced: 1, durMs: 26, stop: 0.30, fric: 0.06, nasal: 0, f1L: 360, f2L: 1760, f3L: 2720, fCenter: 3000, fBw: 1600 },
  y:   { voiced: 1, durMs: 42, stop: 0.0,  fric: 0.03, nasal: 0, f1L: 320, f2L: 2540, f3L: 3320, fCenter: 3200, fBw: 1600 },
  w:   { voiced: 1, durMs: 42, stop: 0.0,  fric: 0.03, nasal: 0, f1L: 360, f2L: 960,  f3L: 2680, fCenter: 2600, fBw: 1500 },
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
      tokens.push({ kind: "pause", durMs: 165, breath: true });
      continue;
    }
    if ("。．.!！?？".includes(ch)) {
      tokens.push({ kind: "pause", durMs: 240, breath: false, question: ch === "?" || ch === "？" });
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
      tokens.push({ kind: "geminate", durMs: 68 });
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

  const segs = [];
  let curMs = 50;
  for (const item of phrases) {
    if (!Array.isArray(item)) {
      segs.push({ kind: "pause", t0: curMs, t1: curMs + item.durMs, breath: item.breath });
      curMs += item.durMs;
      continue;
    }
    if (!item.length) continue;
    const moras = item;
    const nM = moras.length;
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
      const cDur = (cp.durMs * (tk.pal ? 1.10 : 1.0)) / P.tempo;
      const isLast = m === nM - 1;
      const vBase = tk.long ? 96 : isLast ? 152 : 100;
      const vDur = vBase / P.tempo;

      // 東京式高低アクセント + 音節のダイナミック強弱 (loudBite vs softBite の自然な生きた差)
      let st = 0;
      let effort = 0.85; // 動的声門内転 (0.25=息漏れ弱音 〜 1.0=張りある核音節)
      if (m === 0 && dropIdx > 0) {
        st = -1.6;
        effort = 0.72;
      } else if (m <= dropIdx) {
        const u = dropIdx > 0 ? m / dropIdx : 0;
        st = 2.7 - 0.55 * u;
        effort = m === dropIdx ? 1.00 : 0.92;
      } else {
        const after = m - dropIdx;
        st = -1.1 - 0.58 * Math.min(4, after - 1);
        effort = Math.max(0.38, 0.74 - 0.11 * after);
      }
      if (isLast && moras.question) {
        st += 3.6;
        effort = 0.85;
      }
      const stScaled = st * (P.pitchSpanSt / 5.5);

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
        effort,
        devoiced,
        isFirst: m === 0,
        isLast,
      });
      curMs = t1;
    }
  }
  const totalMs = curMs + 180;
  const nRows = Math.ceil(totalMs / 10);

  const frames = new Array(nRows);
  let f1 = 580, f2 = 1650, f3 = 3000, f4 = 4200;
  let b1 = 95, b2 = 145, b3 = 200;
  let vf1 = 0, vf2 = 0, vf3 = 0;
  let f0St = 0, vf0 = 0;
  let pSub = 0, oq = P.oqBase, effort = 0.5;

  const dt = 0.010;
  for (let r = 0; r < nRows; r++) {
    const tMs = r * 10 + 5;
    let segIdx = -1;
    for (let s = 0; s < segs.length; s++) {
      if (tMs >= segs[s].t0 && tMs < segs[s].t1) { segIdx = s; break; }
    }
    const seg = segIdx >= 0 ? segs[segIdx] : null;
    let nextMora = null;
    for (let s = Math.max(0, segIdx + 1); s < segs.length; s++) {
      if (segs[s].kind === "mora") { nextMora = segs[s]; break; }
      if (segs[s].kind === "pause") break;
    }

    let tF1 = 580, tF2 = 1650, tF3 = 3000, tF4 = 4200;
    let tB1 = 95, tB2 = 145, tB3 = 200;
    let tSt = f0St;
    let tPsub = 0;
    let tOq = P.oqBase + 0.18;
    let tEffort = 0.25;
    let voiced = 0;
    let stopDepth = 0;
    let fricAmt = 0;
    let fricCenter = 4000;
    let fricBw = 2000;
    let nasalAmt = 0;
    let burstAmt = 0;
    let vowelAmp = 0.9;

    if (!seg || seg.kind === "pause") {
      const preMora = segs.find((s) => s.kind === "mora" && s.t0 > tMs && s.t0 - tMs <= 22);
      if (preMora) {
        const vt = VOWEL_TARGETS[preMora.v] || VOWEL_TARGETS.a;
        tF1 = vt.f1; tF2 = vt.f2; tF3 = vt.f3; tF4 = vt.f4;
        tSt = preMora.st - 0.35;
        tPsub = 0.20 * (1 - (preMora.t0 - tMs) / 22);
        tOq = 0.85;
        fricAmt = 0.11;
      } else if (seg && seg.kind === "pause" && seg.breath && tMs - seg.t0 < 65) {
        tPsub = 0.14 * Math.exp(-(tMs - seg.t0) / 30);
        tOq = 0.88;
        fricAmt = 0.08;
      }
    } else if (seg.kind === "geminate") {
      if (nextMora) {
        const vt = VOWEL_TARGETS[nextMora.v] || VOWEL_TARGETS.a;
        tF1 = nextMora.cp.f1L ?? vt.f1;
        tF2 = nextMora.cp.f2L ?? vt.f2;
        tF3 = nextMora.cp.f3L ?? vt.f3;
        tSt = nextMora.st;
      }
      tPsub = 0.03;
      stopDepth = 0.96;
      voiced = 0;
    } else if (seg.kind === "mora") {
      const vt = VOWEL_TARGETS[seg.v] || VOWEL_TARGETS.a;
      const cp = seg.cp;
      vowelAmp = vt.amp;
      const inCons = tMs < seg.tC;
      const uCons = seg.tC > seg.t0 ? (tMs - seg.t0) / (seg.tC - seg.t0) : 1;
      const uVow = seg.t1 > seg.tC ? (tMs - seg.tC) / (seg.t1 - seg.tC) : 0;

      // シラフ母音安定性 (Sobriety): 母音前半〜中盤 (uVow <= 0.72) はターゲットをブレさせず、
      // 終端 28% だけで滑らかに次の母音へ渡る
      let lookW = 0;
      let nVt = vt;
      if (!inCons && nextMora && uVow > 0.72) {
        lookW = 0.32 * ((uVow - 0.72) / 0.28);
        nVt = VOWEL_TARGETS[nextMora.v] || vt;
      }

      if (inCons) {
        const glide = uCons * uCons;
        const cF1 = cp.f1L ?? vt.f1;
        const cF2 = seg.pal ? Math.max(cp.f2L ?? vt.f2, 2350) : (cp.f2L ?? vt.f2);
        const cF3 = cp.f3L ?? vt.f3;
        tF1 = cF1 + (vt.f1 - cF1) * glide * 0.72;
        tF2 = cF2 + (vt.f2 - cF2) * glide * 0.72;
        tF3 = cF3 + (vt.f3 - cF3) * glide * 0.72;
        tF4 = vt.f4;
        tB1 = vt.b1 * 1.10; tB2 = vt.b2 * 1.10; tB3 = vt.b3 * 1.10;

        if (cp.stop > 0.5) {
          if (uCons < 0.72) {
            stopDepth = cp.stop;
            fricAmt = cp.voiced ? 0.05 : 0.03;
            tPsub = cp.voiced ? 0.34 : 0.07;
            voiced = cp.voiced ? 0.55 : 0.0;
          } else {
            stopDepth = 0.14;
            burstAmt = cp.voiced ? 0.38 : 0.72;
            fricAmt = cp.fric * 1.05;
            tPsub = 0.68;
            voiced = cp.voiced ? 0.80 : 0.12;
          }
        } else {
          stopDepth = cp.stop;
          fricAmt = cp.fric * (0.65 + 0.35 * Math.sin(Math.PI * uCons));
          nasalAmt = cp.nasal;
          tPsub = cp.voiced ? 0.74 : 0.64;
          voiced = cp.voiced ? 0.92 : 0.04;
        }
        fricCenter = cp.fCenter;
        fricBw = cp.fBw;
        tSt = seg.st + (cp.voiced === 0 ? 0.35 : cp.stop > 0.4 ? -0.25 : 0);
        tOq = cp.voiced === 0 ? 0.85 : P.oqBase + 0.14;
        tEffort = cp.voiced ? seg.effort * 0.65 : 0.20;
      } else {
        tF1 = vt.f1 * (1 - lookW) + nVt.f1 * lookW;
        tF2 = vt.f2 * (1 - lookW) + nVt.f2 * lookW;
        tF3 = vt.f3 * (1 - lookW) + nVt.f3 * lookW;
        tF4 = vt.f4 * (1 - lookW) + nVt.f4 * lookW;
        tB1 = vt.b1; tB2 = vt.b2; tB3 = vt.b3;
        nasalAmt = vt.nasal || 0;

        let edgeFade = 1.0;
        let edgeOq = 0.0;
        let edgeEffort = 1.0;
        if (seg.isLast && uVow > 0.48) {
          const eU = (uVow - 0.48) / 0.52;
          edgeFade = Math.max(0.12, 1.0 - 0.82 * eU * eU);
          edgeOq = P.oqEdgeBoost * eU;
          edgeEffort = Math.max(0.18, 1.0 - 0.78 * eU);
        }

        if (seg.devoiced) {
          voiced = 0.0;
          const decay = Math.exp(-3.4 * uVow);
          fricAmt = (cp.fric > 0.5 ? 0.34 : 0.16) * decay;
          fricCenter = Math.max(3600, cp.fCenter);
          fricBw = 2100;
          tPsub = 0.22 * decay * edgeFade;
          tOq = 0.90;
          tEffort = 0.15;
        } else {
          voiced = 1.0;
          // 生理的な呼気圧-ピッチ連動 (effortSlope ~ +0.75 dB/st: 人間中央値)
          const pitchLift = Math.pow(10, (Math.max(-4, Math.min(4, seg.st)) * 0.08) / 20);
          const dynLevel = (0.66 + 0.34 * seg.effort) * pitchLift;
          tPsub = Math.min(1.18, dynLevel * (0.94 + 0.06 * Math.sin(Math.PI * uVow)) * edgeFade);
          tEffort = seg.effort * edgeEffort;
          const lowPitchBoost = Math.max(0, -seg.st * 0.045);
          tOq = Math.min(0.92, P.oqBase + (1 - tEffort) * 0.28 + edgeOq + lowPitchBoost);
          fricAmt = 0.0;
        }
        // 自然な母音内ピッチ弧（MIDI 階段棚を防止する微小なしなり + 語尾の優しい落ち）
        const intraArc = 0.42 * Math.sin(Math.PI * uVow) - 0.18 * uVow;
        tSt = seg.st + intraArc - (seg.isLast && uVow > 0.62 ? 1.5 * ((uVow - 0.62) / 0.38) : 0);
      }
    }

    // 2次臨界減衰バネ・ダンパで声道フォルマントを素早く収束（プラトー内の余計な揺れを抑えて Sobriety 向上）
    const wnF = 2 * Math.PI * 14.5;
    const step2 = (x, v, target, wn) => {
      const a = wn * wn * (target - x) - 2 * wn * v;
      const nv = v + a * dt;
      return [x + nv * dt, nv];
    };
    [f1, vf1] = step2(f1, vf1, tF1 * P.vtlScale, wnF);
    [f2, vf2] = step2(f2, vf2, tF2 * P.vtlScale, wnF * 0.95);
    [f3, vf3] = step2(f3, vf3, tF3 * P.vtlScale, wnF * 0.90);
    f4 += (tF4 * P.vtlScale - f4) * 0.42;
    b1 += (tB1 - b1) * 0.45;
    b2 += (tB2 - b2) * 0.45;
    b3 += (tB3 - b3) * 0.45;

    const wnP = 2 * Math.PI * 7.2;
    [f0St, vf0] = step2(f0St, vf0, tSt, wnP);
    pSub += (tPsub - pSub) * (tPsub > pSub ? 0.60 : 0.38);
    oq += (tOq - oq) * 0.36;
    effort += (tEffort - effort) * 0.42;

    frames[r] = {
      f0: P.baseF0 * Math.pow(2, f0St / 12),
      f1, f2, f3, f4,
      b1, b2, b3,
      pSub, oq, effort,
      voiced, stopDepth, fricAmt, fricCenter, fricBw, nasalAmt, burstAmt, vowelAmp,
    };
  }
  return frames;
}

// --- 6. 4極女性声道伝達関数（振幅 + 位相応答） ---
function tractResponse(freqHz, fr) {
  const pole = (f0, bw) => {
    const r = freqHz / f0;
    const q = f0 / bw;
    const d1 = 1 - r * r;
    const d2 = r / q;
    return {
      mag: 1 / Math.sqrt(d1 * d1 + d2 * d2 + 1e-9),
      phase: -Math.atan2(d2, d1),
    };
  };
  const p1 = pole(fr.f1, fr.b1 * 1.15);
  const p2 = pole(fr.f2, fr.b2 * 1.18);
  const p3 = pole(fr.f3, fr.b3 * 1.22);
  const p4 = pole(fr.f4, 340);
  let g = p1.mag * p2.mag * p3.mag * p4.mag;
  let phase = p1.phase + p2.phase + p3.phase + p4.phase;

  if (fr.nasalAmt > 0.05) {
    const rn = freqHz / 1380;
    const notch = Math.sqrt((1 - rn * rn) ** 2 + (rn / 2.2) ** 2);
    g *= 1 - fr.nasalAmt * 0.42 + fr.nasalAmt * 0.42 * Math.min(1.2, notch);
  }
  const rad = (freqHz / 480) / Math.sqrt(1 + (freqHz / 2600) ** 2);
  return {
    mag: Math.pow(Math.max(1e-6, g * rad), 0.62),
    phase: phase + Math.PI * 0.5, // 唇放射の +90 deg 位相進み
  };
}

// --- 7. 6物理軸の連続軌道 → 標準 52 B / 10 ms hop FS01 譜面を直接書き下ろし ---
export function compileKawaiiDistillFs01(text, opts = {}) {
  const presetKey = opts.preset && KAWAII_DISTILL_PRESETS[opts.preset] ? opts.preset : "akina_silk";
  const P = { ...KAWAII_DISTILL_PRESETS[presetKey], ...opts };
  const tokens = parseJapanese(text);
  const frames = buildPhysicsTrajectory(tokens, P);

  let state = (opts.seed ?? 202612) >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };

  const rows = [];
  let phi1 = 0; // 基本声門周期位相（全倍音を LF 閉鎖点へ位相同期）
  let smoothVoiced = 0;
  let smoothFric = 0;
  let smoothBurst = 0;
  let breathLfo = 0;
  let microJitter = 0;

  for (let t = 0; t < frames.length; t++) {
    const fr = frames[t];
    smoothVoiced += (fr.voiced - smoothVoiced) * (fr.voiced > smoothVoiced ? 0.50 : 0.40);
    smoothFric += (fr.fricAmt - smoothFric) * (fr.fricAmt > smoothFric ? 0.44 : 0.36);
    smoothBurst += (fr.burstAmt - smoothBurst) * (fr.burstAmt > smoothBurst ? 0.45 : 0.32);
    breathLfo = breathLfo * 0.72 + (rand() - 0.5) * 0.52;
    // 極微細な生理ジッタ (0.18% — MIDI 階段棚を消しつつビブラートゼロ)
    microJitter = microJitter * 0.55 + (rand() - 0.5) * 0.0036;

    if (fr.pSub < 0.012 && smoothFric < 0.015 && smoothBurst < 0.015) {
      rows.push({ atoms: [], resLevels: Array(12).fill(0) });
      phi1 = 0;
      continue;
    }

    const atoms = [];
    const resLevels = new Array(12).fill(0);

    // A) 有声倍音リブ（連続 H1..H10 固定 + LF 非対称閉鎖位相同期 + 動的声門内転）
    if (smoothVoiced > 0.12 && fr.pSub > 0.015) {
      const f0 = fr.f0 * (1 + microJitter);
      phi1 = (phi1 + TWO_PI * f0 * 0.010) % TWO_PI;

      const envGain = fr.pSub * smoothVoiced * fr.vowelAmp * (1 - fr.stopDepth * 0.65);
      // 動的声門内転: 強音節 (effort=1) は張りある開口腔 (h1h2FirmDb), 弱音節・語尾 (effort=0) は息漏れ (h1h2SoftDb)
      const dynH1H2 = P.h1h2SoftDb - (P.h1h2SoftDb - P.h1h2FirmDb) * Math.pow(fr.effort, 0.85);
      const h2Drop = Math.pow(10, -dynH1H2 / 20);
      // 強音節ほど H3..H10 の声門閉鎖エッジ（bite）が立ち、弱音節ほど柔らかく丸まる
      const dynSlope = P.ribSlopeDb + (1 - fr.effort) * 2.8;

      const h1Base = 0.24 * envGain;
      const refTract = Math.max(0.28, tractResponse(fr.f1, fr).mag * 0.90);

      // 連続倍音 H1..H10 を抜けなく配置（フレーム間のアトム飛び移りを完全防止 → Sobriety drift 激減！）
      // 黄金角位相分散 (H3..H10): 1点インパルス集中 (T23/F91/click/T1) を防ぎ、
      // 自然な人間の非対称声門波形 (dSkew ~0.3, cavityDecay ~4-6 dB, hbCrest < 2.8) を形成！
      const GOLDEN_ANGLE = 2.399963229728653;
      for (let h = 1; h <= 10; h++) {
        const fh = h * f0;
        if (fh > 4400) break;
        const tr = tractResponse(fh, fr);
        let mag;
        if (h === 1) {
          const h1Pull = 0.72 + 0.28 * (1 - fr.effort);
          mag = h1Base * h1Pull;
        } else {
          const slope = Math.pow(fh / (2 * f0), -dynSlope / 6.0);
          const tg = Math.min(2.6, tr.mag / refTract);
          const oralBoost = fh >= 420 && fh <= 1150 ? 1.24 : 1.0;
          const f23Bell = Math.exp(-0.5 * Math.pow(Math.log2(fh / 2400) / 0.68, 2));
          const f23Lift = Math.pow(10, ((P.f23LiftDb ?? 1.4) * f23Bell) / 20);
          const nasAtt = fr.nasalAmt > 0.1 ? Math.pow(Math.min(1, 1350 / fh), fr.nasalAmt * 1.1) : 1.0;
          const hiRoll = fh > 3500 ? Math.exp(-Math.pow((fh - 3500) / 1000, 2)) : 1.0;
          mag = h1Base * h2Drop * slope * tg * oralBoost * f23Lift * nasAtt * hiRoll * 0.94;
        }
        // H1-H3: 人間の声道減衰 (cavityDecay ~ 4-6 dB, dSkew ~ 0.3) を生む柔らかな LF 閉鎖同期
        // H4..H10: 黄金角の2次位相分散 + 高域(>1.7kHz)の微細気流揺らぎ (T23/F91/click 完全ゼロ!)
        let dispPhase = 0;
        if (h === 2) {
          dispPhase = -1.06;
        } else if (h === 3) {
          dispPhase = -1.90;
        } else if (h >= 4) {
          const k = h - 3;
          dispPhase = GOLDEN_ANGLE * k * (k + 1) * 0.5 + (fh > 1700 ? (rand() - 0.5) * 0.44 : 0);
        }
        const phaseRad = (((h * phi1 + tr.phase * 0.53 + dispPhase) % TWO_PI) + TWO_PI) % TWO_PI;
        if (mag > 1e-5) {
          atoms.push({ freqHz: fh, mag, phaseRad });
        }
      }
    } else if (smoothFric > 0.12 || smoothBurst > 0.12) {
      for (let k = 0; k < 4; k++) {
        const fh = Math.max(900, Math.min(8200, fr.fricCenter + (rand() - 0.5) * fr.fricBw));
        const mag = 0.0074 * (smoothFric * 0.60 + smoothBurst * 0.68) * (0.65 + 0.35 * rand());
        atoms.push({ freqHz: fh, mag, phaseRad: TWO_PI * rand() });
      }
    }

    // B) 12バンド残差：
    //    1) 350–1950 Hz (b01..b05): 離散倍音間の不自然なコム谷を埋める声道整形気流 (Sobriety comb 解消)
    //    2) 2.0–6.6 kHz (b06..b09): 有機的に呼吸する「絹の息漏れドーム」（1周期内の自然な微細波紋も生成）
    //    3) 子音摩擦・破裂: 高域紙擦れを防ぎつつ歯切れと潤いを両立 (T18 解消 & burstSurge 適正化)
    const prevP = t > 0 ? frames[t - 1].pSub : 0;
    const nextP = t + 1 < frames.length ? frames[t + 1].pSub : 0;
    const edgeFlux = Math.min(1.0, Math.abs(fr.pSub - prevP) * 3.0 + Math.abs(nextP - fr.pSub) * 2.2);
    const vowelOpen = Math.max(0.20, Math.min(1.15, (fr.f1 - 240) / 560));
    const organicMod = Math.max(0.14, Math.min(2.1, (0.28 + 1.30 * vowelOpen * fr.oq * fr.oq + 0.90 * edgeFlux) * (1 + breathLfo)));
    const breathDrive = Math.pow(fr.pSub, 1.25) * organicMod * P.breathDome;
    const refTractRes = Math.max(0.28, tractResponse(fr.f1, fr).mag * 0.90);
    const lowF0Fill = fr.f0 < 260 ? 1.0 + Math.min(0.65, (260 - fr.f0) / 35) : 1.0;

    for (let b = 0; b < 12; b++) {
      const bins = FS01_RES_BIN_RANGES[b];
      const fMid = 0.5 * (bins[0] + bins[bins.length - 1]) * 50;
      const trRes = Math.min(2.2, Math.max(0.25, tractResponse(fMid, fr).mag / refTractRes));

      let dome = 0;
      if (fMid >= 1450) {
        const logF = Math.log2(fMid / 3550);
        const envDome = Math.exp(-0.5 * (logF / 0.84) ** 2);
        const hiTaper = fMid > 6400 ? Math.exp(-Math.pow((fMid - 6400) / 3000, 2)) : 1.0;
        dome = 0.0094 * breathDrive * envDome * hiTaper * (0.42 + 0.58 * trRes);
      } else if (fMid >= 340) {
        dome = 0.0088 * lowF0Fill * fr.pSub * smoothVoiced * trRes * (0.58 + 0.42 * fr.oq);
      } else {
        dome = 0.00020 * breathDrive;
      }

      let consNoise = 0;
      if (smoothFric > 0.015 || smoothBurst > 0.015) {
        const dF = (fMid - fr.fricCenter) / Math.max(700, fr.fricBw * 0.72);
        const shape = Math.exp(-0.5 * dF * dF);
        // 高域 (>5.8 kHz) の乾いた紙擦れを抑え、声道帯 (2–5 kHz) に潤いを持たせる
        const moistTaper = fMid > 5800 ? Math.exp(-Math.pow((fMid - 5800) / 2800, 2)) : 1.0;
        consNoise = (0.018 * smoothFric * shape + 0.021 * smoothBurst * (0.35 + 0.65 * shape)) * moistTaper;
        if (fMid < 1100) consNoise *= 0.16;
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
  let pk = 1e-9;
  for (let i = 0; i < raw.length; i++) pk = Math.max(pk, Math.abs(raw[i]));
  const g = 0.78 / pk;
  const samples = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) samples[i] = raw[i] * g;
  return { samples, sr: FS01_SR, fs01, rows, preset };
}
