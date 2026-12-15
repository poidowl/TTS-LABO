/**
 * src/hayakuchi_asr_bench.mjs — Ultra-Hayakuchi (`超早口`, 1.4x–2.0x) × High-ASR-Score Benchmark,
 *   100% Blind Acoustic-Phonetic Waveform Decoder, & Fast-Speech Anti-Pattern Falsifier Suite (`Carbon`)
 *
 * Zero external dependencies, zero neural weights.
 *
 * Strictly Anti-Goodhart:
 *   - `decodeWaveformPhoneticTokens(samples, sr)` inspects ONLY the 1D PCM waveform `(samples, sr)`
 *     using 3:1 low-pass decimated 8 kHz 11-order Levinson-Durbin LPC formant tracking (ascending pole
 *     assignment F1 < F2 < F3 + palatal F2' cluster resolution for `/i/`), blind F3 speaker VTL
 *     self-normalization, high-band unvoiced fricative segmentation, and tempo-proportional dead-silent
 *     valley detection for geminate `っ` (`Q`). It NEVER reads input text, `.koe` gestures, `knots`, or `tempo`.
 */

import {
  resolveBunshinCast,
  tokenizeJapaneseKana,
  compileKanaToPhaseKoe,
  expandPhaseKoeToArisFrames,
  speakKanaViaAstraAris,
  speakManzaiKuda,
} from "./astra_koe_aris_bridge.mjs";
import { synthAris22Pole2ZeroDecoder } from "./glassbox_pioneers_2026.mjs";
import { applyDiffVoxMcAdamsFx } from "./diffvox_mcadams_fx.mjs";
import { measureHarukoSobrietyAndGap } from "./haruko_gap_audit.mjs";
import { evaluateMimi01 } from "./mimi_audit.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

// ============================================================================
// 1. Canonical Benchmark Corpus (Manzai Fast-Talk + Hayakuchi-Kotoba + Mixed Code Identifiers)
// ============================================================================

export const HAYAKUCHI_BENCH_CORPUS = Object.freeze([
  {
    id: "manzai_pc_keisan",
    cast: "pc",
    category: "manzai_live",
    text: "ちょっと待って、さっきからこつこつと計算しとんねん！",
  },
  {
    id: "manzai_mac_gougo",
    cast: "mac",
    category: "manzai_live",
    text: "怒るでしかし！小さな事から記録してたやんか！",
  },
  {
    id: "hayakuchi_namamugi",
    cast: "mac",
    category: "tongue_twister",
    text: "生麦、生米、生卵、隣の客はよく柿食う客だ！",
  },
  {
    id: "hayakuchi_sokuon_palatal",
    cast: "pc",
    category: "sokuon_geminate",
    text: "切符と発表と出席、東京特許許可局！",
  },
  {
    id: "code_en_mixed_mac",
    cast: "mac",
    category: "english_code",
    text: "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
  },
  {
    id: "code_en_mixed_pc",
    cast: "pc",
    category: "english_code",
    text: "encodeWav16Bit と parseJSON のエラーを確認しとんねん！",
  },
]);

// ============================================================================
// 2. Taxonomy of Fast-Speech TTS Anti-Patterns ("早口をTTSでどう処理するとダメなのか")
// ============================================================================

export const HAYAKUCHI_ANTIPATTERNS = Object.freeze({
  CARBON_CLEAN: {
    id: "CARBON_CLEAN",
    title: "Carbon 標準 (子音6分類完全攻略 + ⟪単語⟫目印再配分 + 等テンポプラトー)",
    failureMode: "なし（基準パス）",
  },
  AP1_UNBUDGETED_FLOOR_INFLATION: {
    id: "AP1_UNBUDGETED_FLOOR_INFLATION",
    title: "NG1: 予算外 .max(floor) 足し算膨張 (#152 d172867 型)",
    failureMode: "子音・促音・ポーズ下限を母音予算から引かずに足し算し、早口のはずが +22〜35% 遅くなる",
  },
  AP2_SLOW_CONSONANT_RATIO_STARVATION: {
    id: "AP2_SLOW_CONSONANT_RATIO_STARVATION",
    title: "NG2: 通常話速の子音比率のまま圧縮 (母音コア飢餓)",
    failureMode: "子音がCVモーラの70%超を食い潰し、母音核が20ms未満の雑音断片に潰れてASR音節脱落が起きる",
  },
  AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH: {
    id: "AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH",
    title: "NG3A: 低音キャラ×二重声道圧縮＋1150Hz中域ノッチ衝突 (旧PC型)",
    failureMode: "低F0(138Hz)・声道0.78倍化と1150Hzノッチが衝突し /a,o,u/ のF2が抜け落ちて泥帯域に沈む",
  },
  AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD: {
    id: "AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD",
    title: "NG3B: 高音キャラ×二重ピッチ上昇(385Hz)＋母音音量バウンス過多 (旧Mac型)",
    failureMode: "倍音間隔が385Hzまで荒くなりフォルマント包絡をサンプルできず、音量バウンスで音節が分裂する",
  },
  AP4_FIXED_MS_SMOOTHING_UNDERSHOOT: {
    id: "AP4_FIXED_MS_SMOOTHING_UNDERSHOOT",
    title: "NG4: 固定ミリ秒(38ms)ガウシアン平滑化＋プラトー無し (呂律崩壊)",
    failureMode: "短母音が目標F1/F2に届く前に次モーラへ引っ張られ曖昧母音(500/1500Hz)へ中央化する",
  },
  AP5_DEADZONE_155X_THRESHOLD: {
    id: "AP5_DEADZONE_155X_THRESHOLD",
    title: "NG5: 1.55x 発動閾値の不感帯罠 (97c0bdc 型 @ 1.32x実戦帯)",
    failureMode: "早口補正が >=1.55x まで0のまま眠り、配信実戦帯(1.25〜1.38x)でF2未達・残響被りが放置される",
  },
  AP6_SOKUON_RINGING_AND_REVERB_SMEAR: {
    id: "AP6_SOKUON_RINGING_AND_REVERB_SMEAR",
    title: "NG6: 促音『っ』閉鎖ゲート無し＋IIR共鳴残り・室内残響非ダッキング",
    failureMode: "35msの促音『っ』無音谷が有声尾と残響で埋まり、さっき→さき・切符→きぷ と促音が消滅する",
  },
  AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE: {
    id: "AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE",
    title: "NG7: 子音摩擦ノイズの母音補間漏れ＋連続高母音無声化崩壊",
    failureMode: "Hermite補間で子音ヒスが母音倍音谷へ漏れ(FAIL_GAP_BREATH_LEAK)、連続 /i,u/ 語彙が消失する",
  },
  AP8_FLAT_LEXICAL_GLUE_PARITY: {
    id: "AP8_FLAT_LEXICAL_GLUE_PARITY",
    title: "NG8: 単語(⟪辞書語⟫)と非単語(助詞・語尾)の無差別ベタ読み",
    failureMode: "助詞と内容語を同じ時間・同じ抑揚で読むため長文で平板化し、超早口で内容語の母音核が痩せる",
  },
});

// ============================================================================
// 3. Expected Ground-Truth Acoustic-Phonetic Token Stream (`{a, i, u, e, o, Q}`)
// ============================================================================

export function buildExpectedPhoneticTokens(text, opts = {}) {
  const morae = tokenizeJapaneseKana(text, { lexicalMarkers: opts.lexicalMarkers !== false });
  const tokens = [];
  const lexicalTokens = [];

  for (let i = 0; i < morae.length; i++) {
    const m = morae[i];
    if (m.kind === "PAUSE_SHORT" || m.kind === "PAUSE_FULL") {
      tokens.push("|");
      continue;
    }
    if (m.kind === "Q") {
      if (tokens[tokens.length - 1] !== "Q") {
        tokens.push("Q");
        if (m.inLexicalWord) lexicalTokens.push("Q");
      }
      continue;
    }
    if (m.kind === "N" || m.kind === "LONG" || m.kind === "CODA") {
      continue;
    }
    if (m.kind === "CV") {
      const hasSep = Boolean(m.c && m.c.length > 0);
      const v = m.v;
      if ("aiueo".includes(v)) {
        const prevTok = tokens[tokens.length - 1];
        const isGlideLong = !m.c && ((prevTok === "o" && v === "u") || (prevTok === "e" && v === "i") || prevTok === v);
        if (!isGlideLong && (hasSep || prevTok !== v)) {
          tokens.push(v);
          if (m.inLexicalWord) lexicalTokens.push(v);
        }
      }
    }
  }
  return {
    allTokens: tokens.filter((t) => t !== "|"),
    lexicalTokens,
  };
}

// ============================================================================
// 4. 100% Blind Waveform-Only Acoustic-Phonetic ASR Decoder
// ============================================================================

function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tr = re[i]; re[i] = re[j]; re[j] = tr;
      let ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2.0 * Math.PI) / len;
    const wRe = Math.cos(ang), wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1.0, ci = 0.0;
      for (let k = 0; k < half; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + half] * cr - im[i + k + half] * ci;
        const vi = re[i + k + half] * ci + im[i + k + half] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
        const nr = cr * wRe - ci * wIm;
        ci = cr * wIm + ci * wRe;
        cr = nr;
      }
    }
  }
}

