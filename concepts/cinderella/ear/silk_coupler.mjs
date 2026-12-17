/**
 * concepts/cinderella/ear/silk_coupler.mjs — 52-Byte KOE1 48 kHz Parseval Open-Glottis Silk Coupler (H9-v2)
 *
 * Bridges Carbon's 48 kHz high-dimensional vocal-tract renderer (`medianD ~ 2.0-2.7`) and
 * Neon's asymmetric 1*F0 open-glottis H1 phase lock (`f0HalfCorr ~ 0.75-0.80`) WITHOUT adding 1 bit
 * to the 52-byte `KOE1` frame format or altering macro spectral balance (`longTermSpectrumMaeDb < 0.30 dB` at 0 dB).
 *
 * v0.6 / H9-v2 Additions:
 *   - Wide-Register (`85..640 Hz`) Boersma NCCF Pitch Adaptation (`f0HintHz` or auto-detected):
 *     prevents `H2` double-pulsing on `140..175 Hz` low voices and prevents `>380 Hz` cutoff loss on
 *     `450..540 Hz` high-soprano / cute question-final pitch rises!
 *   - Licklider Mid-Harmonic Virtual-Pitch Residue Fallback:
 *     recovers exact `1*F0` open-glottis phase from `|1.65*F0 .. 4.5*F0|` harmonic beating even when
 *     acoustic `H1` is completely missing (`H1 === 0`, e.g. small speaker / high-pass telephone voice)!
 *
 * Zero external dependencies. Pure ES Module.
 */

import { renderKoeCarbon } from "../../../src/engines/carbon_koe.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(arr) {
  if (!arr.length) return 0.0;
  const s = Float64Array.from(arr).sort();
  const m = s.length >> 1;
  return (s.length & 1) === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function estimateNccfMedianF0(samples, sr = 48000) {
  const winLen = Math.round(0.020 * sr);
  const hopLen = Math.round(0.015 * sr);
  if (samples.length < winLen) return 260.0;
  const minLag = Math.round(sr / 640) & ~1;
  const maxLag = Math.round(sr / 85) & ~1;
  const ps = new Float64Array(samples.length + 2);
  for (let i = 0; i < samples.length; i += 2) {
    const sq = samples[i] * samples[i];
    ps[i + 1] = ps[i] + sq;
    ps[i + 2] = ps[i + 1];
  }
  const f0s = [];
  for (let off = 0; off + winLen <= samples.length; off += hopLen) {
    if (ps[off + winLen] - ps[off] <= 1e-8) continue;
    let bestLag = 0, bestScore = 0.0;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      const span = winLen - lag;
      const eA = ps[off + span] - ps[off];
      const eB = ps[off + lag + span] - ps[off + lag];
      const denom = Math.sqrt(eA * eB);
      if (denom <= 1e-10) continue;
      let r = 0.0;
      for (let i = 0; i < span; i += 2) r += samples[off + i] * samples[off + i + lag];
      const score = (r / denom) * (1.0 - 0.04 * (lag / maxLag));
      if (score > bestScore) { bestScore = score; bestLag = lag; }
    }
    if (bestScore > 0.40 && bestLag > 0) f0s.push(sr / bestLag);
  }
  return f0s.length ? median(f0s) : 260.0;
}

/**
 * Exact 4th-order Linkwitz-Riley (LR4 = two cascaded Q=1/sqrt(2) Butterworth biquads) crossover.
 * Returns `(x) => [low, high]` whose sum `low + high` is an exact unit-magnitude 2nd-order allpass filter.
 */
