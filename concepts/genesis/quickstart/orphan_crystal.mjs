/**
 * Self-contained 48 kHz crystal KOE1 scorer and renderer for the default
 * `orphan` first-shot voice (0 B recordings, 0 B neural weights, pure JS + WASM).
 *
 * Signal path:
 *   - Compact Kana -> KOE1 (52 B / 10 ms) WASM scorer (`solo02.wasm`, rate 1.05)
 *   - Continuous sample-by-sample interpolation of F0, 28-ERB voiced envelope & 12-ERB air
 *   - Per-voiced-segment locked spectral balance plateaus (zero intra-vowel wah swing)
 *   - Loudness-coupled glottal adduction tilt & pitch-velocity effort hysteresis
 *   - Linear H1..H5 oral phase + golden-angle dispersion on H6+ + upper-band phase drift
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ORPHAN_SR = 48000;
export const KOE_HEADER_BYTES = 16;
export const KOE_FRAME_BYTES = 52;
export const N_VOICED_ERB = 28;
export const N_LOW_PHASE = 8;
export const N_AIR_ERB = 12;

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
const CHUNK_CHAR_LIMIT = 240;

function hzToErb(f) {
  return 21.4 * Math.log10(1.0 + 0.00437 * Math.max(1.0, f));
}

function erbToHz(e) {
  return (Math.pow(10.0, e / 21.4) - 1.0) / 0.00437;
}

export const VOICED_HZ_GRID = (() => {
  const lo = hzToErb(70.0);
  const hi = hzToErb(10800.0);
  const grid = new Float64Array(N_VOICED_ERB);
  for (let i = 0; i < N_VOICED_ERB; i++) {
    grid[i] = erbToHz(lo + (hi - lo) * (i / (N_VOICED_ERB - 1)));
  }
  return grid;
})();

export const AIR_HZ_GRID = (() => {
  const lo = hzToErb(70.0);
  const hi = hzToErb(11000.0);
  const grid = new Float64Array(N_AIR_ERB);
  for (let i = 0; i < N_AIR_ERB; i++) {
    grid[i] = erbToHz(lo + (hi - lo) * (i / (N_AIR_ERB - 1)));
  }
  return grid;
})();

export const ORPHAN_PROFILE = Object.freeze({
  pitchSt: 2.6,
  iqrScale: 1.28,
  f1Scale: 1.01,
  f2Scale: 1.12,
  smileEndSt: 1.2,
  smileBrightDb: 1.4,
  smileBrightHz: 3200,
  smileBrightOct: 0.55,
  tiltDbPerOct: -0.28,
  h1WarmthDb: 1.2,
  h2GlossDb: 0.8,
  chestCutDb: -1.3,
  nasalCutDb: -5.8,
  silkCutHz: 4400,
  silkSlope: 11.0,
  midBalanceDb: 10.6,
  midHiA: 1800,
  midHiB: 2600,
  harmHighBalanceDb: 12.0,
  upperHarmCutHz: 4400,
  highBalanceDb: 17.5,
  hiLoA: 3300,
  hiLoB: 5200,
  lockBalancePerSegment: true,
  phaseLinearSlope: -0.35,
  phaseLinearMaxH: 5,
  phaseDriftHz: 42.0,
  driftStartHz: 2300,
  driftDepth: 1.85,
  microJitter: 0.0,
  adductionCoupling: 1.2,
  hystGainPerSt: -0.40,
  hystMaxDb: 1.6,
  airGainDb: 0.0,
  voicedAirScale: 0.44,
  unvoicedAirScale: 0.56,
  consonantSoftness: 1.0,
  attackMs: 3.4,
  releaseMs: 9.8,
  recommendedRate: 1.05,
});

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function interpLogGrid(hzGrid, dbArr, fHz) {
  const n = hzGrid.length;
  if (fHz <= hzGrid[0]) return dbArr[0];
  if (fHz >= hzGrid[n - 1]) return dbArr[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (hzGrid[mid] <= fHz) lo = mid;
    else hi = mid;
  }
  const f0 = hzGrid[lo];
  const f1 = hzGrid[hi];
  const u = (Math.log(fHz) - Math.log(f0)) / Math.max(1e-9, Math.log(f1) - Math.log(f0));
  return dbArr[lo] * (1.0 - u) + dbArr[hi] * u;
}

function warpFreqNonLinear(f, f1Scale, f2Scale) {
  const ramp = (x, l, h) => {
    const t = clamp((x - l) / (h - l), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  };
  const wMid = ramp(f, 850, 1450) * (1.0 - 0.5 * ramp(f, 4000, 7500));
  const scale = f1Scale + (f2Scale - f1Scale) * wMid;
  return f / scale;
}

function makeBiquadBP(sr, fc, Q) {
  const w0 = (2.0 * Math.PI * clamp(fc, 80, sr * 0.44)) / sr;
  const alpha = Math.sin(w0) / (2.0 * Q);
  const a0 = 1.0 + alpha;
  return {
    b0: alpha / a0,
    b2: -alpha / a0,
    a1: (-2.0 * Math.cos(w0)) / a0,
    a2: (1.0 - alpha) / a0,
    x1: 0.0,
    x2: 0.0,
    y1: 0.0,
    y2: 0.0,
  };
}

function stepBiquad(bq, x) {
  const y = bq.b0 * x + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
  bq.x2 = bq.x1;
  bq.x1 = x;
  bq.y2 = bq.y1;
  bq.y1 = y;
  return y;
}

let cachedWasmExports = null;

export function resolveScorerWasmPath() {
  const localPacked = path.join(__dirname, "wasm", "solo02.wasm");
  if (fs.existsSync(localPacked)) return localPacked;
  const repoPath = path.resolve(__dirname, "../../astra/talk-mc/solo02/solo02.wasm");
  if (fs.existsSync(repoPath)) return repoPath;
  throw new Error(`Unable to locate solo02.wasm (checked ${localPacked} and ${repoPath})`);
}

function loadScorerWasm() {
  if (cachedWasmExports) return cachedWasmExports;
  const bytes = fs.readFileSync(resolveScorerWasmPath());
  const mod = new WebAssembly.Module(bytes);
  cachedWasmExports = new WebAssembly.Instance(mod, {}).exports;
  return cachedWasmExports;
}

function splitReadingChunks(reading) {
  const chars = [...String(reading ?? "").trim()];
  if (chars.length <= CHUNK_CHAR_LIMIT) return [chars.join("")];
  const parts = [];
  const pause = /[、。,.!? ]/u;
  const dependent = /[ぁぃぅぇぉっゃゅょー]/u;
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + CHUNK_CHAR_LIMIT, chars.length);
    if (end < chars.length) {
      const fallback = end;
      while (end > start + CHUNK_CHAR_LIMIT / 2 && !pause.test(chars[end - 1])) end--;
      if (end <= start + CHUNK_CHAR_LIMIT / 2) end = fallback;
      while (end > start + 1 && dependent.test(chars[end])) end--;
    }
    const piece = chars.slice(start, end).join("").trim();
    if (piece) parts.push(piece);
    start = end;
  }
  return parts;
}

function scoreSingleChunk(w, text, rate) {
  const data = new TextEncoder().encode(text);
  const ptr = w.alloc(data.length);
  if (!ptr) throw new Error("Scorer failed to allocate input buffer");
  let rc;
  try {
    new Uint8Array(w.memory.buffer, ptr, data.length).set(data);
    rc = w.synth(ptr, data.length, rate);
  } finally {
    w.dealloc(ptr, data.length);
  }
  if (rc !== 0) {
    const msg = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
    throw new Error(msg || `Scorer failed (${rc})`);
  }
  return new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
}

function joinKoe1Chunks(parts) {
  if (parts.length === 1) return parts[0];
  const totalBytes = parts.reduce((acc, p) => acc + p.byteLength - KOE_HEADER_BYTES, KOE_HEADER_BYTES);
  const out = new Uint8Array(totalBytes);
  out.set(parts[0].subarray(0, KOE_HEADER_BYTES));
  const dv = new DataView(out.buffer);
  const hop = dv.getUint16(14, true);
  const totalFrames = (totalBytes - KOE_HEADER_BYTES) / KOE_FRAME_BYTES;
  dv.setUint32(10, totalFrames * hop, true);
  let off = KOE_HEADER_BYTES;
  for (const p of parts) {
    const payload = p.subarray(KOE_HEADER_BYTES);
    out.set(payload, off);
    off += payload.byteLength;
  }
  return out;
}

export function scoreOrphanKoe1(reading, rate = ORPHAN_PROFILE.recommendedRate) {
  const w = loadScorerWasm();
  const safeRate = clamp(Number(rate) || ORPHAN_PROFILE.recommendedRate, 0.65, 1.6);
  const chunks = splitReadingChunks(reading);
  const parts = chunks.map((chunk) => scoreSingleChunk(w, chunk, safeRate));
  return joinKoe1Chunks(parts);
}

export function parseKoe1Bytes(koeBytes) {
  const u8 = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  if (u8.byteLength < KOE_HEADER_BYTES) {
    throw new Error(`Truncated KOE1 header (${u8.byteLength} B)`);
  }
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (magic !== "KOE1") throw new Error(`Invalid KOE1 magic: ${magic}`);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const version = dv.getUint16(4, true);
  const sr = dv.getUint32(6, true);
  const totalSamples = dv.getUint32(10, true);
  const hop = dv.getUint16(14, true);
  if (version !== 1 || sr < 4000 || sr > 192000 || hop < 1) {
    throw new Error(`Unsupported KOE1 header (v=${version}, sr=${sr}, hop=${hop})`);
  }
  const nFrames = Math.floor((u8.byteLength - KOE_HEADER_BYTES) / KOE_FRAME_BYTES);
  const frames = new Array(nFrames);
  let off = KOE_HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const f0 = dv.getUint16(off, true) / 32.0;
    off += 2;
    const attackTilt = u8[off++] / 255.0;
    const shimmer = u8[off++] / 255.0;
    const voicedDb = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) voicedDb[b] = DB_FLOOR + u8[off++] * DB_STEP;
    const lowPhase = new Float64Array(N_LOW_PHASE);
    for (let m = 0; m < N_LOW_PHASE; m++) lowPhase[m] = (u8[off++] / 256.0) * 2.0 * Math.PI - Math.PI;
    const airBinDb = new Float64Array(N_AIR_ERB);
    for (let b = 0; b < N_AIR_ERB; b++) airBinDb[b] = DB_FLOOR + u8[off++] * DB_STEP;
    frames[k] = { f0, attackTilt, shimmer, voicedDb, lowPhase, airBinDb };
  }
  return { version, sr, totalSamples, hop, nFrames, frames, byteLength: u8.byteLength };
}

/**
 * Render a KOE1 v1 byte buffer directly into 48 kHz Float32Array PCM using
 * the crisp crystal harmonic + 12-band air bank architecture.
 *
 * When `opts.frameMods` is omitted (default `orphan` playback), executes with
 * zero per-frame perturbation so output matches the reference crystal curve
 * sample-for-sample.
 */
