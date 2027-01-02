/**
 * src/ear_sindy.mjs — Ear-SINDy / 耳のSINDy
 *
 * Newborn-style Japanese phone recognizer:
 *   1. Enumerate a large library of individually readable auditory/physical
 *      candidate features from Jidou's 24-ERB front end.
 *   2. Let sparse multinomial regression prune the library on training data.
 *   3. Decode with a duration-constrained Viterbi (no word dictionary, no N-gram).
 *
 * This is a glass-box learned model. The serialized weights are not 0 B.
 * Held-out sentences are never read by this module.
 */

import {
  ERB_BANK,
  JIDOU_CANON_PHONES,
  JIDOU_HOP_SAMPLES,
  JIDOU_N_ERB,
  JIDOU_SR,
  extractJidouFrontend,
  phonesToHiragana,
} from "./mimi_jidou.mjs";

export const EAR_SINDY_VERSION = "0.1.0";
export const EAR_SINDY_FRAME_MS = 10;

const NP2DB = 4.342944819;
const WINDOWS = [1, 2, 3, 4, 5, 8, 10, 16]; // 10–160 ms
const OFFSETS = [-8, -4, -2, -1, 0, 1, 2, 4];
const RATIO_WINDOWS = [1, 3, 5, 8];
const RATIO_OFFSETS = [-4, -1, 0, 2];
const GROUP_WINDOWS = [1, 3, 5, 8, 16];
const GROUP_OFFSETS = [-4, -2, 0, 2, 4];
const AUX_WINDOWS = [1, 3, 5, 8, 16];
const AUX_OFFSETS = [-4, -1, 0, 2];
const PEAK_WINDOWS = [1, 3, 5, 8, 16];
const PEAK_OFFSETS = [-4, 0, 2, 4];

const BAND_GROUPS = [
  { id: "lo", lo: 0, hi: 3, ja: "低域 144–317 Hz", en: "low 144–317 Hz" },
  { id: "f1", lo: 4, hi: 8, ja: "F1帯 391–801 Hz", en: "F1 391–801 Hz" },
  { id: "mid", lo: 9, hi: 14, ja: "中域 940–1974 Hz", en: "mid 940–1974 Hz" },
  { id: "f2", lo: 10, hi: 16, ja: "F2帯 1098–2610 Hz", en: "F2 1098–2610 Hz" },
  { id: "hi", lo: 17, hi: 21, ja: "高域 2994–5123 Hz", en: "high 2994–5123 Hz" },
  { id: "sib", lo: 18, hi: 23, ja: "歯擦 3430–6668 Hz", en: "sibilant 3430–6668 Hz" },
  { id: "burst", lo: 19, hi: 22, ja: "破裂 3924–5846 Hz", en: "burst 3924–5846 Hz" },
  { id: "nas", lo: 0, hi: 2, ja: "鼻音マ murmur 144–252 Hz", en: "nasal murmur 144–252 Hz" },
];

const AUX_CHANNELS = [
  { id: "harm", ja: "調波性", en: "harmonicity" },
  { id: "zcr", ja: "零交差率", en: "zero-crossing rate" },
  { id: "flux", ja: "スペクトルフラックス", en: "spectral flux" },
  { id: "burst", ja: "高域バースト", en: "high-band burst" },
  { id: "hiRatio", ja: "高域エネルギー比", en: "high-band energy ratio" },
  { id: "nasalRatio", ja: "鼻音比", en: "nasal ratio" },
  { id: "pSp", ja: "発話存在", en: "speech presence" },
  { id: "f0", ja: "正規化F0", en: "normalized F0" },
  { id: "relDb", ja: "相対レベル", en: "relative level" },
  { id: "dip", ja: "局所エネルギー谷", en: "local energy dip" },
];

export const EAR_SINDY_PHONES = Object.freeze(
  Object.keys(JIDOU_CANON_PHONES).filter((p) => p !== "pau")
);

