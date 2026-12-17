#!/usr/bin/env node
/**
 * concepts/cinderella/experiments/run_stage6_frontiers.mjs
 *
 * Project Cinderella Round 6 (v0.6.0-core): Active Self-Attack & Psychoacoustic Frontier Experiments
 *
 * Actively attacks and solves 5 remaining psychoacoustic blindspots of Glassbox Ear & 52B KOE1 Silk Coupler:
 *   Exp 6A (H8-v1b Falsified -> H8-v2 Survived):
 *     150 Hz strong-H2 (300 Hz, H2 = 3.75*H1) voice with FAKE 2*F0 double-pulsed flutter hiss fooled v0.4's
 *     fixed 380 Hz H1 LPF (`v1Fixed380Corr >= 0.75`), and fooled unnormalized 85-640 Hz autocorr (`~298 Hz`
 *     octave doubling). Boersma NCCF + 1*F0 quadrature modulation share (`H8-v2`) tracks 150 Hz and rejects
 *     the 2*F0 decoy (`double_pulse_2f0_flutter_veil`, `f0HalfCorr < 0.15`) while passing true 1*F0 silk (`>= 0.65`).
 *   Exp 6B (H8-v1a Falsified -> H8-v2 & H9-v2 Survived):
 *     490 Hz cute high-soprano register octave-halved v0.4's 450 Hz cap (`~246 Hz`) and died under fixed 380 Hz
 *     LPF coupling. Boersma NCCF (`85..640 Hz`) + H9-v2 adaptive coupler lock `~495 Hz` (`f0HalfCorr >= 0.65`).
 *   Exp 6C (H8-v1c Falsified -> H8-v2 & H9-v2 Licklider Missing-Fundamental Virtual Pitch):
 *     150 Hz voice with 100% missing fundamental (`H1 === 0`, only `H2..H5`, laptop/phone speaker high-pass).
 *     Licklider `|1.65*F0 .. 4.5*F0|` mid-harmonic beating residue recovers exact 1*F0 open-glottis phase lock
 *     in both `coupleParsevalGlottalSilk48k` and `inspectSingle` (`usedVirtualPitchResidue = true`, `f0HalfCorr >= 0.60`).
 *   Exp 6D (H11-v0a/b/c Self-Falsified -> H11-v1 Pairwise 0.00 dB MAE Temporal-Reversal Catcher):
 *     4-way empirical disproof of single-voice 1D time-arrow skewness across real engines (stop cliffs, causal IIR
 *     bias, allpass dispersion in `kuda`, phrase prosody diversity), paired with `H11-v1` catching 100% time-reversed
 *     `0.000 dB MAE` speech (`macroEnvTimeCorr < 0.20` -> `REJECT_ARTIFACT`).
 *   Exp 6E (H12-v1 STI-like 2.5-10.5 Hz 1.55x Fast-Speech Syllabic Slurring & 0.0 st Monotone Flatline):
 *     52-byte KOE1 48 kHz Synergy speech time-scaled to 1.55x at constant pitch/formants: crisp 1.55x preserves
 *     syllabic modulation (`>= 0.095`), articulatory-smeared 1.55x collapses (`< 0.070` -> `syllabic_modulation_slur_collapse`),
 *     and frozen-F0 multi-mora speech triggers `monotone_prosody_flatline`.
 */

import assert from "node:assert/strict";

import { HARUKO_PRESETS, synthHaruko } from "../../../src/engines/haruko.mjs";
import { synthChimera01 } from "../../../src/engines/chimera01.mjs";
import { KUDA_PRESETS, synthKuda } from "../../../src/engines/kuda.mjs";
import { KARUI_PRESETS, synthKarui } from "../../../src/engines/karui.mjs";
import { applyTsuyaVoiceKoeShader, encodeKaruiToKoe } from "../../../src/neon_clear_koe.mjs";
import { evaluateCinderellaGate } from "../../../src/unified_gate.mjs";
import { WORK_SR, inspectPair, inspectSingle, loadTo48kMono } from "../ear/glassbox_ear.mjs";
import { triageBatch } from "../ear/batch_triage.mjs";
import { coupleParsevalGlottalSilk48k, renderKoeSynergy48k } from "../ear/silk_coupler.mjs";

function skewCube(arr) {
  if (arr.length < 4) return 0;
  let m = 0;
  for (let i = 0; i < arr.length; i++) m += arr[i] / arr.length;
  let m2 = 0, m3 = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    m2 += (d * d) / arr.length;
    m3 += (d * d * d) / arr.length;
  }
  const sd = Math.sqrt(m2);
  return sd > 1e-12 ? Number((m3 / (sd * sd * sd)).toFixed(3)) : 0;
}

