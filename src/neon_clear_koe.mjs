/**
 * src/neon_clear_koe.mjs — Neon ブランチ: 「クリアボイスの正体」KOE1 (52 B/10 ms) 解析＆シェーダ
 *
 * 波形やニューラル重みではなく、KOE1 52バイト/フレーム空間の4条件でクリアボイスを記述・計測・変換する：
 *   1. clearMarginDb : 有声コア (0.3–2.5 kHz) と低域非周期ノイズ (<2 kHz) の dB 差（澄みマージン）
 *   2. voicedSlopeDb : 有声高域 (>3 kHz) と有声コア (0.3–2.5 kHz) の傾斜（金属ブザー抑制）
 *   3. silkDomeDb    : 3.0–6.5 kHz シルク窓と超高域 (>7.2 kHz) の差（ジャリつき無しの空気感）
 *   4. airSyncCosine : 有声エネルギーと高域シルクのフレーム間変化同期（Link 01 の KOE1 版）
 */

import {
  KOE_MAGIC,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  FRAME_BYTES,
  HEADER_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  encodeWavToKoe,
  parseKoeBytes,
  renderKoeToWav,
} from "../concepts/koe-script/src/koe_codec.mjs";
import { resolveMetaKoe, renderMetaKoeToWav } from "../concepts/koe-meta/src/meta_koe.mjs";
import { synthKarui } from "./engines/karui.mjs";

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function dbToQ(db) {
  const q = Math.round((db - DB_FLOOR) / DB_STEP);
  return q < 0 ? 0 : q > 255 ? 255 : q;
}