const VOWELS = new Set(["a", "i", "u", "e", "o"]);
const CONSONANTS = new Set([
  "k", "ky", "g", "gy", "s", "sh", "z", "j", "t", "ch", "ts", "d",
  "n", "ny", "h", "hy", "f", "b", "by", "p", "py", "m", "my", "y", "r", "w",
]);

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

function hzLabel(b) {
  return Math.round(ERB_BANK.centerHz[b]);
}

function bandJa(b) {
  return `ERB${b}(${hzLabel(b)} Hz)`;
}

function bandEn(b) {
  return `ERB ${b} (${hzLabel(b)} Hz)`;
}

function offsetJa(off) {
  if (off === 0) return "現フレーム";
  if (off < 0) return `${-off * 10} ms前`;
  return `${off * 10} ms後`;
}

function offsetEn(off) {
  if (off === 0) return "current frame";
  if (off < 0) return `${-off * 10} ms earlier`;
  return `${off * 10} ms later`;
}

function opJa(op) {
  return { level: "平均レベル", slope: "傾き", rise: "上昇量", fall: "下降量" }[op] || op;
}

function opEn(op) {
  return { level: "mean level", slope: "slope", rise: "rise", fall: "fall" }[op] || op;
}

function pushCand(lib, spec) {
  spec.id = lib.length;
  lib.push(spec);
}

/**
 * Enumerate the unreadably large candidate library.
 * Each entry is one readable auditory/physical feature.
 */
export function buildEarSindyLibrary() {
  const lib = [];

  for (let b = 0; b < JIDOU_N_ERB; b++) {
    for (const w of WINDOWS) {
      for (const off of OFFSETS) {
        for (const op of ["level", "slope", "rise", "fall"]) {
          const winMs = w * 10;
          pushCand(lib, {
            kind: "band",
            band: b,
            window: w,
            offset: off,
            op,
            ja: `${bandJa(b)}帯のエネルギーが${offsetJa(off)}の${winMs} ms窓で${opJa(op)}`,
            en: `${bandEn(b)} energy ${opEn(op)} over ${winMs} ms at ${offsetEn(off)}`,
          });
        }
      }
    }
  }

  const ratioPairs = [];
  for (let b = 0; b < JIDOU_N_ERB - 1; b++) ratioPairs.push([b, b + 1]);
  for (let b = 0; b < JIDOU_N_ERB - 3; b++) ratioPairs.push([b, b + 3]);
  for (const [b1, b2] of ratioPairs) {
    for (const w of RATIO_WINDOWS) {
      for (const off of RATIO_OFFSETS) {
        for (const op of ["level", "slope"]) {
          const winMs = w * 10;
          pushCand(lib, {
            kind: "ratio",
            band: b1,
            band2: b2,
            window: w,
            offset: off,
            op,
            ja: `${bandJa(b1)}対${bandJa(b2)}の比が${offsetJa(off)}の${winMs} ms窓で${opJa(op)}`,
            en: `${bandEn(b1)} vs ${bandEn(b2)} ratio ${opEn(op)} over ${winMs} ms at ${offsetEn(off)}`,
          });
        }
      }
    }
  }

  for (const g of BAND_GROUPS) {
    for (const w of GROUP_WINDOWS) {
      for (const off of GROUP_OFFSETS) {
        for (const op of ["level", "slope", "rise", "fall"]) {
          const winMs = w * 10;
          pushCand(lib, {
            kind: "group",
            group: g.id,
            lo: g.lo,
            hi: g.hi,
            window: w,
            offset: off,
            op,
            ja: `${g.ja}のエネルギーが${offsetJa(off)}の${winMs} ms窓で${opJa(op)}`,
            en: `${g.en} energy ${opEn(op)} over ${winMs} ms at ${offsetEn(off)}`,
          });
        }
      }
    }
  }

  for (const ch of AUX_CHANNELS) {
    for (const w of AUX_WINDOWS) {
      for (const off of AUX_OFFSETS) {
        for (const op of ["level", "slope", "rise"]) {
          const winMs = w * 10;
          pushCand(lib, {
            kind: "aux",
            channel: ch.id,
            window: w,
            offset: off,
            op,
            ja: `${ch.ja}が${offsetJa(off)}の${winMs} ms窓で${opJa(op)}`,
            en: `${ch.en} ${opEn(op)} over ${winMs} ms at ${offsetEn(off)}`,
          });
        }
      }
    }
  }

  for (const w of PEAK_WINDOWS) {
    for (const off of PEAK_OFFSETS) {
      const winMs = w * 10;
      pushCand(lib, {
        kind: "peak",
        window: w,
        offset: off,
        op: "peak",
        ja: `${offsetJa(off)}の${winMs} ms窓で最も強いERB帯の位置`,
        en: `peak ERB-band index over ${winMs} ms at ${offsetEn(off)}`,
      });
      pushCand(lib, {
        kind: "peakHz",
        window: w,
        offset: off,
        op: "peakHz",
        ja: `${offsetJa(off)}の${winMs} ms窓で最も強い帯域の中心周波数`,
        en: `peak-band center frequency over ${winMs} ms at ${offsetEn(off)}`,
      });
    }
  }

  const locusBands = [4, 8, 12, 16, 20];
  for (const b of locusBands) {
    for (let b2 = 0; b2 < JIDOU_N_ERB; b2++) {
      if (b2 === b) continue;
      for (const w of [3, 5, 8]) {
        for (const off of [-2, 0, 2]) {
          pushCand(lib, {
            kind: "ratio",
            band: b,
            band2: b2,
            window: w,
            offset: off,
            op: "level",
            ja: `${bandJa(b)}対${bandJa(b2)}の比が${offsetJa(off)}の${w * 10} ms窓で平均レベル`,
            en: `${bandEn(b)} vs ${bandEn(b2)} ratio mean over ${w * 10} ms at ${offsetEn(off)}`,
          });
        }
      }
    }
  }

  pushCand(lib, {
    kind: "bias",
    op: "bias",
    ja: "定数項",
    en: "bias",
  });

  return lib;
}