/**
 * Reproduce falsified v0.4 fixed-380Hz H1 LPF half-wave correlation (blind to 2*F0 <= 360 Hz & >420 Hz soprano).
 */
function measureFalsifiedFixed380HalfCorr(samples48k, sr = WORK_SR) {
  const n = samples48k.length;
  const a110 = 1.0 - Math.exp((-2.0 * Math.PI * 110.0) / sr);
  const a380 = 1.0 - Math.exp((-2.0 * Math.PI * 380.0) / sr);
  const a3600 = 1.0 - Math.exp((-2.0 * Math.PI * 3600.0) / sr);
  const a680 = 1.0 - Math.exp((-2.0 * Math.PI * 680.0) / sr);
  const DEC = 24;
  const m = Math.floor(n / DEC);
  const h1Half = new Float64Array(m);
  const hiEnv = new Float64Array(m);
  let dc = 0, lp1 = 0, lp2 = 0, l1 = 0, l2 = 0, l3 = 0, l4 = 0, envLp = 0;
  for (let i = 0; i < n; i++) {
    const x = samples48k[i];
    dc += a110 * (x - dc);
    lp1 += a380 * ((x - dc) - lp1);
    lp2 += a380 * (lp1 - lp2);
    l1 += a3600 * (x - l1); const d1 = x - l1;
    l2 += a3600 * (d1 - l2); const d2 = d1 - l2;
    l3 += a3600 * (d2 - l3); const d3 = d2 - l3;
    l4 += a3600 * (d3 - l4); const hi = Math.abs(d3 - l4);
    envLp += a680 * (hi - envLp);
    if (i % DEC === DEC - 1) {
      const idx = (i / DEC) | 0;
      h1Half[idx] = Math.max(0.0, lp2);
      hiEnv[idx] = envLp;
    }
  }
  const W = 160;
  const corrs = [];
  for (let s = 20; s + W <= m - 20; s += 80) {
    let mh = 0, m1 = 0;
    for (let i = 0; i < W; i++) { mh += hiEnv[s + i] / W; m1 += h1Half[s + i] / W; }
    let best = -1;
    for (let lag = -6; lag <= 6; lag++) {
      let num = 0, da = 0, db = 0;
      for (let i = 6; i < W - 6; i++) {
        const a = hiEnv[s + i] - mh, b = h1Half[s + i + lag] - m1;
        num += a * b; da += a * a; db += b * b;
      }
      if (da > 1e-16 && db > 1e-16) best = Math.max(best, num / Math.sqrt(da * db));
    }
    corrs.push(best);
  }
  corrs.sort((a, b) => a - b);
  return corrs.length ? Number(corrs[corrs.length >> 1].toFixed(3)) : 0;
}

/**
 * Reproduce falsified unnormalized 85..640 Hz finite-window autocorrelation F0 (suffers (W-lag) octave-doubling).
 */
function measureFalsifiedUnnormalizedWideAutocorrF0(samples48k, sr = WORK_SR) {
  const winLen = Math.round(0.020 * sr);
  const minLag = Math.round(sr / 640);
  const maxLag = Math.round(sr / 85);
  const off = Math.round(0.20 * sr);
  let bestLag = minLag, bestR = -1e9;
  for (let lag = minLag; lag <= maxLag; lag += 2) {
    let r = 0;
    for (let i = 0; i < winLen - lag; i += 2) r += samples48k[off + i] * samples48k[off + i + lag];
    if (r > bestR) { bestR = r; bestLag = lag; }
  }
  return Number((sr / bestLag).toFixed(1));
}