function avg(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

/**
 * KOE1 バイナリから「クリアボイスの4指標」を抽出する。
 */
export function analyzeClearVoiceKoe(koeBytes) {
  const parsed = parseKoeBytes(koeBytes);
  const { frames, version } = parsed;
  const sampleRate = parsed.sr ?? parsed.sampleRate;
  const hopSamples = parsed.hop ?? parsed.hopSamples;
  const voicedFrames = frames.filter((f) => f.f0 > 60);

  const meanVoicedDb = new Float64Array(N_VOICED_ERB);
  const meanAirDb = new Float64Array(N_AIR_ERB);
  let shimSum = 0;

  // フレームごとの有声コア平均 dB と高域シルク平均 dB（同期コサイン用）
  const vTraj = [];
  const aTraj = [];

  for (const f of voicedFrames) {
    let vcSum = 0, vcCnt = 0;
    let asSum = 0, asCnt = 0;
    for (let i = 0; i < N_VOICED_ERB; i++) {
      const db = f.voicedDb[i];
      meanVoicedDb[i] += db;
      const hz = VOICED_HZ_GRID[i];
      if (hz >= 300 && hz <= 2500) { vcSum += db; vcCnt++; }
    }
    for (let i = 0; i < N_AIR_ERB; i++) {
      const db = f.airBinDb[i];
      meanAirDb[i] += db;
      const hz = AIR_HZ_GRID[i];
      if (hz >= 2600 && hz <= 7200) { asSum += db; asCnt++; }
    }
    vTraj.push(vcSum / Math.max(1, vcCnt));
    aTraj.push(asSum / Math.max(1, asCnt));
    shimSum += f.shimmer;
  }

  const nv = Math.max(1, voicedFrames.length);
  for (let i = 0; i < N_VOICED_ERB; i++) meanVoicedDb[i] /= nv;
  for (let i = 0; i < N_AIR_ERB; i++) meanAirDb[i] /= nv;
  const shimmerMean = shimSum / nv;

  const coreV = [], upperV = [];
  for (let i = 0; i < N_VOICED_ERB; i++) {
    const hz = VOICED_HZ_GRID[i];
    if (hz >= 300 && hz <= 2500) coreV.push(meanVoicedDb[i]);
    else if (hz > 3000) upperV.push(meanVoicedDb[i]);
  }
  const lowA = [], silkA = [], hiA = [];
  for (let i = 0; i < N_AIR_ERB; i++) {
    const hz = AIR_HZ_GRID[i];
    if (hz < 2000) lowA.push(meanAirDb[i]);
    else if (hz <= 7200) silkA.push(meanAirDb[i]);
    else hiA.push(meanAirDb[i]);
  }

  const voicedCoreDb = avg(coreV);
  const voicedUpperDb = avg(upperV);
  const airLowDb = avg(lowA);
  const airSilkDb = avg(silkA);
  const airHiDb = avg(hiA);

  const clearMarginDb = voicedCoreDb - airLowDb;
  const voicedSlopeDb = voicedUpperDb - voicedCoreDb;
  const silkDomeDb = airSilkDb - airHiDb;

  // 1階差分コサイン類似度（有声コアと高域シルクが一緒に呼吸しているか）
  let dot = 0, n1 = 0, n2 = 0;
  for (let i = 1; i < vTraj.length; i++) {
    const dv = vTraj[i] - vTraj[i - 1];
    const da = aTraj[i] - aTraj[i - 1];
    dot += dv * da;
    n1 += dv * dv;
    n2 += da * da;
  }
  const airSyncCosine = (n1 > 1e-9 && n2 > 1e-9) ? dot / Math.sqrt(n1 * n2) : 0;

  // クリア度スコア（0..100%）
  const marginScore = clamp((clearMarginDb - 8) / 16, 0, 1);
  const slopeScore = clamp(1 - Math.abs(voicedSlopeDb - (-28)) / 18, 0, 1);
  const shimScore = clamp(1 - (shimmerMean - 0.05) / 0.35, 0, 1);
  const clearVoiceScorePct = Math.round((0.50 * marginScore + 0.30 * slopeScore + 0.20 * shimScore) * 1000) / 10;

  return {
    version,
    sampleRate,
    hopSamples,
    byteLength: koeBytes.byteLength,
    totalFrames: frames.length,
    voicedFrames: voicedFrames.length,
    voicedCoreDb: Number(voicedCoreDb.toFixed(2)),
    voicedUpperDb: Number(voicedUpperDb.toFixed(2)),
    voicedSlopeDb: Number(voicedSlopeDb.toFixed(2)),
    airLowDb: Number(airLowDb.toFixed(2)),
    airSilkDb: Number(airSilkDb.toFixed(2)),
    airHiDb: Number(airHiDb.toFixed(2)),
    clearMarginDb: Number(clearMarginDb.toFixed(2)),
    silkDomeDb: Number(silkDomeDb.toFixed(2)),
    airSyncCosine: Number(airSyncCosine.toFixed(3)),
    shimmerMean: Number(shimmerMean.toFixed(4)),
    clearVoiceScorePct,
    isClearVoice: clearMarginDb >= 18.0 && voicedSlopeDb <= -18.0,
  };
}

/**
 * 波形に一切戻さず、KOE1 バイト列を直接「クリアボイス化」する Neon シェーダ (.koe -> .koe)。
 *   - 有声フレームの低域 (<2 kHz) 非周期濁りを掃く (lowAirCutDb)
 *   - 3.0–6.5 kHz に有声コア連動のシルク窓をそっと置く (silkTargetOffsetDb)
 *   - >7.2 kHz の超高域ジャリつきをロールオフする (hiAirCutDb)
 *   - shimmer を穏やかに整える (shimmerScale)
 */
export function applyClearVoiceKoeShader(koeBytes, opts = {}) {
  const lowAirCutDb = opts.lowAirCutDb ?? 14.0;
  const hiAirCutDb = opts.hiAirCutDb ?? 6.0;
  const silkFloorOffsetDb = opts.silkFloorOffsetDb ?? -22.0; // 有声コアに対するシルク窓の下限
  const shimmerScale = opts.shimmerScale ?? 0.65;

  const src = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  const out = new Uint8Array(src);
  const parsed = parseKoeBytes(src);

  for (let fi = 0; fi < parsed.frames.length; fi++) {
    const f = parsed.frames[fi];
    const baseOff = HEADER_BYTES + fi * FRAME_BYTES;
    if (f.f0 <= 60) continue; // 無声子音・ポーズはそのまま尊重

    // shimmer を穏やかに
    const shimOff = baseOff + 3;
    out[shimOff] = Math.round(clamp(out[shimOff] * shimmerScale, 0, 255));

    // 有声コア平均 dB を取得（シルク窓を有声包絡に同期させるため）
    let coreSum = 0, coreCnt = 0;
    for (let i = 0; i < N_VOICED_ERB; i++) {
      const hz = VOICED_HZ_GRID[i];
      if (hz >= 300 && hz <= 2500) { coreSum += f.voicedDb[i]; coreCnt++; }
    }
    const coreDb = coreSum / Math.max(1, coreCnt);

    // airErb[12] を直接編集
    const airBase = baseOff + 2 + 1 + 1 + N_VOICED_ERB + N_LOW_PHASE;
    for (let i = 0; i < N_AIR_ERB; i++) {
      const hz = AIR_HZ_GRID[i];
      let db = f.airBinDb[i];
      if (hz < 2000) {
        // コア帯域の濁りを掃く
        db -= lowAirCutDb;
      } else if (hz <= 6800) {
        // 3–6.5 kHz シルク窓を有声コアに同期させて柔らかく整える
        const targetSilk = coreDb + silkFloorOffsetDb;
        db = 0.55 * db + 0.45 * targetSilk;
      } else {
        // 超高域のジャリつきを落とす
        db -= hiAirCutDb;
      }
      out[airBase + i] = dbToQ(clamp(db, DB_FLOOR, 32.0));
    }
  }

  return out;
}

/**
 * テキストを karui で合成して KOE1 (.koe) にエンコードし、クリアボイス解剖レポートと併せて返す。
 */
export function encodeKaruiToKoe(text, opts = {}) {
  const synth = synthKarui(text, opts);
  const koeBytes = encodeWavToKoe(synth.samples, synth.sr);
  const analysis = analyzeClearVoiceKoe(koeBytes);
  return {
    koeBytes,
    analysis,
    sr: synth.sr,
    samples: synth.samples,
    magic: KOE_MAGIC,
  };
}

export { resolveMetaKoe, renderMetaKoeToWav, renderKoeToWav, encodeWavToKoe, parseKoeBytes };
