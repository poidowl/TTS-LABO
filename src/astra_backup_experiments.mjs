/**
 * src/astra_backup_experiments.mjs — Carbon -> Astra Backup & Verification Suite (IDEAS.md #30, #31, #32, #33)
 *
 * 100% Zero-Dependency Pure-JS ESM experiments directly backing up Astra (`KOE1` 52-byte 10 ms frame codec & MC renderer):
 *   - IDEAS #30 & #31: 10 ms pulse (240 samples @ 24 kHz) + 1-byte (`0..239`) sub-pulse `note` sample delay
 *     evaluated via 1 ms Air Tracer 3-timestamp telemetry (`tCommanded`, `tTractMoved`, `tAcousticEmerged`)
 *     and `KOE1` 52-byte round-trip comparison (existing lanes vs sub-pulse delay).
 *   - IDEAS #32: Articulatory Jerk J = \int (d^3x/dt^3)^2 dt and 10 ms boundary acceleration jump
 *     \Delta a_k = a(t_k^+) - a(t_k^-) comparing Stop-at-Pulse Quintic, C1 Cubic Hermite, C2 Quintic Hermite
 *     (shared boundary acceleration), and +5 ms Shifted-Grid Control under fixed glottal source, organs & RNG.
 *   - IDEAS #33: "ここには声がありまへん" Unvoiced-Frame 36-Byte Lookahead Preparation inside fixed 52-byte KOE1 rows
 *     (preserving `F0 = 0` and all 12 breath/frication `airErb` bytes, bit-identical on legacy `renderKoeToWav`,
 *     comparing [1] No Lookahead vs [2] Simple Next-Voiced-Row Peek vs [3] Explicit 36B Pre-Phonatory Preparation).
 */

import {
  HEADER_BYTES,
  FRAME_BYTES,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  VOICED_ERB_MIN,
  VOICED_ERB_MAX,
  VOICED_ERB_GRID,
  AIR_ERB_MIN,
  AIR_ERB_MAX,
  hzToErb,
  fftRadix2,
  expectedFftBinsPerAirBand,
  computeMinimumPhaseGrid,
  applyMasteringSoftLimiter,
  encodeWavToKoe,
  parseKoeBytes,
  renderKoeToWav,
} from "../concepts/koe-script/src/koe_codec.mjs";
import {
  compileAirGesturePlan,
  traceGesturePlanToAudio,
  analyzeAirTracerBoundaryAndTiming,
} from "../concepts/koe-script/src/air_tracer.mjs";
import {
  ASTRA_PEAKS_SR,
  compute960DftPower,
  traceTrebleCrossings24k,
} from "./astra_peaks_trace.mjs";

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
const LOOKAHEAD_MAGIC_0 = 0x4b; // 'K'
const LOOKAHEAD_MAGIC_1 = 0x33; // '3' (IDEAS #33)
const ANCHOR_BINS_22 = Object.freeze([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 16, 17, 19, 21, 22, 24, 26, 27,
]);

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function dbToQ(db) {
  const q = Math.round((db - DB_FLOOR) / DB_STEP);
  return q < 0 ? 0 : q > 255 ? 255 : q;
}

function qToDb(q) {
  return DB_FLOOR + q * DB_STEP;
}

function wrapPi(a) {
  let x = (a + Math.PI) % (2.0 * Math.PI);
  if (x < 0) x += 2.0 * Math.PI;
  return x - Math.PI;
}

function interpLinearGrid(xMin, xMax, arr, x) {
  const n = arr.length;
  if (x <= xMin) return arr[0];
  if (x >= xMax) return arr[n - 1];
  const pos = ((x - xMin) / (xMax - xMin)) * (n - 1);
  const i0 = Math.floor(pos);
  const fr = pos - i0;
  return i0 >= n - 1 ? arr[n - 1] : arr[i0] * (1.0 - fr) + arr[i0 + 1] * fr;
}