let _LIB = null;
export function getEarSindyLibrary() {
  if (!_LIB) _LIB = buildEarSindyLibrary();
  return _LIB;
}

function prefix1(seq) {
  const T = seq.length;
  const ps = new Float64Array(T + 1);
  for (let t = 0; t < T; t++) ps[t + 1] = ps[t] + seq[t];
  return ps;
}

function windowMean(ps, t0, t1) {
  const a = Math.max(0, t0);
  const b = Math.min(ps.length - 2, t1);
  if (b < a) return 0;
  return (ps[b + 1] - ps[a]) / (b - a + 1);
}

function windowSlope(seq, t0, t1) {
  const a = Math.max(0, t0);
  const b = Math.min(seq.length - 1, t1);
  const n = b - a + 1;
  if (n <= 1) return 0;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const x = i;
    const y = seq[a + i];
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const den = n * sxx - sx * sx;
  return den === 0 ? 0 : (n * sxy - sx * sy) / den;
}

function groupMeanRow(erbDb, lo, hi) {
  let s = 0;
  for (let b = lo; b <= hi; b++) s += erbDb[b];
  return s / (hi - lo + 1);
}

/**
 * Reuse Jidou's DSP front end and pack a compact trajectory for the library.
 */
export function extractEarSindyTrajectory(samples, sr = JIDOU_SR) {
  const fe = extractJidouFrontend(samples, sr, { forceAnalyze: true });
  const T = fe.frames.length;
  const erbDb = new Array(T);
  const aux = {
    harm: new Float64Array(T),
    zcr: new Float64Array(T),
    flux: new Float64Array(T),
    burst: new Float64Array(T),
    hiRatio: new Float64Array(T),
    nasalRatio: new Float64Array(T),
    pSp: new Float64Array(T),
    f0: new Float64Array(T),
    relDb: new Float64Array(T),
    dip: new Float64Array(T),
  };
  const groups = {};
  for (const g of BAND_GROUPS) groups[g.id] = new Float64Array(T);
  const peakIdx = new Float64Array(T);
  const peakHz = new Float64Array(T);
  const medianF0 = fe.medianF0Hz || 175;

  for (let t = 0; t < T; t++) {
    const fr = fe.frames[t];
    const row = new Float64Array(JIDOU_N_ERB);
    let bestB = 0;
    let bestV = -1e18;
    for (let b = 0; b < JIDOU_N_ERB; b++) {
      const db = fr.erb[b] * NP2DB;
      row[b] = db;
      if (db > bestV) {
        bestV = db;
        bestB = b;
      }
    }
    erbDb[t] = row;
    peakIdx[t] = bestB;
    peakHz[t] = ERB_BANK.centerHz[bestB];
    aux.harm[t] = fr.harm;
    aux.zcr[t] = fr.zcr;
    aux.flux[t] = fr.flux;
    aux.burst[t] = fr.burst;
    aux.hiRatio[t] = fr.hiRatio;
    aux.nasalRatio[t] = fr.nasalRatio;
    aux.pSp[t] = fr.pSp;
    aux.f0[t] = fr.f0Hz > 0 ? Math.log2(fr.f0Hz / medianF0) : -1;
    aux.relDb[t] = fr.relDb;
    aux.dip[t] = fr.localDipDb;
    for (const g of BAND_GROUPS) groups[g.id][t] = groupMeanRow(row, g.lo, g.hi);
  }

  const bandPrefix = [];
  for (let b = 0; b < JIDOU_N_ERB; b++) {
    const seq = new Float64Array(T);
    for (let t = 0; t < T; t++) seq[t] = erbDb[t][b];
    bandPrefix.push({ seq, ps: prefix1(seq) });
  }
  const groupPrefix = {};
  for (const g of BAND_GROUPS) groupPrefix[g.id] = { seq: groups[g.id], ps: prefix1(groups[g.id]) };
  const auxPrefix = {};
  for (const ch of AUX_CHANNELS) auxPrefix[ch.id] = { seq: aux[ch.id], ps: prefix1(aux[ch.id]) };

  const ratioPrefix = new Map();
  const ratioPairs = [];
  for (let b = 0; b < JIDOU_N_ERB - 1; b++) ratioPairs.push([b, b + 1]);
  for (let b = 0; b < JIDOU_N_ERB - 3; b++) ratioPairs.push([b, b + 3]);
  const locusBands = [4, 8, 12, 16, 20];
  for (const b of locusBands) {
    for (let b2 = 0; b2 < JIDOU_N_ERB; b2++) {
      if (b2 !== b) ratioPairs.push([b, b2]);
    }
  }
  for (const [b1, b2] of ratioPairs) {
    const key = `${b1}:${b2}`;
    if (ratioPrefix.has(key)) continue;
    const seq = new Float64Array(T);
    for (let t = 0; t < T; t++) seq[t] = bandPrefix[b1].seq[t] - bandPrefix[b2].seq[t];
    ratioPrefix.set(key, { seq, ps: prefix1(seq) });
  }

  return {
    hasSpeech: fe.hasSpeech,
    numFrames: T,
    hopSamples: fe.hopSamples ?? JIDOU_HOP_SAMPLES,
    medianF0Hz: medianF0,
    frontend: fe,
    erbDb,
    bandPrefix,
    groupPrefix,
    auxPrefix,
    ratioPrefix,
    peakIdx,
    peakHz,
    peakIdxPrefix: { seq: peakIdx, ps: prefix1(peakIdx) },
    peakHzPrefix: { seq: peakHz, ps: prefix1(peakHz) },
    pSp: aux.pSp,
  };
}