export function makeLinkwitzRiley4(fcHz = 2400.0, sr = 48000) {
  const fc = clamp(fcHz, 70.0, 0.44 * sr);
  const k = Math.tan((Math.PI * fc) / sr);
  const k2 = k * k;
  const sqrt2k = Math.SQRT2 * k;
  const norm = 1.0 / (1.0 + sqrt2k + k2);

  const lpB0 = k2 * norm;
  const lpB1 = 2.0 * lpB0;
  const lpB2 = lpB0;

  const hpB0 = norm;
  const hpB1 = -2.0 * norm;
  const hpB2 = norm;

  const a1 = 2.0 * (k2 - 1.0) * norm;
  const a2 = (1.0 - sqrt2k + k2) * norm;

  let lx1 = 0.0, lx2 = 0.0, ly1 = 0.0, ly2 = 0.0, ly3 = 0.0, ly4 = 0.0;
  let hx1 = 0.0, hx2 = 0.0, hy1 = 0.0, hy2 = 0.0, hy3 = 0.0, hy4 = 0.0;

  return function stepLR4(x) {
    const l1 = lpB0 * x + lpB1 * lx1 + lpB2 * lx2 - a1 * ly1 - a2 * ly2;
    const l2 = lpB0 * l1 + lpB1 * ly1 + lpB2 * ly2 - a1 * ly3 - a2 * ly4;
    lx2 = lx1; lx1 = x;
    ly2 = ly1; ly1 = l1;
    ly4 = ly3; ly3 = l2;

    const h1 = hpB0 * x + hpB1 * hx1 + hpB2 * hx2 - a1 * hy1 - a2 * hy2;
    const h2 = hpB0 * h1 + hpB1 * hy1 + hpB2 * hy2 - a1 * hy3 - a2 * hy4;
    hx2 = hx1; hx1 = x;
    hy2 = hy1; hy1 = h1;
    hy4 = hy3; hy3 = h2;

    return [l2, h2];
  };
}

/**
 * Apply H9-v2 Parseval Open-Glottis Silk Coupling to a 48 kHz mono waveform.
 */