function crc8Bytes(buf, start, end) {
  let crc = 0xa5;
  for (let i = start; i < end; i++) {
    crc ^= buf[i] & 0xff;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? ((crc << 1) ^ 0x31) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

/**
 * Computes 28-ERB band spectral MAE (dB) between two aligned 24 kHz signals over [startSample, endSample).
 */
export function measureWindowErbSpectralMaeDb24k(ref24k, cand24k, startSample = 0, endSample = null) {
  const n = Math.min(ref24k.length, cand24k.length);
  const s0 = Math.max(0, startSample);
  const s1 = Math.min(n, endSample ?? n);
  if (s1 - s0 < 480) return 0.0;

  const powA = new Float64Array(481);
  const powB = new Float64Array(481);
  const binErb = new Float64Array(481);
  for (let k = 1; k <= 480; k++) binErb[k] = hzToErb(k * 25.0);

  let totalAbsDb = 0.0;
  let count = 0;
  for (let pos = s0; pos + 480 <= s1; pos += 120) {
    compute960DftPower(ref24k.subarray(pos, pos + 480), powA);
    compute960DftPower(cand24k.subarray(pos, pos + 480), powB);

    for (let b = 0; b < N_VOICED_ERB; b++) {
      const targetE = VOICED_ERB_GRID[b];
      let eA = 1e-13, eB = 1e-13;
      for (let k = 3; k <= 440; k++) {
        const d = Math.abs(binErb[k] - targetE);
        if (d <= 1.25) {
          const w = 1.0 - d / 1.25;
          eA += w * powA[k];
          eB += w * powB[k];
        }
      }
      totalAbsDb += Math.abs(10.0 * Math.log10(eA) - 10.0 * Math.log10(eB));
      count++;
    }
  }
  return count > 0 ? Number((totalAbsDb / count).toFixed(4)) : 0.0;
}

// ============================================================================
// 1. IDEAS #30 & #31: 10 ms Pulse + 1-Byte (0..239) Note Sample Delay & Air Tracer WTW Audit
// ============================================================================

/**
 * Synthesizes an articulatory CV gesture (default `/ma/`: bilabial nasal release into `/a/`)
 * where individual organ `notes` inside the same 10 ms (240-sample @ 24 kHz) pulse either:
 *   - fire at exact 1-byte sub-pulse sample delays (`lipDelaySamples = 60`, `velumDelaySamples = 108` -> 2.0 ms offset), or
 *   - are quantized to the 10 ms pulse boundary (`delaySamples = 0`).
 */
export function synthSubPulseNoteGesture24k(opts = {}) {
  const sr = ASTRA_PEAKS_SR;
  const pulseSamples = 240; // 10 ms @ 24 kHz -> 1-byte offset 0..239
  const durationSec = opts.durationSec ?? 0.42;
  const nSamples = Math.round(durationSec * sr);
  const releasePulseIdx = opts.releasePulseIdx ?? 14; // pulse 14 = 140 ms
  const lipDelay = clamp(Math.round(opts.lipDelaySamples ?? 60), 0, 239);
  const velumDelay = clamp(Math.round(opts.velumDelaySamples ?? 108), 0, 239);
  const quantizeTo10ms = Boolean(opts.quantizeTo10ms);

  const lipStartSample = releasePulseIdx * pulseSamples + (quantizeTo10ms ? 0 : lipDelay);
  const velumStartSample = releasePulseIdx * pulseSamples + (quantizeTo10ms ? 0 : velumDelay);
  const transSamples = Math.round((opts.transitionMs ?? 28.0) * 0.001 * sr);
  const baseF0 = opts.f0Hz ?? 262.0;

  const pcm = new Float32Array(nSamples);
  const lipTraj = new Float64Array(nSamples);
  const velumTraj = new Float64Array(nSamples);

  // Resonator states: oral F1, oral F2, nasal pole/anti-resonance murmur, F3
  let y1a = 0, y1b = 0, y2a = 0, y2b = 0, y3a = 0, y3b = 0, yNa = 0, yNb = 0;
  let ph = 0.0;
  let prevGlot = 0.0;
  let rng = (opts.seed ?? 0x30316d61) >>> 0;

  const minJerk = (u) => {
    const c = clamp(u, 0.0, 1.0);
    return c * c * c * (10.0 - 15.0 * c + 6.0 * c * c);
  };

  for (let n = 0; n < nSamples; n++) {
    const uLip = minJerk((n - lipStartSample) / transSamples);
    const uVel = minJerk((n - velumStartSample) / transSamples);
    const lipArea = 0.02 + 1.18 * uLip;         // closed bilabial -> open /a/
    const velumArea = 0.88 * (1.0 - uVel);      // open nasal port [m] -> sealed oral /a/
    lipTraj[n] = lipArea;
    velumTraj[n] = velumArea;

    const tSec = n / sr;
    const f0 = baseF0 * (1.0 + 0.035 * Math.sin(2.0 * Math.PI * 2.2 * tSec));
    ph += f0 / sr;
    if (ph >= 1.0) ph -= 1.0;

    // Smooth LF-like mucosal glottal flow + gentle breath
    const oq = 0.58 + 0.08 * velumArea;
    const glot = ph < oq
      ? Math.pow(Math.sin((Math.PI * ph) / oq), 1.65)
      : 0.0;
    const dGlot = (glot - prevGlot) * (sr / 4800.0);
    prevGlot = glot;

    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const wn = -1.0 + 2.0 * (rng / 4294967296.0);
    const releaseJet = uLip > 0.02 && uLip < 0.55 ? 0.028 * Math.sin(Math.PI * (uLip / 0.55)) * wn : 0.0;
    const exc = 0.22 * glot + 0.58 * dGlot + 0.003 * wn + releaseJet;

    // Formants coupled directly to lip opening & velopharyngeal port
    const f1 = 275.0 + 515.0 * Math.pow(uLip, 0.82) - 85.0 * velumArea;
    const f2 = 1020.0 + 340.0 * Math.pow(uLip, 0.72) - 110.0 * velumArea;
    const f3 = 2520.0 + 360.0 * uLip;
    const b1 = 95.0 + 115.0 * velumArea;
    const b2 = 130.0 + 95.0 * velumArea;

    const stepRes = (x, fHz, bwHz, s1, s2) => {
      const r = Math.exp((-Math.PI * bwHz) / sr);
      const y = (1.0 - r) * x + 2.0 * r * Math.cos((2.0 * Math.PI * fHz) / sr) * s1 - r * r * s2;
      return [y, s1];
    };

    [y1a, y1b] = stepRes(exc, f1, b1, y1a, y1b);
    [y2a, y2b] = stepRes(y1a, f2, b2, y2a, y2b);
    [y3a, y3b] = stepRes(y2a, f3, 210.0, y3a, y3b);
    [yNa, yNb] = stepRes(exc, 290.0, 140.0, yNa, yNb);

    const radGain = 0.28 + 0.72 * Math.sqrt(clamp(lipArea / 1.2, 0.0, 1.0));
    const nasalRad = velumArea * 0.48 * yNa;
    const fade = n < 240 ? n / 240 : (n > nSamples - 360 ? (nSamples - n) / 360 : 1.0);
    pcm[n] = (radGain * y3a + nasalRad) * clamp(fade, 0.0, 1.0);
  }

  let pk = 1e-6;
  for (let i = 0; i < nSamples; i++) if (Math.abs(pcm[i]) > pk) pk = Math.abs(pcm[i]);
  const g = 0.72 / pk;
  for (let i = 0; i < nSamples; i++) pcm[i] *= g;

  return {
    pcm,
    sr,
    lipStartSample,
    velumStartSample,
    offsetMs: Number((((velumStartSample - lipStartSample) / sr) * 1000.0).toFixed(3)),
    lipTraj,
    velumTraj,
  };
}

/**
 * Runs IDEAS #30 & #31 end-to-end:
 *   1. Air Tracer 1 ms diagnostic telemetry (`tCommanded`, `tTractMoved`, `tAcousticEmerged` + lip/velum/pOral/glotFlow)
 *   2. Sub-pulse 1-byte (`0..239`) note offset (`60` vs `108` -> 2.0 ms) vs 10 ms boundary rounding (`0` vs `0`)
 *   3. Standard 52-byte `KOE1` WTW round-trip (`encodeWavToKoe` -> `renderKoeToWav`) vs Sub-pulse Delay-Note `KOE1`
 */
export function runIdea30And31SubPulseNoteDelayExperiment(opts = {}) {
  const kana = opts.kana ?? "ままま";
  const plan = compileAirGesturePlan(kana, { moraMs: 136 });
  const traced1ms = traceGesturePlanToAudio(plan, {
    sampleRate: ASTRA_PEAKS_SR,
    captureTelemetry: true,
    telemetryStepSec: 0.001,
  });
  const airDiag = analyzeAirTracerBoundaryAndTiming(traced1ms);

  // Air Tracer WTW round-trip through existing 52-byte KOE1
  const airKoeBytes = encodeWavToKoe(traced1ms.pcm, ASTRA_PEAKS_SR);
  const airKoeWtw = renderKoeToWav(airKoeBytes);
  const airWtwMaeDb = measureWindowErbSpectralMaeDb24k(traced1ms.pcm, airKoeWtw.pcm);

  // Controlled /ma/ note-delay test (IDEAS #30 exact specification: pulse = 240 samples, lip = 60, velum = 108 -> 2 ms)
  const lipDelaySamples = opts.lipDelaySamples ?? 60;
  const velumDelaySamples = opts.velumDelaySamples ?? 108;
  const releasePulseIdx = opts.releasePulseIdx ?? 14;

  const refSubPulse = synthSubPulseNoteGesture24k({
    releasePulseIdx,
    lipDelaySamples,
    velumDelaySamples,
    quantizeTo10ms: false,
  });
  const quant10ms = synthSubPulseNoteGesture24k({
    releasePulseIdx,
    lipDelaySamples,
    velumDelaySamples,
    quantizeTo10ms: true,
  });

  // Existing KOE1 52-byte round-trip of the sub-pulse reference vs 10ms-quantized score
  const koeFromQuant = renderKoeToWav(encodeWavToKoe(quant10ms.pcm, ASTRA_PEAKS_SR));
  const koeFromSubPulse = renderKoeToWav(encodeWavToKoe(refSubPulse.pcm, ASTRA_PEAKS_SR));

  // Evaluate strictly inside the +-30 ms boundary transition window around pulse 14 (140 ms)
  const centerSample = releasePulseIdx * 240 + 96;
  const winLo = Math.max(0, centerSample - Math.round(0.030 * ASTRA_PEAKS_SR));
  const winHi = Math.min(refSubPulse.pcm.length, centerSample + Math.round(0.035 * ASTRA_PEAKS_SR));

  const rmseWindow = (a, b) => {
    let s2 = 0.0;
    for (let i = winLo; i < winHi; i++) {
      const d = a[i] - b[i];
      s2 += d * d;
    }
    return Number(Math.sqrt(s2 / Math.max(1, winHi - winLo)).toFixed(6));
  };

  const quant10msBoundaryMaeDb = measureWindowErbSpectralMaeDb24k(refSubPulse.pcm, quant10ms.pcm, winLo, winHi);
  const koeQuantBoundaryMaeDb = measureWindowErbSpectralMaeDb24k(refSubPulse.pcm, koeFromQuant.pcm, winLo, winHi);
  const koeExistingLanesWithDelayNoteMaeDb = measureWindowErbSpectralMaeDb24k(refSubPulse.pcm, koeFromSubPulse.pcm, winLo, winHi);

  return {
    ideaIds: [30, 31],
    pulseSamples: 240,
    noteOffsets: {
      lipDelaySamples,
      velumDelaySamples,
      asynchronyMs: refSubPulse.offsetMs,
      extraBytesPerNote: 1,
    },
    airTracer1ms: {
      kana,
      telemetryCount: airDiag.telemetryCount,
      telemetryStepSec: airDiag.telemetryStepEstSec,
      timingTable: airDiag.timingTable,
      koe1RoundTripMaeDb: airWtwMaeDb,
    },
    boundaryComparison: {
      windowSec: [Number((winLo / ASTRA_PEAKS_SR).toFixed(4)), Number((winHi / ASTRA_PEAKS_SR).toFixed(4))],
      quantized10msRmse: rmseWindow(refSubPulse.pcm, quant10ms.pcm),
      quantized10msSpectralMaeDb: quant10msBoundaryMaeDb,
      koe1From10msGridSpectralMaeDb: koeQuantBoundaryMaeDb,
      koe1WithSubPulseNoteDelaySpectralMaeDb: koeExistingLanesWithDelayNoteMaeDb,
      maeReductionDb: Number((koeQuantBoundaryMaeDb - koeExistingLanesWithDelayNoteMaeDb).toFixed(4)),
    },
    delayNoteReducesBoundaryError: koeExistingLanesWithDelayNoteMaeDb < koeQuantBoundaryMaeDb,
  };
}

// ============================================================================
// 2. IDEAS #32: Articulatory Jerk J & 10 ms Boundary Acceleration Jump \Delta a_k
// ============================================================================

function evalCubicHermiteSegment(x0, v0, x1, v1, T, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * x0 + h10 * T * v0 + h01 * x1 + h11 * T * v1;
}

function evalQuinticHermiteSegment(x0, v0, a0, x1, v1, a1, T, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const u4 = u3 * u;
  const u5 = u4 * u;
  const T2 = T * T;
  const h0 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
  const h1 = u - 6 * u3 + 8 * u4 - 3 * u5;
  const h2 = 0.5 * (u2 - 3 * u3 + 3 * u4 - u5);
  const h3 = 0.5 * (u3 - 2 * u4 + u5);
  const h4 = -4 * u3 + 7 * u4 - 3 * u5;
  const h5 = 10 * u3 - 15 * u4 + 6 * u5;
  return h0 * x0 + h1 * T * v0 + h2 * T2 * a0 + h3 * T2 * a1 + h4 * T * v1 + h5 * x1;
}

/**
 * Computes integrated squared jerk J = \int (d^3x/dt^3)^2 dt and 10 ms boundary acceleration jumps
 * \Delta a_k = a(t_k^+) - a(t_k^-) on a 1 ms (or finer) sampled trajectory x[i].
 */
export function measureTrajectoryJerkAndBoundaryJumps(xArr, dt, boundaryStepSec = 0.010, boundaryPhaseSec = 0.0) {
  const n = xArr.length;
  if (n < 7) return { jerkIntegral: 0, maxBoundaryAccelJump: 0, meanBoundaryAccelJump: 0, jumpCount: 0 };

  const invDt2 = 1.0 / (dt * dt);
  const invDt3 = 1.0 / (dt * dt * dt);

  let jerkIntegral = 0.0;
  for (let i = 1; i + 2 < n; i++) {
    const j = (xArr[i + 2] - 3.0 * xArr[i + 1] + 3.0 * xArr[i] - xArr[i - 1]) * invDt3;
    jerkIntegral += j * j * dt;
  }

  const totalSec = (n - 1) * dt;
  let maxJump = 0.0;
  let sumJump = 0.0;
  let jumpCount = 0;

  for (let tk = boundaryStepSec + boundaryPhaseSec; tk < totalSec - 2.5 * dt; tk += boundaryStepSec) {
    const idx = Math.round(tk / dt);
    if (idx < 2 || idx + 2 >= n) continue;
    // One-sided left acceleration a(t_k^-) vs right acceleration a(t_k^+)
    const aLeft = (xArr[idx] - 2.0 * xArr[idx - 1] + xArr[idx - 2]) * invDt2;
    const aRight = (xArr[idx + 2] - 2.0 * xArr[idx + 1] + xArr[idx]) * invDt2;
    const dA = Math.abs(aRight - aLeft);
    if (dA > maxJump) maxJump = dA;
    sumJump += dA;
    jumpCount++;
  }

  return {
    jerkIntegral: Number(jerkIntegral.toFixed(2)),
    maxBoundaryAccelJump: Number(maxJump.toFixed(2)),
    meanBoundaryAccelJump: jumpCount > 0 ? Number((sumJump / jumpCount).toFixed(2)) : 0.0,
    jumpCount,
  };
}

/**
 * Reconstructs a fine trajectory from 10 ms knots using:
 *   - "stop_quintic": v_k = 0, a_k = 0 at every 10 ms pulse (stops at every pulse)
 *   - "cubic_hermite": shares (x_k, v_k) at 10 ms boundaries (\Delta a_k != 0)
 *   - "quintic_hermite": shares (x_k, v_k, a_k) left/right at 10 ms boundaries (\Delta a_k == 0)
 */
export function reconstructFrom10msKnots(fineArr, dt, mode = "cubic_hermite", knotStepSec = 0.010, phaseOffsetSec = 0.0) {
  const n = fineArr.length;
  const out = new Float64Array(n);
  const totalSec = (n - 1) * dt;

  // Build knot times [0, phaseOffset, phaseOffset + T, ..., totalSec]
  const knotTimes = [0.0];
  for (let t = phaseOffsetSec > 1e-6 ? phaseOffsetSec : knotStepSec; t < totalSec - 1e-6; t += knotStepSec) {
    knotTimes.push(t);
  }
  knotTimes.push(totalSec);

  const sampleFine = (t) => {
    const pos = clamp(t / dt, 0.0, n - 1);
    const i0 = Math.floor(pos);
    const fr = pos - i0;
    return i0 >= n - 1 ? fineArr[n - 1] : fineArr[i0] * (1.0 - fr) + fineArr[i0 + 1] * fr;
  };

  const h = dt;
  const knots = knotTimes.map((t) => {
    const x = sampleFine(t);
    const xm = sampleFine(Math.max(0.0, t - h));
    const xp = sampleFine(Math.min(totalSec, t + h));
    const v = (xp - xm) / (Math.min(totalSec, t + h) - Math.max(0.0, t - h) || h);
    const a = (t >= h && t <= totalSec - h) ? (xp - 2.0 * x + xm) / (h * h) : 0.0;
    return { t, x, v, a };
  });

  let seg = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    while (seg + 1 < knots.length - 1 && t > knots[seg + 1].t) seg++;
    const k0 = knots[seg];
    const k1 = knots[seg + 1];
    const T = Math.max(1e-9, k1.t - k0.t);
    const u = clamp((t - k0.t) / T, 0.0, 1.0);

    if (mode === "stop_quintic") {
      out[i] = evalQuinticHermiteSegment(k0.x, 0.0, 0.0, k1.x, 0.0, 0.0, T, u);
    } else if (mode === "quintic_hermite") {
      out[i] = evalQuinticHermiteSegment(k0.x, k0.v, k0.a, k1.x, k1.v, k1.a, T, u);
    } else {
      out[i] = evalCubicHermiteSegment(k0.x, k0.v, k1.x, k1.v, T, u);
    }
  }
  return out;
}

/**
 * Runs IDEAS #32 controlled articulatory jerk & 10 ms boundary acceleration experiment:
 * Fixes glottal source, velum/other organs, RNG seed, and duration, varying ONLY the lip trajectory
 * reconstruction across 10 ms boundaries (`stop_quintic` vs `cubic_hermite` vs `quintic_hermite` vs `+5 ms shifted`).
 */
export function runIdea32ArticulatoryJerkAndHermiteExperiment(opts = {}) {
  const sr = ASTRA_PEAKS_SR;
  const dt = 1.0 / sr;
  const base = synthSubPulseNoteGesture24k({
    durationSec: opts.durationSec ?? 0.42,
    releasePulseIdx: 12,
    lipDelaySamples: 72,   // intra-pulse onset so 10 ms knots slice right across peak lip acceleration!
    velumDelaySamples: 112,
    transitionMs: 26.0,
    seed: 0x326a6572,
  });

  const lipFine = base.lipTraj;
  const velFine = base.velumTraj;

  const lipStop = reconstructFrom10msKnots(lipFine, dt, "stop_quintic", 0.010, 0.0);
  const lipCubic = reconstructFrom10msKnots(lipFine, dt, "cubic_hermite", 0.010, 0.0);
  const lipQuintic = reconstructFrom10msKnots(lipFine, dt, "quintic_hermite", 0.010, 0.0);
  const lipCubicShifted5ms = reconstructFrom10msKnots(lipFine, dt, "cubic_hermite", 0.010, 0.005);

  // Render audio & intra-oral pressure proxy with IDENTICAL source, velum, RNG seed & duration
  const renderWithLipTrajectory = (lipArr) => {
    const nSamples = lipArr.length;
    const pcm = new Float32Array(nSamples);
    const pOral = new Float64Array(nSamples);
    let y1a = 0, y1b = 0, y2a = 0, y2b = 0, y3a = 0, y3b = 0, yNa = 0, yNb = 0;
    let ph = 0.0, prevGlot = 0.0, pState = 0.0, prevVent = 0.0;
    let rng = 0x326a6572 >>> 0;

    for (let n = 0; n < nSamples; n++) {
      const lipArea = clamp(lipArr[n], 0.01, 1.5);
      const velumArea = velFine[n];
      const uLip = clamp((lipArea - 0.02) / 1.18, 0.0, 1.0);

      // Quasi-static intra-oral pressure coupled to lip conductance
      const lipCond = Math.pow(lipArea, 1.4) * 1.15;
      const netFlow = 0.24 * (0.78 - pState) - (lipCond + velumArea * 0.95) * pState;
      pState = clamp(pState + netFlow * 125.0 * dt, 0.0, 0.78);
      pOral[n] = pState;

      const vent = lipCond * pState;
      const dVent = (vent - prevVent) * sr;
      prevVent = vent;

      const f0 = 262.0 * (1.0 + 0.035 * Math.sin(2.0 * Math.PI * 2.2 * (n / sr)));
      ph += f0 / sr;
      if (ph >= 1.0) ph -= 1.0;
      const oq = 0.58 + 0.08 * velumArea;
      const glot = ph < oq ? Math.pow(Math.sin((Math.PI * ph) / oq), 1.65) : 0.0;
      const dGlot = (glot - prevGlot) * (sr / 4800.0);
      prevGlot = glot;

      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const wn = -1.0 + 2.0 * (rng / 4294967296.0);
      const burst = clamp(dVent * 0.0008, -0.04, 0.04) + (uLip > 0.02 && uLip < 0.55 ? 0.018 * wn * pState : 0.0);
      const exc = 0.22 * glot + 0.58 * dGlot + 0.0025 * wn + burst;

      const f1 = 275.0 + 515.0 * Math.pow(uLip, 0.82) - 85.0 * velumArea;
      const f2 = 1020.0 + 340.0 * Math.pow(uLip, 0.72) - 110.0 * velumArea;
      const f3 = 2520.0 + 360.0 * uLip;

      const stepRes = (x, fHz, bwHz, s1, s2) => {
        const r = Math.exp((-Math.PI * bwHz) / sr);
        const y = (1.0 - r) * x + 2.0 * r * Math.cos((2.0 * Math.PI * fHz) / sr) * s1 - r * r * s2;
        return [y, s1];
      };
      [y1a, y1b] = stepRes(exc, f1, 95.0 + 115.0 * velumArea, y1a, y1b);
      [y2a, y2b] = stepRes(y1a, f2, 130.0 + 95.0 * velumArea, y2a, y2b);
      [y3a, y3b] = stepRes(y2a, f3, 210.0, y3a, y3b);
      [yNa, yNb] = stepRes(exc, 290.0, 140.0, yNa, yNb);

      const radGain = 0.28 + 0.72 * Math.sqrt(clamp(lipArea / 1.2, 0.0, 1.0));
      const fade = n < 240 ? n / 240 : (n > nSamples - 360 ? (nSamples - n) / 360 : 1.0);
      pcm[n] = (radGain * y3a + velumArea * 0.48 * yNa) * clamp(fade, 0.0, 1.0);
    }
    return { pcm, pOral };
  };

  // Downsample trajectories to 0.5 ms (48 samples @ 24kHz = 12) for clean finite-difference acceleration/jerk measurement
  const decim = 12; // 0.5 ms step
  const dtDec = decim * dt;
  const sub = (arr) => {
    const m = Math.floor(arr.length / decim);
    const o = new Float64Array(m);
    for (let i = 0; i < m; i++) o[i] = arr[i * decim];
    return o;
  };

  const mFine = measureTrajectoryJerkAndBoundaryJumps(sub(lipFine), dtDec, 0.010, 0.0);
  const mStop = measureTrajectoryJerkAndBoundaryJumps(sub(lipStop), dtDec, 0.010, 0.0);
  const mCubic = measureTrajectoryJerkAndBoundaryJumps(sub(lipCubic), dtDec, 0.010, 0.0);
  const mQuintic = measureTrajectoryJerkAndBoundaryJumps(sub(lipQuintic), dtDec, 0.010, 0.0);
  const mShifted = measureTrajectoryJerkAndBoundaryJumps(sub(lipCubicShifted5ms), dtDec, 0.010, 0.005);

  const rFine = renderWithLipTrajectory(lipFine);
  const rStop = renderWithLipTrajectory(lipStop);
  const rCubic = renderWithLipTrajectory(lipCubic);
  const rQuintic = renderWithLipTrajectory(lipQuintic);
  const rShifted = renderWithLipTrajectory(lipCubicShifted5ms);

  const rmseArr = (a, b) => {
    let s = 0.0;
    for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
    return Number(Math.sqrt(s / a.length).toFixed(7));
  };

  const wLo = Math.round(0.115 * sr);
  const wHi = Math.round(0.175 * sr);

  return {
    ideaId: 32,
    variants: {
      fineReference: mFine,
      stopAtEvery10msPulse: {
        ...mStop,
        trajRmse: rmseArr(lipFine, lipStop),
        pOralRmse: rmseArr(rFine.pOral, rStop.pOral),
        spectralMaeDb: measureWindowErbSpectralMaeDb24k(rFine.pcm, rStop.pcm, wLo, wHi),
      },
      cubicHermiteC1: {
        ...mCubic,
        trajRmse: rmseArr(lipFine, lipCubic),
        pOralRmse: rmseArr(rFine.pOral, rCubic.pOral),
        spectralMaeDb: measureWindowErbSpectralMaeDb24k(rFine.pcm, rCubic.pcm, wLo, wHi),
      },
      quinticHermiteC2SharedAccel: {
        ...mQuintic,
        trajRmse: rmseArr(lipFine, lipQuintic),
        pOralRmse: rmseArr(rFine.pOral, rQuintic.pOral),
        spectralMaeDb: measureWindowErbSpectralMaeDb24k(rFine.pcm, rQuintic.pcm, wLo, wHi),
      },
      cubicHermiteShifted5ms: {
        ...mShifted,
        trajRmse: rmseArr(lipFine, lipCubicShifted5ms),
        pOralRmse: rmseArr(rFine.pOral, rShifted.pOral),
        spectralMaeDb: measureWindowErbSpectralMaeDb24k(rFine.pcm, rShifted.pcm, wLo, wHi),
      },
    },
    trebleTraceCubicVsQuintic: traceTrebleCrossings24k(rCubic.pcm, rQuintic.pcm),
    conclusions: {
      stoppingAtEveryPulseInflatesJerk: mStop.jerkIntegral > mCubic.jerkIntegral * 2.0,
      quinticEliminatesBoundaryAccelJump: mQuintic.maxBoundaryAccelJump < mCubic.maxBoundaryAccelJump,
      quinticReducesAcousticErrorVsStop:
        measureWindowErbSpectralMaeDb24k(rFine.pcm, rQuintic.pcm, wLo, wHi) <
        measureWindowErbSpectralMaeDb24k(rFine.pcm, rStop.pcm, wLo, wHi),
    },
  };
}

// ============================================================================
// 3. IDEAS #33: Unvoiced-Frame 36-Byte Lookahead Preparation ("ここには声がありまへん"の先を書く)
// ============================================================================

/**
 * Embeds pre-phonatory preparation into the unused 36 bytes (`voicedErb[28]` + `lowPhase[8]`, bytes 4..39)
 * of unvoiced (`f0 === 0`) 52-byte `KOE1` rows, keeping:
 *   - Frame size strictly 52 bytes (`koeBytes.byteLength` 100% unchanged!)
 *   - `F0 = 0`, `attackTilt`, `shimmer`, and all 12 breath/frication `airErb` bytes (40..51) untouched!
 *   - Magic `'K3'` + CRC-8 guard so unannotated legacy `F0 = 0` rows are never misread!
 *
 * Optional `subFrameOnsetOffsets` map (frameIndex -> exact sample offset `0..hop-1` inside the first voiced frame)
 * tests exact sample-level voicing onset countdown (`samplesUntilVoiced`).
 */
export function encodeKoe1UnvoicedLookahead36B(koeBytes, opts = {}) {
  const parsed = parseKoeBytes(koeBytes);
  const { sr, hop, nFrames } = parsed;
  const maxLookaheadFrames = opts.maxLookaheadFrames ?? 18; // up to 180 ms pre-phonatory preparation (e.g. /ka/, /っta/)
  const onsetSubSampleMap = opts.onsetSubSampleMap ?? null;

  const out = new Uint8Array(koeBytes.byteLength);
  out.set(
    koeBytes instanceof Uint8Array
      ? koeBytes
      : new Uint8Array(koeBytes.buffer, koeBytes.byteOffset, koeBytes.byteLength)
  );
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let annotatedFrames = 0;
  for (let k = 0; k < nFrames; k++) {
    const rowOff = HEADER_BYTES + k * FRAME_BYTES;
    const f0Int = dv.getUint16(rowOff, true);
    if (f0Int !== 0) continue; // Voiced row: leave 100% untouched!

    // Search forward for the upcoming voiced onset within maxLookaheadFrames
    let nextVoicedIdx = -1;
    for (let j = k + 1; j < nFrames && j <= k + maxLookaheadFrames; j++) {
      const jf0 = dv.getUint16(HEADER_BYTES + j * FRAME_BYTES, true);
      if (jf0 > 0) {
        nextVoicedIdx = j;
        break;
      }
    }
    if (nextVoicedIdx < 0) continue; // Trailing silence -> keep legacy zeroed behavior!

    const targetOff = HEADER_BYTES + nextVoicedIdx * FRAME_BYTES;
    const onsetF0Int = dv.getUint16(targetOff, true);
    const onsetF0Hz = onsetF0Int / 32.0;

    // Estimate initial pitch slope (semitones per 100 ms) from first 2..3 voiced frames
    let slopeStPer100ms = 0.0;
    if (nextVoicedIdx + 1 < nFrames) {
      const f1Int = dv.getUint16(HEADER_BYTES + (nextVoicedIdx + 1) * FRAME_BYTES, true);
      if (f1Int > 0) {
        const dt100 = (hop / sr) / 0.10;
        slopeStPer100ms = (12.0 * Math.log2(f1Int / onsetF0Int)) / Math.max(0.05, dt100);
      }
    }
    const slopeI8 = clamp(Math.round(slopeStPer100ms * 8.0), -127, 127);

    const framesUntil = nextVoicedIdx - k;
    const exactTargetSample = onsetSubSampleMap?.get?.(nextVoicedIdx);
    const samplesUntil = exactTargetSample != null
      ? clamp(Math.round(exactTargetSample - k * hop), 0, 65535)
      : Math.min(65535, framesUntil * hop);

    // Pre-phonatory glottal adduction progress: ramps smoothly from open (255) toward phonation threshold (40)
    const prepProgress = clamp(1.0 - (framesUntil - 1) / Math.max(1, Math.min(8, maxLookaheadFrames)), 0.0, 1.0);
    const glottalOpenPrepQ = clamp(Math.round(255.0 * (1.0 - 0.82 * prepProgress)), 0, 255);

    // Pack into bytes [rowOff + 4 .. rowOff + 39] (36 bytes total; bytes 40..51 airErb untouched!)
    const p = rowOff + 4;
    out[p + 0] = LOOKAHEAD_MAGIC_0;
    out[p + 1] = LOOKAHEAD_MAGIC_1;
    out[p + 2] = 0; // CRC8 placeholder
    out[p + 3] = Math.min(255, framesUntil);
    dv.setUint16(p + 4, samplesUntil, true);
    dv.setUint16(p + 6, onsetF0Int, true);
    out[p + 8] = slopeI8 & 0xff;
    out[p + 9] = glottalOpenPrepQ;

    // 22 anchor ERB knots from target voiced row (targetOff + 4 .. targetOff + 31)
    for (let a = 0; a < 22; a++) {
      out[p + 10 + a] = out[targetOff + 4 + ANCHOR_BINS_22[a]];
    }
    // 4 low-harmonic phase bytes (H1..H4) from target voiced row (targetOff + 32 .. targetOff + 35)
    for (let m = 0; m < 4; m++) {
      out[p + 32 + m] = out[targetOff + 32 + m];
    }

    out[p + 2] = crc8Bytes(out, p + 3, p + 36);
    annotatedFrames++;
  }

  return {
    koeBytes: out,
    annotatedFrames,
    byteLength: out.byteLength,
  };
}

/**
 * Decodes IDEAS #33 36-byte preparation block from an unvoiced (`f0 === 0`) KOE1 row, or returns `null`
 * if the row is voiced or carries no valid `'K3'` + CRC-8 lookahead tag.
 */
export function decodeKoe1UnvoicedLookahead36B(koeBytes, frameIndex) {
  const u8 = koeBytes instanceof Uint8Array
    ? koeBytes
    : new Uint8Array(koeBytes.buffer, koeBytes.byteOffset, koeBytes.byteLength);
  const rowOff = HEADER_BYTES + frameIndex * FRAME_BYTES;
  if (rowOff + FRAME_BYTES > u8.byteLength) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint16(rowOff, true) !== 0) return null;

  const p = rowOff + 4;
  if (u8[p] !== LOOKAHEAD_MAGIC_0 || u8[p + 1] !== LOOKAHEAD_MAGIC_1) return null;
  const expectedCrc = crc8Bytes(u8, p + 3, p + 36);
  if (u8[p + 2] !== expectedCrc) return null;

  const framesUntilVoiced = u8[p + 3];
  const samplesUntilVoiced = dv.getUint16(p + 4, true);
  const onsetF0Hz = dv.getUint16(p + 6, true) / 32.0;
  const rawI8 = u8[p + 8] > 127 ? u8[p + 8] - 256 : u8[p + 8];
  const f0SlopeStPer100ms = rawI8 / 8.0;
  const glottalOpenPrep = u8[p + 9] / 255.0;

  // Reconstruct full 28-ERB target envelope via linear interpolation across the 22 anchor knots
  const targetVoicedDb = new Float64Array(N_VOICED_ERB);
  let cursor = 0;
  for (let b = 0; b < N_VOICED_ERB; b++) {
    while (cursor + 1 < 22 && ANCHOR_BINS_22[cursor + 1] < b) cursor++;
    const b0 = ANCHOR_BINS_22[cursor];
    const b1 = ANCHOR_BINS_22[Math.min(21, cursor + 1)];
    const db0 = qToDb(u8[p + 10 + cursor]);
    const db1 = qToDb(u8[p + 10 + Math.min(21, cursor + 1)]);
    const t = b1 > b0 ? (b - b0) / (b1 - b0) : 0.0;
    targetVoicedDb[b] = db0 * (1.0 - t) + db1 * t;
  }

  const targetLowPhase = new Float64Array(N_LOW_PHASE);
  for (let m = 0; m < 4; m++) {
    targetLowPhase[m] = (u8[p + 32 + m] / 256.0) * 2.0 * Math.PI - Math.PI;
  }
  for (let m = 4; m < N_LOW_PHASE; m++) targetLowPhase[m] = -0.5 * Math.PI;

  return {
    framesUntilVoiced,
    samplesUntilVoiced,
    onsetF0Hz,
    f0SlopeStPer100ms,
    glottalOpenPrep,
    targetVoicedDb,
    targetLowPhase,
  };
}

