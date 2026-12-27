/**
 * Zero-HuBERT Pure-JS Forced Alignment & Progressive `{ U, A, P }` Voice-Law Adaptation.
 *
 * Replaces static global-only voice transfer with true continual local learning:
 *   1. `observePcm10ms(pcm48k)`         : 10 ms Hann FFT + pre-emphasized NACF F0 + 5-band ap
 *   2. `alignTranscriptHsmm(...)`       : O(T) prefix-sum Semi-Markov Viterbi forced aligner
 *   3. `transportVoiceLawsByVessel(...)`: Manifold prior transport via `VesselOp` Lie group
 *   4. `adaptVoiceLaws(...)`            : Conjugate Empirical Bayes continual `{ U, A, P }` update
 *   5. `auditVoiceLaws(...)`            : Schema, finiteness, size, and zero-raw-audio audit
 *
 * Zero HuBERT. Zero PyWORLD. Zero ONNX. Zero Python. Zero raw audio stored.
 */

import { generateWithPhonology } from "./phonology.mjs";
import {
  CANONICAL_GESTURES,
  FrameOp,
  SR,
  VACUUM,
  VesselOp,
  composeOps,
  contourP1,
  contourP2,
  endingTailBasis,
  toGenesisFrame,
} from "../operators/index.mjs";

const TAU = 2.0 * Math.PI;
const HOP = 480;
const FFT_N = 1024;
const BIN_HZ = SR / FFT_N;
const N_ENV = 129;
const NB_ALIGN = 24;
const PHASES = Array.from({ length: 7 }, (_, i) => 0.05 + 0.15 * i);
const SPLITS = Array.from({ length: 13 }, (_, i) => i / 12.0);
const VOWELS = new Set(["a", "i", "u", "e", "o"]);
const UNVOICED_STOPS = new Set(["k", "p", "t", "ky", "py", "ty", "kw", "ch", "ts"]);
const FORBIDDEN_VOICELAW_KEYS = new Set([
  "pcm",
  "wav",
  "samples",
  "waveform",
  "frames",
  "transcripts",
]);

const HANN_1024 = Float64Array.from(
  { length: FFT_N },
  (_, n) => 0.5 - 0.5 * Math.cos((TAU * n) / FFT_N),
);
const HANN_1024_NORM = HANN_1024.reduce((s, w) => s + w * w, 0.0);

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const roundTo = (x, dec) => {
  const f = 10 ** dec;
  const v = Math.round(x * f) / f;
  return Object.is(v, -0) ? 0 : v;
};

function median(xs) {
  if (!xs.length) return 0.0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length & 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function fft1024(re, im) {
  for (let i = 1, j = 0; i < FFT_N; i++) {
    let bit = FFT_N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= FFT_N; len <<= 1) {
    const half = len >> 1;
    const ang = -TAU / len;
    const wR = Math.cos(ang);
    const wI = Math.sin(ang);
    for (let i = 0; i < FFT_N; i += len) {
      let uR = 1.0;
      let uI = 0.0;
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const tR = re[b] * uR - im[b] * uI;
        const tI = re[b] * uI + im[b] * uR;
        re[b] = re[a] - tR;
        im[b] = im[a] - tI;
        re[a] += tR;
        im[a] += tI;
        const nr = uR * wR - uI * wI;
        uI = uR * wI + uI * wR;
        uR = nr;
      }
    }
  }
}

function spec24From129(row) {
  const v = new Float64Array(NB_ALIGN);
  let mean = 0.0;
  for (let b = 0; b < NB_ALIGN; b++) {
    const k0 = Math.max(1, Math.floor(1.5 * Math.pow(72.0, b / NB_ALIGN)));
    const k1 = Math.min(128, Math.max(k0 + 1, Math.floor(1.5 * Math.pow(72.0, (b + 1) / NB_ALIGN))));
    let s = 0.0;
    for (let k = k0; k < k1; k++) s += row[k];
    v[b] = s / (k1 - k0);
    mean += v[b];
  }
  mean /= NB_ALIGN;
  let normSq = 0.0;
  for (let b = 0; b < NB_ALIGN; b++) {
    v[b] -= mean;
    normSq += v[b] * v[b];
  }
  const inv = 1.0 / Math.max(3.0, Math.sqrt(normSq / NB_ALIGN));
  for (let b = 0; b < NB_ALIGN; b++) v[b] *= inv;
  return v;
}

/**
 * Observe a 48 kHz mono waveform into 10 ms acoustic frames matching Genesis
 * 141-lane conventions (gauge-normalized to p85 voiced level = -16.8 dB).
 */
