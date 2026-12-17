/**
 * concepts/cinderella/ear/silk_coupler.mjs — 52-Byte KOE1 48 kHz Parseval Open-Glottis Silk Coupler (H9-v1)
 *
 * Bridges Carbon's 48 kHz high-dimensional vocal-tract renderer (`medianD ~ 2.0-2.6`) and
 * Neon's asymmetric 1*F0 open-glottis H1 phase lock (`f0HalfCorr ~ 0.75-0.80`) WITHOUT adding 1 bit
 * to the 52-byte `KOE1` frame format or altering macro spectral balance (`longTermSpectrumMaeDb < 0.30 dB` at 0 dB).
 *
 * Core Physics (H9-v1):
 *   1. 4th-Order Linkwitz-Riley (LR4) Allpass-Complementary Split (`fc = 2400 Hz`):
 *      - `|LP_LR4(f) + HP_LR4(f)| === 1.000000` across `0..24 kHz`.
 *      - `-38.3 dB` stopband at `800 Hz` prevents high-band modulation from leaking into F1/F2 vowel core
 *        (eliminating the `x - LP^4` 6 dB/oct low-band leak that caused sustained-vowel warble in `H9-v0b`).
 *      - `-20.3 dB` stopband at `4200 Hz` eliminates the unmodulated high-band pedestal left by naive
 *        exponential difference cascades (`(1 - a)^4 = -15.9 dB` in `H9-v0c`).
 *   2. Causal Acoustic H1 Open-Glottis Half-Wave Tracker (`110..380 Hz`):
 *      - Tracks the actual acoustic glottal fundamental `H1` emerging from the vocal tract and shapes
 *        an asymmetric 1-per-cycle open-chink pulse (`pos = max(0, h1Norm)^1.35`).
 *   3. Voiced Ratio Sibilant Bypass (`voGate`):
 *      - Automatically bypasses voiceless fricatives/affricates/stops (`/s, ɕ, tɕ, ts, h, k, t/`) where
 *        `E_hi` dominates `E_vo`, preserving crisp 48 kHz consonant onset transients (`H9-v0d` guard).
 *   4. Running Parseval Energy Conservation (`E[g^2] === 1`):
 *      - Normalizes the cycle modulation envelope over a 24 ms (~6-8 F0 cycles) window so `silkGainDb = 0`
 *        stays inside the 60 ms macro spectral nullspace (`pair.likely_noticed === 0`, `< 0.30 dB` MAE)
 *        while reorganizing micro-temporal glottal silk phase lock (`f0HalfCorr: 0.32 -> 0.76`).
 *
 * Zero external dependencies. Pure ES Module.
 */

import { renderKoeCarbon } from "../../../src/engines/carbon_koe.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Exact 4th-order Linkwitz-Riley (LR4 = two cascaded Q=1/sqrt(2) Butterworth biquads) crossover.
 * Returns `(x) => [low, high]` whose sum `low + high` is an exact unit-magnitude 2nd-order allpass filter.
 */
