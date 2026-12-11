/**
 * koe_shader.mjs — Pure .koe (Uint8Array) -> .koe (Uint8Array) Transformation Passes
 * Implements [.koe] -> [抑揚づけ] -> [かわいさ調整] -> [息⇔声変換] -> [話速伸縮] -> [.koe]
 * without touching renderKoeToWav or original PCM samples.
 */

import {
  parseKoeBytes,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_ERB_GRID,
  AIR_ERB_GRID
} from './koe_codec.mjs';

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

function dbToQ(db) {
  const q = Math.round((db - DB_FLOOR) / DB_STEP);
  return q < 0 ? 0 : q > 255 ? 255 : q;
}

export const KOE_SHADER_PRESETS = Object.freeze({
  identity:     { pitchSemi: 0,  intonationScale: 1.0, tractShiftErb:  0.0, silkTiltDb:  0.0, whisperMix:  0.0, speedRate: 1.0 },
  cute_up:      { pitchSemi: 7,  intonationScale: 1.2, tractShiftErb:  2.2, silkTiltDb:  5.5, whisperMix:  0.0, speedRate: 1.0 },
  deep_boy:     { pitchSemi: -7, intonationScale: 0.9, tractShiftErb: -2.1, silkTiltDb: -5.0, whisperMix:  0.0, speedRate: 1.0 },
  pitch_only:   { pitchSemi: 7,  intonationScale: 1.0, tractShiftErb:  0.0, silkTiltDb:  0.0, whisperMix:  0.0, speedRate: 1.0 },
  expressive:   { pitchSemi: 0,  intonationScale: 1.8, tractShiftErb:  0.0, silkTiltDb:  0.0, whisperMix:  0.0, speedRate: 1.0 },
  robot_flat:   { pitchSemi: 0,  intonationScale: 0.0, tractShiftErb:  0.0, silkTiltDb:  0.0, whisperMix:  0.0, speedRate: 1.0 },
  to_whisper:   { pitchSemi: 0,  intonationScale: 1.0, tractShiftErb:  0.0, silkTiltDb:  2.0, whisperMix:  1.0, speedRate: 1.0 },
  voice_inject: { pitchSemi: 0,  intonationScale: 1.0, tractShiftErb:  0.0, silkTiltDb:  0.0, whisperMix: -0.9, speedRate: 1.0 }
});