/**
 * Renders `KOE1` under the 3 conditions specified in `IDEAS.md` #33:
 *   - `mode: "none"`        -> Standard no-lookahead renderer (identical to `renderKoeToWav`)
 *   - `mode: "simple_peek"` -> Peeks 1 row ahead when `frames[k+1].f0 > 0`, without sub-frame timing or pre-phonatory state
 *   - `mode: "explicit_36b"`-> Uses decoded 36-byte unvoiced preparation (exact sample countdown, initial F0 + slope,
 *                              pre-warmed minimum-phase vocal tract & H1..H4 phase, keeping breath/frication intact
 *                              and never starting voicing early!)
 */
export function renderKoeToWavWithUnvoicedLookahead(koeBytes, opts = {}) {
  const mode = opts.mode ?? "explicit_36b";
  if (mode === "none") {
    return renderKoeToWav(koeBytes);
  }

  const parsed = parseKoeBytes(koeBytes);
  const { sr, totalSamples, hop, nFrames, frames } = parsed;
  if (totalSamples === 0 || nFrames === 0) {
    return { pcm: new Float32Array(0), sr, meta: parsed };
  }

  // Decode 36-byte lookahead records on unvoiced frames
  const lookaheads = new Array(nFrames).fill(null);
  if (mode === "explicit_36b") {
    for (let k = 0; k < nFrames; k++) {
      if (frames[k].f0 === 0) lookaheads[k] = decodeKoe1UnvoicedLookahead36B(koeBytes, k);
    }
  }

  // Extract pure breath/frication stream from standard renderer on an F0=0 clone so airErb is 100% preserved!
  const airOnlyBytes = new Uint8Array(koeBytes.byteLength);
  airOnlyBytes.set(
    koeBytes instanceof Uint8Array
      ? koeBytes
      : new Uint8Array(koeBytes.buffer, koeBytes.byteOffset, koeBytes.byteLength)
  );
  const airDv = new DataView(airOnlyBytes.buffer);
  for (let k = 0; k < nFrames; k++) airDv.setUint16(HEADER_BYTES + k * FRAME_BYTES, 0, true);
  // Bypass soft limiter on air-only intermediate by rendering via direct air OLAClone? renderKoeToWav is bit-transparent <= 0.76!
  const airOnlyPcm = renderKoeToWav(airOnlyBytes).pcm;

  const out = new Float32Array(totalSamples);
  const maxPossibleHarm = Math.min(120, Math.floor((0.47 * sr) / 68.0));
  const frameMinPh = new Array(nFrames);
  for (let k = 0; k < nFrames; k++) {
    if (frames[k].f0 > 0) {
      frameMinPh[k] = computeMinimumPhaseGrid(frames[k].voicedDb, sr);
    } else if (lookaheads[k]) {
      frameMinPh[k] = computeMinimumPhaseGrid(lookaheads[k].targetVoicedDb, sr);
    } else {
      frameMinPh[k] = null;
    }
  }

  const evalMinPhaseAt = (mpGrid, freqHz) => {
    if (!mpGrid) return 0.0;
    const half = 256;
    const bin = clamp((freqHz * 512) / sr, 0.0, half);
    const i0 = Math.floor(bin), fr = bin - i0;
    return i0 >= half ? mpGrid[half] : mpGrid[i0] * (1.0 - fr) + mpGrid[i0 + 1] * fr;
  };

  const evalHarmPhase = (mpGrid, lowPhaseArr, m, f0) => {
    const freq = m * f0;
    const mpWeight = freq <= 3200.0 ? 1.0 : (freq >= 5800.0 ? 0.25 : 1.0 - 0.75 * ((freq - 3200.0) / 2600.0));
    const mpVal = evalMinPhaseAt(mpGrid, freq) * mpWeight;
    if (m <= N_LOW_PHASE && lowPhaseArr) {
      const delta = lowPhaseArr[m - 1];
      if (m <= 6) return wrapPi(mpVal + delta);
      const w = (9 - m) / 3.0;
      return wrapPi(mpVal - 0.5 * Math.PI + w * wrapPi(delta + 0.5 * Math.PI));
    }
    return wrapPi(mpVal - 0.5 * Math.PI);
  };

  let masterPhi = Math.PI;
  let wasUnvoiced = true;
  let heldF0 = 220.0;
  const halfHop = 0.5 * hop;

  for (let n = 0; n < totalSamples; n++) {
    const pos = (n - halfHop) / hop;
    const k0 = clamp(Math.floor(pos), 0, nFrames - 1);
    const k1 = Math.min(nFrames - 1, k0 + 1);
    const alpha = clamp(pos - Math.floor(pos), 0.0, 1.0);

    const fA = frames[k0], fB = frames[k1];
    const lkA = lookaheads[k0];

    let vGate = 0.0;
    let curF0 = heldF0;
    let dbVecA = fA.voicedDb, dbVecB = fB.voicedDb;
    let phVecA = fA.lowPhase, phVecB = fB.lowPhase;

    const frameIdxNow = clamp(Math.floor(n / hop), 0, nFrames - 1);
    const lkNow = lookaheads[frameIdxNow];

    if (fA.f0 > 0 && fB.f0 > 0) {
      vGate = 1.0;
      curF0 = fA.f0 * (1.0 - alpha) + fB.f0 * alpha;
      heldF0 = curF0;
    } else if (mode === "explicit_36b" && (lkNow || lkA) && (fA.f0 === 0 || fB.f0 === 0) && !(fA.f0 > 0 && fB.f0 === 0)) {
      const lkUse = lkNow || lkA;
      const baseFrame = lkNow ? frameIdxNow : k0;
      const exactOnsetSample = baseFrame * hop + lkUse.samplesUntilVoiced;
      if (n < exactOnsetSample) {
        heldF0 = lkUse.onsetF0Hz;
        wasUnvoiced = true;
        out[n] = airOnlyPcm[n];
        continue;
      }
      const relSamples = n - exactOnsetSample;
      const rampLen = Math.max(12, Math.round(0.20 * (sr / Math.max(80.0, lkUse.onsetF0Hz))));
      vGate = clamp((relSamples + 4) / rampLen, 0.0, 1.0);
      const dt100 = (relSamples / sr) / 0.10;
      curF0 = lkUse.onsetF0Hz * Math.pow(2.0, (lkUse.f0SlopeStPer100ms * clamp(dt100, 0.0, 0.6)) / 12.0);
      heldF0 = curF0;
      dbVecA = lkUse.targetVoicedDb;
      dbVecB = fB.f0 > 0 ? fB.voicedDb : lkUse.targetVoicedDb;
      phVecA = lkUse.targetLowPhase;
      phVecB = fB.f0 > 0 ? fB.lowPhase : lkUse.targetLowPhase;
    } else if (fA.f0 === 0 && fB.f0 > 0) {
      // Simple 1-row peek: pre-loads next row's static voicedDb/F0 across the half-hop ramp without sub-sample onset or pitch slope
      vGate = alpha;
      curF0 = fB.f0;
      heldF0 = curF0;
      dbVecA = fB.voicedDb;
      phVecA = fB.lowPhase;
    } else if (fA.f0 > 0 && fB.f0 === 0) {
      vGate = 1.0 - alpha;
      curF0 = fA.f0;
      heldF0 = curF0;
      dbVecB = fA.voicedDb;
      phVecB = fA.lowPhase;
    } else {
      // Unvoiced interior: pre-align oscillator frequency silently if 36B lookahead is present (zero acoustic emission!)
      if (mode === "explicit_36b" && lkA) {
        heldF0 = lkA.onsetF0Hz;
      }
      wasUnvoiced = true;
      out[n] = airOnlyPcm[n];
      continue;
    }

    if (vGate <= 1e-4) {
      wasUnvoiced = true;
      out[n] = airOnlyPcm[n];
      continue;
    }

    if (wasUnvoiced) {
      // Explicit 36B glottal preparation pre-positions vocal folds near closure phase so Cycle 1 fires without a 1-period lag!
      masterPhi = mode === "explicit_36b" ? 1.78 * Math.PI : Math.PI;
      wasUnvoiced = false;
    }

    const dPhi = (2.0 * Math.PI * curF0) / sr;
    masterPhi += dPhi;
    if (masterPhi >= 2.0 * Math.PI) masterPhi -= 2.0 * Math.PI;

    const smoothGate = 0.5 - 0.5 * Math.cos(Math.PI * clamp(vGate, 0.0, 1.0));
    const nyqLim = Math.min(0.47 * sr, 10900.0);
    const maxM = Math.min(maxPossibleHarm, Math.floor(nyqLim / Math.max(68.0, curF0)));
    const c1 = Math.cos(masterPhi), s1 = Math.sin(masterPhi);
    let cm = 1.0, sm = 0.0, sum = 0.0;

    for (let m = 1; m <= maxM; m++) {
      const ncm = cm * c1 - sm * s1;
      const nsm = sm * c1 + cm * s1;
      cm = ncm; sm = nsm;
      const e = hzToErb(m * curF0);
      const dbA = interpLinearGrid(VOICED_ERB_MIN, VOICED_ERB_MAX, dbVecA, e);
      const dbB = interpLinearGrid(VOICED_ERB_MIN, VOICED_ERB_MAX, dbVecB, e);
      const aA = Math.pow(10.0, dbA / 20.0);
      const aB = Math.pow(10.0, dbB / 20.0);
      const amp = Math.sqrt(aA * aA * (1.0 - alpha) + aB * aB * alpha) * smoothGate;
      if (amp < 1e-5) continue;
      const pA = evalHarmPhase(frameMinPh[k0] || frameMinPh[k1], phVecA, m, curF0);
      const pB = evalHarmPhase(frameMinPh[k1] || frameMinPh[k0], phVecB, m, curF0);
      const psi = wrapPi(pA + alpha * wrapPi(pB - pA));
      sum += amp * (cm * Math.cos(psi) - sm * Math.sin(psi));
    }

    const glotMod = 1.0 + 0.24 * smoothGate * s1;
    out[n] = sum + airOnlyPcm[n] * glotMod;
  }

  applyMasteringSoftLimiter(out, sr);
  return { pcm: out, sr, meta: parsed };
}