function applyOp(seq, ps, t, window, offset, op) {
  const center = t + offset;
  const t1 = center;
  const t0 = center - window + 1;
  if (op === "level") return windowMean(ps, t0, t1);
  if (op === "slope") return windowSlope(seq, t0, t1);
  const now = windowMean(ps, t0, t1);
  const past = windowMean(ps, t0 - window, t1 - window);
  if (op === "rise") return Math.max(0, now - past);
  if (op === "fall") return Math.max(0, past - now);
  return now;
}

export function evalEarSindyCandidate(traj, cand, t) {
  if (cand.kind === "bias") return 1;
  if (cand.kind === "band") {
    const bp = traj.bandPrefix[cand.band];
    return applyOp(bp.seq, bp.ps, t, cand.window, cand.offset, cand.op);
  }
  if (cand.kind === "ratio") {
    const rp = traj.ratioPrefix.get(`${cand.band}:${cand.band2}`);
    if (!rp) return 0;
    return applyOp(rp.seq, rp.ps, t, cand.window, cand.offset, cand.op);
  }
  if (cand.kind === "group") {
    const gp = traj.groupPrefix[cand.group];
    return applyOp(gp.seq, gp.ps, t, cand.window, cand.offset, cand.op);
  }
  if (cand.kind === "aux") {
    const ap = traj.auxPrefix[cand.channel];
    return applyOp(ap.seq, ap.ps, t, cand.window, cand.offset, cand.op);
  }
  if (cand.kind === "peak") {
    const pk = traj.peakIdxPrefix;
    return applyOp(pk.seq, pk.ps, t, cand.window, cand.offset, "level");
  }
  if (cand.kind === "peakHz") {
    const pk = traj.peakHzPrefix;
    return applyOp(pk.seq, pk.ps, t, cand.window, cand.offset, "level");
  }
  return 0;
}