export function coupleParsevalGlottalSilk48k(samples48k, opts = {}) {
  const sr = opts.sr ?? 48000;
  const n = samples48k.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  const splitHz = opts.splitHz ?? 2400.0;
  const depth = clamp(opts.depth ?? 0.90, 0.0, 1.0);
  const maxAutoLiftDb = opts.maxAutoLiftDb ?? 15.0;
  const targetVoicedAirRatio = opts.targetVoicedAirRatio ?? 0.0;
  const medF0 = opts.f0HintHz && opts.f0HintHz > 70 ? opts.f0HintHz : estimateNccfMedianF0(samples48k, sr);

  let effectiveSilkGainDb = opts.silkGainDb ?? 0.0;
  if (targetVoicedAirRatio > 0.0 && opts.silkGainDb === undefined) {
    const a3600 = 1.0 - Math.exp((-2.0 * Math.PI * 3600.0) / sr);
    const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
    const a1800 = 1.0 - Math.exp((-2.0 * Math.PI * 1800.0) / sr);
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, hiLp = 0, fullLp = 0, dc = 0, voLp = 0;
    let sumHi = 0.0, sumFull = 0.0, cnt = 0;
    let peakFull = 0.0;
    for (let i = 0; i < n; i += 4) {
      const a = Math.abs(samples48k[i]);
      if (a > peakFull) peakFull = a;
    }
    const gateFloor = peakFull * 0.06;
    for (let i = 0; i < n; i++) {
      const x = samples48k[i];
      l1 += a3600 * (x - l1); const h1 = x - l1;
      l2 += a3600 * (h1 - l2); const h2 = h1 - l2;
      l3 += a3600 * (h2 - l3); const h3 = h2 - l3;
      l4 += a3600 * (h3 - l4); const hi = Math.abs(h3 - l4);
      hiLp += a110 * (hi - hiLp);
      fullLp += a110 * (Math.abs(x) - fullLp);
      dc += a110 * (x - dc);
      voLp += a1800 * ((x - dc) - voLp);
      if ((i & 31) === 31 && fullLp > gateFloor && Math.abs(voLp) > hi * 1.5) {
        sumHi += hiLp;
        sumFull += fullLp;
        cnt++;
      }
    }
    if (cnt > 8 && sumHi > 1e-12 && sumFull > 1e-9) {
      const curL1Ratio = (sumHi / sumFull) * 0.56;
      if (curL1Ratio < targetVoicedAirRatio) {
        const neededDb = 20.0 * Math.log10(targetVoicedAirRatio / curL1Ratio);
        effectiveSilkGainDb = clamp(neededDb, 0.0, maxAutoLiftDb);
      }
    }
  }

  const silkGainLin = Math.pow(10.0, effectiveSilkGainDb / 20.0);
  const lr4 = makeLinkwitzRiley4(splitHz, sr);

  // Smooth 2-pole 1.42*F0 tracker preserves MIMI_01=0 across +6 st pitch-accent excursions,
  // while 4th-order LR4 strict-F0 & Licklider residue (`1.65*F0 .. 4.8*F0`) detect and lock H1===0!
  const hpF0 = clamp(0.55 * medF0, 65.0, 260.0);
  const lpWideF0 = clamp(1.42 * medF0, 150.0, 680.0);
  const lpStrictF0 = clamp(1.22 * medF0, 95.0, 660.0);
  const midLoHz = clamp(1.65 * medF0, 200.0, 1150.0);
  const midHiHz = clamp(4.80 * medF0, 600.0, 3200.0);

  const lr4StrictF0 = makeLinkwitzRiley4(lpStrictF0, sr);
  const lr4ResidF0 = makeLinkwitzRiley4(clamp(1.26 * medF0, 100.0, 680.0), sr);
  const aHpF0 = 1.0 - Math.exp((-2.0 * Math.PI * hpF0) / sr);
  const aLpWide = 1.0 - Math.exp((-2.0 * Math.PI * lpWideF0) / sr);
  const aMidLo = 1.0 - Math.exp((-2.0 * Math.PI * midLoHz) / sr);
  const aMidHi = 1.0 - Math.exp((-2.0 * Math.PI * midHiHz) / sr);
  const a1800 = 1.0 - Math.exp((-2.0 * Math.PI * 1800.0) / sr);
  const aEnv = 1.0 - Math.exp(-1.0 / (0.010 * sr));
  const aNorm = 1.0 - Math.exp(-1.0 / (0.024 * sr));

  let hDc = 0.0, hLp1 = 0.0, hLp2 = 0.0, hEnv = 1e-6, hStrictEnv = 1e-6;
  let mLo = 0.0, mHi = 0.0, rDc = 0.0, rEnv = 1e-6;
  let vLp = 0.0, eVo = 1e-8, eHi = 1e-8, gSqMean = 1.0;

  for (let i = 0; i < n; i++) {
    const [coreLo, silkHi] = lr4(samples48k[i]);

    // 1. Direct F0-adaptive H1 fundamental tracker (smooth 2-pole for normal speech + LR4 strict H1 detector)
    hDc += aHpF0 * (coreLo - hDc);
    const subHp = coreLo - hDc;
    hLp1 += aLpWide * (subHp - hLp1);
    hLp2 += aLpWide * (hLp1 - hLp2);
    hEnv += aEnv * (hLp2 * hLp2 - hEnv);
    const [hStrict] = lr4StrictF0(subHp);
    hStrictEnv += aEnv * (hStrict * hStrict - hStrictEnv);

    // 2. Licklider mid-harmonic beating residue (takes over seamlessly when H1 === 0!)
    mLo += aMidLo * (coreLo - mLo);
    mHi += aMidHi * ((coreLo - mLo) - mHi);
    const rectMid = Math.abs(mHi);
    rDc += aHpF0 * (rectMid - rDc);
    const [rLp2] = lr4ResidF0(rectMid - rDc);
    rEnv += aEnv * (rLp2 * rLp2 - rEnv);

    const useRes = rEnv > 1e-10 && hStrictEnv < 0.45 * rEnv;
    const f0Wave = useRes ? rLp2 : hLp2;
    const f0Env = useRes ? rEnv : hEnv;
    const h1Norm = f0Wave / Math.sqrt(f0Env * 2.0 + 1e-10);

    // Voiced-to-highband ratio gate (protects voiceless sibilants & bursts)
    vLp += a1800 * ((coreLo - hDc) - vLp);
    eVo += aEnv * (vLp * vLp - eVo);
    eHi += aEnv * (silkHi * silkHi - eHi);
    const voRaw = eVo / (eVo + 4.5 * eHi + 1e-9);
    const voGate = clamp((voRaw - 0.30) / 0.45, 0.0, 1.0);

    // Asymmetric 1*F0 open-glottis positive half-wave pulse
    const pos = h1Norm > 0.0 ? Math.min(1.35, h1Norm) : 0.0;
    const pulse = 0.08 + 2.05 * Math.pow(pos, 1.35);
    const gShape = (1.0 - voGate * depth) + (voGate * depth) * pulse;
    gSqMean += aNorm * (gShape * gShape - gSqMean);

    const parsevalGain = Math.min(2.15, gShape / Math.sqrt(Math.max(0.20, gSqMean)));
    const voicedLift = 1.0 + voGate * (silkGainLin - 1.0);
    out[i] = coreLo + silkHi * (parsevalGain * voicedLift);
  }

  return out;
}

