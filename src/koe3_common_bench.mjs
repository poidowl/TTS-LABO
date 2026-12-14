/**
 * src/koe3_common_bench.mjs — Unified 3-Researcher Plug-in Workbench IF & 1-Command Common Benchmark Scorecard
 *
 * Implements the two structural steering handles for TTS-LABO:
 *   - Handle #1 (共通ベンチの 1 枚表):
 *     1-command automated scorecard covering 花丸実声 (`sample_all_talk.wav`), Haruko reference,
 *     and all 6 adversarial counterexamples (`高音・低音・囁き・破裂音・長母音・語尾`) across
 *     roundtrip criteria (`specAct <= 2.0 dB`, `quietEnv < 0.2`, `F0 / 時間軸 / 音量`) and
 *     independent Anti-Goodhart rulers (`spec64`, `CBL` Cross-Band Link, `AirCaress`).
 *   - Handle #3 (差し替え口 IF の 1 本化):
 *     `入力 (WAV/PCM) -> [Carbon: 表現/変換] -> [Neon: 選択/圧縮/監査] -> [Astra: 合成/司会]`
 *     Single plug-in pipeline contract so any researcher can hot-swap representations, frame selectors,
 *     or renderers on the same workbench without scattering root folders.
 *
 * Zero external dependencies, pure JavaScript ES Module.
 */

import fs from "node:fs";
import path from "node:path";
import {
  VOICED_ERB_GRID,
  hzToErb,
  fftRadix2,
} from "../concepts/koe-script/src/koe_codec.mjs";
import {
  buildErbGrid64,
  extractWavToKoe3,
  encodeKoe3Binary,
  decodeKoe3Binary,
  renderKoe3ToWav,
  swapKoe3Layers,
} from "./koe3_persona.mjs";
import { decodeWav } from "./wav.mjs";
import { synthHaruko } from "./engines/haruko.mjs";
import { measureCrossBandLink1D } from "./cross_band_link.mjs";
import { measureAirCaress1D } from "./air_caress.mjs";

/**
 * Computes roundtrip & Anti-Goodhart multi-ruler metrics between `orig` and `rec` PCM at `sr`.
 */