export function computeEarSindyFeatureRow(traj, library, t, indices = null) {
  const ids = indices || library.map((_, i) => i);
  const row = new Float64Array(ids.length);
  for (let k = 0; k < ids.length; k++) {
    row[k] = evalEarSindyCandidate(traj, library[ids[k]], t);
  }
  return row;
}

export function computeEarSindyFeatureMatrix(traj, library, indices = null) {
  const ids = indices || library.map((_, i) => i);
  const T = traj.numFrames;
  const P = ids.length;
  const X = new Float64Array(T * P);
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < P; k++) {
      X[t * P + k] = evalEarSindyCandidate(traj, library[ids[k]], t);
    }
  }
  return { X, T, P, indices: ids };
}

function allowedTransition(prevPh, nextPh) {
  if (prevPh === "sil") return nextPh !== "cl" && nextPh !== "N";
  if (CONSONANTS.has(prevPh)) {
    if (!VOWELS.has(nextPh)) return false;
    if ((prevPh === "y" || prevPh.endsWith("y")) && (nextPh === "i" || nextPh === "e")) return false;
    if (prevPh === "w" && nextPh !== "a") return false;
    if (prevPh === "ts" && nextPh !== "u") return false;
    if (prevPh === "f" && nextPh !== "u") return false;
    if ((prevPh === "sh" || prevPh === "j" || prevPh === "ch") && nextPh === "e") return false;
    if ((prevPh === "s" || prevPh === "z") && nextPh === "i") return false;
    if (prevPh === "h" && nextPh === "u") return false;
    if (prevPh === "hy" && nextPh === "e") return false;
    if ((prevPh === "t" || prevPh === "d") && (nextPh === "i" || nextPh === "u")) return false;
    return true;
  }
  if (prevPh === "cl") return ["k", "ky", "s", "sh", "t", "ch", "ts", "p", "py"].includes(nextPh);
  if (prevPh === "N" && nextPh === "cl") return false;
  return true;
}

function softmaxInPlace(logits) {
  let m = -1e18;
  for (let i = 0; i < logits.length; i++) if (logits[i] > m) m = logits[i];
  let z = 0;
  for (let i = 0; i < logits.length; i++) {
    logits[i] = Math.exp(logits[i] - m);
    z += logits[i];
  }
  const inv = 1 / Math.max(z, 1e-12);
  for (let i = 0; i < logits.length; i++) logits[i] *= inv;
  return logits;
}

