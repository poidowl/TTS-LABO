/**
 * koe_resolver.mjs — 声リゾルバ (Voice Resolver v0.5.0, 100% Clean-Room Pure JS)
 * Zero dependencies, 0 KB recorded PCM, 0 KB external audio.
 *
 * Resolves Variable-dt Vector Keyframes (from KoeScript + Voice CSS) into
 * KOE1 (52 Bytes / 10 ms = 5.2 KB/s) for the unmodified Voice Renderer:
 *   1. Sub-frame micro-dt integration (2-8 ms bursts compute exact front/back attackTilt!)
 *   2. 2nd-order critically damped articulatory coarticulation across ERB vocal-tract space
 *   3. Continuous cubic/smoothstep pitch & vowel morphing + LFO vibrato + human micro-tremor
 *   4. 5-Invariant Physiological Constraint Solver (Hari 1.1-3.3kHz adduction coupling,
 *      H1 foundation floor, open-glottis phrase tail release, F0 velocity guard, slew limit)
 */

import {
  KOE_MAGIC,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_ERB_MIN,
  VOICED_ERB_MAX,
  VOICED_ERB_GRID,
  VOICED_HZ_GRID,
  AIR_ERB_GRID,
  AIR_HZ_GRID,
  hzToErb,
  parseKoeBytes
} from './koe_codec.mjs';

import { compileKoeScript } from './koe_script.mjs';

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}
function dbToQ(db) {
  return clamp(Math.round((db - DB_FLOOR) / DB_STEP), 0, 255);
}
function wrapPi(a) {
  let x = (a + Math.PI) % (2.0 * Math.PI);
  if (x < 0) x += 2.0 * Math.PI;
  return x - Math.PI;
}
function erbBump(erbVal, centerHz, widthErb, gainDb) {
  const d = (erbVal - hzToErb(centerHz)) / Math.max(0.25, widthErb);
  return gainDb * Math.exp(-0.5 * d * d);
}
function interpGrid(arr, idxPos) {
  const n = arr.length;
  if (idxPos <= 0) return arr[0];
  if (idxPos >= n - 1) return arr[n - 1];
  const i0 = Math.floor(idxPos);
  const fr = idxPos - i0;
  return arr[i0] * (1.0 - fr) + arr[i0 + 1] * fr;
}
function evalEase(u, curve) {
  const t = clamp(u, 0.0, 1.0);
  if (curve === 'step') return 0.0;
  if (curve === 'linear') return t;
  if (curve === 'easein') return t * t;
  if (curve === 'easeout') return 1.0 - (1.0 - t) * (1.0 - t);
  return t * t * (3.0 - 2.0 * t); // smoothstep
}

// Canonical Neutral-Tract Vowel Differential Curves (0 KB recorded data — pure acoustic equations)
function buildCanonicalVowels() {
  const specs = {
    a: [
      [230, 2.4, -7.5], [780, 1.45, 17.5], [1260, 1.55, 15.5],
      [1920, 1.7, -6.5], [2750, 1.75, 7.5]
    ],
    i: [
      [295, 1.35, 6.5], [1150, 3.5, -16.5], [2280, 1.35, 17.5],
      [3080, 1.55, 13.5]
    ],
    u: [
      [335, 1.45, 6.5], [820, 1.7, -5.5], [1350, 1.55, 10.5],
      [1980, 1.7, -9.0], [2540, 1.7, 6.5], [4400, 3.2, -4.5]
    ],
    e: [
      [220, 2.0, -5.5], [520, 1.45, 15.5], [1180, 2.0, -8.5],
      [1940, 1.45, 16.5], [2700, 1.65, 10.5]
    ],
    o: [
      [210, 2.0, -5.5], [475, 1.40, 16.5], [870, 1.45, 14.5],
      [1780, 2.9, -12.5], [2660, 1.75, 5.5], [4400, 3.2, -4.0]
    ],
    w: [
      [305, 1.4, 6.5], [730, 1.45, 11.5], [1680, 3.1, -14.0],
      [2520, 1.8, 3.5]
    ],
    N: [
      [260, 1.4, 8.0], [1280, 3.8, -16.5], [2760, 1.9, 3.5]
    ],
    voicebar: [
      [195, 1.6, 6.5], [1600, 6.5, -26.0], [4500, 5.0, -24.0]
    ]
  };
  const out = {};
  for (const [k, bumps] of Object.entries(specs)) {
    const arr = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const e = VOICED_ERB_GRID[b];
      let v = 0.0;
      for (const [fc, bw, g] of bumps) v += erbBump(e, fc, bw, g);
      arr[b] = v;
    }
    out[k] = arr;
  }
  return out;
}