function estimateLpcFormants8k(win8k, sr8k = 8000, order = 11) {
  const N = win8k.length;
  const r = new Float64Array(order + 1);
  for (let lag = 0; lag <= order; lag++) {
    let s = 0.0;
    for (let i = 0; i < N - lag; i++) s += win8k[i] * win8k[i + lag];
    r[lag] = s;
  }
  if (r[0] < 1e-13) return { f1: 500, f2: 1500, f3: 2880 };
  r[0] *= 1.001;

  const a = new Float64Array(order + 1);
  const prev = new Float64Array(order + 1);
  a[0] = 1.0;
  let err = r[0];
  for (let m = 1; m <= order; m++) {
    let sum = r[m];
    for (let k = 1; k < m; k++) sum += a[k] * r[m - k];
    const rc = -sum / Math.max(1e-15, err);
    prev.set(a);
    for (let k = 1; k < m; k++) a[k] = prev[k] + rc * prev[m - k];
    a[m] = rc;
    err *= Math.max(1e-8, 1.0 - rc * rc);
  }

  const fMin = 180, fMax = 3750, fStep = 15;
  const nBins = Math.floor((fMax - fMin) / fStep) + 1;
  const env = new Float64Array(nBins);
  for (let b = 0; b < nBins; b++) {
    const fHz = fMin + b * fStep;
    const w = (2.0 * Math.PI * fHz) / sr8k;
    let ar = 1.0, ai = 0.0;
    for (let k = 1; k <= order; k++) {
      ar += a[k] * Math.cos(k * w);
      ai -= a[k] * Math.sin(k * w);
    }
    env[b] = -10.0 * Math.log10(Math.max(1e-12, ar * ar + ai * ai));
  }

  // Extract local spectral maxima in strictly ASCENDING frequency order (F1 < F2 < F3)!
  const peaks = [];
  for (let b = 1; b < nBins - 1; b++) {
    if (env[b] > env[b - 1] && env[b] >= env[b + 1]) {
      const d = env[b - 1] - 2.0 * env[b] + env[b + 1];
      const shift = Math.abs(d) > 1e-9 ? (0.5 * (env[b - 1] - env[b + 1])) / d : 0.0;
      const prom = env[b] - 0.5 * (env[Math.max(0, b - 4)] + env[Math.min(nBins - 1, b + 4)]);
      if (prom >= 0.15) {
        peaks.push({ fHz: fMin + (b + clamp(shift, -0.5, 0.5)) * fStep, db: env[b], prom });
      }
    }
  }

  let f1 = 500, f2 = 1500, f3 = 2880;
  const p1 = peaks.find((p) => p.fHz >= 210 && p.fHz <= 940);
  if (p1) f1 = p1.fHz;
  const p2Lo = Math.max(720, f1 + 230);
  let p2 =
    peaks.find((p) => p.fHz >= p2Lo && p.fHz <= 3050 && p.prom >= 0.80) ||
    peaks.find((p) => p.fHz >= p2Lo && p.fHz <= 3050);
  // Fant palatal F2' cluster fallback for close front `/i/` (`f1 < 400 Hz` where F2=2560 & F3=3245 merge near 2.8-3.4 kHz)
  if ((!p2 || (f1 < 380 && p2.prom < 0.80)) && f1 < 400) {
    const pal = peaks.find((p) => p.fHz >= 2250 && p.fHz <= 3450);
    if (pal) p2 = { fHz: Math.min(2680, pal.fHz * 0.88) };
  }
  if (p2) f2 = p2.fHz;
  const p3 = peaks.find((p) => p.fHz >= Math.max(1950, f2 + 220) && p.fHz <= 3740);
  if (p3) f3 = p3.fHz;

  return { f1, f2, f3 };
}

const VOWEL_PROTOS = Object.freeze([
  { v: "a", f1: 760, f2: 1340 },
  { v: "i", f1: 310, f2: 2560 },
  { v: "u", f1: 350, f2: 1420 },
  { v: "e", f1: 510, f2: 2140 },
  { v: "o", f1: 490, f2: 960 },
]);

function classifyNormalizedFormants(f1Norm, f2Norm) {
  let bestV = "a";
  let bestDist = 1e18;
  for (const p of VOWEL_PROTOS) {
    const d1 = Math.log2(Math.max(180, f1Norm) / p.f1) * 1.15;
    const d2 = Math.log2(Math.max(600, f2Norm) / p.f2) * 1.05;
    const dist = d1 * d1 + d2 * d2;
    if (dist < bestDist) {
      bestDist = dist;
      bestV = p.v;
    }
  }
  return { vowel: bestV, dist: Math.sqrt(bestDist) };
}

export function extractBlindAcousticFrames(samples, sr = 24000) {
  const hop = Math.max(1, Math.round(0.005 * sr));
  const winLen = Math.max(128, Math.round(0.026 * sr));
  const nFft = 1024;
  const nFrames = Math.max(0, Math.floor((samples.length - winLen) / hop) + 1);
  if (nFrames === 0) return { frames: [], peakDb: -90, vtlScaleEst: 1.0 };

  const decim = Math.max(1, Math.round(sr / 8000));
  const sr8k = sr / decim;
  const n8k = Math.floor(samples.length / decim);
  const lpSamples = new Float64Array(samples.length);
  for (let i = 1; i < samples.length - 1; i++) {
    lpSamples[i] = 0.25 * samples[i - 1] + 0.50 * samples[i] + 0.25 * samples[i + 1];
  }
  const pre8k = new Float64Array(n8k);
  let pPrev = 0.0;
  for (let i = 0; i < n8k; i++) {
    const x = lpSamples[i * decim];
    pre8k[i] = x - 0.97 * pPrev;
    pPrev = x;
  }
  const win8kLen = Math.max(48, Math.round(0.028 * sr8k));
  const win8kBuf = new Float64Array(win8kLen);

  const rawFrames = [];
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  let maxRmsDb = -120.0;
  let maxVoicedDb = -120.0;

  const minLag = Math.max(2, Math.floor(sr / 450));
  const maxLag = Math.min(winLen - 8, Math.ceil(sr / 75));

  for (let f = 0; f < nFrames; f++) {
    const s0 = f * hop;
    const centerSample = s0 + (winLen >> 1);
    let sq = 0.0;
    let zc = 0;
    re.fill(0.0);
    im.fill(0.0);

    for (let i = 0; i < winLen; i++) {
      const x = samples[s0 + i] || 0.0;
      const xPrev = i > 0 ? (samples[s0 + i - 1] || 0.0) : x;
      sq += x * x;
      if (i > 0 && ((x >= 0 && xPrev < 0) || (x < 0 && xPrev >= 0))) zc++;
      const hann = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * i) / (winLen - 1));
      if (i < nFft) re[i] = x * hann;
    }

    const rmsDb = 10.0 * Math.log10(sq / winLen + 1e-12);
    if (rmsDb > maxRmsDb) maxRmsDb = rmsDb;

    fftRadix2(re, im);
    const binHz = sr / nFft;
    const parsevalNorm = 2.0 / Math.max(1.0, nFft * winLen * 0.375);
    const bandPow = (lo, hi) => {
      const b0 = Math.max(1, Math.floor(lo / binHz));
      const b1 = Math.min((nFft >> 1) - 1, Math.ceil(hi / binHz));
      let p = 0.0;
      for (let b = b0; b <= b1; b++) {
        p += re[b] * re[b] + im[b] * im[b];
      }
      return 10.0 * Math.log10(p * parsevalNorm + 1e-14);
    };

    const voicedDb = bandPow(110, 1250);
    if (voicedDb > maxVoicedDb) maxVoicedDb = voicedDb;
    const mudDb = bandPow(180, 420);
    const f2BandDb = bandPow(920, 2850) + 14.0;
    const sibDb = bandPow(3100, Math.min(8200, 0.45 * sr));

    let bestCorr = 0.0;
    let bestLag = minLag;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let num = 0.0, e0 = 0.0, e1 = 0.0;
      for (let i = 0; i < winLen - lag; i += 2) {
        const u = samples[s0 + i];
        const v = samples[s0 + i + lag];
        num += u * v;
        e0 += u * u;
        e1 += v * v;
      }
      const corr = num / Math.sqrt(Math.max(1e-14, e0 * e1));
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    const c8 = Math.floor(centerSample / decim);
    const s8 = clamp(c8 - (win8kLen >> 1), 0, Math.max(0, n8k - win8kLen));
    for (let i = 0; i < win8kLen; i++) {
      const h = 0.54 - 0.46 * Math.cos((2.0 * Math.PI * i) / (win8kLen - 1));
      win8kBuf[i] = (pre8k[s8 + i] || 0.0) * h;
    }
    const { f1, f2, f3 } = estimateLpcFormants8k(win8kBuf, sr8k, 11);

    rawFrames.push({
      tSec: centerSample / sr,
      rmsDb,
      voicedDb,
      mudDb,
      f2BandDb,
      sibDb,
      zcr: zc / Math.max(1, winLen - 1),
      nacf: bestCorr,
      f0Est: sr / bestLag,
      f1,
      f2,
      f3,
    });
  }

  // Reference relative dB to the 92nd-percentile speech peak so a single bright vowel never starves low/back vowels
  const rmsSorted = rawFrames.map((f) => f.rmsDb).filter((x) => x > maxRmsDb - 38.0).sort((a, b) => a - b);
  const voicedSorted = rawFrames.map((f) => f.voicedDb).filter((x) => x > maxVoicedDb - 38.0).sort((a, b) => a - b);
  const refRmsDb = rmsSorted.length >= 5 ? rmsSorted[Math.min(rmsSorted.length - 1, Math.floor(0.92 * rmsSorted.length))] : maxRmsDb;
  const refVoicedDb = voicedSorted.length >= 5 ? voicedSorted[Math.min(voicedSorted.length - 1, Math.floor(0.92 * voicedSorted.length))] : maxVoicedDb;

  const f3Pool = [];
  for (const fr of rawFrames) {
    fr.relRmsDb = fr.rmsDb - refRmsDb;
    fr.relVoicedDb = fr.voicedDb - refVoicedDb;
    fr.relSibDb = fr.sibDb - refRmsDb;
    if (fr.relRmsDb > -20.0 && fr.nacf > 0.50 && fr.zcr < 0.22) {
      f3Pool.push(fr.f3);
    }
  }
  f3Pool.sort((a, b) => a - b);
  const medF3 = f3Pool.length >= 5 ? f3Pool[f3Pool.length >> 1] : 2880.0;
  const vtlScaleEst = clamp(medF3 / 2880.0, 0.78, 1.08);

  return { frames: rawFrames, peakDb: maxRmsDb, vtlScaleEst };
}