export function auditKoe3SignalPair(orig, rec, sr) {
  const n = Math.min(orig.length, rec.length);
  const lenMatch = rec.length === orig.length;
  if (n === 0) {
    return {
      specActDb: 0,
      spec64Db: 0,
      quietEnv: 0,
      rmsDiffDb: 0,
      unvAmpDiffDb: 0,
      voicedValleyDiffDb: 0,
      f0OrigHz: 0,
      f0RecHz: 0,
      f0ErrPct: 0,
      envCorr: 1,
      crestDiffDb: 0,
      lenMatch,
      cblOrigCos: 0,
      cblCos: 0,
      cblStatus: "QUIET",
      airOrigPct: 100,
      airCaressPct: 100,
      clickCrest: 0,
      activeFrames: 0,
      quietFrames: 0,
      passGate: lenMatch,
    };
  }

  const fftN = sr > 32000 ? 4096 : 2048;
  const halfN = fftN >> 1;
  const win = Math.round(0.020 * sr);
  const hop = Math.round(0.010 * sr);

  const binErb = new Float64Array(halfN + 1);
  for (let k = 1; k <= halfN; k++) binErb[k] = hzToErb((k * sr) / fftN);
  const maxBinErb = Math.min(halfN, Math.floor((11000.0 * fftN) / sr));

  const erb64 = buildErbGrid64(sr);
  const erbBins64 = Array.from(erb64, (fc) => {
    const bw = Math.max(38.0, 24.7 * (4.37e-3 * fc + 1.0));
    const k0 = Math.max(1, Math.floor(((fc - 0.55 * bw) * fftN) / sr));
    const k1 = Math.min(halfN, Math.ceil(((fc + 0.55 * bw) * fftN) / sr));
    return [k0, Math.max(k0, k1)];
  });

  let gSqO = 0.0, gSqR = 0.0, peakO = 0.0, peakR = 0.0;
  for (let i = 0; i < n; i++) {
    const vo = orig[i], vr = rec[i];
    gSqO += vo * vo;
    gSqR += vr * vr;
    if (Math.abs(vo) > peakO) peakO = Math.abs(vo);
    if (Math.abs(vr) > peakR) peakR = Math.abs(vr);
  }
  if (peakO < 1e-8) {
    return {
      specActDb: 0,
      spec64Db: 0,
      quietEnv: Number(peakR.toFixed(6)),
      rmsDiffDb: 0,
      unvAmpDiffDb: 0,
      voicedValleyDiffDb: 0,
      f0OrigHz: 0,
      f0RecHz: 0,
      f0ErrPct: 0,
      envCorr: peakR < 1e-8 ? 1 : 0,
      crestDiffDb: 0,
      lenMatch,
      cblOrigCos: 0,
      cblCos: 0,
      cblStatus: "QUIET",
      airOrigPct: 100,
      airCaressPct: 100,
      clickCrest: 0,
      activeFrames: 0,
      quietFrames: Math.floor(n / Math.max(1, hop)),
      passGate: lenMatch && peakR < 1e-7,
    };
  }

  const globalRmsO = Math.sqrt(gSqO / n) || 1e-12;
  const globalRmsR = Math.sqrt(gSqR / n) || 1e-12;
  const rmsDiffDb = 20.0 * Math.log10(globalRmsR / globalRmsO);
  const crestDiffDb = 20.0 * Math.log10((peakR / globalRmsR) / Math.max(1e-9, peakO / globalRmsO));

  const frameRmsO = [];
  const frameRmsR = [];
  const frameZcrO = [];
  const reO = new Float64Array(fftN), imO = new Float64Array(fftN);
  const reR = new Float64Array(fftN), imR = new Float64Array(fftN);
  const pO = new Float64Array(halfN + 1);
  const pR = new Float64Array(halfN + 1);

  const frameMae28 = [];
  const frameMae64 = [];

  for (let s0 = 0; s0 + win <= n; s0 += hop) {
    let sqO = 0.0, sqR = 0.0, zc = 0, nW = 0.0;
    reO.fill(0.0); imO.fill(0.0);
    reR.fill(0.0); imR.fill(0.0);
    for (let m = 0; m < win; m++) {
      const hw = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * m) / win);
      const vo = orig[s0 + m], vr = rec[s0 + m];
      sqO += vo * vo;
      sqR += vr * vr;
      if (m > 0 && (vo >= 0.0) !== (orig[s0 + m - 1] >= 0.0)) zc++;
      reO[m] = vo * hw;
      reR[m] = vr * hw;
      nW += hw;
    }
    frameRmsO.push(Math.sqrt(sqO / win));
    frameRmsR.push(Math.sqrt(sqR / win));
    frameZcrO.push(zc / win);

    fftRadix2(reO, imO, false);
    fftRadix2(reR, imR, false);
    const sc2 = 4.0 / (nW * nW);
    for (let k = 1; k <= halfN; k++) {
      pO[k] = (reO[k] * reO[k] + imO[k] * imO[k]) * sc2;
      pR[k] = (reR[k] * reR[k] + imR[k] * imR[k]) * sc2;
    }

    let m28 = 0.0;
    for (let b = 0; b < VOICED_ERB_GRID.length; b++) {
      const te = VOICED_ERB_GRID[b];
      let eO = 1e-11, eR = 1e-11;
      for (let k = 2; k <= maxBinErb; k++) {
        const d = Math.abs(binErb[k] - te);
        if (d <= 1.25) {
          const w = 1.0 - d / 1.25;
          eO += w * pO[k];
          eR += w * pR[k];
        }
      }
      m28 += Math.abs(10.0 * Math.log10(eR) - 10.0 * Math.log10(eO)) / VOICED_ERB_GRID.length;
    }
    frameMae28.push(m28);

    let m64 = 0.0;
    for (let b = 0; b < 64; b++) {
      const [k0, k1] = erbBins64[b];
      let sO = 0.0, sR = 0.0;
      for (let k = k0; k <= k1; k++) {
        sO += pO[k];
        sR += pR[k];
      }
      const dO = 10.0 * Math.log10(Math.max(1e-10, sO / (k1 - k0 + 1)));
      const dR = 10.0 * Math.log10(Math.max(1e-10, sR / (k1 - k0 + 1)));
      m64 += Math.abs(dR - dO) / 64.0;
    }
    frameMae64.push(m64);
  }

  let peakFrameRms = 1e-9;
  for (let f = 0; f < frameRmsO.length; f++) {
    if (frameRmsO[f] > peakFrameRms) peakFrameRms = frameRmsO[f];
  }

  let sum28 = 0.0, sum64 = 0.0, nActive = 0;
  let unvDiffSum = 0.0, nUnv = 0;
  let quietRelSum = 0.0, nQuiet = 0;

  for (let f = 0; f < frameRmsO.length; f++) {
    const rO = frameRmsO[f], rR = frameRmsR[f];
    const relDb = 20.0 * Math.log10(Math.max(1e-8, rO) / peakFrameRms);
    if (relDb > -38.0) {
      sum28 += frameMae28[f];
      sum64 += frameMae64[f];
      nActive++;
      if (frameZcrO[f] > 0.24) {
        unvDiffSum += 20.0 * Math.log10(Math.max(1e-8, rR) / Math.max(1e-8, rO));
        nUnv++;
      }
    }
    if (relDb <= -32.0) {
      const floorRef = Math.max(1e-7, 0.01 * globalRmsO, rO);
      quietRelSum += Math.abs(rR - rO) / floorRef;
      nQuiet++;
    }
  }

  let mO = 0.0, mR = 0.0;
  for (let f = 0; f < frameRmsO.length; f++) { mO += frameRmsO[f]; mR += frameRmsR[f]; }
  mO /= Math.max(1, frameRmsO.length);
  mR /= Math.max(1, frameRmsR.length);
  let cov = 0.0, vO = 0.0, vR = 0.0;
  for (let f = 0; f < frameRmsO.length; f++) {
    const dO = frameRmsO[f] - mO, dR = frameRmsR[f] - mR;
    cov += dO * dR; vO += dO * dO; vR += dR * dR;
  }
  const envCorr = vO > 1e-16 && vR > 1e-16 ? cov / Math.sqrt(vO * vR) : 1.0;

  const refK3 = extractWavToKoe3(orig, sr);
  const recK3 = extractWavToKoe3(rec, sr);
  let valleyDiffSum = 0.0, nVal = 0;
  const valStep = Math.max(1, Math.floor(refK3.cycles.length / 400));
  const aRe = new Float64Array(1024), aIm = new Float64Array(1024);
  const bRe = new Float64Array(1024), bIm = new Float64Array(1024);
  for (let ci = 0; ci < refK3.cycles.length; ci += valStep) {
    const c = refK3.cycles[ci];
    if (c.voiced > 0.6 && c.f0Hz >= 70.0 && c.rmsDb > -35.0) {
      const s0 = Math.round(c.tSec * sr) - 512;
      if (s0 < 0 || s0 + 1024 > n) continue;
      aRe.fill(0.0); aIm.fill(0.0);
      bRe.fill(0.0); bIm.fill(0.0);
      for (let m = 0; m < 1024; m++) {
        const hw = 0.5 - 0.5 * Math.cos((2.0 * Math.PI * m) / 1024);
        aRe[m] = orig[s0 + m] * hw;
        bRe[m] = rec[s0 + m] * hw;
      }
      fftRadix2(aRe, aIm, false);
      fftRadix2(bRe, bIm, false);
      let valO = 0.0, valR = 0.0, cnt = 0;
      for (let h = 3; h <= 16 && (h + 0.5) * c.f0Hz < 0.42 * sr; h++) {
        const k = Math.round(((h + 0.5) * c.f0Hz * 1024) / sr);
        valO += aRe[k] * aRe[k] + aIm[k] * aIm[k];
        valR += bRe[k] * bRe[k] + bIm[k] * bIm[k];
        cnt++;
      }
      if (cnt > 0 && valO > 1e-14) {
        valleyDiffSum += 10.0 * Math.log10(Math.max(1e-14, valR) / valO);
        nVal++;
      }
    }
  }

  const refVoicedCount = refK3.cycles.filter((c) => c.voiced > 0.4 && c.f0Hz > 60).length;
  const recVoicedCount = recK3.cycles.filter((c) => c.voiced > 0.4 && c.f0Hz > 60).length;
  const f0OrigHz = refVoicedCount >= 3 ? refK3.atlas.f0Stats.f0MedHz : 0.0;
  const f0RecHz = recVoicedCount >= 3 ? recK3.atlas.f0Stats.f0MedHz : 0.0;
  const f0ErrPct = f0OrigHz > 0.0 ? (100.0 * Math.abs(f0RecHz - f0OrigHz)) / f0OrigHz : (f0RecHz > 0.0 ? 100.0 : 0.0);

  const cblOrig = measureCrossBandLink1D(orig, sr);
  const cblRec = measureCrossBandLink1D(rec, sr);
  const acOrig = measureAirCaress1D(orig, sr);
  const acRec = measureAirCaress1D(rec, sr);

  const specActDb = nActive ? sum28 / nActive : 0.0;
  const spec64Db = nActive ? sum64 / nActive : 0.0;
  const quietEnv = nQuiet ? quietRelSum / nQuiet : 0.0;

  const passGate =
    specActDb <= 2.0 &&
    quietEnv < 0.2 &&
    lenMatch &&
    Math.abs(rmsDiffDb) <= 1.0 &&
    f0ErrPct <= 5.0 &&
    envCorr >= 0.96;

  return {
    specActDb: Number(specActDb.toFixed(3)),
    spec64Db: Number(spec64Db.toFixed(3)),
    quietEnv: Number(quietEnv.toFixed(4)),
    rmsDiffDb: Number(rmsDiffDb.toFixed(3)),
    unvAmpDiffDb: Number((nUnv ? unvDiffSum / nUnv : 0.0).toFixed(3)),
    voicedValleyDiffDb: Number((nVal ? valleyDiffSum / nVal : 0.0).toFixed(3)),
    f0OrigHz: Number(f0OrigHz.toFixed(1)),
    f0RecHz: Number(f0RecHz.toFixed(1)),
    f0ErrPct: Number(f0ErrPct.toFixed(2)),
    envCorr: Number(envCorr.toFixed(4)),
    crestDiffDb: Number(crestDiffDb.toFixed(3)),
    lenMatch,
    cblOrigCos: cblOrig.diffCosine,
    cblCos: cblRec.diffCosine,
    cblStatus: cblRec.status,
    airOrigPct: acOrig.caressScorePct,
    airCaressPct: acRec.caressScorePct,
    clickCrest: acRec.cochlearClickCrest,
    activeFrames: nActive,
    quietFrames: nQuiet,
    passGate,
  };
}