function makeHarmonicVoice48k({
  f0Hz,
  harmonics,
  airAmp = 0.055,
  airModMode = "1f0",
  durationSec = 0.65,
  seed = 202606,
}) {
  const n = Math.round(durationSec * WORK_SR);
  const out = new Float64Array(n);
  let lcg = seed >>> 0;
  let hp1 = 0, hp2 = 0;
  const a3500 = 1.0 - Math.exp((-2.0 * Math.PI * 3500.0) / WORK_SR);
  for (let i = 0; i < n; i++) {
    const t = i / WORK_SR;
    const fade = Math.min(1.0, i / (0.025 * WORK_SR)) * Math.min(1.0, (n - 1 - i) / (0.025 * WORK_SR));
    const syl = 0.72 + 0.28 * Math.sin(2.0 * Math.PI * 4.8 * t);
    let core = 0.0;
    for (let h = 0; h < harmonics.length; h++) {
      const amp = harmonics[h];
      if (amp > 0) core += amp * Math.sin(2.0 * Math.PI * (h + 1) * f0Hz * t);
    }
    lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0;
    const wn = lcg / 2147483648.0 - 1.0;
    hp1 += a3500 * (wn - hp1);
    hp2 += a3500 * (hp1 - hp2);
    const hiNoise = wn - hp2;

    let modGate = 1.0;
    if (airModMode === "1f0") {
      const pos = Math.max(0.0, Math.sin(2.0 * Math.PI * f0Hz * t));
      modGate = 0.14 + 1.80 * Math.pow(pos, 1.30);
    } else if (airModMode === "2f0_decoy") {
      const pos2 = Math.max(0.0, Math.sin(2.0 * Math.PI * 2.0 * f0Hz * t));
      modGate = 0.14 + 1.80 * Math.pow(pos2, 1.30);
    }
    out[i] = fade * syl * (core + airAmp * modGate * hiNoise);
  }
  return out;
}

/**
 * 4-way single-utterance 1D time-arrow asymmetry probes (all 4 fail universality across legitimate forward engines).
 */
function measureSingleVoiceTimeArrowCandidates(samples48k) {
  const hop = 480; // 10 ms @ 48 kHz
  const nf = Math.floor(samples48k.length / hop);
  const db = new Float64Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = 0; i < hop; i++) e += samples48k[f * hop + i] ** 2;
    db[f] = 10.0 * Math.log10(e / hop + 1e-12);
  }
  const slopes10ms = [];
  for (let f = 1; f < nf; f++) if (db[f] > -48 && db[f - 1] > -48) slopes10ms.push(db[f] - db[f - 1]);

  // v0b: Causal 1-pole IIR envelope derivative skewness
  const aEnv = 1.0 - Math.exp((-2.0 * Math.PI * 16.0) / WORK_SR);
  let lp = 0;
  const iirDiffs = [];
  let prevLp = 0;
  for (let i = 0; i < samples48k.length; i++) {
    lp += aEnv * (Math.abs(samples48k[i]) - lp);
    if (i % 240 === 239) {
      if (lp > 0.005) iirDiffs.push(lp - prevLp);
      prevLp = lp;
    }
  }

  // v0c-1: Zero-phase forward-backward 350..3200 Hz sub-period (0.75 ms) formant ringing slope skewness
  const a32 = 1.0 - Math.exp((-2.0 * Math.PI * 3200.0) / WORK_SR);
  const a35 = 1.0 - Math.exp((-2.0 * Math.PI * 350.0) / WORK_SR);
  const yForm = new Float64Array(samples48k.length);
  let flp = 0, fhp = 0;
  for (let i = 0; i < samples48k.length; i++) {
    flp += a32 * (samples48k[i] - flp);
    fhp += a35 * (flp - fhp);
    yForm[i] = flp - fhp;
  }
  flp = 0; fhp = 0;
  for (let i = samples48k.length - 1; i >= 0; i--) {
    flp += a32 * (yForm[i] - flp);
    fhp += a35 * (flp - fhp);
    yForm[i] = flp - fhp;
  }
  const wSub = 36; // 0.75 ms @ 48 kHz
  const nSub = Math.floor(yForm.length / wSub);
  const subEnv = new Float64Array(nSub);
  for (let k = 0; k < nSub; k++) {
    let s = 0;
    for (let i = 0; i < wSub; i++) s += (yForm[k * wSub + i] * yForm[k * wSub + i]) / wSub;
    subEnv[k] = Math.sqrt(s);
  }
  const ringDiffs = [];
  for (let k = 1; k < nSub - 1; k++) {
    if (subEnv[k] > 0.008) ringDiffs.push(subEnv[k + 1] - subEnv[k - 1]);
  }

  // v0c-2: 220 ms zero-phase macro-phrase slope skewness
  const phraseDiffs = [];
  for (let f = 11; f + 11 < nf; f++) {
    let eL = 0, eR = 0;
    for (let d = -11; d < 0; d++) eL += db[f + d] / 11;
    for (let d = 1; d <= 11; d++) eR += db[f + d] / 11;
    if (db[f] > -48) phraseDiffs.push(eR - eL);
  }

  return {
    v0a_dbSlope10msSkew: skewCube(slopes10ms),
    v0b_causalIirDerivSkew: skewCube(iirDiffs),
    v0c_zeroPhaseSubPeriodRingSkew: skewCube(ringDiffs),
    v0c_macro220msPhraseSkew: skewCube(phraseDiffs),
  };
}

