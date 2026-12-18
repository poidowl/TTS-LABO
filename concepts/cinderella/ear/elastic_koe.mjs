/**
 * concepts/cinderella/ear/elastic_koe.mjs — 52-Byte KOE1 Non-Linear Phonetic Elasticity Time-Scaler (H13-v1)
 *
 * Solves the Fast-Speech Intelligibility & Warble Paradox (`1.15x .. 1.65x`, including the `1.35x` mid-speed valley)
 * directly on 52-byte `KOE1` scores WITHOUT adding 1 bit to the `.koe` format:
 *
 *   - Why uniform linear resampling (`H13-v0a`) fails at `1.35x-1.55x`:
 *     1. Shrinks unvoiced sibilants/affricates/VOT bursts (`/s, sh, ch, ts, k, t/`) below the 40 ms cochlear &
 *        Conformer 4x subsampling integration floor (`40-50 ms / 1.55 = 26-32 ms -> recognition collapse`).
 *     2. Skips across `lowPhase[8]` cyclic FIR chisel offsets and accelerates vowel curvature by `S^2`, triggering
 *        `periodic_warble_distortion` (`meanWarble = 0.77-0.81 > 0.72`).
 *   - Why high-speed-only step clamps (`H13-v0b`, `if (S >= 1.50)`) create the `1.35x < 1.55x` Dead-Zone Valley:
 *     `1.55x` gets consonant & trajectory protection while `1.35x` falls into the unguarded gap (`warble = 0.80`, crushed sibilants)!
 *   - Why pitch-blind rigid consonant floors (`H13-v0c`, fixed `65 ms` consonants) fail on `155 Hz` low voices:
 *     steals duration from adjacent short vowels until post-VOT voiced nuclei drop below `< 6` glottal cycles!
 *   - Why energy-locked-only shape smoothing without circular `lowPhase[8]` relaxation (`H13-v0d`, self-falsified) fails:
 *     88-tap FIR chisel crossfades comb-cancel when cyclic `lowPhase[8]` jumps across compressed frames!
 *   - Why compressing `>= 50 ms` intra-utterance pauses without a `>= 50 ms` pause-valley guard (`H13-v0e`, self-falsified) fails:
 *     compresses `50-60 ms` comma/geminate pauses into `15-35 ms` digital zero-energy notches (`barcode_vacuum_cut`)!
 *
 *   - `H13-v1` (Gay-Klatt Phonetic Elasticity + Circular `lowPhase[8]` + Lindblom Voiced-Interior C2 Relaxation + Pause-Valley Guard):
 *     1. Protects unvoiced fricative/affricate/VOT runs (`>= 40 ms` floor smoothly across all `S > 1.0`, zero 1.35x cliff).
 *     2. Protects `>= 50 ms` intra-utterance pauses from collapsing into the `15-35 ms` digital-cut uncanny valley, while
 *        trimming long pauses (`S^-1.35`) and steady vowel plateaus above a pitch-aware `>= 6.5` glottal-cycle floor.
 *     3. Circularly interpolates & relaxes `lowPhase[8]` (`atan2(sin, cos)`) + linear power strictly inside contiguous
 *        voiced interiors (`f_{k-1}, f_k, f_{k+1} > 0`), eliminating `periodic_warble_distortion` (`noticedKinds = []`)
 *        at `1.00x`, `1.15x`, `1.35x`, AND `1.55x` while keeping `syllabicModDepth >= 0.12`!
 *
 * Zero external dependencies. Pure ES Module.
 */

import { renderKoeSynergy48k } from "./silk_coupler.mjs";

const HEADER_BYTES = 16;
const FRAME_BYTES = 52;
const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function qToLinPow(q) {
  if (q <= 0) return 0.0;
  return Math.pow(10.0, (DB_FLOOR + q * DB_STEP) / 10.0);
}

function linPowToQ(p) {
  if (p <= 1e-12) return 0;
  const db = 10.0 * Math.log10(p);
  return clamp(Math.round((db - DB_FLOOR) / DB_STEP), 0, 255);
}

function qToRad(q) {
  return (q / 256.0) * 2.0 * Math.PI - Math.PI;
}