// ============================================================================
// Handle #3: Unified 3-Researcher Plug-in Workbench Interface (差し替え口 IF の 1 本化)
//   入力 (WAV/PCM) -> [Carbon: 表現/変換] -> [Neon: 選択/圧縮/監査] -> [Astra: 合成/司会]
// ============================================================================

export const DEFAULT_CARBON_KOE3_STAGE = Object.freeze({
  name: "carbon-koe3-v1.1",
  extract(samples, sampleRate) {
    return extractWavToKoe3(samples, sampleRate);
  },
  transform(repr, donorRepr = null, swapOpts = null) {
    return donorRepr && swapOpts ? swapKoe3Layers(repr, donorRepr, swapOpts) : repr;
  },
  encode(repr) {
    return encodeKoe3Binary(repr);
  },
  decode(bytes) {
    return decodeKoe3Binary(bytes);
  },
});

export const DEFAULT_NEON_AUDIT_STAGE = Object.freeze({
  name: "neon-binary-audit-v1",
  selectAndCompress({ repr, bytes, sampleRate, carbonStage = DEFAULT_CARBON_KOE3_STAGE }) {
    const payloadBytes = bytes ?? carbonStage.encode(repr);
    const decodedRepr = carbonStage.decode(payloadBytes);
    return {
      repr: decodedRepr,
      bytes: payloadBytes,
      byteLength: payloadBytes.byteLength,
      sampleRate,
    };
  },
  audit(origSamples, reconSamples, sampleRate) {
    return auditKoe3SignalPair(origSamples, reconSamples, sampleRate);
  },
});