/**
 * Transform a 52-byte KOE1 buffer in-place (header hop scaling for constant-pitch 1.55x fast speech,
 * sluggish parameter smoothing for 1.55x slurring, or frozen median F0 for monotone prosody).
 */
function transformKoe1Score(koeBytes, { speedScale = 1.0, slurWindowFrames = 0, freezeMonotoneF0 = false } = {}) {
  const HEADER = 16;
  const FRAME = 52;
  const inBytes = new Uint8Array(koeBytes);
  const inDv = new DataView(inBytes.buffer, inBytes.byteOffset, inBytes.byteLength);
  const inFrames = (inBytes.byteLength - HEADER) / FRAME;
  const hop = inDv.getUint16(14, true);

  // Linearly interpolate 52B frame sequence at native 10 ms hop so constant-pitch/constant-VTL 1.55x speech stays smooth!
  const nFrames = speedScale !== 1.0 ? Math.max(8, Math.round(inFrames / speedScale)) : inFrames;
  const out = new Uint8Array(HEADER + nFrames * FRAME);
  out.set(inBytes.subarray(0, HEADER), 0);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(10, nFrames * hop, true);
  for (let k = 0; k < nFrames; k++) {
    const pos = (k * (inFrames - 1)) / Math.max(1, nFrames - 1);
    const i0 = Math.min(inFrames - 1, Math.floor(pos));
    const i1 = Math.min(inFrames - 1, i0 + 1);
    const fr = pos - i0;
    const dstOff = HEADER + k * FRAME;
    const off0 = HEADER + i0 * FRAME;
    const off1 = HEADER + i1 * FRAME;
    out.set(inBytes.subarray(off0, off0 + FRAME), dstOff);
    const f0A = inDv.getUint16(off0, true);
    const f0B = inDv.getUint16(off1, true);
    if (f0A > 0 && f0B > 0) {
      dv.setUint16(dstOff, Math.round(f0A * (1 - fr) + f0B * fr), true);
    } else {
      dv.setUint16(dstOff, fr < 0.5 ? f0A : f0B, true);
    }
    for (let b = 0; b < 28; b++) {
      out[dstOff + 4 + b] = Math.round(inBytes[off0 + 4 + b] * (1 - fr) + inBytes[off1 + 4 + b] * fr);
    }
    for (let b = 0; b < 12; b++) {
      out[dstOff + 40 + b] = Math.round(inBytes[off0 + 40 + b] * (1 - fr) + inBytes[off1 + 40 + b] * fr);
    }
  }

  if (freezeMonotoneF0) {
    const voicedF0Ints = [];
    for (let k = 0; k < nFrames; k++) {
      const f0Int = dv.getUint16(HEADER + k * FRAME, true);
      if (f0Int > 0) voicedF0Ints.push(f0Int);
    }
    voicedF0Ints.sort((a, b) => a - b);
    const medInt = voicedF0Ints.length ? voicedF0Ints[voicedF0Ints.length >> 1] : Math.round(240 * 32);
    for (let k = 0; k < nFrames; k++) {
      if (dv.getUint16(HEADER + k * FRAME, true) > 0) {
        dv.setUint16(HEADER + k * FRAME, medInt, true);
      }
    }
  }

  if (slurWindowFrames > 0) {
    let a0 = 0, a1 = nFrames - 1;
    while (a0 < nFrames && dv.getUint16(HEADER + a0 * FRAME, true) === 0 && out[HEADER + a0 * FRAME + 10] < 20) a0++;
    while (a1 > a0 && dv.getUint16(HEADER + a1 * FRAME, true) === 0 && out[HEADER + a1 * FRAME + 10] < 20) a1--;
    const src = new Uint8Array(out);
    const srcDv = new DataView(src.buffer, src.byteOffset, src.byteLength);
    let medF0Int = Math.round(245 * 32);
    const vf = [];
    for (let k = a0; k <= a1; k++) {
      const f = srcDv.getUint16(HEADER + k * FRAME, true);
      if (f > 0) vf.push(f);
    }
    vf.sort((a, b) => a - b);
    if (vf.length) medF0Int = vf[vf.length >> 1];

    // Parseval-preserving linear-power smoothing across +-slurWindowFrames:
    // preserves long-term spectral power while dissolving consonant-vowel modulation valleys!
    for (let k = a0; k <= a1; k++) {
      if (dv.getUint16(HEADER + k * FRAME, true) === 0) {
        dv.setUint16(HEADER + k * FRAME, medF0Int, true);
      }
      const kLo = Math.max(a0, k - slurWindowFrames);
      const kHi = Math.min(a1, k + slurWindowFrames);
      const span = kHi - kLo + 1;
      for (let b = 0; b < 28; b++) {
        let pSum = 0.0;
        for (let j = kLo; j <= kHi; j++) {
          pSum += Math.pow(10.0, (-95.0 + 0.5 * src[HEADER + j * FRAME + 4 + b]) / 10.0);
        }
        const db = 10.0 * Math.log10(Math.max(1e-12, pSum / span));
        out[HEADER + k * FRAME + 4 + b] = Math.max(0, Math.min(255, Math.round((db + 95.0) / 0.5)));
      }
      for (let b = 0; b < 12; b++) {
        let pSum = 0.0;
        for (let j = kLo; j <= kHi; j++) {
          pSum += Math.pow(10.0, (-95.0 + 0.5 * src[HEADER + j * FRAME + 40 + b]) / 10.0);
        }
        const db = 10.0 * Math.log10(Math.max(1e-12, pSum / span));
        out[HEADER + k * FRAME + 40 + b] = Math.max(0, Math.min(255, Math.round((db + 95.0) / 0.5)));
      }
    }
  }

  return out;
}