export function scoreEarSindyFrames(traj, model) {
  const phones = model.phones;
  const C = phones.length;
  const T = traj.numFrames;
  const P = model.featureIds.length;
  const post = Array.from({ length: T }, () => new Float64Array(C));
  const mean = model.mean;
  const std = model.std;
  for (let t = 0; t < T; t++) {
    const logits = post[t];
    for (let c = 0; c < C; c++) logits[c] = model.intercept[c];
    for (let k = 0; k < P; k++) {
      const raw = evalEarSindyCandidate(traj, model.library[model.featureIds[k]], t);
      const z = (raw - mean[k]) / std[k];
      const wrow = model.weights[k];
      for (let c = 0; c < C; c++) logits[c] += wrow[c] * z;
    }
    softmaxInPlace(logits);
  }
  return post;
}

function durationBounds(ph) {
  const spec = JIDOU_CANON_PHONES[ph] || JIDOU_CANON_PHONES.sil;
  if (ph === "sil") return { dMin: 2, dMax: 80, mu: 12 };
  return {
    dMin: Math.max(1, spec.durMin),
    dMax: Math.max(spec.durMin, spec.durMax),
    mu: spec.durMu,
  };
}

/**
 * Duration-constrained Viterbi / semi-Markov decode from frame posteriors.
 * Japanese mora phonotactics only. No word dictionary and no N-gram LM.
 */
export function decodeEarSindyPosteriors(post, phones, opts = {}) {
  const T = post.length;
  const C = phones.length;
  if (T === 0) return { phones: [], segments: [], kana: "" };
  const silIdx = phones.indexOf("sil");
  const phoneInsPen = opts.phonePenalty ?? 0.85;
  const durWeight = opts.durWeight ?? 0.35;
  const INF = 1e18;
  const dp = Array.from({ length: T + 1 }, () => new Float64Array(C).fill(INF));
  const backT = Array.from({ length: T + 1 }, () => new Int32Array(C).fill(-1));
  const backP = Array.from({ length: T + 1 }, () => new Int32Array(C).fill(-1));

  const prefix = phones.map((_, c) => {
    const ps = new Float64Array(T + 1);
    for (let t = 0; t < T; t++) {
      const p = Math.max(1e-8, post[t][c]);
      ps[t + 1] = ps[t] + -Math.log(p);
    }
    return ps;
  });

  for (let t1 = 1; t1 <= T; t1++) {
    for (let c = 0; c < C; c++) {
      const ph = phones[c];
      const { dMin, dMax, mu } = durationBounds(ph);
      const maxDur = Math.min(t1, dMax);
      if (t1 < dMin) continue;
      for (let dur = dMin; dur <= maxDur; dur++) {
        const t0 = t1 - dur;
        const ac = prefix[c][t1] - prefix[c][t0];
        const durDiff = (dur - mu) / Math.max(2.2, 0.55 * mu);
        const dCost = ph === "sil" ? 0.04 * dur : durWeight * durDiff * durDiff + phoneInsPen;
        if (t0 === 0) {
          if (ph === "cl" || ph === "N") continue;
          const cand = ac + dCost;
          if (cand < dp[t1][c]) {
            dp[t1][c] = cand;
            backT[t1][c] = 0;
            backP[t1][c] = silIdx;
          }
          continue;
        }
        for (let p = 0; p < C; p++) {
          if (dp[t0][p] >= INF * 0.5) continue;
          if (!allowedTransition(phones[p], ph) && phones[p] !== ph) continue;
          const cand = dp[t0][p] + ac + dCost;
          if (cand < dp[t1][c]) {
            dp[t1][c] = cand;
            backT[t1][c] = t0;
            backP[t1][c] = p;
          }
        }
      }
    }
  }

  let bestC = 0;
  let bestV = INF;
  for (let c = 0; c < C; c++) {
    if (dp[T][c] < bestV) {
      bestV = dp[T][c];
      bestC = c;
    }
  }
  const segments = [];
  let t = T;
  let c = bestC;
  while (t > 0 && c >= 0) {
    const t0 = backT[t][c];
    if (t0 < 0) break;
    segments.push({
      phone: phones[c],
      startFrame: t0,
      endFrame: t,
      startSec: Number((t0 * 0.01).toFixed(3)),
      endSec: Number((t * 0.01).toFixed(3)),
    });
    c = backP[t][c];
    t = t0;
    if (segments.length > T + 2) break;
  }
  segments.reverse();
  const merged = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (prev && prev.phone === seg.phone) {
      prev.endFrame = seg.endFrame;
      prev.endSec = seg.endSec;
    } else {
      merged.push({ ...seg });
    }
  }
  const seq = merged.map((g) => g.phone);
  const content = seq.filter((p) => p !== "sil" && p !== "pau");
  return {
    phones: content,
    segments: merged,
    kana: phonesToHiragana(seq),
    totalCost: Number(bestV.toFixed(3)),
  };
}

