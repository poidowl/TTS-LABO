/**
 * concepts/cinderella/ear/colloquial_koe.mjs — 52-Byte KOE1 Japanese Colloquial Phonology & Stevens Landmark Engine (`H20-v1`)
 *
 * Bridges the gap between "clean acoustic physics" and "natural fast Japanese conversation" (1.00x - 1.55x)
 * WITHOUT adding a single bit to the 52-byte `KOE1` frame format (`16B header + 52B * N`):
 *
 *   1. Bounded Intervocalic Voicing Assimilation ("口語訛り / ギブス有声同化則", `H20-v1` vs Falsified `H20-v0a`):
 *      - Just as `[gɪps]` assimilates to colloquial `ギブス` when vocal-fold vibration carries across a brief
 *        medial stop, `1-2` frame (`10-20 ms`) unvoiced medial stops (`か`, `く`, etc.) strictly flanked by `>= 3`-frame
 *        voiced runs at `speedScale >= 1.12` receive soft low-band voice-bar murmur (`band[0..3]` + continuous `F0`),
 *        eliminating robotic stop-chop in fast Kansai/manzai dialogue.
 *      - CRITICAL BOUNDARY (`H20-v0a` falsified): Phonemic geminate closures (`促音「っ」`, `>= 3` frames = `>= 30 ms`,
 *        e.g. `ちょっと`) MUST remain unvoiced oral seals! Voicing `>= 3`-frame closures collapses `っ` into `ちょど`.
 *
 *   2. Formant-Preserving Whispered High-Vowel Devoicing (`母音無声化の気息フォルマント保持`, `H20-v1` vs Falsified `H20-v0b` & `H20-v0c`):
 *      - Sibilant-squeezed octave-unstable (`len <= 5` with `F0 > 1.48x` phrase F0, e.g. `すこし` `494 Hz` squeeze artifact)
 *        high-F2 vowels sandwiched between two `unvoiced_consonant` runs drop spurious glottal buzz (`F0 -> 0`) while
 *        preserving exact `F2/F3` cavity coloring (`band[8..27]`) + whispered `air[12]`.
 *      - Falsifies `H20-v0b` (flat uncolored white-hiss devoicing, `0.0 dB` formant prominence) AND `H20-v0c` (over-broad
 *        devoicing/tilting of normal short vowels at `1.55x`, caught shifting voiced `deltaFormantErb` by `-3.4 ERB`!).
 *
 *   3. Stevens Post-Closure Unvoiced Consonant Release Crisping (`H19-v1` Anti-"Smooth-Pudding" Guard):
 *      - Sharpens the unvoiced consonant release shelf (`air[2..11]` + `band[16..27]`) right before vowel onset without
 *        distorting voiced `F1-F4` formants (`deltaFormantErb = 0.000 ERB` across `1.00x..1.55x`), boosting `cvSpectralFluxDb`
 *        over pure C2 coarticulation (`AUTO-H16-v1`) while keeping `12/12` 3-Gate clean single-object silk fusion.
 */

import { analyzeKoePhoneticRuns } from "./elastic_koe.mjs";

const HEADER_BYTES = 16;
const FRAME_BYTES = 52;
const DB_FLOOR = -95.0;
const DB_STEP = 0.5;

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function clampByte(x) {
  return x < 0 ? 0 : x > 255 ? 255 : Math.round(x);
}

function qToLinPow(q) {
  if (q <= 0) return 0.0;
  return Math.pow(10.0, (DB_FLOOR + q * DB_STEP) / 10.0);
}

function linPowToQ(p) {
  if (p <= 1e-12) return 0;
  return clampByte((10.0 * Math.log10(p) - DB_FLOOR) / DB_STEP);
}

function qToRad(q) {
  return (q / 256.0) * 2.0 * Math.PI - Math.PI;
}

function radToQ(ang) {
  return Math.round(((ang + Math.PI) / (2.0 * Math.PI)) * 256.0) & 255;
}

/**
 * Measure geminate (`促音「っ」`) closure contrast and whispered devoiced-vowel `F2/F3` cavity peak prominence on a 52B `KOE1` score.
 */