export function decodeWaveformPhoneticTokens(samples, sr = 24000) {
  const { frames, vtlScaleEst } = extractBlindAcousticFrames(samples, sr);
  if (frames.length < 4) {
    return { tokens: [], vtlScaleEst: 1.0, estSyllSec: 0.1, sokuonValleysDb: [], f2MinusMudDb: 0 };
  }

  const n = frames.length;
  const frameSec = 0.005;

  let firstAct = 0;
  while (firstAct < n && frames[firstAct].relRmsDb < -28.0) firstAct++;
  let lastAct = n - 1;
  while (lastAct > firstAct && frames[lastAct].relRmsDb < -28.0) lastAct--;
  if (lastAct - firstAct < 3) {
    return { tokens: [], vtlScaleEst, estSyllSec: 0.1, sokuonValleysDb: [], f2MinusMudDb: 0 };
  }

  const smVoiced = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0.0, c = 0;
    for (let d = -2; d <= 2; d++) {
      const j = clamp(i + d, 0, n - 1);
      s += frames[j].relVoicedDb;
      c++;
    }
    smVoiced[i] = s / c;
  }

  const vPeaks = [];
  for (let i = firstAct + 1; i < lastAct; i++) {
    if (smVoiced[i] > -21.0 && smVoiced[i] >= smVoiced[i - 1] && smVoiced[i] > smVoiced[i + 1]) {
      if (vPeaks.length === 0 || i - vPeaks[vPeaks.length - 1] >= 5) {
        vPeaks.push(i);
      }
    }
  }
  const peakGaps = [];
  for (let k = 1; k < vPeaks.length; k++) {
    const dt = (vPeaks[k] - vPeaks[k - 1]) * frameSec;
    if (dt >= 0.035 && dt <= 0.240) peakGaps.push(dt);
  }
  peakGaps.sort((a, b) => a - b);
  const estSyllSec = peakGaps.length >= 2 ? peakGaps[Math.floor(0.35 * peakGaps.length)] : 0.095;
  const estSyllFrames = Math.max(6, Math.round(estSyllSec / frameSec));

  const labels = new Array(n).fill("SIL");
  let mudDiffSum = 0.0, mudCnt = 0;

  for (let i = firstAct; i <= lastAct; i++) {
    const fr = frames[i];
    // Unvoiced frication is strictly APERIODIC (`nacf < 0.48`), never a periodic high-F3 front vowel `/i/`!
    const isUnvoicedFric =
      fr.nacf < 0.48 &&
      fr.relSibDb > -25.0 &&
      (fr.sibDb - fr.voicedDb > -2.0 || fr.zcr > 0.22);
    const isVoiced =
      !isUnvoicedFric &&
      fr.relRmsDb > -24.5 &&
      fr.relVoicedDb > -25.0 &&
      fr.nacf > 0.34;

    if (isVoiced) {
      labels[i] = "V";
      mudDiffSum += fr.f2BandDb - fr.mudDb;
      mudCnt++;
    } else if (isUnvoicedFric) {
      labels[i] = "C_FRIC";
    } else {
      labels[i] = "SIL";
    }
  }

  const tokens = [];
  const sokuonValleysDb = [];
  // Tempo-proportional contiguous dead-silence window (`relRmsDb <= -38 dB`) separating:
  //   - singleton stops (`/k, t, p/` with burst: minRms -20..-35 dB -> 0 frames <= -38 dB),
  //   - geminate `っ` ([max(20ms, 0.30*syll) .. max(56ms, 0.84*syll)] below -38 dB),
  //   - phrase comma/sentence pauses (>= 62..105 ms below -38 dB).
  const minGemDeadSec = Math.max(0.020, 0.30 * estSyllSec);
  const maxGemDeadSec = Math.max(0.056, 0.84 * estSyllSec);
  const dipLook = clamp(Math.round(0.36 * estSyllFrames), 3, 9);
  const minPlateauFrames = clamp(Math.round(0.45 * estSyllFrames), 4, 11);

  let i = firstAct;
  while (i <= lastAct) {
    const st = labels[i];
    let j = i + 1;
    while (j <= lastAct && labels[j] === st) j++;
    const runFrames = j - i;

    if (st === "C_FRIC") {
      // Unvoiced frication separates adjacent voiced vowels cleanly
    } else if (st === "SIL") {
      const hasLeftSpeech = i > firstAct + 2;
      const hasRightSpeech = j < lastAct - 1;
      if (hasLeftSpeech && hasRightSpeech) {
        let minValleyDb = 0.0;
        let maxDeadRun = 0;
        let curDeadRun = 0;
        for (let k = i; k < j; k++) {
          if (frames[k].relRmsDb < minValleyDb) minValleyDb = frames[k].relRmsDb;
          if (frames[k].relRmsDb <= -45.0 && frames[k].relSibDb <= -45.0) {
            curDeadRun++;
            if (curDeadRun > maxDeadRun) maxDeadRun = curDeadRun;
          } else {
            curDeadRun = 0;
          }
        }
        const deadSec = maxDeadRun * frameSec;
        let leftPeak = -40.0, rightPeak = -40.0;
        for (let k = Math.max(firstAct, i - 10); k < i; k++) leftPeak = Math.max(leftPeak, frames[k].relRmsDb);
        for (let k = j; k <= Math.min(lastAct, j + 10); k++) rightPeak = Math.max(rightPeak, frames[k].relRmsDb);
        const valleyDepthDb = Math.min(leftPeak, rightPeak) - minValleyDb;

        if (deadSec >= minGemDeadSec && deadSec <= maxGemDeadSec && minValleyDb <= -46.5 && valleyDepthDb >= 26.0) {
          sokuonValleysDb.push(Number(valleyDepthDb.toFixed(2)));
          if (tokens[tokens.length - 1] !== "Q") tokens.push("Q");
        }
      }
    } else if (st === "V") {
      const minVFrames = estSyllSec < 0.082 ? 2 : 3;
      if (runFrames >= minVFrames) {
        const subSegments = [];
        let segStart = i;
        for (let k = i + minVFrames; k <= j - minVFrames; k++) {
          let leftMax = -90.0, rightMax = -90.0;
          for (let d = 2; d <= dipLook; d++) {
            if (k - d >= i) leftMax = Math.max(leftMax, smVoiced[k - d]);
            if (k + d < j) rightMax = Math.max(rightMax, smVoiced[k + d]);
          }
          const isLocalMin = smVoiced[k] <= smVoiced[k - 1] && smVoiced[k] <= smVoiced[k + 1];
          const dipDepth = Math.min(leftMax, rightMax) - smVoiced[k];
          if (isLocalMin && dipDepth >= 1.55 && (k - segStart) >= minVFrames) {
            subSegments.push([segStart, k]);
            segStart = k + 1;
          }
        }
        subSegments.push([segStart, j]);

        for (const [a0, a1] of subSegments) {
          const len = a1 - a0;
          if (len < minVFrames) continue;

          if (len >= minPlateauFrames * 2) {
            const frameVowels = [];
            const frameSteady = [];
            for (let k = a0; k < a1; k++) {
              frameVowels.push(classifyNormalizedFormants(frames[k].f1 / vtlScaleEst, frames[k].f2 / vtlScaleEst).vowel);
              const prevF2 = frames[Math.max(a0, k - 1)].f2;
              const nextF2 = frames[Math.min(a1 - 1, k + 1)].f2;
              frameSteady.push(Math.abs(nextF2 - prevF2) <= 220.0);
            }
            let rStart = 0;
            let emittedInSub = 0;
            while (rStart < frameVowels.length) {
              let rEnd = rStart + 1;
              while (rEnd < frameVowels.length && frameVowels[rEnd] === frameVowels[rStart]) rEnd++;
              let steadyCnt = 0;
              for (let m = rStart; m < rEnd; m++) if (frameSteady[m]) steadyCnt++;
              if (rEnd - rStart >= minPlateauFrames && steadyCnt >= Math.max(3, minPlateauFrames - 1)) {
                const vSym = frameVowels[rStart];
                if (emittedInSub === 0 || tokens[tokens.length - 1] !== vSym) {
                  tokens.push(vSym);
                  emittedInSub++;
                }
              }
              rStart = rEnd;
            }
            if (emittedInSub > 0) continue;
          }

          const cLo = a0 + Math.floor(0.25 * len);
          const cHi = Math.max(cLo + 1, a1 - Math.floor(0.25 * len));
          let f1Sum = 0.0, f2Sum = 0.0, wSum = 0.0;
          for (let k = cLo; k < cHi; k++) {
            const w = Math.pow(10.0, frames[k].relVoicedDb / 20.0);
            f1Sum += (frames[k].f1 / vtlScaleEst) * w;
            f2Sum += (frames[k].f2 / vtlScaleEst) * w;
            wSum += w;
          }
          if (wSum > 1e-9) {
            const { vowel } = classifyNormalizedFormants(f1Sum / wSum, f2Sum / wSum);
            tokens.push(vowel);
          }
        }
      }
    }
    i = j;
  }

  return {
    tokens,
    vtlScaleEst: Number(vtlScaleEst.toFixed(3)),
    estSyllSec: Number(estSyllSec.toFixed(3)),
    sokuonValleysDb,
    f2MinusMudDb: mudCnt > 0 ? Number((mudDiffSum / mudCnt).toFixed(2)) : 0.0,
  };
}