export function decodeEarSindy(samples, sr, model, opts = {}) {
  const traj = extractEarSindyTrajectory(samples, sr);
  if (!traj.hasSpeech || traj.numFrames === 0) {
    return { hasSpeech: false, phones: [], kana: "", segments: [], posteriors: [] };
  }
  const post = scoreEarSindyFrames(traj, hydrateEarSindyModel(model));
  const decoded = decodeEarSindyPosteriors(post, model.phones, opts);
  return {
    hasSpeech: true,
    phones: decoded.phones,
    kana: decoded.kana,
    segments: decoded.segments,
    totalCost: decoded.totalCost,
    numFrames: traj.numFrames,
  };
}

export function evaluateEarSindy(samples, sr, model, opts = {}) {
  return decodeEarSindy(samples, sr, model, opts);
}

export function hydrateEarSindyModel(model) {
  if (model.library && model.library.length) return model;
  const full = getEarSindyLibrary();
  return {
    ...model,
    library: full,
  };
}

export function serializeEarSindyModel(model) {
  const slim = {
    version: model.version || EAR_SINDY_VERSION,
    librarySize: model.librarySize,
    phones: model.phones,
    featureIds: model.featureIds,
    mean: Array.from(model.mean),
    std: Array.from(model.std),
    intercept: Array.from(model.intercept),
    weights: model.weights.map((row) => Array.from(row)),
    rules: model.rules,
    train: model.train,
    stability: model.stability || null,
  };
  const json = JSON.stringify(slim);
  slim.modelBytes = Buffer.byteLength(json, "utf8");
  return slim;
}

export function modelByteSize(model) {
  return Buffer.byteLength(JSON.stringify(model), "utf8");
}

/* ============================================================================
 * Sparse multinomial logistic regression (proximal gradient, L1)
 * ========================================================================== */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function standardizeFit(X, n, p) {
  const mean = new Float64Array(p);
  const std = new Float64Array(p);
  for (let j = 0; j < p; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i * p + j];
    mean[j] = s / n;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const d = X[i * p + j] - mean[j];
      v += d * d;
    }
    std[j] = Math.sqrt(v / Math.max(1, n - 1)) || 1;
  }
  return { mean, std };
}

export function standardizeApply(X, n, p, mean, std) {
  const Z = new Float64Array(n * p);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) Z[i * p + j] = (X[i * p + j] - mean[j]) / std[j];
  }
  return Z;
}

function softThreshold(x, t) {
  if (x > t) return x - t;
  if (x < -t) return x + t;
  return 0;
}

/**
 * Screen candidates by max one-vs-rest absolute correlation.
 */