export function observePcm10ms(pcm48k) {
  const nFrames = Math.max(1, Math.floor(pcm48k.length / HOP));
  const spec = new Array(nFrames);
  const ap5 = new Array(nFrames);
  const db = new Float64Array(nFrames);
  const f0Hz = new Float64Array(nFrames);
  const voiced = new Uint8Array(nFrames);
  const re = new Float64Array(FFT_N);
  const im = new Float64Array(FFT_N);
  const psd = new Float64Array((FFT_N >> 1) + 1);

  let maxRawDb = -120.0;
  for (let i = 0; i < nFrames; i++) {
    let e = 0.0;
    const base = i * HOP;
    for (let n = 0; n < HOP; n++) {
      const v = pcm48k[base + n] || 0.0;
      e += v * v;
    }
    const d = 10.0 * Math.log10(Math.max(e / HOP, 1e-12));
    db[i] = d;
    if (d > maxRawDb) maxRawDb = d;
  }

  const activeDbs = [];
  for (let i = 0; i < nFrames; i++) {
    if (db[i] > maxRawDb - 28.0) activeDbs.push(db[i]);
  }
  activeDbs.sort((a, b) => a - b);
  const p85Db = activeDbs.length ? activeDbs[Math.floor(activeDbs.length * 0.85)] : maxRawDb;
  const levelShift = -16.8 - p85Db;

  const W = 960;
  const diff = new Float64Array(W);
  const winW = Float64Array.from({ length: W }, (_, n) => 0.5 - 0.5 * Math.cos((TAU * n) / (W - 1)));
  const minLag = Math.floor(SR / 620.0);
  const maxLag = Math.ceil(SR / 75.0);

  for (let i = 0; i < nFrames; i++) {
    if (db[i] <= maxRawDb - 42.0) continue;
    const c = i * HOP + (HOP >> 1);
    const st = c - (W >> 1);
    let de = 0.0;
    for (let n = 0; n < W; n++) {
      const idx = clamp(st + n, 0, pcm48k.length - 1);
      const prv = clamp(st + n - 1, 0, pcm48k.length - 1);
      const d = (pcm48k[idx] - 0.97 * pcm48k[prv]) * winW[n];
      diff[n] = d;
      de += d * d;
    }
    if (de <= 1e-12) continue;

    let bestL = 0;
    let bestV = 0.30;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let num = 0.0;
      let e0 = 0.0;
      let e1 = 0.0;
      for (let n = 0; n < W - lag; n += 2) {
        const a = diff[n];
        const b = diff[n + lag];
        num += a * b;
        e0 += a * a;
        e1 += b * b;
      }
      const v = num / Math.max(1e-16, Math.sqrt(e0 * e1));
      if (v > bestV) {
        bestV = v;
        bestL = lag;
      }
    }
    if (bestL > minLag && bestL < maxLag) {
      let refL = bestL;
      let refV = bestV;
      for (let lag = bestL - 1; lag <= bestL + 1; lag++) {
        let num = 0.0;
        let e0 = 0.0;
        let e1 = 0.0;
        for (let n = 0; n < W - lag; n++) {
          const a = diff[n];
          const b = diff[n + lag];
          num += a * b;
          e0 += a * a;
          e1 += b * b;
        }
        const v = num / Math.max(1e-16, Math.sqrt(e0 * e1));
        if (v > refV) {
          refV = v;
          refL = lag;
        }
      }
      if (refV > 0.40) {
        voiced[i] = 1;
        f0Hz[i] = SR / refL;
      }
    }
  }

  // 3-point median filter on voiced F0 to eliminate isolated octave errors
  const f0Clean = Float64Array.from(f0Hz);
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voiced[i] && voiced[i - 1] && voiced[i + 1]) {
      const tri = [f0Hz[i - 1], f0Hz[i], f0Hz[i + 1]].sort((a, b) => a - b);
      f0Clean[i] = tri[1];
    }
  }

  const apCenters = [400, 3000, 6000, 9000, 11400];
  for (let i = 0; i < nFrames; i++) {
    db[i] += levelShift;
    const c = i * HOP + (HOP >> 1);
    for (let n = 0; n < FFT_N; n++) {
      const idx = clamp(c - (FFT_N >> 1) + n, 0, pcm48k.length - 1);
      re[n] = pcm48k[idx] * HANN_1024[n];
      im[n] = 0.0;
    }
    fft1024(re, im);
    for (let k = 0; k <= FFT_N >> 1; k++) {
      psd[k] = (re[k] * re[k] + im[k] * im[k]) / (HANN_1024_NORM * SR);
    }

    const isV = voiced[i] === 1 && db[i] > -58.0;
    const f0 = isV ? f0Clean[i] : 0.0;
    const sigmaBins = isV ? Math.max(2.2, (f0 / BIN_HZ) * 0.55) : 1.5;
    const rad = Math.ceil(sigmaBins * 2.5);
    const env129 = new Float64Array(N_ENV);
    for (let g = 0; g < N_ENV; g++) {
      const cBin = g * 2;
      let wSum = 0.0;
      let pSum = 0.0;
      for (let d = -rad; d <= rad; d++) {
        const b = clamp(cBin + d, 0, 258);
        const w = Math.exp(-0.5 * (d / sigmaBins) ** 2);
        pSum += w * psd[b];
        wSum += w;
      }
      env129[g] = 10.0 * Math.log10(Math.max(pSum / wSum, 1e-14)) + levelShift;
    }
    spec[i] = env129;

    if (!isV) {
      ap5[i] = [1.0, 1.0, 1.0, 1.0, 1.0];
    } else {
      ap5[i] = apCenters.map((fc) => {
        const loK = Math.max(1, Math.round((fc - 900.0) / BIN_HZ));
        const hiK = Math.min(256, Math.round((fc + 900.0) / BIN_HZ));
        let totP = 0.0;
        let noiseP = 0.0;
        let totC = 0;
        let noiseC = 0;
        for (let k = loK; k <= hiK; k++) {
          const f = k * BIN_HZ;
          totP += psd[k];
          totC++;
          if (Math.abs(f / f0 - Math.round(f / f0)) * f0 > Math.max(55.0, 0.3 * f0)) {
            noiseP += psd[k];
            noiseC++;
          }
        }
        const mTot = totP / Math.max(1, totC);
        const mNoise = noiseC > 0 ? noiseP / noiseC : mTot * 0.2;
        return Math.sqrt(clamp(mNoise / Math.max(1e-16, mTot), 0.0004, 1.0));
      });
    }
  }

  const pitchSt = Float64Array.from(
    { length: nFrames },
    (_, i) => (voiced[i] ? 12.0 * Math.log2(f0Clean[i] / 220.0) : NaN),
  );
  return { nFrames, spec, ap5, db, f0Hz: f0Clean, pitchSt, voiced };
}