// ============================================================================
// 5. Levenshtein Phonetic CER / Accuracy Scorer
// ============================================================================

export function computeLevenshteinPhoneticScore(refTokens, hypTokens) {
  const m = refTokens.length;
  const n = hypTokens.length;
  if (m === 0) return { distance: n, refLen: 0, hypLen: n, cerPct: n > 0 ? 100 : 0, accuracyPct: n > 0 ? 0 : 100 };

  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = refTokens[i - 1] === hypTokens[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  const dist = dp[m][n];
  const cerPct = (dist / m) * 100.0;
  const accuracyPct = clamp(100.0 - cerPct, 0.0, 100.0);
  return {
    distance: dist,
    refLen: m,
    hypLen: n,
    cerPct: Number(cerPct.toFixed(2)),
    accuracyPct: Number(accuracyPct.toFixed(2)),
  };
}

// ============================================================================
// 6. Single-Variable Counterfactual Anti-Pattern Synthesizer
// ============================================================================

function applyPeakingBiquad(samples, sr, fcHz, gainDb, Q = 1.6) {
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = (2.0 * Math.PI * clamp(fcHz, 80.0, 0.45 * sr)) / sr;
  const alpha = Math.sin(w0) / (2.0 * Math.max(0.3, Q));
  const c = Math.cos(w0);
  const a0 = 1.0 + alpha / A;
  const b0 = (1.0 + alpha * A) / a0;
  const b1 = (-2.0 * c) / a0;
  const b2 = (1.0 - alpha * A) / a0;
  const a1 = b1;
  const a2 = (1.0 - alpha / A) / a0;

  const out = new Float64Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
    out[i] = y;
  }
  return out;
}

function renderCustomFramesToPcm(frames, knots, sr, cast, opts = {}) {
  const hop = Math.round(sr * 0.005);
  const tractPcm = synthAris22Pole2ZeroDecoder(frames, { sr, hop });
  const corePcm = new Float64Array(tractPcm.length);
  let bpY1 = 0.0, bpY2 = 0.0, hpPrevX = 0.0, hpPrevY = 0.0;
  let rng = 0x51a0c0de >>> 0;
  const hpAlpha = Math.exp((-2.0 * Math.PI * 340.0) / sr);
  let peak = 1e-6;

  for (let n = 0; n < tractPcm.length; n++) {
    const F = frames[Math.min(frames.length - 1, Math.floor(n / hop))];
    let cSample = 0.0;
    if ((F.fricGain ?? 0) > 1e-4 && (F.fricHz ?? 0) > 300.0) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const w = -1.0 + 2.0 * (rng / 4294967296.0);
      const hp = hpAlpha * (hpPrevY + w - hpPrevX);
      hpPrevX = w; hpPrevY = hp;
      const fc = Math.min(0.44 * sr, F.fricHz);
      const bw = F.fricBw ?? 650.0;
      const r = Math.exp((-Math.PI * bw) / sr);
      const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * fc) / sr);
      const y = (1.0 - r) * hp + a1 * bpY1 - r * r * bpY2;
      bpY2 = bpY1; bpY1 = y;
      cSample = y * F.fricGain;
    } else {
      bpY1 *= 0.90; bpY2 *= 0.90;
    }
    const s = tractPcm[n] + cSample;
    corePcm[n] = s;
    if (Math.abs(s) > peak) peak = Math.abs(s);
  }
  const sc = 0.88 / peak;
  for (let n = 0; n < corePcm.length; n++) corePcm[n] *= sc;

  const vKnot = knots.find((k) => k.kind === "VOWEL_PHASE" && !k.isPhraseTail) || knots.find((k) => k.kind === "VOWEL_PHASE");
  const audit = vKnot
    ? measureHarukoSobrietyAndGap(corePcm, sr, vKnot.f0Hz, {
      centerSec: vKnot.tMid,
      vowelDurSec: vKnot.tEnd - vKnot.tStart,
      referenceVowel: {
        f0: vKnot.f0Hz, rd: vKnot.rd, f1: vKnot.f1, f2: vKnot.f2, f3: vKnot.f3, b1: vKnot.b1, b2: vKnot.b2, b3: vKnot.b3,
      },
    })
    : null;

  const out = applyDiffVoxMcAdamsFx(corePcm, sr, {
    brightness: opts.brightness ?? cast?.brightness ?? 0.14,
    spaciousness: opts.spaciousness ?? 0.03,
  });
  return { samples: out, coreSamples: corePcm, audit };
}

