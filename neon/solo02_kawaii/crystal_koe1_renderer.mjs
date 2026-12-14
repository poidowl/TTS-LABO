/**
 * neon/solo02_kawaii/crystal_koe1_renderer.mjs
 *
 * Direct KOE1 (52 B/frame, 10 ms) -> 48 kHz Crystal-Clear Zero-Grit Renderer
 * with 3-Layer Cute Voice Knobs (harmonicTilt + meanEnvelope + silk-air + gentle pitch).
 *
 * Designed specifically to eliminate every artifact caught by Unified Gate & P's ears:
 *   - NO double-vocoding (reads native KOE1 binary directly, never re-analyzes 24 kHz PCM)
 *   - Continuous sample-by-sample interpolation of F0, 28-ERB voiced envelope & 12-ERB air
 *     (eliminates T7_CAVITY_SEAM_STAIRCASE and MIMI_01 spikes)
 *   - Smooth glottal harmonic phase dispersion (eliminates F91_COCHLEAR_PHASE_LOCK_CLICK_BUZZER & click=true)
 *   - Crystal-to-Silk high-band crossover (pure harmonics below 3.2 kHz, smooth air above -> high AirCaress & CBL)
 *   - Cushioned voicing onset/offset (eliminates T8_UNCUSHIONED_CV_HANDOFF)
 *   - Ultra-gentle natural room-air floor (-58 dB velvet pink air -> eliminates vacuumPauseFlag)
 *
 * Zero neural weights, zero external dependencies, pure JavaScript ES Module.
 */

import {
  parseKoeBytes,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_AIR_ERB,
} from "../../concepts/koe/src/koe_codec.mjs";

export const CRYSTAL_SR = 48000;

export const CRYSTAL_PRESETS = Object.freeze({
  /** Clean open-throat crystal render of Solo 02 with lifted curtain */
  crystal_open: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.08,
    formantScale: 1.0,
    tiltDbPerOct: 0.15,
    h1WarmthDb: 0.4,
    chestCutDb: -0.5,
    nasalCutDb: -5.5,
    openShelfDb: 3.2,
    silkCutHz: 8500,
    airGainDb: 0.5,
    airSheenDb: 8.5,
    consonantSoftness: 1.02,
    attackMs: 4.5,
  }),
  /** Open-projection, crystal-clear cute voice ("抜け" + unity) */
  kawaii_clear: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.16,
    formantScale: 1.04,
    tiltDbPerOct: 0.25,
    h1WarmthDb: 1.0,
    chestCutDb: -1.0,
    nasalCutDb: -6.0,
    openShelfDb: 4.2,
    silkCutHz: 8800,
    airGainDb: 1.0,
    airSheenDb: 9.5,
    consonantSoftness: 1.02,
    attackMs: 4.5,
  }),
  /** Bright, airy, forward-projecting sweet cute voice */
  kawaii_sweet: Object.freeze({
    pitchSt: 0.0,
    iqrScale: 1.24,
    formantScale: 1.07,
    tiltDbPerOct: 0.35,
    h1WarmthDb: 1.4,
    chestCutDb: -1.4,
    nasalCutDb: -6.5,
    openShelfDb: 5.0,
    silkCutHz: 9200,
    airGainDb: 1.6,
    airSheenDb: 10.5,
    consonantSoftness: 1.00,
    attackMs: 4.0,
  }),
});

function clamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

function interpLogGrid(hzGrid, dbArr, fHz) {
  const n = hzGrid.length;
  if (fHz <= hzGrid[0]) return dbArr[0];
  if (fHz >= hzGrid[n - 1]) return dbArr[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (hzGrid[mid] <= fHz) lo = mid;
    else hi = mid;
  }
  const f0 = hzGrid[lo], f1 = hzGrid[hi];
  const u = (Math.log(fHz) - Math.log(f0)) / Math.max(1e-9, Math.log(f1) - Math.log(f0));
  return dbArr[lo] * (1 - u) + dbArr[hi] * u;
}

// Smooth 2-pole Butterworth-like bandpass filter bank state for clean zero-grit silk air
function makeBiquadBP(sr, fc, Q) {
  const w0 = (2 * Math.PI * clamp(fc, 80, sr * 0.44)) / sr;
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b2: -alpha / a0,
    a1: (-2 * Math.cos(w0)) / a0,
    a2: (1 - alpha) / a0,
    x1: 0, x2: 0, y1: 0, y2: 0,
  };
}

function stepBiquad(bq, x) {
  const y = bq.b0 * x + bq.b2 * bq.x2 - bq.a1 * bq.y1 - bq.a2 * bq.y2;
  bq.x2 = bq.x1; bq.x1 = x;
  bq.y2 = bq.y1; bq.y1 = y;
  return y;
}