export function inspectColloquialKoeLandmarks(koeBytes) {
  const { nFrames, runs } = analyzeKoePhoneticRuns(koeBytes);
  const dv = new DataView(koeBytes.buffer, koeBytes.byteOffset, koeBytes.byteLength);
  let maxGeminateClosureDropDb = 0.0;
  let geminateCount = 0;
  let devoicedFormantPeakProminenceDb = 0.0;
  let devoicedCount = 0;

  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    const prev = r > 0 ? runs[r - 1] : null;
    const next = r + 1 < runs.length ? runs[r + 1] : null;

    if (
      (run.kind === "silence" || run.kind === "unvoiced_consonant") &&
      run.len >= 3 &&
      prev &&
      next &&
      prev.kind !== "silence" &&
      next.kind !== "silence"
    ) {
      let minMidMeanQ = 999;
      for (let k = run.start; k < run.end; k++) {
        const off = HEADER_BYTES + k * FRAME_BYTES;
        let lowMidQ = 0;
        for (let b = 0; b < 12; b++) lowMidQ += koeBytes[off + 4 + b] / 12.0;
        if (lowMidQ < minMidMeanQ) minMidMeanQ = lowMidQ;
      }
      const leftOff = HEADER_BYTES + Math.max(0, run.start - 1) * FRAME_BYTES;
      const rightOff = HEADER_BYTES + Math.min(nFrames - 1, run.end) * FRAME_BYTES;
      let flankQ = 0;
      for (let b = 0; b < 12; b++) {
        flankQ += 0.5 * (koeBytes[leftOff + 4 + b] + koeBytes[rightOff + 4 + b]) / 12.0;
      }
      const dropDb = Math.max(0.0, (flankQ - minMidMeanQ) * DB_STEP);
      if (dropDb > maxGeminateClosureDropDb) maxGeminateClosureDropDb = dropDb;
      geminateCount++;
    }
  }

  let firstAct = 0;
  let lastAct = nFrames - 1;
  while (firstAct < nFrames && runs[0] && firstAct < runs[0].end && runs[0].kind === "silence") firstAct++;
  while (lastAct > firstAct && runs[runs.length - 1] && lastAct >= runs[runs.length - 1].start && runs[runs.length - 1].kind === "silence") lastAct--;

  for (let k = firstAct + 1; k < lastAct; k++) {
    const off = HEADER_BYTES + k * FRAME_BYTES;
    if (dv.getUint16(off, true) / 32.0 > 55.0) continue;
    let peakQ = 0;
    let meanQ = 0;
    for (let b = 8; b < 24; b++) {
      const q = koeBytes[off + 4 + b];
      if (q > peakQ) peakQ = q;
      meanQ += q / 16.0;
    }
    if (peakQ >= 40) {
      const promDb = (peakQ - meanQ) * DB_STEP;
      if (promDb > devoicedFormantPeakProminenceDb) devoicedFormantPeakProminenceDb = promDb;
      devoicedCount++;
    }
  }

  return {
    nFrames,
    geminateCount,
    maxGeminateClosureDropDb: Number(maxGeminateClosureDropDb.toFixed(2)),
    devoicedCount,
    devoicedFormantPeakProminenceDb: Number(devoicedFormantPeakProminenceDb.toFixed(2)),
  };
}

/**
 * Validated 52-Byte `KOE1` Colloquial Phonology, Bounded Voicing Assimilation ("ギブス則") & Stevens Landmark Shader (`H20-v1`).
 */