export const DEFAULT_ASTRA_RENDER_STAGE = Object.freeze({
  name: "astra-koe3-lightweight-renderer",
  synthesize({ repr, sampleRate }) {
    const pcm = renderKoe3ToWav(repr, { sampleRate });
    return { samples: pcm, sampleRate: sampleRate ?? repr.sampleRate };
  },
});

/**
 * Executes the single unified 3-researcher voice workbench pipeline:
 *   `input PCM -> [Carbon: extract/transform] -> [Neon: select/compress/audit] -> [Astra: synthesize]`
 */
export function runWorkbenchVoicePipeline(opts = {}) {
  const {
    samples,
    sampleRate = 24000,
    donorSamples = null,
    donorSampleRate = sampleRate,
    swapOpts = null,
    carbonStage = DEFAULT_CARBON_KOE3_STAGE,
    neonStage = DEFAULT_NEON_AUDIT_STAGE,
    astraStage = DEFAULT_ASTRA_RENDER_STAGE,
    runAudit = true,
  } = opts;

  if (!samples || typeof samples.length !== "number") {
    throw new TypeError("runWorkbenchVoicePipeline requires `samples` (Float32Array/TypedArray)");
  }

  const rawRepr = carbonStage.extract(samples, sampleRate);
  const donorRepr = donorSamples ? carbonStage.extract(donorSamples, donorSampleRate) : null;
  const transformedRepr = carbonStage.transform
    ? carbonStage.transform(rawRepr, donorRepr, swapOpts)
    : rawRepr;
  const encodedBytes = carbonStage.encode ? carbonStage.encode(transformedRepr) : null;

  const neonPacket = neonStage.selectAndCompress({
    repr: transformedRepr,
    bytes: encodedBytes,
    sampleRate,
    carbonStage,
  });

  const astraPacket = astraStage.synthesize({
    repr: neonPacket.repr,
    bytes: neonPacket.bytes,
    sampleRate: neonPacket.sampleRate ?? sampleRate,
  });

  const audit =
    runAudit && !donorSamples && neonStage.audit
      ? neonStage.audit(samples, astraPacket.samples, astraPacket.sampleRate)
      : null;

  return {
    stages: {
      carbon: carbonStage.name,
      neon: neonStage.name,
      astra: astraStage.name,
    },
    samples: astraPacket.samples,
    sampleRate: astraPacket.sampleRate,
    byteLength: neonPacket.byteLength ?? (encodedBytes ? encodedBytes.byteLength : 0),
    repr: neonPacket.repr,
    audit,
  };
}