/**
 * Pure-JS O(T) prefix-sum Semi-Markov Viterbi forced aligner (HSMM).
 * Aligns a normalized kana reading onto an observed 10 ms frame sequence
 * with zero HuBERT or external aligner dependencies.
 */
export function alignTranscriptHsmm(reading, priorVoiceLaws, obs) {
  const gen = generateWithPhonology(reading, priorVoiceLaws, {
    options: "UAP",
    speed: 1.0,
    direction: "auto",
    variants: true,
    link: false,
  });
  const events = gen.events;
  const M = events.length;
  const T = obs.nFrames;

  let firstAct = 0;
  let lastAct = T - 1;
  while (firstAct < T - 1 && obs.db[firstAct] < -55.0) firstAct++;
  while (lastAct > firstAct && obs.db[lastAct] < -55.0) lastAct--;
  const obsSpeechFrames = Math.max(10, lastAct - firstAct + 1);
  const priorStart = events.length >= 3 ? events[1].lo : 0;
  const priorEnd = events.length >= 3 ? events.at(-2).hi : Math.max(10, gen.frames.length);
  const priorSpeechFrames = Math.max(10, priorEnd - priorStart);
  const rateScale = clamp(obsSpeechFrames / priorSpeechFrames, 0.50, 2.00);

  const prefSpec = Array.from({ length: NB_ALIGN }, () => new Float64Array(T + 1));
  const prefSpecSq = new Float64Array(T + 1);
  const prefVoiced = new Float64Array(T + 1);
  const prefDb = new Float64Array(T + 1);
  const prefSilCost = new Float64Array(T + 1);

  for (let t = 0; t < T; t++) {
    const v = spec24From129(obs.spec[t]);
    let sq = 0.0;
    for (let b = 0; b < NB_ALIGN; b++) {
      prefSpec[b][t + 1] = prefSpec[b][t] + v[b];
      sq += v[b] * v[b];
    }
    prefSpecSq[t + 1] = prefSpecSq[t] + sq / NB_ALIGN;
    prefVoiced[t + 1] = prefVoiced[t] + obs.voiced[t];
    prefDb[t + 1] = prefDb[t] + clamp(obs.db[t], -75.0, -10.0);
    const loudExcess = Math.max(0.0, obs.db[t] - -50.0) / 8.0;
    prefSilCost[t + 1] = prefSilCost[t] + loudExcess * loudExcess + 3.0 * obs.voiced[t];
  }

  const templates = events.map((ev, idx) => {
    if (ev.group < 0) {
      return {
        isPause: true,
        isOuter: idx === 0 || idx === M - 1,
        d0: Math.max(1, Math.round((ev.hi - ev.lo) * rateScale)),
      };
    }
    const len = Math.max(1, ev.hi - ev.lo);
    const mid = ev.lo + Math.max(1, len >> 1);
    const avgHalf = (a, b) => {
      const acc = new Float64Array(NB_ALIGN);
      let vSum = 0.0;
      let dbSum = 0.0;
      const hi = Math.max(a + 1, b);
      const cnt = hi - a;
      for (let j = a; j < hi; j++) {
        const fr = gen.frames[Math.min(gen.frames.length - 1, j)];
        if (!fr) continue;
        const sv = spec24From129(fr.row);
        for (let k = 0; k < NB_ALIGN; k++) acc[k] += sv[k] / cnt;
        vSum += (fr.row[129] < 0.5 ? 1.0 : 0.0) / cnt;
        dbSum += clamp(fr.row[140], -75.0, -10.0) / cnt;
      }
      return { vec: acc, vProb: vSum, db: dbSum };
    };
    return {
      isPause: false,
      d0: Math.max(2, Math.round(len * rateScale)),
      h1: avgHalf(ev.lo, mid),
      h2: avgHalf(Math.min(mid, ev.hi - 1), ev.hi),
    };
  });

  const spanCostHalf = (tmpl, a, b) => {
    const n = b - a;
    if (n <= 0) return 0.0;
    let dot = 0.0;
    let muSq = 0.0;
    for (let k = 0; k < NB_ALIGN; k++) {
      const mu = tmpl.vec[k];
      dot += mu * (prefSpec[k][b] - prefSpec[k][a]);
      muSq += mu * mu;
    }
    const specErr = (prefSpecSq[b] - prefSpecSq[a]) - (2.0 * dot) / NB_ALIGN + (n * muSq) / NB_ALIGN;
    const obsV = (prefVoiced[b] - prefVoiced[a]) / n;
    const obsDb = (prefDb[b] - prefDb[a]) / n;
    return specErr * 0.85 + n * (1.8 * Math.abs(obsV - tmpl.vProb) + 0.9 * ((obsDb - tmpl.db) / 14.0) ** 2);
  };

  const INF = 1e18;
  const dp = Array.from({ length: M + 1 }, () => new Float64Array(T + 1).fill(INF));
  const back = Array.from({ length: M + 1 }, () => new Int32Array(T + 1).fill(-1));
  dp[0][0] = 0.0;

  for (let m = 0; m < M; m++) {
    const tp = templates[m];
    const prevRow = dp[m];
    const curRow = dp[m + 1];
    const curBack = back[m + 1];
    if (tp.isPause) {
      const minD = tp.isOuter ? 0 : 1;
      const maxD = tp.isOuter ? T : Math.min(T, Math.max(60, tp.d0 * 3));
      for (let t = 0; t <= T; t++) {
        const dHi = Math.min(maxD, t);
        for (let d = minD; d <= dHi; d++) {
          const p = prevRow[t - d];
          if (p >= INF * 0.5) continue;
          const silC = prefSilCost[t] - prefSilCost[t - d];
          const durPen = tp.isOuter
            ? 0.008 * d
            : 1.2 * tp.d0 * (Math.log((d + 1.0) / (tp.d0 + 1.0)) ** 2);
          const c = p + silC + durPen;
          if (c < curRow[t]) {
            curRow[t] = c;
            curBack[t] = t - d;
          }
        }
      }
    } else {
      const minD = Math.max(2, Math.floor(tp.d0 * 0.40));
      const maxD = Math.min(52, Math.max(minD + 2, Math.ceil(tp.d0 * 2.45)));
      for (let t = minD; t <= T; t++) {
        const dHi = Math.min(maxD, t);
        for (let d = minD; d <= dHi; d++) {
          const s = t - d;
          const p = prevRow[s];
          if (p >= INF * 0.5) continue;
          const mid = s + (d >> 1);
          const c =
            p +
            spanCostHalf(tp.h1, s, mid) +
            spanCostHalf(tp.h2, mid, t) +
            2.2 * tp.d0 * (Math.log(d / tp.d0) ** 2);
          if (c < curRow[t]) {
            curRow[t] = c;
            curBack[t] = s;
          }
        }
      }
    }
  }

  let aligned;
  let alignmentCost;
  if (dp[M][T] >= 1e17) {
    // Deterministic proportional fallback if clip length and transcript mismatch wildly
    aligned = new Array(M);
    const activeTotal = Math.max(1, events.reduce((acc, ev, idx) => (idx === 0 || idx === M - 1 ? acc : acc + (ev.hi - ev.lo)), 0));
    let cursor = firstAct;
    for (let m = 0; m < M; m++) {
      const ev = events[m];
      if (m === 0) {
        aligned[m] = { ...ev, obsLo: 0, obsHi: firstAct };
      } else if (m === M - 1) {
        aligned[m] = { ...ev, obsLo: cursor, obsHi: T };
      } else {
        const span = Math.max(1, Math.round(((ev.hi - ev.lo) / activeTotal) * obsSpeechFrames));
        const hi = Math.min(T, cursor + span);
        aligned[m] = { ...ev, obsLo: cursor, obsHi: hi };
        cursor = hi;
      }
    }
    alignmentCost = 9.99;
  } else {
    aligned = new Array(M);
    let curT = T;
    for (let m = M; m >= 1; m--) {
      const s = Math.max(0, back[m][curT]);
      aligned[m - 1] = { ...events[m - 1], obsLo: s, obsHi: curT };
      curT = s;
    }
    alignmentCost = roundTo(dp[M][T] / Math.max(1, T), 4);
  }

  return { aligned, rateScale: roundTo(rateScale, 4), alignmentCost };
}