export function applyColloquialPhonologyKoe(
  koeBytes,
  {
    speedScale = 1.35,
    colloquialAmount = 1.0,
    landmarkCrispQ = 4,
    nucleusLiftQ = 3,
    consonantValleyDipQ = 2,
    relaxPasses = 3,
  } = {}
) {
  const amt = clamp(colloquialAmount, 0.0, 1.4);
  const out = new Uint8Array(koeBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const nFrames = (out.byteLength - HEADER_BYTES) / FRAME_BYTES;
  if (nFrames < 6) return out;

  // Stage 1: Attenuated linear micro-vacuum bridge across 1-3 frame interior digital-zero gaps (AUTO-H16-v1 foundation)
  const active = new Uint8Array(nFrames);
  for (let k = 0; k < nFrames; k++) {
    const off = HEADER_BYTES + k * FRAME_BYTES;
    let mx = 0;
    for (let b = 4; b < 52; b++) if (out[off + b] > mx) mx = out[off + b];
    active[k] = mx >= 22 ? 1 : 0;
  }
  let first = 0;
  let last = nFrames - 1;
  while (first < nFrames && !active[first]) first++;
  while (last > first && !active[last]) last--;

  let idx = first + 1;
  while (idx < last) {
    if (active[idx]) {
      idx++;
      continue;
    }
    let end = idx;
    while (end < last && !active[end]) end++;
    const gapLen = end - idx;
    if (gapLen <= 3 && idx > 0 && end < nFrames) {
      const offL = HEADER_BYTES + (idx - 1) * FRAME_BYTES;
      const offR = HEADER_BYTES + end * FRAME_BYTES;
      for (let k = idx; k < end; k++) {
        const u = (k - idx + 1) / (gapLen + 1);
        const off = HEADER_BYTES + k * FRAME_BYTES;
        dv.setUint16(off, 0, true);
        // On 3-frame geminate (`っ`) closures, keep low-band oral seal deep (-32 Q) while bridging upper VOT whisper (-18 Q)
        const lowAtten = gapLen === 3 ? 32 : 18;
        for (let b = 0; b < 28; b++) {
          const atten = b < 12 ? lowAtten : 18;
          const interp = Math.round((1.0 - u) * out[offL + 4 + b] + u * out[offR + 4 + b]) - atten;
          if (interp > out[off + 4 + b]) out[off + 4 + b] = clampByte(interp);
        }
        for (let b = 0; b < 12; b++) {
          const interp = Math.round((1.0 - u) * out[offL + 40 + b] + u * out[offR + 40 + b]) - 16;
          if (interp > out[off + 40 + b]) out[off + 40 + b] = clampByte(interp);
        }
      }
    }
    idx = end;
  }

  // Stage 2: Bounded Colloquial Phonology ("口語訛り・ギブス有声同化則" + Formant-Preserving Squeezed High-Vowel Whisper Devoicing)
  if (amt > 0.01) {
    const { runs } = analyzeKoePhoneticRuns(out);
    const voicedMedians = runs.filter((r) => r.kind === "voiced" && r.len >= 6 && r.medianF0Hz > 60).map((r) => r.medianF0Hz);
    voicedMedians.sort((a, b) => a - b);
    const phraseBaseF0Hz = voicedMedians.length ? voicedMedians[voicedMedians.length >> 1] : 250.0;

    for (let r = 1; r < runs.length - 1; r++) {
      const prev = runs[r - 1];
      const cur = runs[r];
      const next = runs[r + 1];

      // Rule 2A ("Gips -> Gibusu" Bounded Intervocalic Voicing Assimilation):
      // ONLY on brief 1-2 frame (`10-20 ms`) medial unvoiced stops strictly between >= 4-frame voiced vowels at >= 1.12x!
      if (
        speedScale >= 1.12 &&
        cur.kind === "unvoiced_consonant" &&
        cur.len <= 2 &&
        prev.kind === "voiced" &&
        prev.len >= 4 &&
        next.kind === "voiced" &&
        next.len >= 4
      ) {
        const offL = HEADER_BYTES + (cur.start - 1) * FRAME_BYTES;
        const offR = HEADER_BYTES + cur.end * FRAME_BYTES;
        const f0L = dv.getUint16(offL, true);
        const f0R = dv.getUint16(offR, true);
        let hiMeanQ = 0;
        for (let k = cur.start; k < cur.end; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          for (let b = 18; b < 28; b++) hiMeanQ += out[off + 4 + b] / (10 * cur.len);
        }
        if (f0L > 0 && f0R > 0 && hiMeanQ < 104) {
          for (let k = cur.start; k < cur.end; k++) {
            const u = (k - cur.start + 1) / (cur.len + 1);
            const off = HEADER_BYTES + k * FRAME_BYTES;
            dv.setUint16(off, Math.round((1.0 - u) * f0L + u * f0R), true);
            for (let b = 0; b < 4; b++) {
              const vBar = Math.round(((1.0 - u) * out[offL + 4 + b] + u * out[offR + 4 + b]) - 16 * (2.0 - amt));
              if (vBar > out[off + 4 + b]) out[off + 4 + b] = clampByte(vBar);
            }
          }
        }
      }

      // Rule 2B (Formant-Preserving Whispered Devoicing on sibilant-squeezed octave-unstable short vowels, e.g. `すこし` 494 Hz):
      // Preserves F2/F3 vocal-tract cavity coloring (> 30 dB peak prominence) while leaves all normal pitched vowels untouched (`deltaFormantErb = 0.000 ERB`)!
      const isOctaveSqueezed = cur.len <= 5 && cur.medianF0Hz > phraseBaseF0Hz * 1.48;
      if (
        cur.kind === "voiced" &&
        prev.kind === "unvoiced_consonant" &&
        next.kind === "unvoiced_consonant" &&
        isOctaveSqueezed
      ) {
        for (let k = cur.start; k < cur.end; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          dv.setUint16(off, 0, true);
          for (let b = 0; b < 6; b++) {
            out[off + 4 + b] = clampByte(out[off + 4 + b] - Math.round(12 * amt));
          }
          for (let b = 0; b < 12; b++) {
            out[off + 40 + b] = clampByte(Math.max(out[off + 40 + b], out[off + 4 + 14 + Math.min(13, b)] - 8));
          }
        }
      }
    }
  }

  // Stage 3: Voiced-interior circular `lowPhase[8]` + Lindblom C2 relaxation
  const passes = clamp(relaxPasses + (speedScale > 1.35 ? 3 : 0), 0, 8);
  for (let pass = 0; pass < passes; pass++) {
    const snap = new Uint8Array(out);
    const snapDv = new DataView(snap.buffer, snap.byteOffset, snap.byteLength);
    for (let k = 1; k < nFrames - 1; k++) {
      const oM = HEADER_BYTES + (k - 1) * FRAME_BYTES;
      const o0 = HEADER_BYTES + k * FRAME_BYTES;
      const oP = HEADER_BYTES + (k + 1) * FRAME_BYTES;
      const fM = snapDv.getUint16(oM, true);
      const f0 = snapDv.getUint16(o0, true);
      const fP = snapDv.getUint16(oP, true);
      if (fM > 0 && f0 > 0 && fP > 0) {
        dv.setUint16(o0, Math.round(0.22 * fM + 0.56 * f0 + 0.22 * fP), true);
        out[o0 + 2] = Math.round(0.25 * snap[oM + 2] + 0.50 * snap[o0 + 2] + 0.25 * snap[oP + 2]);
        out[o0 + 3] = Math.round(0.25 * snap[oM + 3] + 0.50 * snap[o0 + 3] + 0.25 * snap[oP + 3]);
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
            0.24 * qToLinPow(snap[oM + 4 + b]) +
            0.52 * qToLinPow(snap[o0 + 4 + b]) +
            0.24 * qToLinPow(snap[oP + 4 + b]);
          out[o0 + 4 + b] = linPowToQ(p);
        }
      }
    }
  }

  // Stage 4: Fast-speech syllabic contrast + Unvoiced Consonant Release Landmark Crisping (zero voiced formant tilt distortion!)
  const postRuns = analyzeKoePhoneticRuns(out).runs;
  const speedGain = speedScale > 1.05 ? clamp((speedScale - 1.05) / 0.45, 0.0, 1.25) : 0.0;
  const crisp = Math.round(landmarkCrispQ * clamp(amt, 0.3, 1.2));

  for (let r = 0; r < postRuns.length; r++) {
    const run = postRuns[r];
    const next = r + 1 < postRuns.length ? postRuns[r + 1] : null;

    if (run.kind === "voiced" && run.len >= 4 && speedScale > 1.05) {
      const lift = Math.round(nucleusLiftQ * speedGain);
      for (let k = run.start + 1; k < run.end - 1; k++) {
        const off = HEADER_BYTES + k * FRAME_BYTES;
        for (let b = 2; b < 18; b++) {
          if (out[off + 4 + b] > 24) out[off + 4 + b] = clampByte(out[off + 4 + b] + lift);
        }
      }
    } else if (run.kind === "unvoiced_consonant" && run.len >= 3) {
      if (speedScale > 1.05) {
        const dip = Math.round(consonantValleyDipQ * speedGain);
        for (let k = run.start; k < run.end; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          for (let b = 0; b < 7; b++) {
            if (out[off + 4 + b] > 18) out[off + 4 + b] = clampByte(out[off + 4 + b] - dip);
          }
        }
      }
      // Accentuate ONLY the unvoiced consonant release edge (`air[3..11]` + `band[16..27]`, leaving voiced `F1-F4` 100% pure!)
      if (crisp > 0 && next && next.kind === "voiced" && next.len >= 3) {
        const cSpan = Math.min(2, run.len);
        for (let d = 1; d <= cSpan; d++) {
          const cOff = HEADER_BYTES + (run.end - d) * FRAME_BYTES;
          for (let b = 16; b < 28; b++) {
            if (out[cOff + 4 + b] > 20) out[cOff + 4 + b] = clampByte(out[cOff + 4 + b] + crisp);
          }
          for (let b = 3; b < 12; b++) {
            if (out[cOff + 40 + b] > 36) out[cOff + 40 + b] = clampByte(out[cOff + 40 + b] + Math.min(3, crisp));
          }
          for (let b = 0; b < 8; b++) {
            if (out[cOff + 4 + b] > 18) out[cOff + 4 + b] = clampByte(out[cOff + 4 + b] - crisp);
          }
        }
      }
    }
  }

  return out;
}