// ============================================================================
// Handle #1: 6 Adversarial Counterexamples + Structural Limit Counterexamples + 1-Sheet Scorecard
// ============================================================================

export function makeKoe3AdversarialSuite(sr = 24000) {
  let rng = 123456789 >>> 0;
  const randn = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const u1 = Math.max(1e-7, rng / 4294967296.0);
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const u2 = rng / 4294967296.0;
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  };

  // 1. 高音 (High Pitch: F0 = 420..490 Hz soprano/excited vowel + breath)
  const nHi = Math.round(0.75 * sr);
  const hiPcm = new Float32Array(nHi);
  let ph = 0.0;
  for (let i = 0; i < nHi; i++) {
    const t = i / sr;
    const f0 = 455.0 + 35.0 * Math.sin(2.0 * Math.PI * 2.2 * t);
    ph += (2.0 * Math.PI * f0) / sr;
    const env = Math.sin(0.5 * Math.PI * Math.min(1.0, t / 0.04)) * Math.sin(0.5 * Math.PI * Math.min(1.0, (0.75 - t) / 0.06));
    let s = 0.0;
    for (let h = 1; h * f0 < 0.45 * sr; h++) {
      const fh = h * f0;
      const form = 1.0 + 2.2 * Math.exp(-(((fh - 950.0) / 220.0) ** 2)) + 1.6 * Math.exp(-(((fh - 2900.0) / 380.0) ** 2));
      s += (form / Math.pow(h, 1.35)) * Math.cos(h * ph + 0.3 * h);
    }
    hiPcm[i] = 0.16 * env * (s + 0.035 * randn());
  }

  // 2. 低音 (Low Pitch: F0 = 73..83 Hz deep chest bass)
  const nLo = Math.round(0.85 * sr);
  const loPcm = new Float32Array(nLo);
  ph = 0.0;
  for (let i = 0; i < nLo; i++) {
    const t = i / sr;
    const f0 = 78.0 + 5.0 * Math.sin(2.0 * Math.PI * 1.5 * t);
    ph += (2.0 * Math.PI * f0) / sr;
    const env = Math.min(1.0, t / 0.05) * Math.min(1.0, (0.85 - t) / 0.08);
    let s = 0.0;
    for (let h = 1; h * f0 < 0.45 * sr; h++) {
      const fh = h * f0;
      const form = 1.0 + 3.0 * Math.exp(-(((fh - 520.0) / 140.0) ** 2)) + 2.0 * Math.exp(-(((fh - 1450.0) / 240.0) ** 2));
      s += (form / Math.pow(h, 1.15)) * Math.cos(h * ph);
    }
    loPcm[i] = 0.14 * env * (s + 0.02 * randn());
  }

  // 3. 囁き (Whisper: breathy formant noise + weak glottal chink)
  const nWh = Math.round(0.75 * sr);
  const whPcm = new Float32Array(nWh);
  let bp1 = 0.0, bp2 = 0.0;
  ph = 0.0;
  for (let i = 0; i < nWh; i++) {
    const t = i / sr;
    const w = randn();
    bp1 = 0.92 * bp1 + 0.08 * w;
    bp2 = 0.65 * bp2 + 0.35 * (w - bp1);
    ph += (2.0 * Math.PI * 215.0) / sr;
    const weakV = t > 0.25 && t < 0.5 ? 0.025 * Math.cos(ph) : 0.0;
    const env = 0.11 * Math.sin(Math.PI * (t / 0.75));
    whPcm[i] = env * (0.9 * bp2 + weakV);
  }

  // 4. 破裂音 (Plosive + Silent Stop Closure -86 dBFS + Burst + Frication)
  const nPl = Math.round(0.85 * sr);
  const plPcm = new Float32Array(nPl);
  ph = 0.0;
  let hpPrev = 0.0;
  for (let i = 0; i < nPl; i++) {
    const t = i / sr;
    const w = randn();
    const hiNoise = w - hpPrev;
    hpPrev = w;
    ph += (2.0 * Math.PI * 235.0) / sr;
    const vWave = 0.22 * (Math.cos(ph) + 0.65 * Math.cos(2.0 * ph + 0.5) + 0.4 * Math.cos(3.0 * ph) + 0.25 * Math.cos(6.0 * ph) + 0.02 * w);
    if (t >= 0.05 && t < 0.25) {
      const fade = Math.min(1.0, (t - 0.05) / 0.015) * Math.min(1.0, (0.25 - t) / 0.012);
      plPcm[i] = fade * vWave + 0.00005 * w;
    } else if (t >= 0.25 && t < 0.33) {
      plPcm[i] = 0.00005 * w;
    } else if (t >= 0.33 && t < 0.345) {
      const u = (t - 0.33) / 0.015;
      plPcm[i] = 0.24 * Math.exp(-2.8 * u) * hiNoise * 0.5;
    } else if (t >= 0.345 && t < 0.405) {
      plPcm[i] = 0.11 * hiNoise * 0.5;
    } else if (t >= 0.405 && t < 0.68) {
      const atk = Math.min(1.0, (t - 0.405) / 0.018) * Math.min(1.0, (0.68 - t) / 0.015);
      plPcm[i] = atk * vWave + 0.00005 * w;
    } else {
      plPcm[i] = 0.00005 * w;
    }
  }

  // 5. 長母音 (Long Sustained Vowel: 1.1 s /a:/ with natural 5.2 Hz vibrato)
  const nLg = Math.round(1.1 * sr);
  const lgPcm = new Float32Array(nLg);
  ph = 0.0;
  for (let i = 0; i < nLg; i++) {
    const t = i / sr;
    const f0 = 248.0 + 4.5 * Math.sin(2.0 * Math.PI * 5.2 * t);
    ph += (2.0 * Math.PI * f0) / sr;
    const env = Math.min(1.0, t / 0.04) * Math.min(1.0, (1.1 - t) / 0.05);
    let s = 0.0;
    for (let h = 1; h <= 38 && h * f0 < 0.45 * sr; h++) {
      const fh = h * f0;
      const form =
        1.0 +
        2.8 * Math.exp(-(((fh - 760.0) / 150.0) ** 2)) +
        2.0 * Math.exp(-(((fh - 1280.0) / 200.0) ** 2)) +
        1.4 * Math.exp(-(((fh - 2850.0) / 320.0) ** 2));
      s += (form / Math.pow(h, 1.25)) * Math.cos(h * ph + 0.2 * h);
    }
    lgPcm[i] = 0.16 * env * (s + 0.03 * randn());
  }

  // 6. 語尾 (Phrase Tail: -44 dB smooth voiced decay into trailing silence)
  const nTl = Math.round(1.0 * sr);
  const tlPcm = new Float32Array(nTl);
  ph = 0.0;
  for (let i = 0; i < nTl; i++) {
    const t = i / sr;
    if (t < 0.85) {
      const f0 = 240.0 - 45.0 * (t / 0.85);
      ph += (2.0 * Math.PI * f0) / sr;
      const dbGain = t < 0.35 ? 0.0 : -44.0 * ((t - 0.35) / 0.50);
      const amp = 0.22 * Math.pow(10.0, dbGain / 20.0) * Math.min(1.0, t / 0.03);
      const s = Math.cos(ph) + 0.55 * Math.cos(2.0 * ph + 0.4) + 0.25 * Math.cos(3.0 * ph) + 0.12 * Math.cos(4.0 * ph);
      const breath = (0.04 + 0.18 * Math.max(0.0, (t - 0.35) / 0.50)) * randn();
      tlPcm[i] = amp * (s + breath) + 0.00005 * randn();
    } else {
      tlPcm[i] = 0.00005 * randn();
    }
  }

  return [
    { id: "high_pitch", label: "反例1: 高音 (420-490Hz)", samples: hiPcm, sampleRate: sr },
    { id: "low_pitch", label: "反例2: 低音 (73-83Hz)", samples: loPcm, sampleRate: sr },
    { id: "whisper", label: "反例3: 囁き (無声フォルマント)", samples: whPcm, sampleRate: sr },
    { id: "plosive_pause", label: "反例4: 破裂音・無音閉鎖", samples: plPcm, sampleRate: sr },
    { id: "long_vowel", label: "反例5: 長母音 (1.1sビブラート)", samples: lgPcm, sampleRate: sr },
    { id: "phrase_tail", label: "反例6: 語尾 (-44dB軟減衰)", samples: tlPcm, sampleRate: sr },
  ];
}