export function transformKoeBytes(koeBytes, opts = {}) {
  const u8 = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  const pitchSemi = opts.pitchSemi ?? 0.0;
  const intonationScale = opts.intonationScale ?? 1.0;
  const tractShiftErb = opts.tractShiftErb ?? 0.0;
  const silkTiltDb = opts.silkTiltDb ?? 0.0;
  const whisperMix = opts.whisperMix ?? 0.0;
  const speedRate = opts.speedRate ?? 1.0;

  if (
    pitchSemi === 0 &&
    intonationScale === 1 &&
    tractShiftErb === 0 &&
    silkTiltDb === 0 &&
    whisperMix === 0 &&
    speedRate === 1
  ) {
    return new Uint8Array(u8);
  }

  const meta = parseKoeBytes(u8);
  const { nFrames, frames } = meta;
  const voicedLogs = [];
  for (let k = 0; k < nFrames; k++) {
    if (frames[k].f0 > 0) voicedLogs.push(Math.log2(frames[k].f0));
  }
  voicedLogs.sort((a, b) => a - b);
  const medLogF0 = voicedLogs.length > 0 ? voicedLogs[voicedLogs.length >> 1] : Math.log2(280.0);

  const newHop = Math.max(40, Math.round(meta.hop / Math.max(0.4, Math.min(2.5, speedRate))));
  const newTotal = Math.max(newHop, Math.round(meta.totalSamples * (newHop / meta.hop)));

  const out = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
  out.set(u8.subarray(0, HEADER_BYTES), 0);
  const dv = new DataView(out.buffer);
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(10, newTotal, true);
  dv.setUint16(14, newHop, true);

  const erbSpan = VOICED_ERB_GRID[N_VOICED_ERB - 1] - VOICED_ERB_GRID[0];
  const idxShift = (tractShiftErb / erbSpan) * (N_VOICED_ERB - 1);
  const airErbSpan = AIR_ERB_GRID[N_AIR_ERB - 1] - AIR_ERB_GRID[0];
  const airIdxShift = (tractShiftErb / airErbSpan) * (N_AIR_ERB - 1);

  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    let f0 = fr.f0;

    if (f0 > 0) {
      const devLog = Math.log2(f0) - medLogF0;
      const newLog = medLogF0 + devLog * intonationScale + (pitchSemi / 12.0);
      f0 = Math.max(60.0, Math.min(780.0, Math.pow(2.0, newLog)));
    } else if (whisperMix < -0.05) {
      let maxAir = -95.0;
      for (let b = 2; b < 9; b++) if (fr.airBinDb[b] > maxAir) maxAir = fr.airBinDb[b];
      if (maxAir > -58.0) {
        const phraseArc = 0.14 * Math.sin(Math.PI * (k / Math.max(1, nFrames)));
        f0 = Math.max(65.0, Math.min(760.0, Math.pow(2.0, medLogF0 + (pitchSemi / 12.0) + phraseArc)));
      }
    }

    const vDb = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const srcPos = Math.max(0.0, Math.min(N_VOICED_ERB - 1, b - idxShift));
      const i0 = Math.floor(srcPos), frac = srcPos - i0;
      const i1 = Math.min(N_VOICED_ERB - 1, i0 + 1);
      let val = fr.voicedDb[i0] * (1.0 - frac) + fr.voicedDb[i1] * frac;
      if (b >= 15) val += silkTiltDb * ((b - 15) / (N_VOICED_ERB - 15));
      vDb[b] = val;
    }

    const aDb = new Float64Array(N_AIR_ERB);
    for (let b = 0; b < N_AIR_ERB; b++) {
      const srcPos = Math.max(0.0, Math.min(N_AIR_ERB - 1, b - airIdxShift));
      const i0 = Math.floor(srcPos), frac = srcPos - i0;
      const i1 = Math.min(N_AIR_ERB - 1, i0 + 1);
      let val = fr.airBinDb[i0] * (1.0 - frac) + fr.airBinDb[i1] * frac;
      if (b >= 7) val += silkTiltDb * ((b - 7) / (N_AIR_ERB - 7));
      aDb[b] = val;
    }

    if (whisperMix > 0.01 && fr.f0 > 0) {
      const w = Math.min(1.0, whisperMix);
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = Math.min(N_VOICED_ERB - 1, Math.round((b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1)));
        const transferred = vDb[vb] - 13.0;
        const pOrig = Math.pow(10.0, aDb[b] / 10.0);
        const pAdd = w * Math.pow(10.0, transferred / 10.0);
        aDb[b] = 10.0 * Math.log10(Math.max(1e-12, pOrig + pAdd));
      }
      if (w >= 0.98) f0 = 0.0;
      else {
        const attenDb = 20.0 * Math.log10(Math.max(0.02, 1.0 - w));
        for (let b = 0; b < N_VOICED_ERB; b++) vDb[b] += attenDb;
      }
    } else if (whisperMix < -0.05 && fr.f0 === 0 && f0 > 0) {
      const w = Math.min(1.0, -whisperMix);
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const ab = Math.min(N_AIR_ERB - 1, (b / (N_VOICED_ERB - 1)) * (N_AIR_ERB - 1));
        const i0 = Math.floor(ab), frac = ab - i0;
        const airVal = aDb[i0] * (1.0 - frac) + aDb[Math.min(N_AIR_ERB - 1, i0 + 1)] * frac;
        vDb[b] = airVal + 11.5 + 20.0 * Math.log10(w) - 0.22 * b;
      }
      const airAtten = 10.0 * Math.log10(Math.max(0.08, 1.0 - 0.75 * w));
      for (let b = 0; b < N_AIR_ERB; b++) aDb[b] += airAtten;
    }

    const f0Int = f0 > 0 ? Math.min(65535, Math.round(f0 * 32.0)) : 0;
    dv.setUint16(off, f0Int, true); off += 2;
    out[off++] = Math.round(fr.attackTilt * 255);
    out[off++] = Math.round(fr.shimmer * 255);
    for (let b = 0; b < N_VOICED_ERB; b++) out[off++] = dbToQ(vDb[b]);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      out[off++] = Math.round(((fr.lowPhase[m] + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
    }
    for (let b = 0; b < N_AIR_ERB; b++) out[off++] = dbToQ(aDb[b]);
  }
  return out;
}