const VOWEL_DIFF = buildCanonicalVowels();

function buildConsAir(peakHz, widthErb, gainOffsetDb, secHz = 0, secGain = 0) {
  const arr = new Float64Array(N_AIR_ERB);
  for (let b = 0; b < N_AIR_ERB; b++) {
    const e = AIR_ERB_GRID[b];
    let v = -28.0 + erbBump(e, peakHz, widthErb, 28.0 + gainOffsetDb);
    if (secHz > 0) v += erbBump(e, secHz, widthErb * 1.1, secGain);
    if (AIR_HZ_GRID[b] < 220) v -= 10.0;
    arr[b] = v;
  }
  return arr;
}

const CONS_AIR = {
  s:  buildConsAir(7200, 2.6, 5.5),
  sh: buildConsAir(3800, 2.8, 5.0, 6200, 4.0),
  f:  buildConsAir(1600, 4.2, -2.5, 4800, 2.0),
  k:  buildConsAir(2100, 2.6, 3.2, 4400, 2.5),
  ky: buildConsAir(3100, 2.4, 3.6, 5500, 3.0),
  t:  buildConsAir(5400, 3.0, 4.2),
  p:  buildConsAir(950,  3.2, 1.2, 2400, 1.5)
};

function evalBodyGlottalTilt(f0Ref, tractErb, silkDb) {
  const out = new Float64Array(N_VOICED_ERB);
  const femFactor = clamp(tractErb / 1.8, -1.0, 1.2);
  let peakLow = -95.0;
  for (let b = 0; b < N_VOICED_ERB; b++) {
    const f = VOICED_HZ_GRID[b];
    const e = VOICED_ERB_GRID[b];
    let tilt = -8.4 * Math.log2(Math.max(125.0, f) / Math.max(125.0, f0Ref));
    if (f < f0Ref * 0.85) tilt -= 16.0 * (1.0 - f / (f0Ref * 0.85));
    if (femFactor > 0) {
      tilt += femFactor * erbBump(e, 2400.0, 2.1, -4.8);
    } else {
      tilt += (-femFactor) * erbBump(e, 2550.0, 2.0, 5.5);
    }
    if (b >= 15) {
      tilt += silkDb * Math.sin(Math.PI * 0.5 * Math.min(1.0, (b - 15) / 8.0));
    }
    if (f > 5400) tilt -= 9.0 * ((f - 5400) / 5400);
    out[b] = tilt;
    if (b < 10 && tilt > peakLow) peakLow = tilt;
  }
  for (let b = 0; b < N_VOICED_ERB; b++) {
    out[b] = clamp(out[b] - peakLow + 1.5, -58.0, 24.0);
  }
  return out;
}