/**
 * Runs the mandatory 1-command Common Benchmark across 花丸実声 (`sample_all_talk.wav`),
 * Haruko speech, and all 6 adversarial counterexamples via the unified plug-in pipeline.
 */
export function runKoe3CommonBenchmark(opts = {}) {
  const wavPath = opts.wavPath ?? path.resolve(process.cwd(), "sample_all_talk.wav");
  const fastRealSlice = Boolean(opts.fast);
  const carbonStage = opts.carbonStage ?? DEFAULT_CARBON_KOE3_STAGE;
  const neonStage = opts.neonStage ?? DEFAULT_NEON_AUDIT_STAGE;
  const astraStage = opts.astraStage ?? DEFAULT_ASTRA_RENDER_STAGE;

  const suite = [];
  if (fs.existsSync(wavPath)) {
    const dec = decodeWav(fs.readFileSync(wavPath));
    const maxLen = fastRealSlice ? Math.min(dec.samples.length, Math.round(6.0 * dec.sampleRate)) : dec.samples.length;
    const clip = maxLen < dec.samples.length ? dec.samples.subarray(0, maxLen) : dec.samples;
    const durSec = (clip.length / dec.sampleRate).toFixed(2);
    suite.push({
      id: fastRealSlice ? "hanamaru_real_6s" : "hanamaru_real_full",
      label: `花丸実声 (${path.basename(wavPath)} ${durSec}s)`,
      samples: clip,
      sampleRate: dec.sampleRate,
    });
  }

  const har = synthHaruko("こんにちは、さしすせそ、ぱぴぷぺぽ。", { preset: "haruko" });
  suite.push({
    id: "haruko_ref",
    label: "春子基準声 (48kHz 子音・母音)",
    samples: har.samples,
    sampleRate: har.sampleRate || 48000,
  });

  suite.push(...makeKoe3AdversarialSuite(24000));

  const rows = [];
  for (const item of suite) {
    const res = runWorkbenchVoicePipeline({
      samples: item.samples,
      sampleRate: item.sampleRate,
      carbonStage,
      neonStage,
      astraStage,
      runAudit: true,
    });
    rows.push({
      id: item.id,
      label: item.label,
      sampleRate: item.sampleRate,
      durationSec: Number((item.samples.length / item.sampleRate).toFixed(2)),
      byteLength: res.byteLength,
      ...res.audit,
    });
  }

  const allPass = rows.every((r) => r.passGate);
  const maxSpecActDb = Math.max(...rows.map((r) => r.specActDb));
  const maxQuietEnv = Math.max(...rows.map((r) => r.quietEnv));

  return {
    stages: {
      carbon: carbonStage.name,
      neon: neonStage.name,
      astra: astraStage.name,
    },
    criteria: {
      specActMaxDb: 2.0,
      quietEnvMax: 0.2,
      rmsDiffMaxDb: 1.0,
      f0ErrMaxPct: 5.0,
    },
    summary: {
      caseCount: rows.length,
      passCount: rows.filter((r) => r.passGate).length,
      allPass,
      maxSpecActDb: Number(maxSpecActDb.toFixed(3)),
      maxQuietEnv: Number(maxQuietEnv.toFixed(4)),
    },
    rows,
  };
}