export function screenEarSindyFeatures(X, y, n, p, C, keep) {
  const scores = new Float64Array(p);
  const classCount = new Int32Array(C);
  for (let i = 0; i < n; i++) classCount[y[i]]++;
  for (let j = 0; j < p; j++) {
    let best = 0;
    let meanX = 0;
    for (let i = 0; i < n; i++) meanX += X[i * p + j];
    meanX /= n;
    let varX = 0;
    for (let i = 0; i < n; i++) {
      const d = X[i * p + j] - meanX;
      varX += d * d;
    }
    const sx = Math.sqrt(varX) || 1;
    for (let c = 0; c < C; c++) {
      if (classCount[c] < 4) continue;
      let mean1 = 0;
      let n1 = 0;
      for (let i = 0; i < n; i++) {
        if (y[i] === c) {
          mean1 += X[i * p + j];
          n1++;
        }
      }
      mean1 /= Math.max(1, n1);
      const corr = Math.abs(mean1 - meanX) * Math.sqrt(n1) / sx;
      if (corr > best) best = corr;
    }
    scores[j] = best;
  }
  const order = Array.from({ length: p }, (_, i) => i).sort((a, b) => scores[b] - scores[a]);
  return order.slice(0, Math.min(keep, p));
}

export function fitMultinomialL1(Z, y, n, p, C, { lambda = 0.02, steps = 40, lr = 0.15, seed = 1, classWeight = null } = {}) {
  const W = Array.from({ length: p }, () => new Float64Array(C));
  const b = new Float64Array(C);
  const rng = mulberry32(seed);
  for (let j = 0; j < p; j++) {
    for (let c = 0; c < C; c++) W[j][c] = (rng() - 0.5) * 0.01;
  }
  const logits = new Float64Array(C);
  for (let step = 0; step < steps; step++) {
    const gW = Array.from({ length: p }, () => new Float64Array(C));
    const gb = new Float64Array(C);
    let loss = 0;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < C; c++) {
        let s = b[c];
        const row = i * p;
        for (let j = 0; j < p; j++) s += W[j][c] * Z[row + j];
        logits[c] = s;
      }
      softmaxInPlace(logits);
      const yi = y[i];
      const w = classWeight ? classWeight[yi] : 1;
      loss += -w * Math.log(Math.max(1e-12, logits[yi]));
      for (let c = 0; c < C; c++) {
        const err = w * (logits[c] - (c === yi ? 1 : 0));
        gb[c] += err;
        const row = i * p;
        for (let j = 0; j < p; j++) gW[j][c] += err * Z[row + j];
      }
    }
    const invN = 1 / n;
    const stepLr = lr / (1 + 0.04 * step);
    for (let c = 0; c < C; c++) b[c] -= stepLr * gb[c] * invN;
    for (let j = 0; j < p; j++) {
      for (let c = 0; c < C; c++) {
        const next = W[j][c] - stepLr * gW[j][c] * invN;
        W[j][c] = softThreshold(next, stepLr * lambda);
      }
    }
    if (step === steps - 1 || step % 10 === 0) {
      fitMultinomialL1.lastLoss = loss / n;
    }
  }
  return { weights: W, intercept: b, loss: fitMultinomialL1.lastLoss };
}

export function countActiveFeatures(weights, thresh = 1e-4) {
  let n = 0;
  const active = [];
  for (let j = 0; j < weights.length; j++) {
    let mx = 0;
    for (let c = 0; c < weights[j].length; c++) mx = Math.max(mx, Math.abs(weights[j][c]));
    if (mx > thresh) {
      n++;
      active.push(j);
    }
  }
  return { n, active };
}

export function framesFromAlignment(segments, T) {
  const y = new Int16Array(T);
  y.fill(-1);
  const phoneIndex = new Map(EAR_SINDY_PHONES.map((p, i) => [p, i]));
  for (const seg of segments || []) {
    const ph = seg.phone === "pau" ? "sil" : seg.phone;
    const id = phoneIndex.get(ph);
    if (id === undefined) continue;
    const a = clamp(seg.startFrame, 0, T);
    const b = clamp(seg.endFrame, 0, T);
    for (let t = a; t < b; t++) y[t] = id;
  }
  return y;
}

export function formatRuleLine(cand, extra = "") {
  return `${cand.ja} / ${cand.en}${extra ? `  ${extra}` : ""}`;
}