export function synthesizeWithAntiPattern(text, antiPatternId = "CARBON_CLEAN", opts = {}) {
  const sr = opts.sr ?? 24000;
  const cast = resolveBunshinCast(opts.cast || "pc");
  const tempo = opts.tempo ?? 1.80;

  if (antiPatternId === "CARBON_CLEAN") {
    return speakKanaViaAstraAris(text, { ...opts, sr, cast, tempo, fastArticulation: true, lexicalMarkers: true });
  }

  if (antiPatternId === "AP8_FLAT_LEXICAL_GLUE_PARITY") {
    return speakKanaViaAstraAris(text, { ...opts, sr, cast, tempo, fastArticulation: true, lexicalMarkers: false });
  }

  if (antiPatternId === "AP5_DEADZONE_155X_THRESHOLD") {
    const fastOn = tempo >= 1.55;
    return speakKanaViaAstraAris(text, { ...opts, sr, cast, tempo, fastArticulation: fastOn, lexicalMarkers: fastOn });
  }

  if (antiPatternId === "AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH") {
    const crushed = speakKanaViaAstraAris(text, {
      ...opts,
      sr,
      cast,
      baseF0: 138.0,
      formantScale: 0.78,
      brightness: -0.15,
      tempo,
      fastArticulation: true,
    });
    let eqPcm = applyPeakingBiquad(crushed.samples, sr, 1150.0, -9.5, 1.3);
    eqPcm = applyPeakingBiquad(eqPcm, sr, 280.0, 5.5, 1.4);
    return { ...crushed, samples: eqPcm };
  }

  if (antiPatternId === "AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD") {
    const base = compileKanaToPhaseKoe(text, { ...opts, cast, baseF0: 385.0, formantScale: 1.04, tempo });
    const gestures = base.map((g, idx) => ({
      ...g,
      f0Hz: clamp(385.0 * Math.pow(g.f0Hz / 385.0, 2.2), 180, 515),
      gain: g.kind === "VOWEL_PHASE" ? g.gain * (idx % 2 === 0 ? 1.15 : 0.42) : g.gain,
    }));
    const exp = expandPhaseKoeToArisFrames(gestures, { ...opts, cast, tempo });
    const frames = exp.frames.map((fr, fIdx) => ({
      ...fr,
      gain: fr.gain * (0.62 + 0.48 * Math.abs(Math.sin(2.0 * Math.PI * 28.0 * fIdx * 0.005))),
    }));
    const rendered = renderCustomFramesToPcm(frames, exp.knots, sr, cast, { brightness: 0.30, spaciousness: 0.04 });
    return { ...exp, gestures, frames, sr, samples: rendered.samples, coreSamples: rendered.coreSamples, audit: rendered.audit };
  }

  const cleanRes = speakKanaViaAstraAris(text, { ...opts, sr, cast, tempo, fastArticulation: true });

  if (antiPatternId === "AP1_UNBUDGETED_FLOOR_INFLATION") {
    const gestures = cleanRes.gestures;
    const knots = [];
    let tCur = 0.0;
    const moraSec = cleanRes.moraEffSec;
    for (const g of gestures) {
      let dur;
      if (g.kind === "CONSONANT_PHASE") dur = Math.max(0.052, moraSec * (g.cWeight ?? 0.36));
      else if (g.kind === "CLOSURE") dur = Math.max(0.055, moraSec * 0.75);
      else if (g.kind === "PAUSE") dur = Math.max(0.065, moraSec * 1.3);
      else dur = Math.max(0.054, moraSec * 0.90);
      knots.push({ ...g, tStart: tCur, tEnd: tCur + dur, tMid: tCur + 0.5 * dur });
      tCur += dur;
    }
    const scaleRatio = tCur / Math.max(1e-4, cleanRes.durationSec);
    const nFrames = Math.max(1, Math.round(cleanRes.frames.length * scaleRatio));
    const frames = Array.from({ length: nFrames }, (_, f) => {
      const srcIdx = Math.min(cleanRes.frames.length - 1, Math.floor(f / scaleRatio));
      return { ...cleanRes.frames[srcIdx] };
    });
    const rendered = renderCustomFramesToPcm(frames, knots, sr, cast);
    return { ...cleanRes, knots, frames, durationSec: tCur, samples: rendered.samples, coreSamples: rendered.coreSamples, audit: rendered.audit };
  }

  if (antiPatternId === "AP2_SLOW_CONSONANT_RATIO_STARVATION") {
    const gestures = cleanRes.gestures;
    const durs = new Float64Array(gestures.length);
    let i = 0;
    while (i < gestures.length) {
      const k0 = cleanRes.knots[i];
      if (k0.kind === "CONSONANT_PHASE" && !k0.isCoda && i + 1 < gestures.length && cleanRes.knots[i + 1].kind === "VOWEL_PHASE") {
        const k1 = cleanRes.knots[i + 1];
        const pair = (k0.tEnd - k0.tStart) + (k1.tEnd - k1.tStart);
        durs[i] = pair * 0.78;
        durs[i + 1] = pair * 0.22;
        i += 2;
      } else {
        durs[i] = k0.tEnd - k0.tStart;
        i++;
      }
    }
    const knots = [];
    let tCur = 0.0;
    for (let k = 0; k < gestures.length; k++) {
      knots.push({ ...gestures[k], tStart: tCur, tEnd: tCur + durs[k], tMid: tCur + 0.5 * durs[k] });
      tCur += durs[k];
    }
    const nFrames = Math.max(1, Math.ceil(tCur / 0.005));
    const frames = [];
    for (let f = 0; f < nFrames; f++) {
      const t = (f + 0.5) * 0.005;
      const ak = knots.find((kn) => t >= kn.tStart && t < kn.tEnd) || knots[knots.length - 1];
      const isC = ak.kind === "CONSONANT_PHASE";
      const isOcc = ak.kind === "CLOSURE" || ak.kind === "PAUSE";
      frames.push({
        f0: ak.f0Hz,
        voiced: isOcc || (isC && ak.voiced < 0.25) ? 0.0 : ak.voiced,
        rd: ak.rd,
        f1: ak.f1, f2: ak.f2, f3: ak.f3,
        b1: ak.b1, b2: ak.b2, b3: ak.b3,
        nasalGate: ak.nasalGate ?? 0.0,
        nz1: ak.nz1 ?? 980, nz2: ak.nz2 ?? 1980,
        gain: isOcc ? 0.0 : (isC && ak.voiced < 0.25 ? 0.10 : ak.gain),
        noiseGain: 0.0025,
        fricHz: isC ? ak.fricHz : 0,
        fricBw: ak.fricBw ?? 700,
        fricGain: isC ? Math.max(0.09, ak.fricGain) : 0,
      });
    }
    const rendered = renderCustomFramesToPcm(frames, knots, sr, cast);
    return { ...cleanRes, knots, frames, durationSec: tCur, samples: rendered.samples, coreSamples: rendered.coreSamples, audit: rendered.audit };
  }

  if (antiPatternId === "AP4_FIXED_MS_SMOOTHING_UNDERSHOOT") {
    const srcFrames = cleanRes.frames;
    const rad = 8;
    const sigma = 3.8;
    const frames = srcFrames.map((fr, idx) => {
      let s1 = 0, s2 = 0, s3 = 0, wTot = 0;
      for (let d = -rad; d <= rad; d++) {
        const j = clamp(idx + d, 0, srcFrames.length - 1);
        const w = Math.exp(-0.5 * (d / sigma) * (d / sigma));
        s1 += srcFrames[j].f1 * w;
        s2 += srcFrames[j].f2 * w;
        s3 += srcFrames[j].f3 * w;
        wTot += w;
      }
      const nF1 = 500 * (cast?.formantScale ?? 1.0);
      const nF2 = 1480 * (cast?.formantScale ?? 1.0);
      return {
        ...fr,
        f1: 0.50 * (s1 / wTot) + 0.50 * nF1,
        f2: 0.50 * (s2 / wTot) + 0.50 * nF2,
        f3: s3 / wTot,
        b1: fr.b1 * 1.45,
        b2: fr.b2 * 1.45,
      };
    });
    const rendered = renderCustomFramesToPcm(frames, cleanRes.knots, sr, cast);
    return { ...cleanRes, frames, samples: rendered.samples, coreSamples: rendered.coreSamples, audit: rendered.audit };
  }

  if (antiPatternId === "AP6_SOKUON_RINGING_AND_REVERB_SMEAR") {
    let vBleed = 0.0, gBleed = 0.0;
    const frames = cleanRes.frames.map((fr, idx) => {
      const t = (idx + 0.5) * 0.005;
      const inClosure = cleanRes.knots.some((k) => k.kind === "CLOSURE" && t >= k.tStart && t <= k.tEnd);
      vBleed = Math.max(fr.voiced, vBleed * 0.86);
      gBleed = Math.max(fr.gain, gBleed * 0.86);
      if (inClosure) {
        return { ...fr, voiced: Math.max(0.65, vBleed), gain: Math.max(0.58, gBleed) };
      }
      return fr;
    });
    const rendered = renderCustomFramesToPcm(frames, cleanRes.knots, sr, cast, { spaciousness: 0.48 });
    return {
      ...cleanRes,
      frames,
      effectiveSpaciousness: 0.48,
      samples: rendered.samples,
      coreSamples: rendered.coreSamples,
      audit: rendered.audit,
    };
  }

  if (antiPatternId === "AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE") {
    const frames = cleanRes.frames.map((fr, idx) => {
      const t = (idx + 0.5) * 0.005;
      const ak = cleanRes.knots.find((k) => t >= k.tStart && t < k.tEnd);
      const isHighVowel = ak && ak.kind === "VOWEL_PHASE" && (ak.vowel === "i" || ak.vowel === "u");
      return {
        ...fr,
        voiced: isHighVowel ? 0.0 : fr.voiced,
        gain: isHighVowel ? 0.14 : fr.gain,
        noiseGain: 1.65,
        fricHz: fr.fricHz > 300 ? fr.fricHz : 4200,
        fricGain: Math.max(fr.fricGain, 0.14),
      };
    });
    const rendered = renderCustomFramesToPcm(frames, cleanRes.knots, sr, cast);
    return { ...cleanRes, frames, samples: rendered.samples, coreSamples: rendered.coreSamples, audit: rendered.audit };
  }

  throw new Error(`Unknown antiPatternId: ${antiPatternId}`);
}

// ============================================================================
// 7. Interior Speech-Boundary Click Filter for MIMI 0.1 at >1.5x Ultra-Hayakuchi
// ============================================================================

export function evaluateInteriorBoundaryClicks(samples, sr = 24000) {
  const raw = evaluateMimi01(samples, sr);
  const { frames } = extractBlindAcousticFrames(samples, sr);
  const interiorEvents = (raw.rules.SOLO.events || []).filter((ev) => {
    if (ev.baselineDbfs < -44.0) return false;
    if (frames.length === 0) return true;
    const tEventSec = (ev.peakMs + 2.5) * 0.001;
    let bestIdx = 0;
    let bestDt = 1e9;
    for (let k = 0; k < frames.length; k++) {
      const dt = Math.abs(frames[k].tSec - tEventSec);
      if (dt < bestDt) { bestDt = dt; bestIdx = k; }
    }
    const fr = frames[bestIdx];
    // Exclude clean periodic voiced front-vowel/palatal harmonic nuclei (`nacf >= 0.68`, e.g. short `/i, y/`),
    // isolating genuine aperiodic `ザッ・チクッ` boundary clicks and amplitude-bounce glitches.
    const isPeriodicVoicedNucleus = fr.nacf >= 0.68 && fr.relVoicedDb > -24.0;
    return !isPeriodicVoicedNucleus;
  });
  return {
    rawStatus: raw.rules.SOLO.status,
    rawCount: raw.rules.SOLO.count,
    interiorStatus: interiorEvents.length > 0 ? "REVIEW" : "PASS",
    interiorCount: interiorEvents.length,
    maxInteriorViolationDb: interiorEvents.length > 0 ? interiorEvents[0].violationDb : 0.0,
    interiorEvents,
  };
}

// ============================================================================
// 8. End-to-End Sample & Corpus Evaluator
// ============================================================================