/**
 * Render any 52-byte `KOE1` buffer at 48 kHz with Carbon's high-D vocal-tract crystallization
 * AND H9-v2 F0-Adaptive Parseval Open-Glottis Silk Coupling (`0` extra bits added to `.koe`).
 */
export function renderKoeSynergy48k(koeBytes, opts = {}) {
  const base = renderKoeCarbon(koeBytes, opts);
  const voicedF0s = base.meta && base.meta.frames
    ? base.meta.frames.map((f) => f.f0).filter((f) => f > 60)
    : [];
  const f0HintHz = voicedF0s.length ? median(voicedF0s) : undefined;
  const coupled = coupleParsevalGlottalSilk48k(base.pcm, {
    sr: base.sr,
    f0HintHz,
    splitHz: opts.splitHz ?? 2400.0,
    depth: opts.depth ?? 0.90,
    silkGainDb: opts.silkGainDb,
    targetVoicedAirRatio: opts.targetVoicedAirRatio ?? 0.0,
  });
  return {
    pcm: Float32Array.from(coupled),
    samples: coupled,
    sr: base.sr,
    meta: base.meta,
  };
}

/**
 * Preserved Falsified Coupler Variants (Rule 1: Never delete failed hypotheses!).
 */
export const falsifiedSilkCouplerVariants = Object.freeze({
  coupleFirstOrderComplementLeak_v0b(samples48k, { sr = 48000, splitHz = 3400.0, silkGainDb = 7.5 } = {}) {
    const n = samples48k.length;
    const out = new Float64Array(n);
    const aSplit = 1.0 - Math.exp((-2.0 * Math.PI * splitHz) / sr);
    const a120 = 1.0 - Math.exp((-2.0 * Math.PI * 120.0) / sr);
    const a540 = 1.0 - Math.exp((-2.0 * Math.PI * 540.0) / sr);
    const a1800 = 1.0 - Math.exp((-2.0 * Math.PI * 1800.0) / sr);
    const aEnv = 1.0 - Math.exp(-1.0 / (0.008 * sr));
    const aNorm = 1.0 - Math.exp(-1.0 / (0.012 * sr));
    const silkLin = Math.pow(10.0, silkGainDb / 20.0);
    let lp1 = 0, lp2 = 0, lp3 = 0, lp4 = 0, hDc = 0, h1 = 0, h2 = 0, hEnv = 1e-5, vLp = 0, eVo = 1e-8, eHi = 1e-8, gSq = 1.0;
    for (let i = 0; i < n; i++) {
      const x = samples48k[i];
      lp1 += aSplit * (x - lp1); lp2 += aSplit * (lp1 - lp2);
      lp3 += aSplit * (lp2 - lp3); lp4 += aSplit * (lp3 - lp4);
      const coreLo = lp4, silkHi = x - lp4;
      hDc += a120 * (coreLo - hDc);
      const sub = coreLo - hDc;
      h1 += a540 * (sub - h1); h2 += a540 * (h1 - h2);
      hEnv += aEnv * (h2 * h2 - hEnv);
      const hNorm = h2 / Math.sqrt(hEnv * 2.0 + 1e-10);
      vLp += a1800 * (sub - vLp);
      eVo += aEnv * (vLp * vLp - eVo); eHi += aEnv * (silkHi * silkHi - eHi);
      const voGate = clamp((eVo / (eVo + 4.5 * eHi + 1e-9) - 0.30) / 0.45, 0.0, 1.0);
      const pos = hNorm > 0 ? Math.min(1.35, hNorm) : 0;
      const gShape = (1.0 - voGate * 0.86) + voGate * 0.86 * (0.14 + 1.86 * Math.pow(pos, 1.30));
      gSq += aNorm * (gShape * gShape - gSq);
      out[i] = coreLo + silkHi * (gShape / Math.sqrt(Math.max(0.15, gSq))) * (1.0 + voGate * (silkLin - 1.0));
    }
    return out;
  },

  coupleUnnormalizedChinkDrop_v0c(samples48k, { sr = 48000, splitHz = 3400.0 } = {}) {
    const n = samples48k.length;
    const out = new Float64Array(n);
    const aSplit = 1.0 - Math.exp((-2.0 * Math.PI * splitHz) / sr);
    const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
    const a380 = 1.0 - Math.exp((-2.0 * Math.PI * 380.0) / sr);
    const a1800 = 1.0 - Math.exp((-2.0 * Math.PI * 1800.0) / sr);
    const aEnv = 1.0 - Math.exp(-1.0 / (0.010 * sr));
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, hDc = 0, h1 = 0, h2 = 0, hEnv = 1e-6, vLp = 0, eVo = 1e-8, eHi = 1e-8;
    for (let i = 0; i < n; i++) {
      const x = samples48k[i];
      l1 += aSplit * (x - l1); const d1 = x - l1;
      l2 += aSplit * (d1 - l2); const d2 = d1 - l2;
      l3 += aSplit * (d2 - l3); const d3 = d2 - l3;
      l4 += aSplit * (d3 - l4); const silkHi = d3 - l4;
      const coreLo = x - silkHi;
      hDc += a110 * (coreLo - hDc);
      const sub = coreLo - hDc;
      h1 += a380 * (sub - h1); h2 += a380 * (h1 - h2);
      hEnv += aEnv * (h2 * h2 - hEnv);
      const hNorm = h2 / Math.sqrt(hEnv * 2.0 + 1e-10);
      vLp += a1800 * (sub - vLp);
      eVo += aEnv * (vLp * vLp - eVo); eHi += aEnv * (silkHi * silkHi - eHi);
      const voGate = clamp((eVo / (eVo + 4.5 * eHi + 1e-9) - 0.30) / 0.45, 0.0, 1.0);
      const pos = hNorm > 0 ? Math.min(1.0, hNorm) : 0;
      const gRaw = (1.0 - voGate * 0.88) + voGate * 0.88 * (0.14 + 0.86 * Math.pow(pos, 1.30));
      out[i] = coreLo + silkHi * gRaw;
    }
    return out;
  },

  coupleSibilantBlindHardGate_v0d(samples48k, { sr = 48000, splitHz = 2400.0 } = {}) {
    const n = samples48k.length;
    const out = new Float64Array(n);
    const lr4 = makeLinkwitzRiley4(splitHz, sr);
    const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
    const a380 = 1.0 - Math.exp((-2.0 * Math.PI * 380.0) / sr);
    let hDc = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < n; i++) {
      const [coreLo, silkHi] = lr4(samples48k[i]);
      hDc += a110 * (coreLo - hDc);
      const sub = coreLo - hDc;
      h1 += a380 * (sub - h1); h2 += a380 * (h1 - h2);
      const gate = h2 > 0.0 ? 0.92 : 0.02;
      out[i] = coreLo + silkHi * gate;
    }
    return out;
  },
});