export function makeLinkwitzRiley4(fcHz = 2400.0, sr = 48000) {
  const fc = clamp(fcHz, 200.0, 0.44 * sr);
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
 * Apply H9-v1 Parseval Open-Glottis Silk Coupling to a 48 kHz mono waveform.
 *
 * Modes:
 *   - Default (`silkGainDb: 0.0`, `targetVoicedAirRatio: 0`):
 *       Pure Nullspace Phase-Lock Mode — zero macro spectral shift (`longTermSpectrumMaeDb < 0.30 dB`),
 *       boosts `f0HalfCorr` from `~0.32` to `~0.75+` and lifts `medianD` (`+0.08..+0.10`).
 *   - Kawaii Silk Chink Mode (`targetVoicedAirRatio: 0.0125` or `silkGainDb > 0`):
 *       Gently lifts voiced-only posterior glottal chink silk (while leaving voiceless sibilants untouched)
 *       into the `airRatio >= 0.010` fused kawaii silk window (`PASS_KAWAII_SILK_FUSED`).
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

  // Optional 1-pass voiced air-ratio calibration when `targetVoicedAirRatio > 0`.
  // Cauchy-Schwarz crest factor note: concentrating silk energy into an asymmetric 1*F0 open-glottis pulse
  // at constant L2 Parseval power (`E[g^2] === 1`) lowers the L1 rectified mean (`E[|g|] < sqrt(E[g^2])`),
  // so matching a target L1 basal `airRatio` applies a 0.56 crest-factor scaling before computing voiced lift.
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

  const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
  const a380 = 1.0 - Math.exp((-2.0 * Math.PI * 380.0) / sr);
  const a1800 = 1.0 - Math.exp((-2.0 * Math.PI * 1800.0) / sr);
  const aEnv = 1.0 - Math.exp(-1.0 / (0.010 * sr));
  const aNorm = 1.0 - Math.exp(-1.0 / (0.024 * sr));

  let hDc = 0.0, hLp1 = 0.0, hLp2 = 0.0, hEnv = 1e-6;
  let vLp = 0.0, eVo = 1e-8, eHi = 1e-8, gSqMean = 1.0;

  for (let i = 0; i < n; i++) {
    const [coreLo, silkHi] = lr4(samples48k[i]);

    // Causal H1 fundamental tracker (110..380 Hz)
    hDc += a110 * (coreLo - hDc);
    const subHp = coreLo - hDc;
    hLp1 += a380 * (subHp - hLp1);
    hLp2 += a380 * (hLp1 - hLp2);
    hEnv += aEnv * (hLp2 * hLp2 - hEnv);
    const h1Norm = hLp2 / Math.sqrt(hEnv * 2.0 + 1e-10);

    // Voiced-to-highband ratio gate (protects voiceless sibilants & bursts)
    vLp += a1800 * (subHp - vLp);
    eVo += aEnv * (vLp * vLp - eVo);
    eHi += aEnv * (silkHi * silkHi - eHi);
    const voRaw = eVo / (eVo + 4.5 * eHi + 1e-9);
    const voGate = clamp((voRaw - 0.30) / 0.45, 0.0, 1.0);

    // Asymmetric 1*F0 open-glottis positive half-wave pulse
    const pos = h1Norm > 0.0 ? Math.min(1.35, h1Norm) : 0.0;
    const pulse = 0.08 + 2.05 * Math.pow(pos, 1.35);
    const gShape = (1.0 - voGate * depth) + (voGate * depth) * pulse;
    gSqMean += aNorm * (gShape * gShape - gSqMean);

    const parsevalGain = gShape / Math.sqrt(Math.max(0.20, gSqMean));
    const voicedLift = 1.0 + voGate * (silkGainLin - 1.0);
    out[i] = coreLo + silkHi * (parsevalGain * voicedLift);
  }

  return out;
}

/**
 * Render any 52-byte `KOE1` buffer at 48 kHz with Carbon's high-D vocal-tract crystallization
 * AND H9-v1 Parseval Open-Glottis Silk Coupling (`0` extra bits added to `.koe`).
 */
export function renderKoeSynergy48k(koeBytes, opts = {}) {
  const base = renderKoeCarbon(koeBytes, opts);
  const coupled = coupleParsevalGlottalSilk48k(base.pcm, {
    sr: base.sr,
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
 * Kept executable for reproducible regression tests in `experiments/run_stage5_synergy.mjs`.
 */
export const falsifiedSilkCouplerVariants = Object.freeze({
  /**
   * H9-v0b: `silkHi = x - LP^4(x)` (6 dB/oct low-band roll-off leaks F1/F2 vowel core into silkHi;
   * boosting silk chink by +7 dB destabilizes sustained-vowel centroid/core warble > 0.72).
   */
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

  /**
   * H9-v0c: Unnormalized `0.14..1.0` chink gate (`E[g^2] < 1`) + unnormalized `(x - l_k)^4` exponential diff.
   * Attenuates Nyquist by `(1 - a)^4 = -15.9 dB`, leaving 84% unmodulated high-band pedestal (`f0HalfCorr = 0.320`).
   */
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
      l4 += aSplit * (d3 - l4); const silkHi = d3 - l4; // Attenuated by (1 - a)^4 at Nyquist!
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

  /**
   * H9-v0d: Sibilant-blind hard half-wave chop (`voGate === 1.0` across voiceless `/s, sh, ch, ts/`).
   * Chops voiceless fricatives by -5.5 dB during negative low-band noise half-cycles (`ltMaeDb > 1.8 dB`, >35 noticed blocks).
   */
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
