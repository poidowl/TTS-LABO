#!/usr/bin/env node
/**
 * concepts/helium/verify_core_4fixes.mjs
 *
 * Directly measures the 4 structural blind spots caught by Core's 12-gate ear on a1fa57c:
 *   1. Phrase-final exhale tail duration (C5_LOCAL_ABRUPT_TAIL: target >= 140 ms vs old 7.5 ms)
 *   2. Forward Titze physiology (effortSlope dB/st > 0, lungDropDb > 0, clockwise hysteresis)
 *   3. Dynamic glottal adduction swing (Rd range >= 0.30 across phrase vs flat muffle)
 *   4. H29-v1 SPL ordering: modal > airy > whisper_soft (whisper >= 6 dB quieter than modal,
 *      with NO louder high-band hiss!)
 */

import { synthHeliumFs01 } from "./glassbox_fs01_tts.mjs";

const SENTENCE = "ちょっときいて、あさひがしずかにうみをてらす。";
const SR = 48000;
const HOP = 480;

function rmsDb(x, a = 0, b = x.length) {
  let s = 0;
  const n = Math.max(1, b - a);
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return 20 * Math.log10(Math.max(1e-9, Math.sqrt(s / n)));
}

function measureHiBandDb(x) {
  // Simple first-difference high-pass proxy (> ~3 kHz emphasis)
  let s = 0;
  for (let i = 1; i < x.length; i++) {
    const d = x[i] - x[i - 1];
    s += d * d;
  }
  return 20 * Math.log10(Math.max(1e-9, Math.sqrt(s / Math.max(1, x.length - 1))));
}

function measurePhysiology(preset) {
  const out = synthHeliumFs01(SENTENCE, { preset });
  const { samples, rowMeta } = out;

  // 1. Exhale tail duration: time from last voiced row to -42 dB below voiced RMS
  let lastVoiced = -1;
  const voicedDb = [];
  const voicedF0 = [];
  const voicedRd = [];
  for (let i = 0; i < rowMeta.length; i++) {
    const m = rowMeta[i];
    if (!m.voiced) continue;
    lastVoiced = i;
    const db = rmsDb(samples, i * HOP, Math.min(samples.length, (i + 1) * HOP));
    voicedDb.push(db);
    voicedF0.push(m.f0Hz);
    voicedRd.push(m.rd);
  }
  const refVoicedDb = voicedDb.reduce((a, b) => a + b, 0) / Math.max(1, voicedDb.length);
  let tailRowsAboveFloor = 0;
  for (let i = lastVoiced + 1; i < rowMeta.length; i++) {
    const db = rmsDb(samples, i * HOP, Math.min(samples.length, (i + 1) * HOP));
    if (db > refVoicedDb - 42) tailRowsAboveFloor++;
    else break;
  }
  const exhaleTailMs = tailRowsAboveFloor * 10;

  // 2. Titze effortSlope (dB / semitone) via linear regression on voiced frames
  const st = voicedF0.map((f) => 12 * Math.log2(f / voicedF0[0]));
  const muSt = st.reduce((a, b) => a + b, 0) / st.length;
  const muDb = voicedDb.reduce((a, b) => a + b, 0) / voicedDb.length;
  let num = 0, den = 0;
  for (let i = 0; i < st.length; i++) {
    num += (st[i] - muSt) * (voicedDb[i] - muDb);
    den += (st[i] - muSt) ** 2;
  }
  const effortSlopeDbPerSt = num / Math.max(1e-9, den);

  // Lung pressure declination: mean DB of first 25% voiced frames minus last 25%
  const q = Math.max(1, Math.floor(voicedDb.length * 0.25));
  const headDb = voicedDb.slice(0, q).reduce((a, b) => a + b, 0) / q;
  const tailDb = voicedDb.slice(-q).reduce((a, b) => a + b, 0) / q;
  const lungDropDb = headDb - tailDb;

  // Pitch-pressure hysteresis: rising-F0 frames vs falling-F0 frames near median F0
  const riseDb = [], fallDb = [];
  for (let i = 1; i < voicedF0.length - 1; i++) {
    const df = voicedF0[i + 1] - voicedF0[i - 1];
    if (df > 1.5) riseDb.push(voicedDb[i]);
    else if (df < -1.5) fallDb.push(voicedDb[i]);
  }
  const riseMean = riseDb.length ? riseDb.reduce((a, b) => a + b, 0) / riseDb.length : muDb;
  const fallMean = fallDb.length ? fallDb.reduce((a, b) => a + b, 0) / fallDb.length : muDb;
  const lagHystDb = riseMean - fallMean;

  // 3. Glottal adduction swing (Rd range across voiced rows)
  const rdMin = Math.min(...voicedRd);
  const rdMax = Math.max(...voicedRd);

  return {
    preset,
    overallRmsDb: Number(rmsDb(samples).toFixed(2)),
    hiBandDb: Number(measureHiBandDb(samples).toFixed(2)),
    exhaleTailMs,
    effortSlopeDbPerSt: Number(effortSlopeDbPerSt.toFixed(3)),
    lungDropDb: Number(lungDropDb.toFixed(2)),
    lagHystDb: Number(lagHystDb.toFixed(2)),
    rdMin: Number(rdMin.toFixed(3)),
    rdMax: Number(rdMax.toFixed(3)),
    rdSwing: Number((rdMax - rdMin).toFixed(3)),
  };
}

const modal = measurePhysiology("helium_modal");
const airy = measurePhysiology("helium_airy");
const whisper = measurePhysiology("helium_whisper_soft");

console.log(JSON.stringify({
  sentence: SENTENCE,
  presets: { modal, airy, whisper },
  h29_spl_checks: {
    airyMinusModalDb: Number((airy.overallRmsDb - modal.overallRmsDb).toFixed(2)),
    whisperMinusModalDb: Number((whisper.overallRmsDb - modal.overallRmsDb).toFixed(2)),
    whisperHiMinusModalHiDb: Number((whisper.hiBandDb - modal.hiBandDb).toFixed(2)),
    quietOrderPass: modal.overallRmsDb > airy.overallRmsDb && airy.overallRmsDb > whisper.overallRmsDb && (whisper.overallRmsDb - modal.overallRmsDb) <= -6.0,
    noWhisperHissExcess: whisper.hiBandDb < modal.hiBandDb,
  },
}, null, 2));