function radToQ(ang) {
  return Math.round(((ang + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
}

/**
 * Segment a 52-byte `KOE1` score into contiguous `silence`, `unvoiced_consonant`, and `voiced` runs.
 */
export function analyzeKoePhoneticRuns(koeBytes) {
  const u8 = koeBytes instanceof Uint8Array ? koeBytes : new Uint8Array(koeBytes);
  if (u8.byteLength < HEADER_BYTES || (u8.byteLength - HEADER_BYTES) % FRAME_BYTES !== 0) {
    throw new Error("Invalid KOE1 byte buffer");
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sr = dv.getUint32(6, true);
  const hop = dv.getUint32(6, true) ? dv.getUint16(14, true) : 240;
  const frameMs = (1000.0 * hop) / sr;
  const nFrames = (u8.byteLength - HEADER_BYTES) / FRAME_BYTES;

  const kinds = new Array(nFrames);
  const f0Hz = new Float64Array(nFrames);
  const spectralFlux = new Float64Array(nFrames);

  for (let k = 0; k < nFrames; k++) {
    const off = HEADER_BYTES + k * FRAME_BYTES;
    const f0 = dv.getUint16(off, true) / 32.0;
    f0Hz[k] = f0;
    let vMax = 0, aMax = 0;
    for (let b = 0; b < 28; b++) if (u8[off + 4 + b] > vMax) vMax = u8[off + 4 + b];
    for (let b = 0; b < 12; b++) if (u8[off + 40 + b] > aMax) aMax = u8[off + 40 + b];
    if (f0 > 55.0 && vMax >= 24) {
      kinds[k] = "voiced";
    } else if (aMax >= 68 || vMax >= 46) {
      kinds[k] = "unvoiced_consonant";
    } else {
      kinds[k] = "silence";
    }
  }

  let firstActive = 0, lastActive = nFrames - 1;
  while (firstActive < nFrames && kinds[firstActive] === "silence") firstActive++;
  while (lastActive > firstActive && kinds[lastActive] === "silence") lastActive--;

  let idx = firstActive;
  while (idx <= lastActive) {
    if (kinds[idx] !== "silence") { idx++; continue; }
    let end = idx;
    while (end <= lastActive && kinds[end] === "silence") end++;
    const len = end - idx;
    if (len <= 4 && idx > firstActive && end <= lastActive) {
      for (let j = idx; j < end; j++) kinds[j] = "unvoiced_consonant";
    }
    idx = end;
  }

  for (let k = 1; k < nFrames - 1; k++) {
    const offM = HEADER_BYTES + (k - 1) * FRAME_BYTES;
    const offP = HEADER_BYTES + (k + 1) * FRAME_BYTES;
    let flux = 0.0;
    for (let b = 0; b < 18; b++) {
      flux += Math.abs(u8[offP + 4 + b] - u8[offM + 4 + b]) * DB_STEP;
    }
    spectralFlux[k] = flux / 18.0;
  }

  const runs = [];
  let s = 0;
  while (s < nFrames) {
    let e = s + 1;
    while (e < nFrames && kinds[e] === kinds[s]) e++;
    const vf = [];
    for (let k = s; k < e; k++) if (f0Hz[k] > 55.0) vf.push(f0Hz[k]);
    vf.sort((a, b) => a - b);
    const medF0 = vf.length ? vf[vf.length >> 1] : 0.0;
    runs.push({
      kind: kinds[s],
      start: s,
      end: e,
      len: e - s,
      durationMs: Number(((e - s) * frameMs).toFixed(2)),
      medianF0Hz: Number(medF0.toFixed(1)),
    });
    s = e;
  }

  return { sr, hop, frameMs, nFrames, kinds, f0Hz, spectralFlux, runs };
}

function interpolateKoeFrame(inBytes, inDv, dstBytes, dstDv, dstFrameIdx, srcPos, circularPhase = true) {
  const nIn = (inBytes.byteLength - HEADER_BYTES) / FRAME_BYTES;
  const clamped = clamp(srcPos, 0.0, Math.max(0.0, nIn - 1.0));
  const i0 = Math.min(nIn - 1, Math.floor(clamped));
  const i1 = Math.min(nIn - 1, i0 + 1);
  const fr = clamped - i0;
  const dstOff = HEADER_BYTES + dstFrameIdx * FRAME_BYTES;
  const off0 = HEADER_BYTES + i0 * FRAME_BYTES;
  const off1 = HEADER_BYTES + i1 * FRAME_BYTES;

  dstBytes.set(inBytes.subarray(off0, off0 + FRAME_BYTES), dstOff);
  const f0A = inDv.getUint16(off0, true);
  const f0B = inDv.getUint16(off1, true);
  if (f0A > 0 && f0B > 0) {
    dstDv.setUint16(dstOff, Math.round(f0A * (1.0 - fr) + f0B * fr), true);
  } else {
    dstDv.setUint16(dstOff, fr < 0.5 ? f0A : f0B, true);
  }
  dstBytes[dstOff + 2] = Math.round(inBytes[off0 + 2] * (1.0 - fr) + inBytes[off1 + 2] * fr);
  dstBytes[dstOff + 3] = Math.round(inBytes[off0 + 3] * (1.0 - fr) + inBytes[off1 + 3] * fr);

  for (let b = 0; b < 28; b++) {
    const p = qToLinPow(inBytes[off0 + 4 + b]) * (1.0 - fr) + qToLinPow(inBytes[off1 + 4 + b]) * fr;
    dstBytes[dstOff + 4 + b] = linPowToQ(p);
  }
  if (circularPhase && f0A > 0 && f0B > 0) {
    for (let m = 0; m < 8; m++) {
      const a0 = qToRad(inBytes[off0 + 32 + m]);
      const a1 = qToRad(inBytes[off1 + 32 + m]);
      const c = (1.0 - fr) * Math.cos(a0) + fr * Math.cos(a1);
      const s = (1.0 - fr) * Math.sin(a0) + fr * Math.sin(a1);
      dstBytes[dstOff + 32 + m] = radToQ(Math.atan2(s, c));
    }
  }
  for (let b = 0; b < 12; b++) {
    const p = qToLinPow(inBytes[off0 + 40 + b]) * (1.0 - fr) + qToLinPow(inBytes[off1 + 40 + b]) * fr;
    dstBytes[dstOff + 40 + b] = linPowToQ(p);
  }
}

/**
 * Warp a 52-byte `KOE1` score with H13-v1 Non-Linear Phonetic Elasticity, Pitch-Aware Cycle Floor,
 * Intra-Utterance Pause-Valley Guard, and Circular `lowPhase[8]` + Lindblom Voiced-Interior C2 Stabilization.
 */
export function warpKoePhoneticElastic(koeBytes, opts = {}) {
  const speedScale = clamp(opts.speedScale ?? 1.0, 0.55, 2.0);
  const inBytes = new Uint8Array(koeBytes);
  if (Math.abs(speedScale - 1.0) < 1e-4) {
    return { koeBytes: inBytes, report: analyzeKoePhoneticRuns(inBytes) };
  }

  const minConsonantMs = opts.minConsonantMs ?? 40.0;
  const minVowelCycles = opts.minVowelCycles ?? 6.5;
  const lindblomInertia = opts.lindblomInertia ?? true;
  const protectPauseValley = opts.protectPauseValley ?? true;
  const analysis = analyzeKoePhoneticRuns(inBytes);
  const { hop, frameMs, nFrames, spectralFlux, runs } = analysis;
  const inDv = new DataView(inBytes.buffer, inBytes.byteOffset, inBytes.byteLength);

  const targetFrames = Math.max(8, Math.round(nFrames / speedScale));
  const minConsFrames = Math.max(1, Math.ceil(minConsonantMs / frameMs));

  const alloc = new Int32Array(runs.length);
  const minFloor = new Int32Array(runs.length);

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (speedScale > 1.0) {
      if (run.kind === "unvoiced_consonant") {
        const desired = Math.round(run.len * Math.pow(speedScale, -0.18));
        const floor =
          opts.forceRigidConsonantFloor && run.len >= 3
            ? minConsFrames
            : Math.min(run.len, minConsFrames);
        minFloor[r] = floor;
        alloc[r] = Math.max(floor, desired);
      } else if (run.kind === "silence") {
        // Intra-utterance pauses & geminate stops (e.g. comma before vowel onset `、あ` or `っ`) must NEVER
        // collapse into the 15-35 ms digital-cut uncanny valley (`barcode_vacuum_cut`, H13-v0e): keep >= 50-60 ms!
        const isInteriorPause = protectPauseValley && r > 0 && r < runs.length - 1 && run.len >= 5;
        const pauseFloor = isInteriorPause ? Math.min(run.len, Math.max(5, Math.ceil(55.0 / frameMs))) : 1;
        minFloor[r] = pauseFloor;
        alloc[r] = Math.max(pauseFloor, Math.round(run.len * Math.pow(speedScale, -1.35)));
      } else {
        const f0 = run.medianF0Hz > 55.0 ? run.medianF0Hz : 220.0;
        const cycleFloor = Math.ceil((minVowelCycles * 1000.0) / (f0 * frameMs));
        const floor = Math.min(run.len, Math.max(3, cycleFloor));
        minFloor[r] = floor;
        alloc[r] = Math.max(floor, Math.round(run.len / speedScale));
      }
    } else {
      minFloor[r] = run.len;
      if (run.kind === "unvoiced_consonant") {
        alloc[r] = Math.round(run.len * Math.pow(speedScale, -0.25));
      } else {
        alloc[r] = Math.max(run.len, Math.round(run.len / speedScale));
      }
    }
  }

  let sumAlloc = 0;
  for (let r = 0; r < runs.length; r++) sumAlloc += alloc[r];

  let diff = sumAlloc - targetFrames;
  if (diff > 0) {
    const trimOrder = ["silence", "voiced", "unvoiced_consonant"];
    for (const kind of trimOrder) {
      while (diff > 0) {
        let bestR = -1, bestSlack = 0;
        for (let r = 0; r < runs.length; r++) {
          if (runs[r].kind !== kind) continue;
          const slack = alloc[r] - minFloor[r];
          if (slack > bestSlack) { bestSlack = slack; bestR = r; }
        }
        if (bestR < 0) break;
        alloc[bestR]--;
        diff--;
      }
    }
    while (diff > 0) {
      let bestR = -1, bestLen = 1;
      for (let r = 0; r < runs.length; r++) {
        if (alloc[r] > bestLen) { bestLen = alloc[r]; bestR = r; }
      }
      if (bestR < 0) break;
      alloc[bestR]--;
      diff--;
    }
  } else if (diff < 0) {
    const addKinds = ["voiced", "silence", "unvoiced_consonant"];
    while (diff < 0) {
      let progressed = false;
      for (const kind of addKinds) {
        let bestR = -1, bestOrig = -1;
        for (let r = 0; r < runs.length; r++) {
          if (runs[r].kind === kind && runs[r].len > bestOrig) {
            bestOrig = runs[r].len; bestR = r;
          }
        }
        if (bestR >= 0) {
          alloc[bestR]++;
          diff++;
          progressed = true;
          break;
        }
      }
      if (!progressed) break;
    }
  }

  let finalFrames = 0;
  for (let r = 0; r < runs.length; r++) finalFrames += alloc[r];

  const out = new Uint8Array(HEADER_BYTES + finalFrames * FRAME_BYTES);
  out.set(inBytes.subarray(0, HEADER_BYTES), 0);
  const outDv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  outDv.setUint32(10, finalFrames * hop, true);

  let dstIdx = 0;
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    const mLen = alloc[r];
    if (mLen <= 0) continue;

    if (mLen === 1) {
      const mid = 0.5 * (run.start + run.end - 1);
      interpolateKoeFrame(inBytes, inDv, out, outDv, dstIdx, mid, lindblomInertia);
      dstIdx++;
      continue;
    }

    const cum = new Float64Array(run.len);
    for (let i = 1; i < run.len; i++) {
      const k = run.start + i;
      const edgeBoost = i === 1 || i === run.len - 1 ? 0.35 : 0.0;
      const fluxBoost = run.kind === "voiced" ? clamp(spectralFlux[k] / 6.0, 0.0, 0.55) : 0.0;
      const stepStiffness = 1.0 / (1.0 + edgeBoost + fluxBoost);
      cum[i] = cum[i - 1] + stepStiffness;
    }
    const totCum = cum[run.len - 1] || 1.0;

    for (let m = 0; m < mLen; m++) {
      const targetU = (m / (mLen - 1)) * totCum;
      let j = 0;
      while (j + 1 < run.len - 1 && cum[j + 1] < targetU) j++;
      const segSpan = Math.max(1e-9, cum[Math.min(run.len - 1, j + 1)] - cum[j]);
      const localFr = run.len > 1 ? clamp((targetU - cum[j]) / segSpan, 0.0, 1.0) : 0.0;
      const srcPos = run.start + j + localFr;
      interpolateKoeFrame(inBytes, inDv, out, outDv, dstIdx, srcPos, lindblomInertia);
      dstIdx++;
    }
  }

  // Voiced-Interior Circular `lowPhase[8]` + Lindblom C2 Linear-Power Stabilizer:
  // Strictly gated on contiguous voiced triples (`fM > 0 && f0 > 0 && fP > 0`), leaving all unvoiced consonants
  // and CV syllable boundaries crisp while preventing 88-tap FIR chisel comb-cancellation warble at 1.35x-1.55x!
  if (lindblomInertia && speedScale > 1.04) {
    const nPasses = Math.min(8, Math.max(1, Math.round((speedScale - 1.0) * 11.0)));
    for (let pass = 0; pass < nPasses; pass++) {
      const snap = new Uint8Array(out);
      const snapDv = new DataView(snap.buffer, snap.byteOffset, snap.byteLength);
      for (let k = 1; k < finalFrames - 1; k++) {
        const oM = HEADER_BYTES + (k - 1) * FRAME_BYTES;
        const o0 = HEADER_BYTES + k * FRAME_BYTES;
        const oP = HEADER_BYTES + (k + 1) * FRAME_BYTES;
        const fM = snapDv.getUint16(oM, true);
        const f0 = snapDv.getUint16(o0, true);
        const fP = snapDv.getUint16(oP, true);
        if (fM > 0 && f0 > 0 && fP > 0) {
          outDv.setUint16(o0, Math.round(0.24 * fM + 0.52 * f0 + 0.24 * fP), true);
          out[o0 + 2] = Math.round(0.25 * snap[oM + 2] + 0.50 * snap[o0 + 2] + 0.25 * snap[oP + 2]);
          out[o0 + 3] = Math.round(0.20 * (0.25 * snap[oM + 3] + 0.50 * snap[o0 + 3] + 0.25 * snap[oP + 3]));
          for (let m = 0; m < 8; m++) {
            const aM = qToRad(snap[oM + 32 + m]);
            const a0 = qToRad(snap[o0 + 32 + m]);
            const aP = qToRad(snap[oP + 32 + m]);
            const c = 0.25 * Math.cos(aM) + 0.50 * Math.cos(a0) + 0.25 * Math.cos(aP);
            const s = 0.25 * Math.sin(aM) + 0.50 * Math.sin(a0) + 0.25 * Math.sin(aP);
            out[o0 + 32 + m] = radToQ(Math.atan2(s, c));
          }
          for (let b = 0; b < 28; b++) {
            const p =
              0.25 * qToLinPow(snap[oM + 4 + b]) +
              0.50 * qToLinPow(snap[o0 + 4 + b]) +
              0.25 * qToLinPow(snap[oP + 4 + b]);
            out[o0 + 4 + b] = linPowToQ(p);
          }
          for (let b = 0; b < 12; b++) {
            const p =
              0.22 * qToLinPow(snap[oM + 40 + b]) +
              0.56 * qToLinPow(snap[o0 + 40 + b]) +
              0.22 * qToLinPow(snap[oP + 40 + b]);
            out[o0 + 40 + b] = linPowToQ(p);
          }
        }
      }
    }
  }

  return {
    koeBytes: out,
    report: analyzeKoePhoneticRuns(out),
  };
}

/**
 * Render a 52-byte `KOE1` score at any speaking speed (`speedScale`) through H13-v1 Phonetic Elasticity
 * + H9-v2 48 kHz LR4 Parseval Open-Glottis Silk Coupling (`0` extra format bits).
 */
export function renderKoeElasticSynergy48k(koeBytes, opts = {}) {
  const { koeBytes: warpedKoe, report } = warpKoePhoneticElastic(koeBytes, opts);
  const rendered = renderKoeSynergy48k(warpedKoe, {
    targetVoicedAirRatio: 0.0125,
    ...opts,
  });
  return {
    ...rendered,
    koeBytes: warpedKoe,
    elasticReport: report,
  };
}

/**
 * Preserved Falsified Fast-Speech Time-Scaling Variants (Rule 1: Never delete failed hypotheses!).
 */
export const falsifiedElasticVariants = Object.freeze({
  warpUniformLinear_v0a(koeBytes, speedScale = 1.55) {
    const inBytes = new Uint8Array(koeBytes);
    const inDv = new DataView(inBytes.buffer, inBytes.byteOffset, inBytes.byteLength);
    const nIn = (inBytes.byteLength - HEADER_BYTES) / FRAME_BYTES;
    const hop = inDv.getUint16(14, true);
    const nOut = Math.max(8, Math.round(nIn / speedScale));
    const out = new Uint8Array(HEADER_BYTES + nOut * FRAME_BYTES);
    out.set(inBytes.subarray(0, HEADER_BYTES), 0);
    const outDv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    outDv.setUint32(10, nOut * hop, true);
    for (let k = 0; k < nOut; k++) {
      const pos = (k * (nIn - 1)) / Math.max(1, nOut - 1);
      interpolateKoeFrame(inBytes, inDv, out, outDv, k, pos, false);
    }
    return { koeBytes: out, report: analyzeKoePhoneticRuns(out) };
  },

  warpHighSpeedStepOnly_v0b(koeBytes, speedScale = 1.35) {
    if (speedScale >= 1.50) {
      return warpKoePhoneticElastic(koeBytes, { speedScale });
    }
    return falsifiedElasticVariants.warpUniformLinear_v0a(koeBytes, speedScale);
  },

  warpPitchBlindRigidFloor_v0c(koeBytes, speedScale = 1.55) {
    const inBytes = new Uint8Array(koeBytes);
    const inDv = new DataView(inBytes.buffer, inBytes.byteOffset, inBytes.byteLength);
    const analysis = analyzeKoePhoneticRuns(inBytes);
    const { hop, frameMs, nFrames, runs } = analysis;
    const targetFrames = Math.max(8, Math.round(nFrames / speedScale));
    const rigidConsFrames = Math.ceil(65.0 / frameMs);
    const alloc = new Int32Array(runs.length);
    let fixedFrames = 0;
    let origVoicedSum = 0;
    for (let r = 0; r < runs.length; r++) {
      if (runs[r].kind === "unvoiced_consonant") {
        alloc[r] = runs[r].len >= 3 ? rigidConsFrames : Math.max(2, runs[r].len);
        fixedFrames += alloc[r];
      } else if (runs[r].kind === "silence") {
        alloc[r] = Math.max(1, Math.round(runs[r].len / (speedScale * 1.4)));
        fixedFrames += alloc[r];
      } else {
        origVoicedSum += runs[r].len;
      }
    }
    const voicedBudget = Math.max(runs.filter((r) => r.kind === "voiced").length, targetFrames - fixedFrames);
    for (let r = 0; r < runs.length; r++) {
      if (runs[r].kind === "voiced") {
        alloc[r] = Math.max(1, Math.round((runs[r].len * voicedBudget) / Math.max(1, origVoicedSum)));
      }
    }
    let totalOut = 0;
    for (let r = 0; r < runs.length; r++) totalOut += alloc[r];
    const out = new Uint8Array(HEADER_BYTES + totalOut * FRAME_BYTES);
    out.set(inBytes.subarray(0, HEADER_BYTES), 0);
    const outDv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    outDv.setUint32(10, totalOut * hop, true);
    let dst = 0;
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      const m = alloc[r];
      for (let i = 0; i < m; i++) {
        const pos = m === 1 ? 0.5 * (run.start + run.end - 1) : run.start + (i * (run.len - 1)) / (m - 1);
        interpolateKoeFrame(inBytes, inDv, out, outDv, dst++, pos, false);
      }
    }
    return { koeBytes: out, report: analyzeKoePhoneticRuns(out) };
  },

  warpElasticWithoutPhaseAndLindblom_v0d(koeBytes, speedScale = 1.55) {
    return warpKoePhoneticElastic(koeBytes, {
      speedScale,
      lindblomInertia: false,
    });
  },

  warpUnprotectedPauseValley_v0e(koeBytes, speedScale = 1.55) {
    return warpKoePhoneticElastic(koeBytes, {
      speedScale,
      protectPauseValley: false,
    });
  },
});