export function runStage6Frontiers() {
  // === Exp 6A: 150 Hz Strong-H2 (300 Hz) True 1*F0 Silk vs Fake 2*F0 Double-Pulsed Flutter ===
  const v150True1F0 = makeHarmonicVoice48k({
    f0Hz: 150.0,
    harmonics: [0.08, 0.34, 0.04, 0.10],
    airModMode: "1f0",
  });
  const v150Fake2F0 = makeHarmonicVoice48k({
    f0Hz: 150.0,
    harmonics: [0.08, 0.34, 0.04, 0.10],
    airModMode: "2f0_decoy",
  });
  const falsifiedV1Fixed380OnFake2F0 = measureFalsifiedFixed380HalfCorr(v150Fake2F0);
  const falsifiedUnnormAutocorrF0 = measureFalsifiedUnnormalizedWideAutocorrF0(v150Fake2F0);
  const rep150True = inspectSingle({ samples: v150True1F0, sr: WORK_SR });
  const rep150Fake = inspectSingle({ samples: v150Fake2F0, sr: WORK_SR });

  assert.ok(falsifiedV1Fixed380OnFake2F0 >= 0.70, `Expected v1 fixed-380Hz LPF to be fooled by 2*F0 decoy, got ${falsifiedV1Fixed380OnFake2F0}`);
  assert.ok(falsifiedUnnormAutocorrF0 >= 285.0, `Expected unnormalized autocorr to octave-double 150->300Hz, got ${falsifiedUnnormAutocorrF0}`);
  assert.ok(Math.abs(rep150True.models.prosodyModel.medianF0Hz - 150.0) <= 4.0);
  assert.equal(rep150True.models.modulationModel.kawaiiSilkFused, true);
  assert.ok(rep150True.models.modulationModel.subharmonic1F0Share >= 0.65);
  assert.equal(rep150Fake.models.modulationModel.doublePulse2F0Flutter, true);
  assert.ok(rep150Fake.models.modulationModel.subharmonic1F0Share < 0.10);
  assert.ok(rep150Fake.models.modulationModel.f0HalfCorr < 0.15);
  assert.ok(rep150Fake.stream_segregation_risk.some((x) => x.kind === "double_pulse_2f0_flutter_veil"));

  // === Exp 6B: 490 Hz Cute High-Soprano Register (>450 Hz Cap) ===
  const soprano490Unmod = makeHarmonicVoice48k({
    f0Hz: 490.0,
    harmonics: [0.25, 0.15, 0.08, 0.04],
    airAmp: 0.032,
    airModMode: "unmod",
  });
  const soprano490Coupled = coupleParsevalGlottalSilk48k(soprano490Unmod, {
    sr: WORK_SR,
    targetVoicedAirRatio: 0.018,
  });
  const repSopranoUnmod = inspectSingle({ samples: soprano490Unmod, sr: WORK_SR });
  const repSopranoCoupled = inspectSingle({ samples: soprano490Coupled, sr: WORK_SR });

  assert.ok(repSopranoUnmod.diagnostics.falsified_H8_v1a_rawAutocorrF0MedianHz < 260.0, "v1 450Hz cap octave-halves 490Hz");
  assert.ok(repSopranoCoupled.models.prosodyModel.medianF0Hz >= 480.0 && repSopranoCoupled.models.prosodyModel.medianF0Hz <= 505.0);
  assert.ok(repSopranoCoupled.models.modulationModel.f0HalfCorr >= 0.65);
  assert.equal(repSopranoCoupled.models.modulationModel.kawaiiSilkFused, true);

  // === Exp 6C: Licklider (1951) Missing-Fundamental (H1 === 0) Virtual-Pitch Open-Glottis Silk Lock ===
  const missingH1Unmod = makeHarmonicVoice48k({
    f0Hz: 150.0,
    harmonics: [0.0, 0.30, 0.22, 0.14, 0.08], // Zero H1 fundamental!
    airAmp: 0.035,
    airModMode: "unmod",
  });
  const missingH1Coupled = coupleParsevalGlottalSilk48k(missingH1Unmod, {
    sr: WORK_SR,
    targetVoicedAirRatio: 0.018,
  });
  const repMissingH1 = inspectSingle({ samples: missingH1Coupled, sr: WORK_SR });

  assert.ok(Math.abs(repMissingH1.models.prosodyModel.medianF0Hz - 150.0) <= 4.0);
  assert.equal(repMissingH1.models.modulationModel.usedVirtualPitchResidue, true);
  assert.ok(repMissingH1.models.modulationModel.f0HalfCorr >= 0.60);
  assert.ok(repMissingH1.models.modulationModel.subharmonic1F0Share >= 0.60);
  assert.equal(repMissingH1.models.modulationModel.kawaiiSilkFused, true);

  // === Exp 6D: 4-Way Single-Voice 1D Time-Arrow Self-Falsification + Pairwise 0.00 dB MAE Reversal Catch ===
  const sent = "あさひがしずかにうみをてらす。";
  const harukoFwd = loadTo48kMono({ samples: synthHaruko(sent, { ...HARUKO_PRESETS.haruko, seed: 42 }).samples, sr: 48000 });
  const harukoRev = Float64Array.from(harukoFwd).reverse();
  const chimeraFwd = loadTo48kMono({ samples: synthChimera01(sent, { seed: 42 }).samples, sr: 44100 });
  const kudaSilkFwd = loadTo48kMono({ samples: synthKuda(sent, { ...KUDA_PRESETS.astra_silk, seed: 42 }).samples, sr: 24000 });
  const karuiFwd = loadTo48kMono({ samples: synthKarui(sent, { ...KARUI_PRESETS.karui, seed: 42 }).samples, sr: 24000 });
  const tsuyaKoe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(sent).koeBytes);
  const tsuyaSynFwd = loadTo48kMono(renderKoeSynergy48k(tsuyaKoe, { seed: 108, targetVoicedAirRatio: 0.0125 }));

  const arrowMatrix = {
    haruko_fwd: measureSingleVoiceTimeArrowCandidates(harukoFwd),
    haruko_rev_100pct: measureSingleVoiceTimeArrowCandidates(harukoRev),
    chimera01_fwd: measureSingleVoiceTimeArrowCandidates(chimeraFwd),
    kuda_astra_silk_fwd: measureSingleVoiceTimeArrowCandidates(kudaSilkFwd),
    karui_fwd: measureSingleVoiceTimeArrowCandidates(karuiFwd),
    tsuya_synergy_fwd: measureSingleVoiceTimeArrowCandidates(tsuyaSynFwd),
  };

  // Self-falsification assertions: every 1D time-arrow skewness candidate breaks across real forward voices!
  assert.ok(
    arrowMatrix.haruko_fwd.v0a_dbSlope10msSkew * arrowMatrix.tsuya_synergy_fwd.v0a_dbSlope10msSkew < 0,
    "H11-v0a dB-slope skewness flips sign between haruko and tsuya_synergy"
  );
  assert.ok(
    arrowMatrix.haruko_rev_100pct.v0b_causalIirDerivSkew > 0,
    "H11-v0b causal 1-pole IIR envelope derivative stays positive even on 100% reversed speech"
  );
  assert.ok(
    arrowMatrix.chimera01_fwd.v0c_zeroPhaseSubPeriodRingSkew > 0 &&
      arrowMatrix.kuda_astra_silk_fwd.v0c_zeroPhaseSubPeriodRingSkew < 0,
    "H11-v0c sub-period ringing skewness is inverted negative by kuda's 20-stage allpass dispersion"
  );
  assert.ok(
    arrowMatrix.chimera01_fwd.v0c_macro220msPhraseSkew * arrowMatrix.haruko_fwd.v0c_macro220msPhraseSkew < 0,
    "H11-v0c 220ms macro-phrase slope skewness flips sign across forward engines"
  );

  // Pairwise H11-v1: 0.000 dB MAE reversed candidate is caught deterministically!
  const pairRev = inspectPair({ samples: harukoFwd, sr: WORK_SR }, { samples: harukoRev, sr: WORK_SR });
  const triageRev = triageBatch([
    { id: "time_reversed_0dB_mae_decoy", ref: { samples: harukoFwd, sr: WORK_SR }, cand: { samples: harukoRev, sr: WORK_SR } },
  ]);
  assert.ok(pairRev.summary.longTermSpectrumMaeDb < 0.02, `Expected ~0.00 dB MAE, got ${pairRev.summary.longTermSpectrumMaeDb}`);
  assert.ok(pairRev.summary.macroEnvTimeCorr < 0.20, `Expected macroEnvTimeCorr < 0.20, got ${pairRev.summary.macroEnvTimeCorr}`);
  assert.ok(pairRev.likely_noticed.some((x) => x.kind === "temporal_envelope_reversal_or_scramble"));
  assert.equal(triageRev.results[0].verdict, "REJECT_ARTIFACT");

  // === Exp 6E: 1.55x Fast-Speech Syllabic Modulation Slurring & 0.0 st Monotone Flatline (H12-v1) ===
  const fastText = "あさひがしずかにうみをてらす。";
  const baseKoe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(fastText).koeBytes);
  assert.equal(baseKoe.byteLength % 52, 16, "52-byte KOE1 frame format unchanged");

  const koeCrisp155 = transformKoe1Score(baseKoe, { speedScale: 1.55 });
  const koeSlurred155 = transformKoe1Score(baseKoe, { speedScale: 1.55, slurWindowFrames: 18 });
  const koeMonotone = transformKoe1Score(baseKoe, { speedScale: 1.0, freezeMonotoneF0: true });

  const pcmCrisp155 = loadTo48kMono(renderKoeSynergy48k(koeCrisp155, { seed: 108, targetVoicedAirRatio: 0.0125 }));
  const pcmSlurred155 = loadTo48kMono(renderKoeSynergy48k(koeSlurred155, { seed: 108, targetVoicedAirRatio: 0.0125 }));
  const pcmMonotone = loadTo48kMono(renderKoeSynergy48k(koeMonotone, { seed: 108, targetVoicedAirRatio: 0.0125 }));

  const repCrisp155 = inspectSingle({ samples: pcmCrisp155, sr: WORK_SR });
  const repSlurred155 = inspectSingle({ samples: pcmSlurred155, sr: WORK_SR });
  const repMonotone = inspectSingle({ samples: pcmMonotone, sr: WORK_SR });
  const gateSlurred155 = evaluateCinderellaGate(Float32Array.from(pcmSlurred155), WORK_SR);
  const triageSlur = triageBatch([
    {
      id: "fast_155x_slurred_vs_crisp",
      ref: { samples: pcmCrisp155, sr: WORK_SR },
      cand: { samples: pcmSlurred155, sr: WORK_SR },
    },
  ]);

  assert.ok(repCrisp155.models.prosodyModel.syllabicModDepth >= 0.095, `Crisp 1.55x syllabicModDepth=${repCrisp155.models.prosodyModel.syllabicModDepth}`);
  assert.equal(repCrisp155.likely_noticed.some((x) => x.kind === "syllabic_modulation_slur_collapse"), false);
  assert.ok(repSlurred155.models.prosodyModel.syllabicModDepth < 0.070, `Slurred 1.55x syllabicModDepth=${repSlurred155.models.prosodyModel.syllabicModDepth}`);
  assert.ok(repSlurred155.likely_noticed.some((x) => x.kind === "syllabic_modulation_slur_collapse"));
  assert.equal(gateSlurred155.passed, false);
  assert.equal(triageSlur.results[0].verdict, "REJECT_ARTIFACT");

  assert.ok(repMonotone.models.prosodyModel.voicedF0SpanSt < 0.75, `Monotone span=${repMonotone.models.prosodyModel.voicedF0SpanSt} st`);
  assert.ok(repMonotone.insufficient_evidence.some((x) => x.kind === "monotone_prosody_flatline"));

  return {
    koeFrameBytesUnchanged: 52,
    exp6A_strongH2_2F0FlutterTrap: {
      falsified_v1_fixed380_f0HalfCorr_on_2F0Decoy: falsifiedV1Fixed380OnFake2F0,
      falsified_unnormalized_wideAutocorr_f0Hz: falsifiedUnnormAutocorrF0,
      true_1F0_silk: {
        nccfMedianF0Hz: rep150True.models.prosodyModel.medianF0Hz,
        f0HalfCorr: rep150True.models.modulationModel.f0HalfCorr,
        subharmonic1F0Share: rep150True.models.modulationModel.subharmonic1F0Share,
        kawaiiSilkFused: rep150True.models.modulationModel.kawaiiSilkFused,
      },
      fake_2F0_doublePulse_decoy: {
        nccfMedianF0Hz: rep150Fake.models.prosodyModel.medianF0Hz,
        f0HalfCorr: rep150Fake.models.modulationModel.f0HalfCorr,
        subharmonic1F0Share: rep150Fake.models.modulationModel.subharmonic1F0Share,
        doublePulse2F0Flutter: rep150Fake.models.modulationModel.doublePulse2F0Flutter,
        riskKinds: rep150Fake.stream_segregation_risk.map((x) => x.kind),
      },
    },
    exp6B_highSoprano490Hz: {
      falsified_H8_v1a_450HzCap_f0Hz: repSopranoUnmod.diagnostics.falsified_H8_v1a_rawAutocorrF0MedianHz,
      survived_H8_v2_nccf_f0Hz: repSopranoCoupled.models.prosodyModel.medianF0Hz,
      unmodF0HalfCorr: repSopranoUnmod.models.modulationModel.f0HalfCorr,
      coupledF0HalfCorr: repSopranoCoupled.models.modulationModel.f0HalfCorr,
      subharmonic1F0Share: repSopranoCoupled.models.modulationModel.subharmonic1F0Share,
      kawaiiSilkFused: repSopranoCoupled.models.modulationModel.kawaiiSilkFused,
    },
    exp6C_missingFundamentalLickliderVirtualPitch: {
      acousticH1Amplitude: 0.0,
      recoveredVirtualF0Hz: repMissingH1.models.prosodyModel.medianF0Hz,
      usedVirtualPitchResidue: repMissingH1.models.modulationModel.usedVirtualPitchResidue,
      coupledF0HalfCorr: repMissingH1.models.modulationModel.f0HalfCorr,
      subharmonic1F0Share: repMissingH1.models.modulationModel.subharmonic1F0Share,
      kawaiiSilkFused: repMissingH1.models.modulationModel.kawaiiSilkFused,
    },
    exp6D_timeArrowSelfFalsificationAndPairwiseCatch: {
      selfFalsifiedSingleVoice1DCandidates: arrowMatrix,
      survivedPairwiseReversalCatch: {
        longTermSpectrumMaeDb: pairRev.summary.longTermSpectrumMaeDb,
        macroEnvTimeCorr: pairRev.summary.macroEnvTimeCorr,
        noticedKinds: [...new Set(pairRev.likely_noticed.map((x) => x.kind))],
        triageVerdict: triageRev.results[0].verdict,
      },
    },
    exp6E_fast155xSyllabicSlurAndMonotoneProsody: {
      crisp_155x: {
        durationMs: repCrisp155.durationMs,
        syllabicModDepth: repCrisp155.models.prosodyModel.syllabicModDepth,
        voicedF0SpanSt: repCrisp155.models.prosodyModel.voicedF0SpanSt,
        f0HalfCorr: repCrisp155.models.modulationModel.f0HalfCorr,
        noticedKinds: repCrisp155.likely_noticed.map((x) => x.kind),
      },
      slurred_155x: {
        durationMs: repSlurred155.durationMs,
        syllabicModDepth: repSlurred155.models.prosodyModel.syllabicModDepth,
        noticedKinds: repSlurred155.likely_noticed.map((x) => x.kind),
        cinderellaGateVerdict: gateSlurred155.verdict,
        triageVerdict: triageSlur.results[0].verdict,
      },
      monotone_0st: {
        voicedF0SpanSt: repMonotone.models.prosodyModel.voicedF0SpanSt,
        evidenceKinds: repMonotone.insufficient_evidence.map((x) => x.kind),
      },
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(runStage6Frontiers(), null, 2));
}