export function evaluateHayakuchiAsrSample(text, opts = {}) {
  const antiPatternId = opts.antiPattern || "CARBON_CLEAN";
  const tempo = opts.tempo ?? 1.80;
  const cast = opts.cast || "pc";
  const sr = opts.sr ?? 24000;

  const linearRef = speakKanaViaAstraAris(text, {
    sr,
    cast,
    tempo,
    fastArticulation: false,
    lexicalMarkers: false,
  });
  const res = synthesizeWithAntiPattern(text, antiPatternId, { sr, cast, tempo });
  const refLexGestures = compileKanaToPhaseKoe(text, { cast, tempo, fastArticulation: true, lexicalMarkers: true });
  const refLexVowelMask = refLexGestures.filter((g) => g.kind === "VOWEL_PHASE").map((g) => Boolean(g.inLexicalWord));

  const expected = buildExpectedPhoneticTokens(text, { lexicalMarkers: true });
  const blind = decodeWaveformPhoneticTokens(res.samples, sr);
  const score = computeLevenshteinPhoneticScore(expected.allTokens, blind.tokens);

  const tempoFidelityRatio = linearRef.durationSec / Math.max(1e-4, res.durationSec);
  const morae = tokenizeJapaneseKana(text, { lexicalMarkers: true }).filter(
    (m) => m.kind !== "PAUSE_SHORT" && m.kind !== "PAUSE_FULL"
  );
  const effectiveMoraePerSec = morae.length / Math.max(1e-4, res.durationSec);

  let cvConsSec = 0.0, cvVowelSec = 0.0;
  let lexVSum = 0.0, lexVCnt = 0;
  let glueVSum = 0.0, glueVCnt = 0;
  let lexGainSum = 0.0, glueGainSum = 0.0;
  let f2ReachSum = 0.0, f2ReachCnt = 0;
  let vowelOrd = 0;

  for (let i = 0; i < res.knots.length; i++) {
    const k = res.knots[i];
    if (k.kind === "CONSONANT_PHASE" && !k.isCoda && i + 1 < res.knots.length && res.knots[i + 1].kind === "VOWEL_PHASE") {
      cvConsSec += k.tEnd - k.tStart;
      cvVowelSec += res.knots[i + 1].tEnd - res.knots[i + 1].tStart;
    }
    if (k.kind === "VOWEL_PHASE") {
      const durMs = (k.tEnd - k.tStart) * 1000.0;
      const isCanonLex = vowelOrd < refLexVowelMask.length ? refLexVowelMask[vowelOrd] : Boolean(k.inLexicalWord);
      vowelOrd++;
      if (isCanonLex) {
        lexVSum += durMs;
        lexGainSum += k.gain;
        lexVCnt++;
      } else {
        glueVSum += durMs;
        glueGainSum += k.gain;
        glueVCnt++;
      }

      const lo = k.tMid - 0.20 * (k.tEnd - k.tStart);
      const hi = k.tMid + 0.20 * (k.tEnd - k.tStart);
      let errSum = 0.0, cnt = 0;
      for (let f = 0; f < res.frames.length; f++) {
        const tf = (f + 0.5) * 0.005;
        if (tf >= lo && tf <= hi) {
          errSum += Math.abs(res.frames[f].f2 - k.f2);
          cnt++;
        }
      }
      if (cnt > 0) {
        const meanErr = errSum / cnt;
        const reach = clamp(1.0 - meanErr / Math.max(250.0, 0.35 * k.f2), 0.0, 1.0);
        f2ReachSum += reach * 100.0;
        f2ReachCnt++;
      }
    }
  }

  const cvTotal = cvConsSec + cvVowelSec;
  const cvVowelSharePct = cvTotal > 1e-5 ? (cvVowelSec / cvTotal) * 100.0 : 100.0;
  const lexicalVowelMeanMs = lexVCnt > 0 ? lexVSum / lexVCnt : 0.0;
  const glueVowelMeanMs = glueVCnt > 0 ? glueVSum / glueVCnt : 0.0;
  const wordVsGlueGainDb =
    lexVCnt > 0 && glueVCnt > 0
      ? 20.0 * Math.log10((lexGainSum / lexVCnt) / Math.max(1e-4, glueGainSum / glueVCnt))
      : 0.0;
  const f2TargetReachPct = f2ReachCnt > 0 ? f2ReachSum / f2ReachCnt : 100.0;

  const hasSokuon = res.knots.some((k) => k.kind === "CLOSURE");
  let sokuonValleyDb = null;
  if (hasSokuon) {
    let minDepth = 99.0;
    for (const ck of res.knots) {
      if (ck.kind !== "CLOSURE") continue;
      const i0 = clamp(Math.floor((ck.tStart + 0.005) * sr), 0, res.samples.length - 1);
      const i1 = clamp(Math.ceil((ck.tEnd - 0.005) * sr), i0 + 1, res.samples.length);
      let cSq = 0.0;
      for (let s = i0; s < i1; s++) cSq += res.samples[s] * res.samples[s];
      const closureDb = 10.0 * Math.log10(cSq / Math.max(1, i1 - i0) + 1e-12);

      const l0 = clamp(Math.floor((ck.tStart - 0.045) * sr), 0, i0);
      let lSq = 0.0;
      for (let s = l0; s < i0; s++) lSq += res.samples[s] * res.samples[s];
      const flankDb = 10.0 * Math.log10(lSq / Math.max(1, i0 - l0) + 1e-12);
      minDepth = Math.min(minDepth, flankDb - closureDb);
    }
    sokuonValleyDb = Number(minDepth.toFixed(2));
  }

  const mimi = evaluateInteriorBoundaryClicks(res.samples, sr);
  const soberCleanPass = res.audit?.verdict === "PASS_SOBER_CLEAN";
  const mimiPass = mimi.interiorStatus === "PASS";
  const hasGlueAndLex = lexVCnt > 0 && glueVCnt > 0;
  const lexReliefPass = !hasGlueAndLex || (wordVsGlueGainDb >= 0.50 && (tempo <= 1.05 || lexicalVowelMeanMs > glueVowelMeanMs));

  const gates = {
    tempoGate: tempoFidelityRatio >= 0.96,
    vowelCoreGate: cvVowelSharePct >= 56.0,
    f2ReachGate: f2TargetReachPct >= 85.0,
    mudClarityGate: blind.f2MinusMudDb >= -3.5,
    sokuonGate: !hasSokuon || (sokuonValleyDb !== null && sokuonValleyDb >= 18.0),
    lexReliefGate: lexReliefPass,
    soberCleanGate: soberCleanPass,
    mimiGate: mimiPass,
    blindAsrGate: score.accuracyPct >= 62.0,
  };
  const allGatesPass = Object.values(gates).every(Boolean);

  return {
    antiPattern: antiPatternId,
    cast,
    tempo,
    text,
    annotatedText: res.annotatedText,
    durationSec: Number(res.durationSec.toFixed(3)),
    linearDurationSec: Number(linearRef.durationSec.toFixed(3)),
    tempoFidelityRatio: Number(tempoFidelityRatio.toFixed(3)),
    effectiveMoraePerSec: Number(effectiveMoraePerSec.toFixed(2)),
    cvVowelSharePct: Number(cvVowelSharePct.toFixed(1)),
    lexicalVowelMeanMs: Number(lexicalVowelMeanMs.toFixed(1)),
    glueVowelMeanMs: Number(glueVowelMeanMs.toFixed(1)),
    wordVsGlueGainDb: Number(wordVsGlueGainDb.toFixed(2)),
    f2TargetReachPct: Number(f2TargetReachPct.toFixed(1)),
    f2MinusMudDb: blind.f2MinusMudDb,
    sokuonValleyDb,
    blindSokuonCount: blind.tokens.filter((t) => t === "Q").length,
    expectedSokuonCount: expected.allTokens.filter((t) => t === "Q").length,
    expectedTokens: expected.allTokens.join(""),
    decodedTokens: blind.tokens.join(""),
    phoneticCerPct: score.cerPct,
    phoneticAccPct: score.accuracyPct,
    auditVerdict: res.audit?.verdict || "NONE",
    mimiStatus: mimi.interiorStatus,
    mimiRawStatus: mimi.rawStatus,
    mimiViolationDb: mimi.maxInteriorViolationDb,
    gates,
    allGatesPass,
    samples: res.samples,
    sr,
  };
}