/**
 * Transport a `genesis.voicelaws.v1` rule table along a relative `VesselOp`
 * morphism so all 40 phones move coherently into the target speaker's manifold
 * before local per-phone Empirical Bayes refinement.
 */
export function transportVoiceLawsByVessel(baseVoiceLaws, relVessel) {
  const doc = JSON.parse(JSON.stringify(baseVoiceLaws));
  if (!relVessel) return doc;

  const speed = clamp(Math.exp(relVessel.logSpeed), 0.55, 1.85);
  if (Math.abs(speed - 1.0) > 1e-4) {
    for (const k of Object.keys(doc.U.centres)) {
      doc.U.centres[k] = Math.max(2, Math.round(doc.U.centres[k] / speed));
    }
    doc.U.short = Math.max(4, Math.round(doc.U.short / speed));
    doc.U.long = Math.max(6, Math.round(doc.U.long / speed));
  }

  const terms = [];
  for (let idx = 0; idx < 4; idx++) {
    terms.push({
      scale: 1.0,
      weight: clamp(relVessel.cavityCos[idx] * 0.45, -1.2, 1.2),
      spec: { kind: "logfourier", order: idx + 1, trig: "cos" },
    });
    terms.push({
      scale: 1.0,
      weight: clamp(relVessel.cavitySin[idx] * 0.45, -1.2, 1.2),
      spec: { kind: "logfourier", order: idx + 1, trig: "sin" },
    });
  }

  const transformRow = (row) => {
    const lowAp = 0.5 * (row[129] ** 2 + row[130] ** 2);
    const isObs = lowAp >= 0.35;
    const state = composeOps(
      FrameOp.setEnv129(row.slice(0, 129)),
      new FrameOp({
        kSigma: [0, 0, 0, 0, 0],
        dSigma: row.slice(129, 134).map((a) => clamp(a, 0.0, 1.0) ** 2),
        kBody: [0, 0, 0, 0, 0, 0],
        dBody: row.slice(134, 140),
        kSt: 0,
        dSt: 0,
        kLevel: 0,
        dLevel: row[140],
        kDepth: 0,
        dDepth: 0,
      }),
    ).apply(VACUUM);

    const op = new FrameOp({
      lambda: isObs ? clamp(Math.sqrt(relVessel.lambda), 0.85, 1.20) : clamp(relVessel.lambda, 0.72, 1.38),
      kEnv: 1.0,
      alpha: clamp(relVessel.dAlpha * 0.65, -0.8, 0.8),
      c0: 0.0,
      terms: isObs ? [] : terms,
      kSigma: relVessel.sigmaScale.map((s) => clamp(Math.pow(s, 0.55), 0.5, 1.8)),
      dSigma: [0, 0, 0, 0, 0],
      kBody: [relVessel.lambda, relVessel.lambda, relVessel.lambda, 1, 1, 1],
      dBody: [0, 0, 0, 0, 0, 0],
      kSt: 1.0,
      dSt: 0.0,
      kLevel: 1.0,
      dLevel: isObs ? clamp(relVessel.releaseGainDb * 0.35, -2.5, 1.5) : 0.0,
      kDepth: 1.0,
      dDepth: 0.0,
    });
    return toGenesisFrame(op.apply(state)).row.map((v, col) =>
      col >= 134 && col <= 139 ? roundTo(v, 4) : roundTo(v, 3),
    );
  };

  for (const sym of Object.keys(doc.A.targets)) {
    doc.A.targets[sym] = doc.A.targets[sym].map(transformRow);
  }
  if (doc.A.stops) {
    for (const sym of Object.keys(doc.A.stops)) {
      doc.A.stops[sym].law = doc.A.stops[sym].law.map(transformRow);
    }
  }

  const oldBaseSt = doc.P.base[0];
  const rangeScale = clamp(relVessel.pitchRangeScale, 0.65, 1.45);
  const newBaseSt = oldBaseSt + relVessel.pitchMeanSt;
  doc.P.base[0] = roundTo(newBaseSt, 4);

  const priorPooled = baseVoiceLaws.P?.modes?.pooled?.knots || null;
  const priorRise = baseVoiceLaws.P?.modes?.rise?.knots || null;
  for (const modeKey of Object.keys(doc.P.modes)) {
    if (modeKey === "rise") continue;
    doc.P.modes[modeKey].knots = doc.P.modes[modeKey].knots.map(([st, db], idx) => {
      const tau = idx / 12.0;
      const tail = endingTailBasis(tau);
      const nextSt =
        newBaseSt +
        rangeScale * (st - oldBaseSt) +
        relVessel.slopeSt * contourP1(tau) +
        relVessel.bowSt * contourP2(tau) +
        relVessel.endingSt * tail;
      return [roundTo(nextSt, 4), db];
    });
  }
  if (doc.P.modes.rise?.knots) {
    const riseKnots = doc.P.modes.rise.knots;
    const newPooled = doc.P.modes.pooled?.knots;
    if (
      Array.isArray(newPooled) &&
      Array.isArray(priorPooled) &&
      Array.isArray(priorRise) &&
      newPooled.length === riseKnots.length &&
      priorPooled.length === riseKnots.length &&
      priorRise.length === riseKnots.length
    ) {
      doc.P.modes.rise.knots = riseKnots.map(([_st, db], idx) => {
        const riseLift = rangeScale * (priorRise[idx][0] - priorPooled[idx][0]);
        return [roundTo(newPooled[idx][0] + riseLift, 4), db];
      });
    } else {
      doc.P.modes.rise.knots = riseKnots.map(([st, db]) => [
        roundTo(newBaseSt + rangeScale * (st - oldBaseSt), 4),
        db,
      ]);
    }
  }
  if (doc.P.link?.by_phone) {
    for (const sym of Object.keys(doc.P.link.by_phone)) {
      doc.P.link.by_phone[sym].centre[0] = roundTo(
        doc.P.link.by_phone[sym].centre[0] + relVessel.pitchMeanSt,
        4,
      );
    }
  }
  doc.meta = {
    ...(doc.meta || {}),
    medianPitchSt: doc.P.base[0],
  };
  return doc;
}