function packKoeFrames(sr, totalSamples, hop, frames) {
  const nFrames = frames.length;
  const out = new Uint8Array(HEADER_BYTES + nFrames * FRAME_BYTES);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = KOE_MAGIC.charCodeAt(i);
  dv.setUint16(4, KOE_VERSION, true);
  dv.setUint32(6, sr, true);
  dv.setUint32(10, totalSamples, true);
  dv.setUint16(14, hop, true);

  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    const f0Int = fr.f0 > 0 ? clamp(Math.round(fr.f0 * 32.0), 0, 65535) : 0;
    dv.setUint16(off, f0Int, true); off += 2;
    out[off++] = clamp(Math.round(fr.attackTilt * 255.0), 0, 255);
    out[off++] = clamp(Math.round(fr.shimmer * 255.0), 0, 255);
    for (let b = 0; b < N_VOICED_ERB; b++) out[off++] = dbToQ(fr.voicedDb[b]);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      out[off++] = Math.round(((wrapPi(fr.lowPhase[m]) + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
    }
    for (let b = 0; b < N_AIR_ERB; b++) out[off++] = dbToQ(fr.airBinDb[b]);
  }
  return out;
}

/**
 * 5-Invariant Physiological Constraint Solver on KOE1 streams
 */
export function solvePhysiologyConstraints(koeBytes, opts = {}) {
  const enabled = opts.enableSolver !== false;
  const targetHariDb = opts.defaultHariDb ?? 8.5;
  const meta = parseKoeBytes(koeBytes);
  const { sr, totalSamples, hop, nFrames } = meta;

  const frames = meta.frames.map(fr => ({
    f0: fr.f0,
    attackTilt: fr.attackTilt,
    shimmer: fr.shimmer,
    voicedDb: Float64Array.from(fr.voicedDb),
    lowPhase: Float64Array.from(fr.lowPhase),
    airBinDb: Float64Array.from(fr.airBinDb)
  }));

  const measureHariSwing = list => {
    const vals = [];
    for (const fr of list) {
      if (fr.f0 <= 0) continue;
      const h1 = Math.max(fr.voicedDb[2], fr.voicedDb[3], fr.voicedDb[4], fr.voicedDb[5]);
      let mid = -95.0;
      for (let b = 11; b <= 18; b++) if (fr.voicedDb[b] > mid) mid = fr.voicedDb[b];
      if (h1 > -65.0) vals.push(mid - h1);
    }
    if (vals.length < 4) return 0.0;
    vals.sort((a, b) => a - b);
    return +(vals[Math.floor(vals.length * 0.85)] - vals[Math.floor(vals.length * 0.15)]).toFixed(2);
  };

  const hariBefore = measureHariSwing(frames);
  const report = {
    enabled,
    octaveGlitchesFixed: 0,
    h1ViolationsFixed: 0,
    tailReleasesShaped: 0,
    slewFramesSmoothed: 0,
    hariSwingBeforeDb: hariBefore,
    hariSwingAfterDb: hariBefore
  };

  if (!enabled) return { koeBytes: new Uint8Array(koeBytes), report };

  // [C1] Cricothyroid F0 velocity limit
  for (let k = 1; k < nFrames - 1; k++) {
    const a = frames[k - 1].f0, b = frames[k].f0, c = frames[k + 1].f0;
    if (a > 0 && b > 0 && c > 0) {
      const ref = 0.5 * (a + c);
      if (Math.abs(Math.log2(b / ref)) > 0.45) {
        frames[k].f0 = ref;
        report.octaveGlitchesFixed++;
      }
    }
  }

  // Median F0 & effort curve
  const vf0 = frames.filter(f => f.f0 > 0).map(f => f.f0).sort((a, b) => a - b);
  const medF0 = vf0.length ? vf0[vf0.length >> 1] : 220.0;
  let maxPk = -95.0;
  for (const fr of frames) {
    if (fr.f0 > 0) for (let b = 2; b < 14; b++) if (fr.voicedDb[b] > maxPk) maxPk = fr.voicedDb[b];
  }

  // [C2] Common-cause Hari swing & [C3] H1 Foundation
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    if (fr.f0 <= 0) continue;
    let pk = -95.0;
    for (let b = 2; b < 14; b++) if (fr.voicedDb[b] > pk) pk = fr.voicedDb[b];
    const loudN = clamp((pk - (maxPk - 18.0)) / 18.0, 0.0, 1.0);
    const pitchN = clamp(0.5 + 0.9 * Math.log2(fr.f0 / medF0), 0.0, 1.0);
    const eff = 0.60 * loudN + 0.40 * pitchN;

    const addDb = (eff - 0.50) * targetHariDb * 0.65;
    for (let b = 10; b <= 20; b++) {
      const w = Math.sin(Math.PI * ((b - 9) / 12.0));
      fr.voicedDb[b] = clamp(fr.voicedDb[b] + addDb * w, DB_FLOOR, 30.0);
    }

    const f0Erb = hzToErb(fr.f0);
    let h1Band = 0, bestD = 1e9;
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const d = Math.abs(VOICED_ERB_GRID[b] - f0Erb);
      if (d < bestD) { bestD = d; h1Band = b; }
    }
    let upMax = -95.0;
    for (let b = h1Band + 2; b < Math.min(N_VOICED_ERB, h1Band + 12); b++) {
      if (fr.voicedDb[b] > upMax) upMax = fr.voicedDb[b];
    }
    const minH1 = upMax - 17.5;
    if (upMax > -65.0 && fr.voicedDb[h1Band] < minH1) {
      const lift = minH1 - fr.voicedDb[h1Band];
      fr.voicedDb[h1Band] += lift;
      if (h1Band + 1 < N_VOICED_ERB) fr.voicedDb[h1Band + 1] += 0.5 * lift;
      report.h1ViolationsFixed++;
    }
  }

  // [C4] Phrase-tail open-glottis breath release
  for (let k = 4; k < nFrames - 1; k++) {
    const isEnd = frames[k].f0 > 0 && frames[k + 1].f0 === 0 && (k + 2 >= nFrames || frames[k + 2].f0 === 0);
    if (!isEnd) continue;
    if (Math.max(...frames[k + 1].airBinDb) > -46.0) continue;

    report.tailReleasesShaped++;
    const tailLen = Math.min(5, k);
    for (let t = 0; t < tailLen; t++) {
      const idx = k - t;
      if (frames[idx].f0 <= 0) break;
      const u = 1.0 - t / tailLen;
      for (let b = 9; b < N_VOICED_ERB; b++) {
        frames[idx].voicedDb[b] = clamp(frames[idx].voicedDb[b] - 4.5 * u, DB_FLOOR, 30.0);
      }
      for (let b = 2; b < 9; b++) {
        frames[idx].airBinDb[b] = Math.max(frames[idx].airBinDb[b], frames[idx].voicedDb[b] - 25.5 + 3.5 * u);
      }
    }
  }

  // [C5] Mid-vowel articulatory slew limiter
  for (let k = 1; k < nFrames - 1; k++) {
    const fr = frames[k], prev = frames[k - 1], next = frames[k + 1];
    if (fr.f0 <= 0 || prev.f0 <= 0 || next.f0 <= 0) continue;
    if (fr.attackTilt > 0.68 || fr.attackTilt < 0.32) continue;
    let jumped = false;
    for (let b = 3; b < 22; b++) {
      const med = 0.5 * (prev.voicedDb[b] + next.voicedDb[b]);
      const jmp = Math.abs(fr.voicedDb[b] - med);
      if (jmp > 11.5) {
        fr.voicedDb[b] = med + Math.sign(fr.voicedDb[b] - med) * 7.5;
        jumped = true;
      }
    }
    if (jumped) report.slewFramesSmoothed++;
  }

  report.hariSwingAfterDb = measureHariSwing(frames);
  return { koeBytes: packKoeFrames(sr, totalSamples, hop, frames), report };
}