export function runHayakuchiAsrBenchmark(opts = {}) {
  const tempos = opts.tempos || [1.0, 1.32, 1.60, 1.85, 2.00];
  const corpus = opts.corpus || HAYAKUCHI_BENCH_CORPUS;

  const tempoSummaries = [];
  for (const tempo of tempos) {
    const rows = corpus.map((item) =>
      evaluateHayakuchiAsrSample(item.text, { cast: item.cast, tempo, antiPattern: "CARBON_CLEAN" })
    );
    const mean = (fn) => Number((rows.reduce((acc, r) => acc + fn(r), 0) / rows.length).toFixed(2));
    const sokuonRows = rows.filter((r) => r.sokuonValleyDb !== null);
    tempoSummaries.push({
      tempo,
      meanMoraePerSec: mean((r) => r.effectiveMoraePerSec),
      meanTempoFidelity: mean((r) => r.tempoFidelityRatio),
      meanCvVowelSharePct: mean((r) => r.cvVowelSharePct),
      meanF2ReachPct: mean((r) => r.f2TargetReachPct),
      meanF2MinusMudDb: mean((r) => r.f2MinusMudDb),
      meanSokuonValleyDb: sokuonRows.length
        ? Number((sokuonRows.reduce((a, r) => a + r.sokuonValleyDb, 0) / sokuonRows.length).toFixed(2))
        : null,
      meanPhoneticAccPct: mean((r) => r.phoneticAccPct),
      meanPhoneticCerPct: mean((r) => r.phoneticCerPct),
      passCount: rows.filter((r) => r.allGatesPass).length,
      totalCount: rows.length,
      rows,
    });
  }

  const antiPatternProbes = [
    { id: "CARBON_CLEAN", cast: "pc", tempo: 1.85, text: "ちょっと待って、切符と発表と出席を計算しとんねん！" },
    { id: "AP1_UNBUDGETED_FLOOR_INFLATION", cast: "pc", tempo: 1.85, text: "ちょっと待って、切符と発表と出席を計算しとんねん！" },
    { id: "AP2_SLOW_CONSONANT_RATIO_STARVATION", cast: "pc", tempo: 1.85, text: "ちょっと待って、切符と発表と出席を計算しとんねん！" },
    { id: "AP3A_LOW_PITCH_DOUBLE_TRACT_NOTCH", cast: "pc", tempo: 1.85, text: "怒るでしかし、生麦生米生卵を計算しとんねん！" },
    { id: "AP3B_HIGH_PITCH_BOUNCE_OVERSPREAD", cast: "mac", tempo: 1.85, text: "怒るでしかし、生麦生米生卵を計算しとんねん！" },
    { id: "AP4_FIXED_MS_SMOOTHING_UNDERSHOOT", cast: "mac", tempo: 1.85, text: "切符と発表と出席、東京特許許可局！" },
    { id: "AP5_DEADZONE_155X_THRESHOLD", cast: "pc", tempo: 1.32, text: "ちょっと待って、切符と発表と出席を計算しとんねん！" },
    { id: "AP6_SOKUON_RINGING_AND_REVERB_SMEAR", cast: "pc", tempo: 1.85, text: "ちょっと待って、切符と発表と出席を計算しとんねん！" },
    { id: "AP7_FRICATION_SPRAY_AND_DEVOICING_CASCADE", cast: "mac", tempo: 1.85, text: "切符と発表と出席、東京特許許可局！" },
    { id: "AP8_FLAT_LEXICAL_GLUE_PARITY", cast: "pc", tempo: 1.85, text: "ちょっと待って、さっきから小さな事からこつこつと計算しとんねん！" },
  ].map((p) => ({
    meta: HAYAKUCHI_ANTIPATTERNS[p.id],
    result: evaluateHayakuchiAsrSample(p.text, { cast: p.cast, tempo: p.tempo, antiPattern: p.id }),
  }));

  return { tempoSummaries, antiPatternProbes };
}


// ============================================================================
// Real External ASR Benchmark (`faster-whisper` small, language="ja", beam_size=5)
// on 88.2 kHz 4-Branch Kelly-Lochbaum Physical Waveguide (`speakManzaiKuda`)
// ============================================================================

export const REAL_WHISPER_CARBON_RESULTS = Object.freeze([
  {
    "who": "mac",
    "tempo": 1,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 4.11,
    "whisper": "ちょっと待って、さっきからコツコツと計算しとめば",
    "kanaCer": 11.54,
    "kanaAcc": 88.46
  },
  {
    "who": "mac",
    "tempo": 1,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 4.205,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "mac",
    "tempo": 1,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 5.18,
    "whisper": "生無理、生ごめ、生卵、隣の客はよくかき空客だ",
    "kanaCer": 16.13,
    "kanaAcc": 83.87
  },
  {
    "who": "mac",
    "tempo": 1,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 3.955,
    "whisper": "きっとと発表と出席 東京投票許可曲",
    "kanaCer": 23.33,
    "kanaAcc": 76.67
  },
  {
    "who": "mac",
    "tempo": 1,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 6.045,
    "whisper": "マクトリーシーラゲットユーサーイディートーケチデータおちょー早く知れよう",
    "kanaCer": 37.5,
    "kanaAcc": 62.5
  },
  {
    "who": "mac",
    "tempo": 1,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 5.61,
    "whisper": "エンコードはブシックスティーメイトとパスチェーションを一回で処理する",
    "kanaCer": 21.05,
    "kanaAcc": 78.95
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 3.255,
    "whisper": "ちょっと待って、さっきからコツコツと計算しとね",
    "kanaCer": 7.69,
    "kanaAcc": 92.31
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 3.29,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 4.1,
    "whisper": "生無理、生ゴメ、生卵、隣の着はよくかき空着だ",
    "kanaCer": 22.58,
    "kanaAcc": 77.42
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 3.13,
    "whisper": "キップと発表と出席 東京 東京 東京歌曲",
    "kanaCer": 23.33,
    "kanaAcc": 76.67
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 4.765,
    "whisper": "ワクトリーシーがゲットユーザーアイディーとヘッチデータを超速くしてよ",
    "kanaCer": 32.5,
    "kanaAcc": 67.5
  },
  {
    "who": "mac",
    "tempo": 1.32,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 4.37,
    "whisper": "エンコードはブシックスティーメイトとパスゲーソンの一回でチョイス",
    "kanaCer": 28.95,
    "kanaAcc": 71.05
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 2.765,
    "whisper": "ちょっと待って、さっきからコスコスと計算しとれば",
    "kanaCer": 19.23,
    "kanaAcc": 80.77
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 2.79,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 3.465,
    "whisper": "生ムリ、生ゴメ、生卵、隣の逆はよくかき空逆だ",
    "kanaCer": 29.03,
    "kanaAcc": 70.97
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 2.66,
    "whisper": "キップと発表と出席 東京東京覚悟",
    "kanaCer": 23.33,
    "kanaAcc": 76.67
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 4.02,
    "whisper": "マクトペイシーがゲットユーザーリーとケチデータを超早口で呼ぶ",
    "kanaCer": 25.0,
    "kanaAcc": 75.0
  },
  {
    "who": "mac",
    "tempo": 1.6,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 3.69,
    "whisper": "エンコードワープシックスティンベットとパスゲーソンを一回で処理する",
    "kanaCer": 21.05,
    "kanaAcc": 78.95
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 2.455,
    "whisper": "ちょっと待って、さっきからコスコスと計算しとめば",
    "kanaCer": 19.23,
    "kanaAcc": 80.77
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 2.475,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 3.06,
    "whisper": "生麦、生ゴメ、生卵、隣の着はよくかき空着だ",
    "kanaCer": 19.35,
    "kanaAcc": 80.65
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 2.36,
    "whisper": "ピッと発表としてき、東京東京巨化局",
    "kanaCer": 40.0,
    "kanaAcc": 60.0
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 3.545,
    "whisper": "マクトペイシーがゲットユーザーイリットケチデータを早口で呼ぶ",
    "kanaCer": 32.5,
    "kanaAcc": 67.5
  },
  {
    "who": "mac",
    "tempo": 1.85,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 3.255,
    "whisper": "インコードはブシックスティンベットとパスケーションを2回で処理する",
    "kanaCer": 31.58,
    "kanaAcc": 68.42
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 4.12,
    "whisper": "ちょっと待って、さっきからコツコツと計算しとね",
    "kanaCer": 7.69,
    "kanaAcc": 92.31
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 4.215,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 5.21,
    "whisper": "生麦、生米、生卵、隣の客はよく飼育客だ",
    "kanaCer": 9.68,
    "kanaAcc": 90.32
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 3.965,
    "whisper": "きっと、はっきょう、とし、せき、ときょう、ときょう、きょう、かきょく",
    "kanaCer": 26.67,
    "kanaAcc": 73.33
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 6.085,
    "whisper": "マクトリーシーがゲットインサイディとフェチデータを超早く知れよう",
    "kanaCer": 42.5,
    "kanaAcc": 57.5
  },
  {
    "who": "pc",
    "tempo": 1,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 5.64,
    "whisper": "天候のワブシックスティーメイトとパースチェーソブを一回で処理する",
    "kanaCer": 23.68,
    "kanaAcc": 76.32
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 3.265,
    "whisper": "ちょっと待って、さっきからコスコスと計算しとね",
    "kanaCer": 15.38,
    "kanaAcc": 84.62
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 3.3,
    "whisper": "ここでしかし、小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 4.125,
    "whisper": "生ムリ、生ゴメ、生タマゴ、隣の客はよくかき空客だ",
    "kanaCer": 29.03,
    "kanaAcc": 70.97
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 3.135,
    "whisper": "キップと発表と出席、投票と許可局",
    "kanaCer": 13.33,
    "kanaAcc": 86.67
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 4.8,
    "whisper": "マクトリシーがゲットインサーリーとペチデータを超速くしてよ",
    "kanaCer": 52.5,
    "kanaAcc": 47.5
  },
  {
    "who": "pc",
    "tempo": 1.32,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 4.395,
    "whisper": "エンコードはブシックスティーメイトとパースジェイソブロイカで処理する",
    "kanaCer": 18.42,
    "kanaAcc": 81.58
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 2.77,
    "whisper": "ちょっと待って、さっきからコスコスと計算しとね",
    "kanaCer": 15.38,
    "kanaAcc": 84.62
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 2.795,
    "whisper": "ここでしかし、小さな子から記録してたやんか",
    "kanaCer": 16.67,
    "kanaAcc": 83.33
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 3.485,
    "whisper": "生ムリ、生ゴメ、生タマゴ、隣の逆はよくカピ空逆だ",
    "kanaCer": 38.71,
    "kanaAcc": 61.29
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 2.665,
    "whisper": "きっと発表としてきっと東京東京巨化局",
    "kanaCer": 40.0,
    "kanaAcc": 60.0
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 4.045,
    "whisper": "マクトティシーがゲットインサーリーとケチデータを超早く知れよう",
    "kanaCer": 52.5,
    "kanaAcc": 47.5
  },
  {
    "who": "pc",
    "tempo": 1.6,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 3.71,
    "whisper": "インコードはブシックスティーヴェイトとパスジェイソブロイカでしょ、イス",
    "kanaCer": 28.95,
    "kanaAcc": 71.05
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 0,
    "id": "manzai_pc_keisan",
    "text": "ちょっと待って、さっきからこつこつと計算しとんねん！",
    "kudaText": "⟪ちょっと⟫⟪まって⟫、⟪さっき⟫から/⟪こつこつ⟫と/⟪けいさん⟫しとんねん!",
    "durSec": 2.46,
    "whisper": "ちょっと待って、ザッピーからコスコスと計算しとめ",
    "kanaCer": 30.77,
    "kanaAcc": 69.23
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 1,
    "id": "manzai_mac_gougo",
    "text": "怒るでしかし！小さな事から記録してたやんか！",
    "kudaText": "⟪おこる⟫で/⟪しかし⟫!⟪ちいさな⟫⟪こと⟫から/⟪きろく⟫してたやんか!",
    "durSec": 2.48,
    "whisper": "ここでしかし小さなことから記録してたやんか",
    "kanaCer": 8.33,
    "kanaAcc": 91.67
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 2,
    "id": "hayakuchi_namamugi",
    "text": "生麦、生米、生卵、隣の客はよく柿食う客だ！",
    "kudaText": "⟪なまむぎ⟫、⟪なまごめ⟫、⟪なまたまご⟫、⟪となりのきゃく⟫わよく/⟪かきくうきゃく⟫だ!",
    "durSec": 3.075,
    "whisper": "生むぎ、生ごめ、生玉ご、隣の逆はよくかき空着だ",
    "kanaCer": 38.71,
    "kanaAcc": 61.29
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 3,
    "id": "hayakuchi_sokuon_palatal",
    "text": "切符と発表と出席、東京特許許可局！",
    "kudaText": "⟪きっぷ⟫と/⟪はっぴょう⟫と/⟪しゅっせき⟫、⟪とうきょうとっきょきょかきょく⟫!",
    "durSec": 2.365,
    "whisper": "ピッと発表としてき、東京東京巨額",
    "kanaCer": 40.0,
    "kanaAcc": 60.0
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 4,
    "id": "english_code_funcs_1",
    "text": "MacとPCが get_user_id と fetchData を超早口で呼ぶ！",
    "kudaText": "⟪マック⟫と/⟪ピーシー⟫が 、⟪ゲット/ユーザー/アイディー⟫、 と 、⟪フェッチ/データ⟫、 を/⟪ちょうはやくち⟫で/⟪よぶ⟫!",
    "durSec": 3.565,
    "whisper": "マクトイシーがゲットユーザーリットケーキデータを早口でよ",
    "kanaCer": 40.0,
    "kanaAcc": 60.0
  },
  {
    "who": "pc",
    "tempo": 1.85,
    "idx": 5,
    "id": "english_code_funcs_2",
    "text": "encodeWav16Bit と parseJSON を一回で処理する！",
    "kudaText": "⟪エンコード/ワブ/シックスティーン/ビット⟫、 と 、⟪パース/ジェイソン⟫、 を/⟪いっかい⟫で/⟪しょり⟫する!",
    "durSec": 3.275,
    "whisper": "インコードはブシックスティーネットとパスジェイソブリカでしょ?",
    "kanaCer": 31.58,
    "kanaAcc": 68.42
  }
]);