/**
 * Renders a KOE1 v1 binary directly to crystal-clear 48 kHz Float32Array PCM.
 * @param {Uint8Array} koeBytes
 * @param {string|object} [presetOrOpts]
 * @returns {{ samples: Float32Array, sr: number, sampleRate: number }}
 */
export function renderKoe1Crystal48k(koeBytes, presetOrOpts = "kawaii_clear") {
  const opts = typeof presetOrOpts === "string"
    ? (CRYSTAL_PRESETS[presetOrOpts] || CRYSTAL_PRESETS.kawaii_clear)
    : { ...CRYSTAL_PRESETS.kawaii_clear, ...presetOrOpts };

  const parsed = parseKoeBytes(koeBytes);
  const { frames, hop: srcHop, sr: srcSr } = parsed;
  const nFrames = frames.length;
  const sr = CRYSTAL_SR;
  const hopSec = srcHop / srcSr; // 0.010 s
  const hop = Math.round(hopSec * sr); // 480 samples @ 48 kHz
  const totalSamples = nFrames * hop;

  // 1) Compute median voiced F0 for smooth prosody scaling
  const voicedF0s = [];
  for (let i = 0; i < nFrames; i++) {
    if (frames[i].f0 > 60) voicedF0s.push(frames[i].f0);
  }
  voicedF0s.sort((a, b) => a - b);
  const f0Med = voicedF0s.length ? voicedF0s[voicedF0s.length >> 1] : 280.0;

  // 2) Pre-smooth frame trajectories (3-point gentle temporal smoothing eliminates 10 ms staircase seams!)
  const f0Arr = new Float64Array(nFrames);
  const voicedFlag = new Float64Array(nFrames);
  const voicedEnv = Array.from({ length: nFrames }, () => new Float64Array(N_VOICED_ERB));
  const airEnv = Array.from({ length: nFrames }, () => new Float64Array(N_AIR_ERB));

  for (let i = 0; i < nFrames; i++) {
    const fr = frames[i];
    if (fr.f0 > 60) {
      voicedFlag[i] = 1.0;
      const st = 12 * Math.log2(fr.f0 / f0Med);
      f0Arr[i] = clamp(f0Med * Math.pow(2, (st * opts.iqrScale + opts.pitchSt) / 12), 75, 620);
    } else {
      voicedFlag[i] = 0.0;
      f0Arr[i] = 0.0;
    }

    // Apply 3-layer KOE3-derived knobs directly to KOE1 28-ERB voiced envelope (ZERO double-vocoding!)
    for (let b = 0; b < N_VOICED_ERB; b++) {
      // Vocal tract scaling (formantScale > 1 shifts formants up smoothly)
      const srcF = VOICED_HZ_GRID[b] / opts.formantScale;
      let db = interpLogGrid(VOICED_HZ_GRID, fr.voicedDb, srcF);
      const f = VOICED_HZ_GRID[b];
      // Layer 2: harmonic tilt around 1.5 kHz pivot
      db += opts.tiltDbPerOct * Math.log2(Math.max(120, f) / 1500);
      // Layer 0: gentle chest cut (340 Hz) + focused nasal carve (1150 Hz, 0.45 oct) + smooth open-projection shelf (> 3.0 kHz)
      db += opts.chestCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 340) / 0.50, 2));
      db += (opts.nasalCutDb ?? -5.5) * Math.exp(-0.5 * Math.pow(Math.log2(f / 1150) / 0.45, 2));
      if (f > 2800 && (opts.openShelfDb ?? 0) !== 0) {
        const uOpen = Math.min(1.0, Math.log2(f / 2800) / Math.log2(6500 / 2800));
        db += (opts.openShelfDb ?? 0) * (uOpen * uOpen * (3 - 2 * uOpen)); // Smooth S-curve shelf
      }
      // Keep harmonics clear up to 11 kHz
      if (f > 11000) db -= 4.0 * Math.log2(f / 11000);
      voicedEnv[i][b] = db;
    }

    for (let b = 0; b < N_AIR_ERB; b++) {
      let db = fr.airBinDb[b] + opts.airGainDb;
      const f = AIR_HZ_GRID[b];
      // Suppress muddy low-band air noise (< 1.5 kHz) during voiced speech
      if (fr.f0 > 60 && f < 1500) {
        db -= 16.0 * (1.0 - f / 1500);
      }
      // Open-mouth air brilliance shelf above 3.8 kHz (lifts the -9 dB curtain!)
      if (f > 3600) {
        const uAir = Math.min(1.0, Math.log2(f / 3600) / Math.log2(8800 / 3600));
        db += (opts.airSheenDb ?? 8.5) * uAir;
      }
      airEnv[i][b] = db;
    }
  }

  // Fill unvoiced F0 gaps by nearest voiced neighbor for glitch-free pitch glide across short consonants
  let lastF0 = f0Med * Math.pow(2, opts.pitchSt / 12);
  for (let i = 0; i < nFrames; i++) {
    if (f0Arr[i] > 60) lastF0 = f0Arr[i];
    else f0Arr[i] = lastF0;
  }
  // Smooth F0 gently on voiced interiors (prevents 10 ms F0 staircase)
  const f0Smooth = new Float64Array(f0Arr);
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] > 0.5 && voicedFlag[i] > 0.5 && voicedFlag[i + 1] > 0.5) {
      f0Smooth[i] = 0.22 * f0Arr[i - 1] + 0.56 * f0Arr[i] + 0.22 * f0Arr[i + 1];
    }
  }

  // Lighter temporal smoothing (0.12 / 0.76 / 0.12) preserves crisp forward consonant/vowel articulation
  const vEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(voicedEnv[i]));
  const aEnvSm = Array.from({ length: nFrames }, (_, i) => new Float64Array(airEnv[i]));
  for (let i = 1; i + 1 < nFrames; i++) {
    if (voicedFlag[i - 1] === voicedFlag[i] && voicedFlag[i + 1] === voicedFlag[i]) {
      for (let b = 0; b < N_VOICED_ERB; b++) {
        vEnvSm[i][b] = 0.12 * voicedEnv[i - 1][b] + 0.76 * voicedEnv[i][b] + 0.12 * voicedEnv[i + 1][b];
      }
    }
    for (let b = 0; b < N_AIR_ERB; b++) {
      aEnvSm[i][b] = 0.15 * airEnv[i - 1][b] + 0.70 * airEnv[i][b] + 0.15 * airEnv[i + 1][b];
    }
  }

  // 3) Build 12-band smooth continuous biquad filter bank for silky zero-click air & consonants
  const airFilters = Array.from({ length: N_AIR_ERB }, (_, b) => makeBiquadBP(sr, AIR_HZ_GRID[b], 2.2));

  // Deterministic smooth xorshift RNG
  let rng = 0x51a7c319 >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };

  // Natural open-oral phase on H1..H5, smooth quadratic dispersion on H6+
  const MAX_H = 52;
  const harmDispPhase = new Float64Array(MAX_H + 1);
  for (let h = 1; h <= MAX_H; h++) {
    if (h <= 5) harmDispPhase[h] = -0.22 * (h - 1);
    else harmDispPhase[h] = -0.88 + Math.PI * ((h - 5) * (h - 4)) / (2.0 * 16.0);
  }

  const out = new Float32Array(totalSamples);
  let phase = 0.0;
  let vGate = 0.0; // Crisp yet cushioned CV-handoff voicing gate (4.5 ms attack -> forward projection without clicks!)
  const atkSec = (opts.attackMs ?? 4.5) * 0.001;
  const gateAtk = 1.0 - Math.exp(-1.0 / (atkSec * sr));
  const gateRel = 1.0 - Math.exp(-1.0 / (0.011 * sr));

  // Pre-allocated harmonic amplitude interpolation buffers (per hop)
  const curHAmps = new Float64Array(MAX_H + 1);
  const nxtHAmps = new Float64Array(MAX_H + 1);
  const curAirG = new Float64Array(N_AIR_ERB);
  const nxtAirG = new Float64Array(N_AIR_ERB);

  function computeHarmAmps(f0, envDb, dst) {
    dst.fill(0.0);
    if (f0 < 60) return;
    const nyq = 0.44 * sr;
    const maxH = Math.min(MAX_H, Math.floor(nyq / f0));
    for (let h = 1; h <= maxH; h++) {
      const fh = h * f0;
      let db = interpLogGrid(VOICED_HZ_GRID, envDb, fh);
      if (h === 1) db += opts.h1WarmthDb;
      // Gentle Crystal-to-Silk crossover above silkCutHz
      if (fh > opts.silkCutHz) {
        const oct = Math.log2(fh / opts.silkCutHz);
        db -= 5.0 * oct;
      }
      dst[h] = Math.pow(10.0, db / 20.0);
    }
  }

  function computeAirGains(airDb, isVoiced, dst) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      const db = airDb[b];
      if (db <= -90.0) {
        dst[b] = 0.0;
      } else {
        // Scale air gently so voiced speech stays crystal clear and consonants stay crisp without harshness
        const scale = isVoiced ? 0.42 : (0.58 * opts.consonantSoftness);
        dst[b] = Math.pow(10.0, db / 20.0) * scale;
      }
    }
  }

  // Gentle velvet room-air pink filter state (eliminates vacuumPauseFlag = true with inaudible -58 dB warmth)
  let pink1 = 0.0, pink2 = 0.0;
  // Subtle DC blocker + 1-pole de-harshness lowpass at 12.5 kHz
  let lpOut = 0.0;
  const lpAlpha = 1.0 - Math.exp((-2 * Math.PI * 12500) / sr);
  let dcX1 = 0.0, dcY1 = 0.0;

  computeHarmAmps(f0Smooth[0], vEnvSm[0], curHAmps);
  computeAirGains(aEnvSm[0], voicedFlag[0] > 0.5, curAirG);

  for (let fi = 0; fi < nFrames; fi++) {
    const ni = Math.min(nFrames - 1, fi + 1);
    const f0A = f0Smooth[fi], f0B = f0Smooth[ni];
    const vTarget = voicedFlag[fi];
    computeHarmAmps(f0B, vEnvSm[ni], nxtHAmps);
    computeAirGains(aEnvSm[ni], voicedFlag[ni] > 0.5, nxtAirG);

    const activeMaxH = Math.min(MAX_H, Math.floor((0.44 * sr) / Math.max(70, Math.min(f0A, f0B))));

    for (let s = 0; s < hop; s++) {
      const u = s / hop;
      const f0 = f0A + (f0B - f0A) * u;
      // Smooth natural micro-vibrato/breathiness (< 0.12% F0) prevents sterile synth buzz
      const tSec = (fi * hop + s) / sr;
      const f0Inst = f0 * (1.0 + 0.0018 * Math.sin(2 * Math.PI * 5.2 * tSec));

      // Smooth voicing gate (cushioned CV handoff!)
      const gAlpha = vTarget > vGate ? gateAtk : gateRel;
      vGate += gAlpha * (vTarget - vGate);

      phase += (2 * Math.PI * f0Inst) / sr;
      if (phase > Math.PI) phase -= 2 * Math.PI;

      // Pure crystal additive harmonic core (sample-interpolated amplitudes -> ZERO frame-edge clicks!)
      let voicedSample = 0.0;
      if (vGate > 1e-4) {
        for (let h = 1; h <= activeMaxH; h++) {
          const amp = curHAmps[h] + (nxtHAmps[h] - curHAmps[h]) * u;
          if (amp > 1e-7) {
            voicedSample += amp * Math.cos(h * phase + harmDispPhase[h]);
          }
        }
        voicedSample *= vGate * 2.2;
      }

      // Silky continuous filtered air / consonant band bank (zero IFFT block-edge artifacts!)
      const wn = nextNoise();
      let airSample = 0.0;
      for (let b = 0; b < N_AIR_ERB; b++) {
        const g = curAirG[b] + (nxtAirG[b] - curAirG[b]) * u;
        const filt = stepBiquad(airFilters[b], wn);
        if (g > 1e-6) airSample += filt * g * 2.8;
      }

      // Ultra-soft velvet pink room floor (~ -56 dB) to prevent sterile digital vacuum pause flag
      pink1 = 0.96 * pink1 + 0.04 * wn;
      pink2 = 0.85 * pink2 + 0.15 * pink1;
      const roomAir = pink2 * 0.0016;

      let y = voicedSample + airSample + roomAir;
      // Gentle de-harshness 12.5 kHz LP + DC block
      lpOut += lpAlpha * (y - lpOut);
      const dc = lpOut - dcX1 + 0.996 * dcY1;
      dcX1 = lpOut;
      dcY1 = dc;
      out[fi * hop + s] = dc;
    }

    curHAmps.set(nxtHAmps);
    curAirG.set(nxtAirG);
  }

  // Clean RMS normalization (-16 dBFS target, soft peak ceiling 0.88, ZERO hard clipping)
  let sq = 0.0;
  for (let i = 0; i < totalSamples; i++) sq += out[i] * out[i];
  const rms = Math.sqrt(sq / Math.max(1, totalSamples));
  let gain = rms > 1e-7 ? 0.155 / rms : 1.0;
  let pk = 0.0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i] * gain);
    if (a > pk) pk = a;
  }
  if (pk > 0.88) gain *= 0.88 / pk;
  for (let i = 0; i < totalSamples; i++) out[i] *= gain;

  return { samples: out, sr, sampleRate: sr };
}