/**
 * Formats the 1-sheet Markdown scorecard (`共通ベンチの 1 枚表`) ready to paste at the top of Carbon/Neon reports.
 */
export function formatKoe3CommonScorecardMarkdown(report) {
  const lines = [
    `### KOE3 共通ベンチ 1枚表 (\`${report.stages.carbon} -> ${report.stages.neon} -> ${report.stages.astra}\`)`,
    `| ケース | specAct (28-ERB) | spec64 (狭帯域) | quietEnv | RMS誤差 | F0誤差 | 時間相関 envR | CBL (元→再) | AirCaress (元→再) | 判定 |`,
    `| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |`,
  ];
  for (const r of report.rows) {
    const signRms = (r.rmsDiffDb >= 0 ? "+" : "") + r.rmsDiffDb.toFixed(2);
    lines.push(
      `| ${r.label} | **${r.specActDb.toFixed(2)} dB** | ${r.spec64Db.toFixed(2)} dB | **${r.quietEnv.toFixed(3)}** | ${signRms} dB | ${r.f0ErrPct.toFixed(1)}% | ${r.envCorr.toFixed(4)} | ${r.cblOrigCos.toFixed(3)}→${r.cblCos.toFixed(3)} | ${r.airOrigPct}%→${r.airCaressPct}% | ${r.passGate ? "PASS" : "FAIL"} |`
    );
  }
  lines.push(
    `\n- **総合判定**: **${report.summary.passCount}/${report.summary.caseCount} PASS**（最大 \`specAct\` = **${report.summary.maxSpecActDb.toFixed(2)} dB** ≤ 2.0 dB / 最大 \`quietEnv\` = **${report.summary.maxQuietEnv.toFixed(3)}** < 0.200）`
  );
  return lines.join("\n");
}