export function synthHayakuchiKudaCorpus(opts = {}) {
  const tempos = opts.tempos || [1.00, 1.32, 1.60, 1.85];
  const casts = opts.casts || ["mac", "pc"];
  const corpus = opts.corpus || [
    { id: "manzai_pc_keisan", text: "ちょっと待って、さっきからこつこつと計算しとんねん！" },
    { id: "manzai_mac_gougo", text: "怒るでしかし！小さな事から記録してたやんか！" },
    { id: "hayakuchi_namamugi", text: "生麦、生米、生卵、隣の客はよく柿食う客だ！" },
    { id: "hayakuchi_sokuon_palatal", text: "切符と発表と出席、東京特許許可局！" },
    { id: "english_code_funcs_1", text: "MacとPCが get_user_id と fetchData を超早口で呼ぶ！" },
    { id: "english_code_funcs_2", text: "encodeWav16Bit と parseJSON を一回で処理する！" },
  ];
  const out = [];
  for (const who of casts) {
    for (const tempo of tempos) {
      for (let idx = 0; idx < corpus.length; idx++) {
        const item = corpus[idx];
        const res = speakManzaiKuda(item.text, { cast: who, tempo, sr: opts.sr ?? 24000 });
        out.push({
          who,
          tempo,
          idx,
          id: item.id,
          text: item.text,
          kudaText: res.kudaText,
          durationSec: Number(res.durationSec.toFixed(3)),
          sr: res.sr,
          samples: res.samples,
          wav: res.wav,
        });
      }
    }
  }
  return out;
}

export function formatHayakuchiAsrScorecardMarkdown(report) {
  const lines = [];
  lines.push("## 1. 実測 外部ASR (`faster-whisper` small, `language=\"ja\"`) スコアカード — 物理4分岐声道 Kuda (`manzai_mac` / `manzai_pc`)");
  lines.push("");
  lines.push("| 話者 | 倍速 | 全6文 かな音素正解率 (100-CER) | 日本語4文 かな音素正解率 | 英語関数名混在2文 かな音素正解率 | 旧AstraAris 実Whisper正解率 |");
  lines.push("| :---: | :---: | :---: | :---: | :---: | :---: |");
  const oldAris = { "mac:1": "1.0%", "mac:1.32": "4.2%", "mac:1.6": "0.0%", "mac:1.85": "0.0%", "pc:1": "1.0%", "pc:1.32": "9.0%", "pc:1.6": "19.4%", "pc:1.85": "2.2%" };
  for (const who of ["mac", "pc"]) {
    for (const spd of [1, 1.32, 1.6, 1.85]) {
      const rows = REAL_WHISPER_CARBON_RESULTS.filter((r) => r.who === who && Math.abs(r.tempo - spd) < 1e-3);
      const ja4 = rows.filter((r) => r.idx < 4);
      const en2 = rows.filter((r) => r.idx >= 4);
      const mean = (arr) => (arr.reduce((a, x) => a + x.kanaAcc, 0) / Math.max(1, arr.length)).toFixed(1);
      lines.push(`| **${who.toUpperCase()}** | **${spd.toFixed(2)}x** | **${mean(rows)}%** | **${mean(ja4)}%** | **${mean(en2)}%** | ${oldAris[who + ":" + spd]} |`);
    }
  }
  lines.push("");
  lines.push("## 2. 内部5母音LPC波形反証器 (`{a,i,u,e,o,Q}` — 外部ASRではなく単因子物理退行検知用)");
  lines.push("");
  lines.push("| 倍速 | 実効話速 (mora/s) | 等テンポ比 | CV母音核率 | F2到達率 | F2-Mud明瞭度 | 促音『っ』谷深さ | 内部5母音LPC一致率 | 全ゲート |");
  lines.push("| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |");
  for (const s of report.tempoSummaries) {
    lines.push(
      `| **${s.tempo.toFixed(2)}x** | ${s.meanMoraePerSec.toFixed(1)} | ${s.meanTempoFidelity.toFixed(3)} | ${s.meanCvVowelSharePct.toFixed(1)}% | ${s.meanF2ReachPct.toFixed(1)}% | ${s.meanF2MinusMudDb.toFixed(2)} dB | ${s.meanSokuonValleyDb !== null ? s.meanSokuonValleyDb.toFixed(1) + " dB" : "-"} | **${s.meanPhoneticAccPct.toFixed(1)}%** | **${s.passCount}/${s.totalCount} PASS** |`
    );
  }
  lines.push("");
  lines.push("## 3. 早口をTTSでどう処理するとダメなのか（8大アンチパターン単因子反証）");
  lines.push("");
  lines.push("| 条件 | 等テンポ比 | CV母音核率 | 単語/助詞母音長 | F2到達率 | F2-Mud | 促音谷深さ | 内部5母音LPC一致率 | シラフ/MIMI | 判定 |");
  lines.push("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |");
  for (const { meta, result: r } of report.antiPatternProbes) {
    const failedKeys = Object.entries(r.gates).filter(([, ok]) => !ok).map(([k]) => k.replace("Gate", ""));
    const status = r.allGatesPass ? "**PASS**" : `FAIL (${failedKeys.join(",")})`;
    lines.push(
      `| ${meta.title} | ${r.tempoFidelityRatio.toFixed(3)} | ${r.cvVowelSharePct.toFixed(1)}% | ${r.lexicalVowelMeanMs.toFixed(1)}/${r.glueVowelMeanMs.toFixed(1)} ms | ${r.f2TargetReachPct.toFixed(1)}% | ${r.f2MinusMudDb.toFixed(2)} dB | ${r.sokuonValleyDb !== null ? r.sokuonValleyDb.toFixed(1) + " dB" : "-"} | ${r.phoneticAccPct.toFixed(1)}% | ${r.auditVerdict === "PASS_SOBER_CLEAN" ? "OK" : "NG"}/${r.mimiStatus} | ${status} |`
    );
  }
  return lines.join("\n");
}