/**
 * Progressively adapt `{ U, A, P }` voice laws from one or more `(pcm48k, reading)`
 * clips using HSMM forced alignment and conjugate Empirical Bayes updates.
 */
export function adaptVoiceLaws({
  baseVoiceLaws,
  baseAnchorVessel,
  targetVessel,
  clips,
  name = "custom_voice",
}) {
  const rel = VesselOp.relative(baseAnchorVessel, targetVessel);
  const doc = transportVoiceLawsByVessel(baseVoiceLaws, rel);

  const priorCounts = { ...(doc.meta?.adaptedCounts ?? {}) };
  const prevClips = Number(doc.meta?.adaptedClipCount ?? 0);
  const prevSec = Number(doc.meta?.adaptedAudioSeconds ?? 0);
  const prevEpisodes = Number(doc.meta?.alignedEpisodeCount ?? 0);

  const bySym = new Map();
  const byDur = new Map();
  const byStop = new Map();
  const contours = { pooled: [], rise: [] };
  const vowelCentres = new Map();
  const shortGaps = [];
  const longGaps = [];

  let addedSec = 0.0;
  let alignedEpisodes = 0;
  let totalAlignedPhones = 0;
  let costSum = 0.0;

  for (const clip of clips) {
    addedSec += clip.pcm48k.length / SR;
    if (!clip.reading) continue;

    const obs = observePcm10ms(clip.pcm48k);
    const { aligned, alignmentCost } = alignTranscriptHsmm(clip.reading, doc, obs);
    alignedEpisodes++;
    costSum += alignmentCost;

    let idx = 0;
    while (idx < aligned.length) {
      if (aligned[idx].group < 0) {
        if (idx > 0 && idx < aligned.length - 1) {
          const gLen = aligned[idx].obsHi - aligned[idx].obsLo;
          if (gLen >= 3 && gLen <= 26) shortGaps.push(gLen);
          else if (gLen >= 27 && gLen <= 90) longGaps.push(gLen);
        }
        idx++;
        continue;
      }
      let end = idx + 1;
      while (end < aligned.length && aligned[end].group === aligned[idx].group) end++;
      const run = aligned.slice(idx, end);

      for (const ev of run) {
        const lo = ev.obsLo;
        const hi = ev.obsHi;
        const len = hi - lo;
        if (len < 2) continue;

        totalAlignedPhones++;
        if (!byDur.has(ev.symbol)) byDur.set(ev.symbol, []);
        byDur.get(ev.symbol).push(len);

        const gBody = CANONICAL_GESTURES[ev.symbol] || CANONICAL_GESTURES.a;
        const body6 = [gBody.f1, gBody.f2, gBody.f3, gBody.nasal, gBody.constr, gBody.place];
        const rows7 = PHASES.map((ph) => {
          const t = lo + ph * len;
          const sig = clamp(len * 0.11, 0.55, 1.35);
          let wSum = 0.0;
          let sSum = 0.0;
          let pLvl = 0.0;
          const sp = new Float64Array(N_ENV);
          const ap = new Float64Array(5);
          for (let j = lo; j < hi; j++) {
            const w = Math.exp(-0.5 * ((t - (j + 0.5)) / sig) ** 2);
            const sal = w * Math.pow(10.0, clamp((obs.db[j] + 50.0) / 20.0, -1.0, 1.0));
            wSum += w;
            sSum += sal;
            pLvl += w * Math.pow(10.0, 0.1 * obs.db[j]);
            for (let k = 0; k < N_ENV; k++) sp[k] += sal * obs.spec[j][k];
            for (let k = 0; k < 5; k++) ap[k] += w * obs.ap5[j][k];
          }
          return [
            ...Array.from(sp, (v) => v / Math.max(1e-12, sSum)),
            ...Array.from(ap, (v) => v / Math.max(1e-12, wSum)),
            ...body6,
            10.0 * Math.log10(Math.max(pLvl / Math.max(1e-12, wSum), 1e-12)),
          ];
        });
        if (!bySym.has(ev.symbol)) bySym.set(ev.symbol, []);
        bySym.get(ev.symbol).push(rows7);

        // Learn unvoiced stop burst landmarks when a sharp high-band jump is detected
        if (UNVOICED_STOPS.has(ev.symbol) && len >= 4 && doc.A.stops?.[ev.symbol]) {
          let bestIx = 1;
          let bestJump = -Infinity;
          for (let j = lo + 1; j < hi; j++) {
            let curHi = 0.0;
            let prevHi = 0.0;
            for (let k = 17; k < 86; k++) {
              curHi += 10.0 ** (0.1 * obs.spec[j][k]);
              prevHi += 10.0 ** (0.1 * obs.spec[j - 1][k]);
            }
            const jump =
              obs.db[j] + 10.0 * Math.log10(curHi / 69.0) -
              (obs.db[j - 1] + 10.0 * Math.log10(prevHi / 69.0));
            if (jump > bestJump) {
              bestJump = jump;
              bestIx = j - lo;
            }
          }
          if (bestJump > 5.5) {
            const iPeak = lo + bestIx;
            const idxList = [
              iPeak - 2,
              iPeak - 1,
              iPeak,
              iPeak + 1,
              iPeak + 2,
              Math.floor((iPeak + 2 + hi) / 2),
              hi - 1,
            ].map((j) => clamp(j, lo, hi - 1));
            const stopLaw = idxList.map((j) => [...obs.spec[j], ...obs.ap5[j], ...body6, obs.db[j]]);
            if (!byStop.has(ev.symbol)) byStop.set(ev.symbol, []);
            byStop.get(ev.symbol).push(stopLaw);
          }
        }

        if (VOWELS.has(ev.symbol)) {
          const sts = [];
          const dbs = [];
          for (let j = lo; j < hi; j++) {
            if (Number.isFinite(obs.pitchSt[j])) sts.push(obs.pitchSt[j]);
            dbs.push(obs.db[j]);
          }
          if (sts.length >= 2) {
            if (!vowelCentres.has(ev.symbol)) vowelCentres.set(ev.symbol, []);
            vowelCentres.get(ev.symbol).push([median(sts), median(dbs)]);
          }
        }
      }

      const pLo = run[0].obsLo;
      const pHi = run.at(-1).obsHi;
      if (pHi - pLo >= 24) {
        const pts = [];
        for (let j = pLo; j < pHi; j++) {
          if (Number.isFinite(obs.pitchSt[j]) && obs.db[j] > -52.0) {
            pts.push({ pos: (j + 0.5 - pLo) / (pHi - pLo), st: obs.pitchSt[j] });
          }
        }
        if (pts.length >= 8) {
          const knots = SPLITS.map((sp) => {
            let wSum = 0.0;
            let stSum = 0.0;
            for (const pt of pts) {
              const w = Math.exp(-0.5 * ((pt.pos - sp) / 0.09) ** 2);
              wSum += w;
              stSum += w * pt.st;
            }
            const dbFeather = sp > 0.8 ? -4.5 * ((sp - 0.8) / 0.2) ** 2 : 0.0;
            return [stSum / Math.max(1e-9, wSum), dbFeather];
          });
          contours.pooled.push(knots);
          if (run[0].mode === "rise") contours.rise.push(knots);
        }
      }

      idx = end;
    }
  }

  // Conjugate Empirical Bayes update on U (durations & gaps)
  const TAU_DUR = 2.0;
  for (const [sym, list] of byDur.entries()) {
    const prevN = priorCounts[sym] || 0;
    const empLog = Math.log(Math.max(2.0, median(list)));
    const priLog = Math.log(Math.max(2.0, doc.U.centres[sym] || 8));
    const w = list.length / (list.length + TAU_DUR + prevN);
    doc.U.centres[sym] = clamp(Math.round(Math.exp((1.0 - w) * priLog + w * empLog)), 2, 36);
  }
  if (shortGaps.length) {
    const w = shortGaps.length / (shortGaps.length + 2.0);
    doc.U.short = Math.max(4, Math.round((1.0 - w) * doc.U.short + w * median(shortGaps)));
  }
  if (longGaps.length) {
    const w = longGaps.length / (longGaps.length + 2.0);
    doc.U.long = Math.max(6, Math.round((1.0 - w) * doc.U.long + w * median(longGaps)));
  }

  // Conjugate Empirical Bayes update on A.targets
  const TAU_SPEC = 2.5;
  for (const [sym, obsRowsList] of bySym.entries()) {
    if (!doc.A.targets[sym]) continue;
    const prevN = priorCounts[sym] || 0;
    const n = obsRowsList.length;
    const wBase = n / (n + TAU_SPEC + prevN);
    const prior7 = doc.A.targets[sym];
    doc.A.targets[sym] = Array.from({ length: 7 }, (_, p) => {
      const edgeDamp = p === 0 || p === 6 ? 0.65 : 1.0;
      const w = wBase * edgeDamp;
      return Array.from({ length: 141 }, (_, col) => {
        if (col >= 134 && col <= 139) return prior7[p][col];
        const emp = median(obsRowsList.map((r) => r[p][col]));
        if (VOWELS.has(sym) && (col === 129 || col === 130)) {
          return roundTo((1.0 - 0.35 * w) * prior7[p][col] + 0.35 * w * Math.min(emp, 0.35), 3);
        }
        return roundTo((1.0 - w) * prior7[p][col] + w * emp, 3);
      });
    });
    priorCounts[sym] = prevN + n;
    doc.A.counts[sym] = (doc.A.counts[sym] || 0) + n;
  }

  // Conjugate Empirical Bayes update on A.stops
  const TAU_STOP = 4.0;
  for (const [sym, stopList] of byStop.entries()) {
    const priorStop = doc.A.stops?.[sym];
    if (!priorStop) continue;
    const n = stopList.length;
    const w = n / (n + TAU_STOP);
    priorStop.law = Array.from({ length: 7 }, (_, p) =>
      Array.from({ length: 141 }, (_, col) => {
        if (col >= 134 && col <= 139) return priorStop.law[p][col];
        const emp = median(stopList.map((r) => r[p][col]));
        return roundTo((1.0 - w) * priorStop.law[p][col] + w * emp, 3);
      }),
    );
    priorStop.n = (priorStop.n || 0) + n;
    priorStop.mass = (priorStop.mass || 0) + n;
  }

  // Conjugate Empirical Bayes update on P (contours, register, coupling centres)
  const priorRiseLift =
    Array.isArray(doc.P?.modes?.rise?.knots) &&
    Array.isArray(doc.P?.modes?.pooled?.knots) &&
    doc.P.modes.rise.knots.length === doc.P.modes.pooled.knots.length
      ? doc.P.modes.rise.knots.map((rk, k) => rk[0] - doc.P.modes.pooled.knots[k][0])
      : null;
  if (contours.pooled.length) {
    const nP = contours.pooled.length;
    const wP = nP / (nP + 2.0);
    doc.P.modes.pooled.knots = Array.from({ length: 13 }, (_, k) => [
      roundTo(
        (1.0 - wP) * doc.P.modes.pooled.knots[k][0] +
          wP * median(contours.pooled.map((c) => c[k][0])),
        4,
      ),
      doc.P.modes.pooled.knots[k][1],
    ]);
    if (doc.P.modes.fall) {
      doc.P.modes.fall.knots = doc.P.modes.pooled.knots.map((x) => x.slice());
    }
    doc.P.base[0] = roundTo(median(doc.P.modes.pooled.knots.map((k) => k[0])), 4);
    if (!contours.rise.length && doc.P.modes.rise && priorRiseLift) {
      doc.P.modes.rise.knots = doc.P.modes.pooled.knots.map(([pst], k) => [
        roundTo(pst + priorRiseLift[k], 4),
        doc.P.modes.rise.knots[k][1],
      ]);
    }
  }
  if (contours.rise.length && doc.P.modes.rise) {
    const nR = contours.rise.length;
    const wR = nR / (nR + 2.0);
    doc.P.modes.rise.knots = Array.from({ length: 13 }, (_, k) => [
      roundTo(
        (1.0 - wR) * doc.P.modes.rise.knots[k][0] +
          wR * median(contours.rise.map((c) => c[k][0])),
        4,
      ),
      doc.P.modes.rise.knots[k][1],
    ]);
  }
  if (doc.P.link?.by_phone) {
    for (const [sym, list] of vowelCentres.entries()) {
      if (!doc.P.link.by_phone[sym]) continue;
      const w = list.length / (list.length + 2.5);
      doc.P.link.by_phone[sym].centre = [
        roundTo(
          (1.0 - w) * doc.P.link.by_phone[sym].centre[0] + w * median(list.map((x) => x[0])),
          4,
        ),
        roundTo(
          (1.0 - w) * doc.P.link.by_phone[sym].centre[1] + w * median(list.map((x) => x[1])),
          4,
        ),
      ];
    }
  }

  const nextMeta = { ...(doc.meta || {}) };
  delete nextMeta.humanRecordingSeconds;
  delete nextMeta.syntheticTrainingSeconds;
  delete nextMeta.sentences;
  doc.meta = {
    ...nextMeta,
    schema: "genesis.voicelaws.v1",
    voice: name,
    voiceId: name,
    source: "local_wav_adaptation",
    bundledPreset: false,
    rawAudioBytes: 0,
    adaptedClipCount: prevClips + clips.length,
    adaptedAudioSeconds: roundTo(prevSec + addedSec, 5),
    alignedEpisodeCount: prevEpisodes + alignedEpisodes,
    observedPhoneCount: Object.keys(priorCounts).length,
    medianPitchSt: doc.P.base[0],
    anchorVessel: targetVessel.toJSON(),
    adaptedCounts: priorCounts,
  };

  return {
    voiceLaws: doc,
    alignmentSummary: {
      alignedClips: alignedEpisodes,
      alignedPhones: totalAlignedPhones,
      observedUniquePhones: Object.keys(priorCounts).length,
      meanAlignmentCost: alignedEpisodes ? roundTo(costSum / alignedEpisodes, 4) : null,
    },
  };
}