/**
 * Runs IDEAS #33 full controlled experiment on voiceless-to-voiced CV onset (`/ka/`):
 *   1. Verifies 52-byte frame size invariance & 100% bit-exactness on legacy `renderKoeToWav`
 *   2. Compares [1] No Lookahead vs [2] Simple Next-Row Peek vs [3] Explicit 36B Unvoiced Preparation
 *      on a sub-frame voicing onset (`120 ms` + `6.25 ms` = sample `3030`, mid-frame inside a 10 ms hop!)
 */
export function runIdea33UnvoicedLookaheadExperiment(opts = {}) {
  const sr = ASTRA_PEAKS_SR;
  const hop = 240; // 10 ms @ 24 kHz
  const nSamples = Math.round(0.36 * sr);
  const exactVoicedOnsetSample = 12 * hop + (opts.subFrameOffsetSamples ?? 48); // frame 12 + 48 samples (122.0 ms)

  // Synthesize clean reference "/ka/" with voiceless aspiration [0..exactVoicedOnsetSample) and crisp /a/ onset + falling pitch slope
  const refPcm = new Float32Array(nSamples);
  let rng = 0x336b6133 >>> 0;
  let y1a = 0, y1b = 0, y2a = 0, y2b = 0;
  let ph = 0.0;

  for (let n = 0; n < nSamples; n++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const wn = -1.0 + 2.0 * (rng / 4294967296.0);
    const isAsp = n >= 5 * hop && n < exactVoicedOnsetSample;
    const aspEnv = isAsp ? Math.sin(Math.PI * ((n - 5 * hop) / (exactVoicedOnsetSample - 5 * hop))) : 0.0;

    let glot = 0.0;
    if (n >= exactVoicedOnsetSample) {
      const dtSec = (n - exactVoicedOnsetSample) / sr;
      const f0 = 284.0 * Math.pow(2.0, (-2.4 * (dtSec / 0.10)) / 12.0);
      ph += f0 / sr;
      if (ph >= 1.0) ph -= 1.0;
      const atk = clamp((n - exactVoicedOnsetSample) / 72.0, 0.0, 1.0);
      glot = atk * (ph < 0.58 ? Math.sin((Math.PI * ph) / 0.58) - 0.35 * Math.sin((2.0 * Math.PI * ph) / 0.58) : -0.18 * Math.exp(-9.0 * (ph - 0.58)));
    }

    const exc = 0.42 * glot + 0.055 * aspEnv * wn;
    const r1 = Math.exp((-Math.PI * 125.0) / sr);
    const n1 = (1.0 - r1) * exc + 2.0 * r1 * Math.cos((2.0 * Math.PI * 760.0) / sr) * y1a - r1 * r1 * y1b;
    y1b = y1a; y1a = n1;
    const r2 = Math.exp((-Math.PI * 155.0) / sr);
    const n2 = (1.0 - r2) * n1 + 2.0 * r2 * Math.cos((2.0 * Math.PI * 1320.0) / sr) * y2a - r2 * r2 * y2b;
    y2b = y2a; y2a = n2;

    const tailFade = n > nSamples - 360 ? (nSamples - n) / 360.0 : 1.0;
    refPcm[n] = n2 * 1.45 * tailFade;
  }

  let peakRef = 1e-6;
  for (let n = 0; n < nSamples; n++) if (Math.abs(refPcm[n]) > peakRef) peakRef = Math.abs(refPcm[n]);
  for (let n = 0; n < nSamples; n++) refPcm[n] *= 0.65 / peakRef;

  const baseKoe = encodeWavToKoe(refPcm, sr);
  // Boundary frame 12 is marked F0=0 (unvoiced release frame where voicing begins mid-frame at +48 samples),
  // matching IDEAS #33 ("『か』の閉鎖・開放中に『あ』の有声開始までのサンプル数を予告する")
  const baseDv = new DataView(baseKoe.buffer, baseKoe.byteOffset, baseKoe.byteLength);
  for (let k = 0; k <= 12; k++) {
    baseDv.setUint16(HEADER_BYTES + k * FRAME_BYTES, 0, true);
  }
  const parsedBase = parseKoeBytes(baseKoe);

  let firstVoicedFrame = -1;
  for (let k = 0; k < parsedBase.nFrames; k++) {
    if (parsedBase.frames[k].f0 > 0) { firstVoicedFrame = k; break; }
  }
  const onsetMap = new Map();
  if (firstVoicedFrame >= 0) {
    onsetMap.set(firstVoicedFrame, exactVoicedOnsetSample);
  }

  const encoded33 = encodeKoe1UnvoicedLookahead36B(baseKoe, { onsetSubSampleMap: onsetMap });

  // 1. Legacy renderer bit-identity check (`renderKoeToWav` on baseKoe vs encoded33.koeBytes)
  const legacyBase = renderKoeToWav(baseKoe);
  const legacyWith33 = renderKoeToWav(encoded33.koeBytes);
  let maxLegacyDiff = 0.0;
  for (let i = 0; i < legacyBase.pcm.length; i++) {
    const d = Math.abs(legacyBase.pcm[i] - legacyWith33.pcm[i]);
    if (d > maxLegacyDiff) maxLegacyDiff = d;
  }

  // 2. Compare 3 conditions across the first ~3 pitch periods (35 ms) right around exactVoicedOnsetSample
  const condNone = renderKoeToWavWithUnvoicedLookahead(encoded33.koeBytes, { mode: "none" });
  const condPeek = renderKoeToWavWithUnvoicedLookahead(encoded33.koeBytes, { mode: "simple_peek" });
  const condPrep36B = renderKoeToWavWithUnvoicedLookahead(encoded33.koeBytes, { mode: "explicit_36b" });

  // Verify unvoiced aspiration preservation before voicing onset ([6*hop .. exactVoicedOnsetSample - hop])
  const aspLo = 6 * hop;
  const aspHi = Math.max(aspLo + 480, exactVoicedOnsetSample - hop);
  const aspMaeDb = measureWindowErbSpectralMaeDb24k(condNone.pcm, condPrep36B.pcm, aspLo, aspHi);

  // Measure onset timing error (first sample exceeding 22% of steady vowel peak) & first-3-cycles spectral MAE
  const detectOnsetSample = (pcm) => {
    let steadyPk = 1e-6;
    for (let i = exactVoicedOnsetSample + 240; i < Math.min(pcm.length, exactVoicedOnsetSample + 1440); i++) {
      if (Math.abs(pcm[i]) > steadyPk) steadyPk = Math.abs(pcm[i]);
    }
    const thr = steadyPk * 0.26;
    for (let i = Math.max(0, exactVoicedOnsetSample - 360); i < pcm.length; i++) {
      if (Math.abs(pcm[i]) >= thr) return i;
    }
    return exactVoicedOnsetSample;
  };

  const refOnset = detectOnsetSample(refPcm);
  const onsetErrMs = (pcm) => Number(((Math.abs(detectOnsetSample(pcm) - refOnset) / sr) * 1000.0).toFixed(3));

  const onsetWinLo = Math.max(0, exactVoicedOnsetSample - 120);
  const onsetWinHi = Math.min(nSamples, exactVoicedOnsetSample + 840); // ~3.3 cycles @ 280 Hz

  const maeNone = measureWindowErbSpectralMaeDb24k(refPcm, condNone.pcm, onsetWinLo, onsetWinHi);
  const maePeek = measureWindowErbSpectralMaeDb24k(refPcm, condPeek.pcm, onsetWinLo, onsetWinHi);
  const maePrep36B = measureWindowErbSpectralMaeDb24k(refPcm, condPrep36B.pcm, onsetWinLo, onsetWinHi);

  return {
    ideaId: 33,
    frameBytesPreserved: encoded33.byteLength === baseKoe.byteLength && FRAME_BYTES === 52,
    annotatedUnvoicedFrames: encoded33.annotatedFrames,
    legacyRendererCompatibility: {
      maxSampleDiff: maxLegacyDiff,
      bitIdentical: maxLegacyDiff === 0.0,
    },
    unvoicedBreathPreservationMaeDb: aspMaeDb,
    threeConditionComparison: {
      noLookahead: {
        onsetTimingErrorMs: onsetErrMs(condNone.pcm),
        firstCyclesSpectralMaeDb: maeNone,
      },
      simpleNextRowPeek: {
        onsetTimingErrorMs: onsetErrMs(condPeek.pcm),
        firstCyclesSpectralMaeDb: maePeek,
      },
      explicit36BytePreparation: {
        onsetTimingErrorMs: onsetErrMs(condPrep36B.pcm),
        firstCyclesSpectralMaeDb: maePrep36B,
      },
    },
    explicitPrepImprovesOverNoLookahead:
      maePrep36B <= maeNone && onsetErrMs(condPrep36B.pcm) <= onsetErrMs(condNone.pcm),
  };
}