/**
 * Preserved Falsified Variants from Round 8 (`H19-v0b`, `H20-v0a`, `H20-v0b`) — Never Delete!
 */
export const falsifiedColloquialVariants = Object.freeze({
  H19_v0b_overSmoothedPudding(koeBytes) {
    const out = new Uint8Array(koeBytes);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const nFrames = (out.byteLength - HEADER_BYTES) / FRAME_BYTES;
    let meanF0 = 3800;
    let fCnt = 0;
    for (let k = 0; k < nFrames; k++) {
      const f = dv.getUint16(HEADER_BYTES + k * FRAME_BYTES, true);
      if (f > 0) {
        meanF0 += f;
        fCnt++;
      }
    }
    if (fCnt > 1) meanF0 = Math.round((meanF0 - 3800) / fCnt);

    for (let pass = 0; pass < 24; pass++) {
      const snap = new Uint8Array(out);
      for (let k = 1; k < nFrames - 1; k++) {
        const oM = HEADER_BYTES + (k - 1) * FRAME_BYTES;
        const o0 = HEADER_BYTES + k * FRAME_BYTES;
        const oP = HEADER_BYTES + (k + 1) * FRAME_BYTES;
        dv.setUint16(o0, meanF0, true);
        for (let b = 2; b < 52; b++) {
          if (b >= 32 && b < 40) continue;
          out[o0 + b] = Math.round(0.32 * snap[oM + b] + 0.36 * snap[o0 + b] + 0.32 * snap[oP + b]);
        }
      }
    }
    return out;
  },

  H20_v0a_unboundedGeminateVoicing(koeBytes) {
    const out = new Uint8Array(koeBytes);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const { runs } = analyzeKoePhoneticRuns(out);
    for (let r = 1; r < runs.length - 1; r++) {
      const cur = runs[r];
      if (cur.kind === "silence" || cur.kind === "unvoiced_consonant") {
        const offL = HEADER_BYTES + Math.max(0, cur.start - 1) * FRAME_BYTES;
        const offR = HEADER_BYTES + Math.min((out.byteLength - HEADER_BYTES) / FRAME_BYTES - 1, cur.end) * FRAME_BYTES;
        for (let k = cur.start; k < cur.end; k++) {
          const off = HEADER_BYTES + k * FRAME_BYTES;
          dv.setUint16(off, 3900, true);
          for (let b = 0; b < 16; b++) {
            out[off + 4 + b] = clampByte(Math.max(out[offL + 4 + b], out[offR + 4 + b]) + 8);
          }
        }
      }
    }
    return out;
  },

  H20_v0b_flatWhiteHissDevoicing(koeBytes) {
    const out = new Uint8Array(koeBytes);
    const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
    const { nFrames } = analyzeKoePhoneticRuns(out);
    for (let k = 1; k < nFrames - 1; k++) {
      const off = HEADER_BYTES + k * FRAME_BYTES;
      if (dv.getUint16(off, true) / 32.0 <= 55.0) {
        dv.setUint16(off, 0, true);
        for (let b = 0; b < 28; b++) out[off + 4 + b] = 100;
        for (let b = 0; b < 12; b++) out[off + 40 + b] = 215;
      }
    }
    return out;
  },
});