/**
 * Core Voice Resolver: Rasterize Variable-dt Vector Keyframes onto KOE1 (52 B / 10ms)
 * using 2ms sub-tick micro-integration (preserving 2-8ms plosive transients inside attackTilt!)
 * and 2nd-order critically damped articulatory coarticulation.
 */
export function resolveKeyframesToKoe(keyframes, opts = {}) {
  const sr = opts.sr || 24000;
  const hop = Math.round(0.010 * sr); // 10 ms KOE1 frame
  const frameMs = 10.0;
  const subStepMs = 2.0; // 5 sub-ticks per 10ms frame for crisp sub-frame dt integration!

  // Build cumulative keyframe timestamps [t0, t1)
  const spans = [];
  let cursorMs = 0.0;
  for (const kf of keyframes) {
    const dt = Math.max(2.0, kf.dtMs);
    spans.push({ ...kf, t0: cursorMs, t1: cursorMs + dt, dt });
    cursorMs += dt;
  }
  const totalMs = Math.max(frameMs, cursorMs);
  const nFrames = Math.max(1, Math.ceil(totalMs / frameMs));

  const erbSpan = VOICED_ERB_MAX - VOICED_ERB_MIN;
  const getWarpedVowel = (vKey, tractErb) => {
    const base = VOWEL_DIFF[vKey] || VOWEL_DIFF.a;
    const idxShift = (tractErb / erbSpan) * (N_VOICED_ERB - 1);
    const out = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) out[b] = interpGrid(base, b - idxShift);
    return out;
  };

  // Continuous 2nd-order articulatory state updated at every 2ms sub-tick!
  const qPos = Float64Array.from(VOWEL_DIFF.a);
  const qVel = new Float64Array(N_VOICED_ERB);
  const omega = 46.0; // ~22 ms critical tongue/jaw damping constant
  const dtSec = subStepMs / 1000.0;

  let spanIdx = 0;
  let vibPhase = 0.0;
  let smoothF0 = 240.0;
  let avgHariDb = 8.5, hariCount = 0;

  const rawFrames = new Array(nFrames);

  for (let k = 0; k < nFrames; k++) {
    const fStartMs = k * frameMs;
    // Sub-integrate 5 ticks of 2ms inside [fStartMs, fStartMs + 10ms)
    let frontEnergy = 1e-9, backEnergy = 1e-9;
    let midSp = null;
    let midU = 0.5;

    for (let s = 0; s < 5; s++) {
      const tMs = Math.min(totalMs - 0.01, fStartMs + (s + 0.5) * subStepMs);
      while (spanIdx + 1 < spans.length && tMs >= spans[spanIdx].t1) spanIdx++;
      const sp = spans[spanIdx];
      const u = clamp((tMs - sp.t0) / sp.dt, 0.0, 1.0);
      const ease = evalEase(u, sp.curve);

      const c0 = getWarpedVowel(sp.vowelStart, sp.tractErb);
      const c1 = getWarpedVowel(sp.vowelEnd, sp.tractErb);
      for (let b = 0; b < N_VOICED_ERB; b++) {
        const target = c0[b] * (1.0 - ease) + c1[b] * ease;
        const force = omega * omega * (target - qPos[b]) - 2.0 * omega * qVel[b];
        qVel[b] += force * dtSec;
        qPos[b] += qVel[b] * dtSec;
      }

      // Estimate instantaneous sub-tick acoustic power for exact attackTilt!
      let tickDb = -90.0;
      if (sp.kind === 'burst') tickDb = -26.0 + sp.gainDb - 6.0 * u;
      else if (sp.kind === 'fric' || sp.kind === 'aspir' || sp.kind === 'breath_in') tickDb = -30.0 + sp.gainDb;
      else if (sp.kind === 'vowel') tickDb = -24.0 + sp.gainDb;
      else if (sp.kind === 'tap') tickDb = -34.0 + sp.gainDb;
      const pLin = Math.pow(10.0, tickDb / 10.0);
      if (s < 2) frontEnergy += pLin;
      else if (s >= 3) backEnergy += pLin;
      else { frontEnergy += 0.5 * pLin; backEnergy += 0.5 * pLin; }

      if (s === 2) { midSp = sp; midU = u; }
    }

    const sp = midSp || spans[spanIdx];
    const ease = evalEase(midU, sp.curve);
    const attackTilt = clamp(frontEnergy / (frontEnergy + backEnergy), 0.08, 0.92);

    // Pitch + LFO Vibrato + Natural 4.7 Hz Micro-Tremor
    const targetF0 = sp.f0StartHz * (1.0 - ease) + sp.f0EndHz * ease;
    if (targetF0 > 0) smoothF0 = smoothF0 + 0.52 * (targetF0 - smoothF0);

    vibPhase += 2.0 * Math.PI * (sp.vibRateHz || 0.0) * 0.010;
    const tSec = fStartMs / 1000.0;
    const vibSemi = (sp.vibDepthSemi || 0.0) * Math.sin(vibPhase);
    const microTremor = (sp.shimmer > 0.005 ? 0.09 : 0.0) * (
      0.65 * Math.sin(2.0 * Math.PI * 4.7 * tSec) +
      0.35 * Math.sin(2.0 * Math.PI * 7.1 * tSec + 1.2)
    );

    const isVoiced = (sp.kind === 'vowel' || sp.kind === 'tap' || (sp.kind === 'fric' && sp.voicing > 0.25))
      && sp.voicing > 0.12 && targetF0 > 0;
    const f0 = isVoiced ? clamp(smoothF0 * Math.pow(2.0, (vibSemi + microTremor) / 12.0), 62.0, 780.0) : 0.0;

    if (isVoiced) { avgHariDb += sp.hariDb; hariCount++; }

    const bodyTilt = evalBodyGlottalTilt(Math.max(105.0, smoothF0), sp.tractErb, sp.silkDb);
    const baseLevelDb = -28.0 + sp.gainDb;
    const voicedDb = new Float64Array(N_VOICED_ERB);

    if (isVoiced) {
      const vAtten = 20.0 * Math.log10(clamp(sp.voicing, 0.15, 1.0));
      // Phrase-tail decay envelope inside last keyframe
      const tailFade = (sp.isPhraseTail && midU > 0.62 && sp.tailStyle !== 'crisp')
        ? -7.5 * ((midU - 0.62) / 0.38)
        : 0.0;
      for (let b = 0; b < N_VOICED_ERB; b++) {
        let val = baseLevelDb + vAtten + tailFade + bodyTilt[b] + qPos[b];
        if (sp.kind === 'tap' && VOICED_HZ_GRID[b] > 480.0) val -= 11.5;
        voicedDb[b] = clamp(val, DB_FLOOR, 30.0);
      }
    } else {
      voicedDb.fill(DB_FLOOR);
    }

    // 12-Band Cochlear ERB Air / Breath / Frication / Whisper synthesis
    const airBinDb = new Float64Array(N_AIR_ERB);
    const femFactor = clamp(sp.tractErb / 1.8, -1.0, 1.0);
    const lowPhase = new Float64Array(N_LOW_PHASE);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      lowPhase[m] = wrapPi(-0.5 * Math.PI - 0.16 * femFactor * Math.atan((m + 1) * 0.55));
    }

    if (sp.kind === 'silence' || sp.kind === 'closure') {
      airBinDb.fill(DB_FLOOR);
    } else if (sp.kind === 'burst' || (sp.kind === 'fric' && sp.airKey)) {
      const cAir = CONS_AIR[sp.airKey] || CONS_AIR.t;
      const lvl = (sp.kind === 'burst' ? -31.5 : -33.5) + sp.gainDb + 10.0 * Math.log10(Math.max(0.05, sp.air));
      for (let b = 0; b < N_AIR_ERB; b++) airBinDb[b] = clamp(lvl + cAir[b], DB_FLOOR, 20.0);
    } else if (sp.kind === 'aspir' || sp.kind === 'breath_in' || (!isVoiced && sp.kind === 'vowel')) {
      // Vowel-cavity shaped aspiration (/h/, breath intake _, or whisper!)
      const airLvl = baseLevelDb - (sp.kind === 'breath_in' ? 24.0 : 19.5) + 10.0 * Math.log10(Math.max(0.05, sp.air || 0.75));
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(qPos, vb);
        const hiSilk = b >= 7 ? sp.silkDb * 0.45 : 0.0;
        airBinDb[b] = clamp(airLvl + 0.78 * cav + hiSilk, DB_FLOOR, 20.0);
      }
    } else {
      // Voiced open-phase breath turbulence
      const breathDb = baseLevelDb - 36.0 + 14.0 * Math.log10(Math.max(0.02, sp.air / 0.14));
      for (let b = 0; b < N_AIR_ERB; b++) {
        const vb = (b / (N_AIR_ERB - 1)) * (N_VOICED_ERB - 1);
        const cav = interpGrid(qPos, vb);
        const hiSilk = b >= 7 ? sp.silkDb * 0.4 : 0.0;
        airBinDb[b] = clamp(breathDb + 0.45 * cav + hiSilk, DB_FLOOR, 18.0);
      }
    }

    rawFrames[k] = {
      f0,
      attackTilt,
      shimmer: sp.shimmer,
      voicedDb,
      lowPhase,
      airBinDb
    };
  }

  const rawKoe = packKoeFrames(sr, nFrames * hop, hop, rawFrames);
  const meanHari = hariCount > 0 ? avgHariDb / hariCount : 8.5;
  return solvePhysiologyConstraints(rawKoe, {
    enableSolver: opts.enableSolver !== false,
    defaultHariDb: meanHari
  });
}

/**
 * End-to-End Clean-Room Voice Resolver Entrypoint:
 *   (KoeScript + Voice CSS) -> Variable-dt Keyframes -> KOE1 (52 B / 10ms)
 */
export function resolveKoeScript(scriptText, voiceCssText = '', opts = {}) {
  const compiled = compileKoeScript(scriptText, voiceCssText, opts.defaultVoiceId || 'hikari');
  const solved = resolveKeyframesToKoe(compiled.keyframes, opts);
  return {
    koeBytes: solved.koeBytes,
    keyframes: compiled.keyframes,
    totalDurationMs: compiled.totalDurationMs,
    motifsCount: compiled.motifsCount,
    voicesAvailable: compiled.voicesAvailable,
    classesAvailable: compiled.classesAvailable,
    report: solved.report
  };
}