export function renderOrphanCrystal48k(koeBytes, overrides = {}) {
  const opts = { ...ORPHAN_PROFILE, ...overrides };
  const frameMods = Array.isArray(opts.frameMods) ? opts.frameMods : null;

  const parsed = parseKoe1Bytes(koeBytes);
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = ORPHAN_SR;
  if (!nFrames) return { samples: new Float32Array(0), sr, sampleRate: sr };

  const hop = Math.round((srcHop / srcSr) * sr);
  const totalSamples = nFrames * hop;

  // 1) Median voiced F0 & median voiced low-band energy
  const voicedF0s = [];
  const voicedLows = [];
  const voicedFlag = new Float64Array(nFrames);
  for (let i = 0; i < nFrames; i++) {
    if (frames[i].f0 > 60) {
      voicedFlag[i] = 1.0;
      voicedF0s.push(frames[i].f0);
      let s = 0.0;
      for (let b = 2; b <= 10; b++) s += frames[i].voicedDb[b];
      voicedLows.push(s / 9.0);
    }
  }
  voicedF0s.sort((a, b) => a - b);
  voicedLows.sort((a, b) => a - b);
  const f0Med = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : 280.0;
  const lowMedDb = voicedLows.length ? voicedLows[voicedLows.length >> 1] : -30.0;

  // Phrase-head/end contour lift & onset bounce
  const smilePitchSt = new Float64Array(nFrames);
  const bounceDb = new Float64Array(nFrames);
  const headLiftSt = opts.headLiftSt ?? 0.0;
  const smileEndSt = opts.smileEndSt ?? 0.0;
  const onsetBounceDb = opts.onsetBounceDb ?? 0.0;
  if (headLiftSt > 0 || smileEndSt > 0 || onsetBounceDb > 0) {
    const runs = [];
    for (let i = 0; i < nFrames;) {
      if (voicedFlag[i] > 0.5) {
        let j = i;
        while (j < nFrames && voicedFlag[j] > 0.5) j++;
        runs.push([i, j]);
        i = j;
      } else {
        i++;
      }
    }
    for (let r = 0; r < runs.length; r++) {
      const [s, e] = runs[r];
      const len = e - s;
      if (onsetBounceDb > 0 && len >= 3) {
        const bLen = Math.min(4, len);
        for (let k = 0; k < bLen; k++) bounceDb[s + k] += onsetBounceDb * Math.sin((Math.PI * (k + 0.5)) / bLen);
      }
      const prevGap = r === 0 ? 99 : s - runs[r - 1][1];
      if (headLiftSt > 0 && prevGap >= 7 && len >= 4) {
        const hLen = Math.min(7, len);
        for (let k = 0; k < hLen; k++) {
          const u = 1.0 - k / hLen;
          smilePitchSt[s + k] += headLiftSt * u * u;
        }
      }
      const nextGap = r === runs.length - 1 ? 99 : runs[r + 1][0] - e;
      if (smileEndSt > 0 && nextGap >= 7 && len >= 5) {
        const isFinal = r === runs.length - 1;
        const tailLen = Math.min(isFinal ? 14 : 9, len);
        const lift = isFinal ? smileEndSt : smileEndSt * 0.65;
        for (let k = 0; k < tailLen; k++) {
          const u = (k + 1) / tailLen;
          smilePitchSt[e - tailLen + k] += lift * (u * u * (3.0 - 2.0 * u));
        }
      }
    }
  }

  // 2) Smooth F0 trajectory
  const f0Arr = new Float64Array(nFrames);
  const accentSparkDb = new Float64Array(nFrames);
  const accentSparkCfg = opts.accentSparkDb ?? 0.0;
  for (let i = 0; i < nFrames; i++) {
    if (voicedFlag[i] > 0.5) {
      const modSt = frameMods?.[i]?.dSt ?? 0.0;
      const st = 12.0 * Math.log2(frames[i].f0 / f0Med);
      f0Arr[i] = clamp(
        f0Med * Math.pow(2.0, (st * opts.iqrScale + (opts.pitchSt ?? 0.0) + smilePitchSt[i] + modSt) / 12.0),
        75,
        620,
      );
      if (accentSparkCfg > 0 && st > 0) {
        accentSparkDb[i] = clamp(st / 4.0, 0.0, 1.0) * accentSparkCfg;
      }
    }
  }
  let lastF0 = f0Med * Math.pow(2.0, (opts.pitchSt ?? 0.0) / 12.0);
  for (let i = 0; i < nFrames; i++) {
    if (f0Arr[i] > 60) lastF0 = f0Arr[i];
    else f0Arr[i] = lastF0;
  }
  const f0Smooth = new Float64Array(f0Arr);
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] > 0.5 && voicedFlag[i] > 0.5 && voicedFlag[i + 1] > 0.5) {
      f0Smooth[i] = 0.22 * f0Arr[i - 1] + 0.56 * f0Arr[i] + 0.22 * f0Arr[i + 1];
    }
  }

  // Pitch-velocity vocal effort hysteresis
  const hystPerSt = opts.hystGainPerSt ?? 0.0;
  const hystMax = opts.hystMaxDb ?? 0.0;
  const hystGainDb = new Float64Array(nFrames);
  if (hystPerSt !== 0 && hystMax > 0) {
    for (let i = 0; i < nFrames; i++) {
      if (voicedFlag[i] > 0.5) {
        const i0 = Math.max(0, i - 2);
        const i1 = Math.min(nFrames - 1, i + 2);
        const dSt = 12.0 * Math.log2(f0Smooth[i1] / Math.max(60.0, f0Smooth[i0]));
        hystGainDb[i] = clamp(dSt * hystPerSt, -hystMax, hystMax);
      }
    }
  }

  // Frame envelopes
  const adductionCpl = opts.adductionCoupling ?? 0.0;
  const useNonLinear = opts.f1Scale != null && opts.f2Scale != null;
  const smileBrightDb = opts.smileBrightDb ?? 0.0;
  const smileBrightHz = opts.smileBrightHz ?? 2300;
  const voicedEnv = Array.from({ length: nFrames }, () => new Float64Array(N_VOICED_ERB));
  const airEnv = Array.from({ length: nFrames }, () => new Float64Array(N_AIR_ERB));

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    const modDb = frameMods?.[i]?.dDb ?? 0.0;
    const modAlpha = frameMods?.[i]?.dAlpha ?? 0.0;
    const modBreath = frameMods?.[i]?.breathMix ?? 0.0;
    let adductionTilt = 0.0;
    if (fr.f0 > 60 && adductionCpl > 0) {
      let s = 0.0;
      for (let b = 2; b <= 10; b++) s += fr.voicedDb[b];
      const relDb = clamp(s / 9.0 - lowMedDb, -8.0, 8.0);
      adductionTilt = (relDb / 8.0) * adductionCpl;
    }

    for (let b = 0; b < N_VOICED_ERB; b++) {
      const f = VOICED_HZ_GRID[b];
      const srcF = useNonLinear
        ? warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale)
        : f / (opts.formantScale ?? 1.0);
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, srcF);
      db += (opts.tiltDbPerOct + adductionTilt - modAlpha * 0.8) * Math.log2(Math.max(120, f) / 1500);
      db += opts.chestCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 340) / 0.50, 2));
      db += (opts.nasalCutDb ?? -6.0) * Math.exp(-0.5 * Math.pow(Math.log2(f / 1150) / 0.45, 2));
      if (smileBrightDb > 0) {
        const oct = opts.smileBrightOct ?? 0.65;
        db += smileBrightDb * Math.exp(-0.5 * Math.pow(Math.log2(f / smileBrightHz) / oct, 2));
      }
      db += hystGainDb[i] + bounceDb[i] + accentSparkDb[i] + modDb;
      if (f > 9500) db -= 6.0 * Math.log2(f / 9500);
      voicedEnv[i][b] = db;
    }

    for (let b = 0; b < N_AIR_ERB; b++) {
      let db = fr.airBinDb[b] + opts.airGainDb + modDb + modBreath * 10.0;
      const f = AIR_HZ_GRID[b];
      if (fr.f0 > 60 && f < 1600) db -= 16.0 * (1.0 - f / 1600);
      if (voicedFlag[i] && fr.airBinDb[b] > -95) {
        const before = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, f);
        const src = useNonLinear
          ? warpFreqNonLinear(f, opts.f1Scale, opts.f2Scale)
          : f / (opts.formantScale ?? 1.0);
        const after = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, src);
        db += clamp(after - before, -6.0, 6.0);
      }
      airEnv[i][b] = fr.airBinDb[b] <= -95 ? -95 : db;
    }
  }

  // Per-voiced-segment median F0: locks harmonic balance inside each vowel
  const segMedF0 = new Float64Array(nFrames);
  for (let i = 0; i < nFrames;) {
    if (voicedFlag[i] > 0.5) {
      let j = i;
      const vals = [];
      while (j < nFrames && voicedFlag[j] > 0.5) {
        vals.push(f0Smooth[j]);
        j++;
      }
      vals.sort((a, b) => a - b);
      const med = vals[vals.length >> 1];
      for (let k = i; k < j; k++) segMedF0[k] = med;
      i = j;
    } else {
      segMedF0[i] = f0Smooth[i];
      i++;
    }
  }

  const vEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(voicedEnv[i]));
  const aEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(airEnv[i]));
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] === voicedFlag[i] && voicedFlag[i + 1] === voicedFlag[i]) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        vEnvSm[i][b] = 0.14 * voicedEnv[i - 1][b] + 0.72 * voicedEnv[i][b] + 0.14 * voicedEnv[i + 1][b];
      }
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      if (frames[i].airBinDb[b] <= -95) continue;
      aEnvSm[i][b] = 0.15 * airEnv[i - 1][b] + 0.70 * airEnv[i][b] + 0.15 * airEnv[i + 1][b];
    }
  }

  // 3) Smooth split harmonic / air spectral balance plateaus
  const midDb = opts.midBalanceDb ?? 0.0;
  const highDb = opts.highBalanceDb ?? 0.0;
  const midHiA = opts.midHiA ?? 1800;
  const midHiB = opts.midHiB ?? 2600;
  const hiLoA = opts.hiLoA ?? 3300;
  const hiLoB = opts.hiLoB ?? 5200;
  const locked = opts.lockBalancePerSegment ?? true;
  const useSplitBal = opts.harmHighBalanceDb != null && opts.upperHarmCutHz != null;
  const ramp = (f, l, h) => {
    const t = clamp((f - l) / (h - l), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  };
  const balanceDb = (f) =>
    midDb * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
    highDb * (ramp(f, hiLoA, hiLoB) - ramp(f, 9000, 11200));
  const harmBalanceDb = useSplitBal
    ? (f) =>
        midDb * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
        opts.harmHighBalanceDb * (ramp(f, 2600, 3800) - ramp(f, opts.upperHarmCutHz, opts.upperHarmCutHz + 1800))
    : balanceDb;
  const airBalanceDb = useSplitBal
    ? (f) =>
        midDb * 0.5 * (ramp(f, 560, 950) - ramp(f, midHiA, midHiB)) +
        highDb * (ramp(f, hiLoA, hiLoB) - ramp(f, 9200, 11400))
    : balanceDb;

  // 4) 12-band smooth air bank
  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));
  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  // 5) Golden-angle phase dispersion on H6+ + high-band phase micro-dispersion
  const MAX_H = 52;
  const phaseSlope = opts.phaseLinearSlope ?? -0.35;
  const phaseLinearMaxH = opts.phaseLinearMaxH ?? 5;
  const phaseDriftHz = opts.phaseDriftHz ?? 42.0;
  const driftStartHz = opts.driftStartHz ?? 2300;
  const driftDepth = opts.driftDepth ?? 1.85;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  const driftRate = new Float64Array(MAX_H + 1);
  const driftPh = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    if (h <= phaseLinearMaxH) {
      harmDispPhase[h] = phaseSlope * (h - 1);
    } else {
      harmDispPhase[h] = ((h * 2.399963229728653) + (h * h * 0.41887902)) % (2.0 * Math.PI);
    }
    driftRate[h] = phaseDriftHz * (0.7 + 0.6 * (((h * 7919) % 97) / 97));
    driftPh[h] = ((h * 1.61803398875) % 1.0) * 2.0 * Math.PI;
  }

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0;
  const gateAtk = 1.0 - Math.exp(-1.0 / ((opts.attackMs ?? 5.5) * 0.001 * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / ((opts.releaseMs ?? 12.0) * 0.001 * sr));

  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  const silkSlope = opts.silkSlope ?? 5.0;
  const h2Gloss = opts.h2GlossDb ?? 0.0;
  const vAirScale = opts.voicedAirScale ?? 0.42;
  const uAirScale = opts.unvoicedAirScale ?? 0.58;

  function computeHarmAmps(f0, envDb, refF0, dst) {
    dst.fill(0.0);
    if (f0 < 60) return;
    const nyq = 0.44 * sr;
    const maxH = Math.min(MAX_H, Math.floor(nyq / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      if (h === 1) db += opts.h1WarmthDb;
      else if (h === 2) db += h2Gloss;
      if (fh > opts.silkCutHz) {
        db -= silkSlope * Math.log2(fh / opts.silkCutHz);
      }
      if (midDb !== 0 || highDb !== 0) {
        db += harmBalanceDb(locked ? h * refF0 : fh);
      }
      dst[h] = Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(airDb, isVoiced, dst) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      if (db <= -90.0) {
        dst[b] = 0.0;
      } else {
        const scale = isVoiced ? vAirScale : uAirScale * (opts.consonantSoftness ?? 1.0);
        const extra = (midDb !== 0 || highDb !== 0) ? airBalanceDb(AIR_HZ_GRID[b]) : 0.0;
        dst[b] = Math.pow(10.0, (db + extra) / 20.0) * scale;
      }
    }
  }

  let jitLp = 0.0;
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2.0 * Math.PI * 11500) / sr);
  const jitAlpha = 1.0 - Math.exp((-2.0 * Math.PI * 18) / sr);
  const microJitter = opts.microJitter ?? 0.0;
  let dcX1 = 0.0;
  let dcY1 = 0.0;

  computeHarmAmps(f0Smooth[0], vEnvSm[0], segMedF0[0], curHAmps);
  if (!voicedFlag[0] || !frames[0].voicedDb.some((x) => x > -95)) curHAmps.fill(0.0);
  computeAirGains(aEnvSm[0], voicedFlag[0] > 0.5, curAirG);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Smooth[fi];
    const f0B = f0Smooth[ni];
    const vTarget = voicedFlag[fi];
    computeHarmAmps(f0B, vEnvSm[ni], segMedF0[ni], nxtHAmps);
    if (!voicedFlag[ni] || !frames[ni].voicedDb.some((x) => x > -95)) nxtHAmps.fill(0.0);
    computeAirGains(aEnvSm[ni], voicedFlag[ni] > 0.5, nxtAirG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));
    for (let s = 0; s < hop; s++) {
      const u = s / hop;
      const f0 = f0A + (f0B - f0A) * u;
      const tSec = (fi * hop + s) / sr;
      const wn = nextNoise();
      let f0Inst;
      if (microJitter > 0) {
        jitLp += jitAlpha * (wn - jitLp);
        f0Inst = f0 * (1.0 + microJitter * jitLp);
      } else {
        f0Inst = f0 * (1.0 + 0.0018 * Math.sin(2.0 * Math.PI * 5.2 * tSec));
      }

      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      phase += (2.0 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) phase -= 2.0 * Math.PI;

      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            const fh = h * f0;
            let ph = h * phase + harmDispPhase[h];
            if (fh > driftStartHz && phaseDriftHz > 0) {
              const depth = clamp((fh - driftStartHz) / 2200, 0.0, 1.0) * driftDepth;
              ph += depth * Math.sin(2.0 * Math.PI * driftRate[h] * tSec + driftPh[h]);
            }
            voicedSample += amp * Math.cos(ph);
          }
        }
        voicedSample *= vGate * 2.2;
      }

      let airSample = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        const filt = stepBiquad(airFilters[b], wn);
        if (g > 1e-6) airSample += filt * g * 2.8;
      }

      const y = voicedSample + airSample;
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[fi * hop + s] = dc;
    }

    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
  }

  let sq = 0.0;
  for (let i = 0; i < totalSamples; i++) sq += out[i] * out[i];
  const rms = Math.sqrt(sq / Math.max(1, totalSamples));
  let gain = rms > 1e-7 ? 0.155 / rms : 1.0;
  let pk = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.88) gain *= 0.88 / pk;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  return { samples: out, sr, sampleRate: sr };
}