/**
 * Audit a Genesis v1 `{ U, A, P }` voice-laws JSON document for structure,
 * finiteness, byte budget, zero embedded raw audio, and zero human recordings
 * when marked as a bundled preset.
 */
export function auditVoiceLaws(doc, { requireBundledZeroHuman = false } = {}) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, byteLength: 0, phoneCount: 0, errors: ["Document must be a JSON object"] };
  }
  if (doc.version !== 1 || doc.hop_ms !== 10) {
    errors.push(`Expected version=1 and hop_ms=10, got version=${doc.version} hop_ms=${doc.hop_ms}`);
  }
  if (!doc.U?.centres || typeof doc.U.centres !== "object" || !Object.keys(doc.U.centres).length) {
    errors.push("Missing non-empty U.centres duration table");
  }
  const phoneCount = doc.A?.targets && typeof doc.A.targets === "object"
    ? Object.keys(doc.A.targets).length
    : 0;
  if (!phoneCount) {
    errors.push("Missing non-empty A.targets phone table");
  }
  if (!doc.P?.modes?.pooled?.knots) {
    errors.push("Missing P.modes.pooled.knots contour");
  }

  function walk(node, at) {
    if (node === null || node === undefined) return;
    if (typeof node === "number") {
      if (!Number.isFinite(node)) errors.push(`Non-finite number at ${at}`);
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walk(node[i], `${at}[${i}]`);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (FORBIDDEN_VOICELAW_KEYS.has(k.toLowerCase())) {
          errors.push(`Forbidden raw-audio key "${k}" at ${at}`);
        }
        walk(v, at ? `${at}.${k}` : k);
      }
    }
  }
  walk(doc, "");

  if (doc.meta?.rawAudioBytes !== undefined && doc.meta.rawAudioBytes !== 0) {
    errors.push(`Expected meta.rawAudioBytes === 0, got ${doc.meta.rawAudioBytes}`);
  }
  if ((requireBundledZeroHuman || doc.meta?.bundledPreset === true) && doc.meta?.humanRecordingSeconds !== 0) {
    errors.push(`Bundled voiceLaws must have humanRecordingSeconds === 0, got ${doc.meta?.humanRecordingSeconds}`);
  }

  const serialized = JSON.stringify(doc);
  const byteLength = Buffer.byteLength(serialized, "utf8");
  if (byteLength >= 1_000_000) {
    errors.push(`Serialized voiceLaws exceeds 1 MB cap (${byteLength} B)`);
  }

  return {
    ok: errors.length === 0,
    byteLength,
    phoneCount,
    errors,
  };
}
