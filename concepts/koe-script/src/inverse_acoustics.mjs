/**
 * inverse_acoustics.mjs — インバース・アコースティクス (Inverse Acoustics v0.3.0)
 *
 * 100% Clean-Room Pure JavaScript, Zero Dependencies, 0 KB External Audio, 0 KB Neural Weights.
 *
 * Reconstructs continuous 24-cell physical vocal-tract motion A[0..23](t), anatomical vocal-tract
 * length L_est [cm], laryngeal pitch & CT/TA effort, glottal abduction, velopharyngeal nasal port,
 * and fricative/plosive constrictions directly from an arbitrary speech .wav (Wakita 1973 matched-clock
 * PARCOR lattice inversion + aerodynamic source decomposition), then re-speaks or body-retargets it
 * continuously through the 55 kHz 1D AirTracerTube waveguide!
 */

import {
  C_SOUND_CM_S,
  N_ORAL_CELLS,
  AirTracerTube
} from './air_tracer.mjs';
import {
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  encodeWavToKoe,
  parseKoeBytes,
  applyMasteringSoftLimiter
} from './koe_codec.mjs';
import {
  decodeRiffWav,
  encodeRiffWav16
} from './wav_io.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Resample mono Float32/Float64 PCM from srIn -> srOut via 4-point Hermite cubic interpolation
 */
export function resamplePcmHermite(pcm, srIn, srOut) {
  if (Math.abs(srIn - srOut) < 1.0) return Float64Array.from(pcm);
  const nIn = pcm.length;
  const nOut = Math.max(32, Math.round((nIn * srOut) / srIn));
  const out = new Float64Array(nOut);
  const ratio = srIn / srOut;

  for (let i = 0; i < nOut; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const t = pos - idx;
    const xm1 = pcm[Math.max(0, idx - 1)] || 0;
    const x0  = pcm[Math.min(nIn - 1, idx)] || 0;
    const x1  = pcm[Math.min(nIn - 1, idx + 1)] || 0;
    const x2  = pcm[Math.min(nIn - 1, idx + 2)] || 0;
    const c0 = x0;
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    out[i] = ((c3 * t + c2) * t + c1) * t + c0;
  }
  return out;
}

/**
 * Wakita (1973) Levinson-Durbin PARCOR -> 24-Cell Lip-to-Glottis Cross-Sectional Area Solver
 * Evaluated on PCM resampled to the exact matched spatial waveguide clock f_LPC = (N_ORAL * c) / (2 * L_est)!
 */
export function solveWakitaTubeAreas(windowedPreEmph, opts = {}) {
  const M = N_ORAL_CELLS - 1;
  const N = windowedPreEmph.length;
  const diagLoad = opts.diagLoad ?? 1.007;
  const maxRefl = opts.maxRefl ?? 0.85;

  const R = new Float64Array(M + 1);
  for (let lag = 0; lag <= M; lag++) {
    let s = 0.0;
    for (let n = 0; n < N - lag; n++) {
      s += windowedPreEmph[n] * windowedPreEmph[n + lag];
    }
    R[lag] = s;
  }

  const areas = new Float64Array(N_ORAL_CELLS).fill(1.65);
  if (R[0] < 1e-11) return { areas, parcor: new Float64Array(M), residualRatio: 1.0 };
  R[0] *= diagLoad;

  const a = new Float64Array(M + 1);
  const aPrev = new Float64Array(M + 1);
  const parcor = new Float64Array(M);
  let E = R[0];

  for (let m = 1; m <= M; m++) {
    let acc = R[m];
    for (let j = 1; j < m; j++) acc += aPrev[j] * R[m - j];
    const km = clamp(-acc / Math.max(1e-14, E), -maxRefl, maxRefl);
    parcor[m - 1] = km;
    a[m] = km;
    for (let j = 1; j < m; j++) a[j] = aPrev[j] + km * aPrev[m - j];
    for (let j = 1; j <= m; j++) aPrev[j] = a[j];
    E *= (1.0 - km * km);
  }

  // Verified Wakita lip -> glottis (-parcor) area ratio recursion
  areas[N_ORAL_CELLS - 1] = 1.0;
  for (let m = 0; m < M; m++) {
    const idxLipSide = N_ORAL_CELLS - 1 - m;
    const r = -parcor[m];
    areas[idxLipSide - 1] = areas[idxLipSide] * ((1.0 + r) / (1.0 - r));
  }

  // Normalize geometric mean to physiological 1.65 cm^2 & clamp extreme numeric excursions
  let logSum = 0.0;
  for (let k = 0; k < N_ORAL_CELLS; k++) {
    logSum += Math.log(clamp(areas[k], 1e-4, 1e4));
  }
  const geoMean = Math.exp(logSum / N_ORAL_CELLS);
  const scale = 1.65 / Math.max(1e-4, geoMean);
  for (let k = 0; k < N_ORAL_CELLS; k++) {
    areas[k] = clamp(areas[k] * scale, 0.07, 9.2);
  }
  // Epilaryngeal collar physiological floor/ceiling (cells 0..1)
  areas[0] = clamp(areas[0], 0.36, 1.25);
  areas[1] = clamp(areas[1], 0.42, 1.65);

  return {
    areas,
    parcor,
    residualRatio: clamp(E / R[0], 0.001, 1.0)
  };
}

/**
 * Estimate speaker's anatomical vocal-tract length L_est (cm), median pitch, and baseline vocal character
 */
export function estimateSpeakerAnatomy(pcm, sampleRate, parsedKoe = null) {
  const koe = parsedKoe || parseKoeBytes(encodeWavToKoe(pcm, sampleRate));
  const f0List = [];
  let upperCentroidNum = 0.0, upperCentroidDen = 0.0;
  let tiltAcc = 0.0, tiltCount = 0;
  let voicedCount = 0, activeCount = 0;

  for (let k = 0; k < koe.frames.length; k++) {
    const fr = koe.frames[k];
    let vPow = 0.0, aPow = 0.0;
    for (let b = 0; b < 28; b++) vPow += Math.pow(10.0, fr.voicedDb[b] / 10.0);
    for (let b = 0; b < 12; b++) aPow += Math.pow(10.0, fr.airBinDb[b] / 10.0);
    if (vPow + aPow > 1e-6) activeCount++;

    if (fr.f0 > 55) {
      voicedCount++;
      f0List.push(fr.f0);
      // Estimate F3/F4 upper-formant center of mass across 2,100..4,500 Hz (VOICED_HZ_GRID bands 16..21)
      for (let b = 15; b <= 21; b++) {
        const hz = VOICED_HZ_GRID[b];
        const w = Math.pow(10.0, (fr.voicedDb[b] + 60.0) / 12.0);
        upperCentroidNum += hz * w;
        upperCentroidDen += w;
      }
      // Mid-band clarity vs H1 foundation -> baseline tension estimate
      let lowPk = -95.0, midMean = 0.0;
      for (let b = 0; b <= 6; b++) if (fr.voicedDb[b] > lowPk) lowPk = fr.voicedDb[b];
      for (let b = 11; b <= 18; b++) midMean += fr.voicedDb[b];
      tiltAcc += (midMean / 8.0) - lowPk;
      tiltCount++;
    } else if (aPow > 1e-5) {
      // Whispered formant hint in 2,100..4,500 Hz
      for (let b = 6; b <= 9; b++) {
        const hz = AIR_HZ_GRID[b];
        const w = Math.pow(10.0, (fr.airBinDb[b] + 60.0) / 14.0);
        upperCentroidNum += hz * w * 0.35;
        upperCentroidDen += w * 0.35;
      }
    }
  }

  f0List.sort((a, b) => a - b);
  const isWhisper = voicedCount < Math.max(4, activeCount * 0.14);
  const medianF0Hz = f0List.length > 0 ? f0List[f0List.length >> 1] : 235.0;

  // F3-based quarter-wave length: <F3_5> ~ 5.3 * c / (4 * L) -> L ~ 5.3 * 35300 / (4 * hzUpper)
  const upperHz = upperCentroidDen > 1e-9 ? upperCentroidNum / upperCentroidDen : 3050.0;
  const tractFromFormants = clamp((5.35 * C_SOUND_CM_S) / (4.0 * upperHz), 13.6, 18.8);
  // Allometric pitch prior (Fitch & Giedd): blends smoothly so single-vowel clips stay well-posed
  const tractFromPitch = isWhisper
    ? tractFromFormants
    : clamp(16.1 - 1.55 * Math.log2(clamp(medianF0Hz, 85, 450) / 190.0), 13.8, 18.4);

  const estimatedTractCm = Number(
    clamp(0.58 * tractFromFormants + 0.42 * tractFromPitch, 13.6, 18.8).toFixed(2)
  );
  const meanTiltDb = tiltCount > 0 ? tiltAcc / tiltCount : -14.0;
  const baseTension = Number(clamp(0.58 + (meanTiltDb + 14.0) * 0.016, 0.30, 0.78).toFixed(3));
  const voicedRatio = activeCount > 0 ? voicedCount / activeCount : 0.0;

  return {
    estimatedTractCm,
    medianF0Hz: Number(medianF0Hz.toFixed(1)),
    upperFormantCentroidHz: Math.round(upperHz),
    isWhisper,
    voicedRatio: Number(voicedRatio.toFixed(3)),
    baseTension,
    baseBreathiness: isWhisper ? 0.22 : 0.018
  };
}

/**
 * Stage 1+2: Invert any speech PCM / RIFF WAV into a 5ms-dense 24-Cell Vocal-Tract Motion Capture Object!
 */
export function invertWavToVocalTract(wavOrPcm, sampleRateOpt = 24000, opts = {}) {
  let pcm, sr;
  if (wavOrPcm instanceof Uint8Array || wavOrPcm instanceof ArrayBuffer) {
    const dec = decodeRiffWav(wavOrPcm);
    pcm = dec.pcm;
    sr = dec.sr;
  } else {
    pcm = wavOrPcm;
    sr = sampleRateOpt;
  }

  const koeBytes = encodeWavToKoe(pcm, sr);
  const koe = parseKoeBytes(koeBytes);
  const anatomy = estimateSpeakerAnatomy(pcm, sr, koe);
  const estTractCm = opts.sourceTractCm ?? anatomy.estimatedTractCm;

  // Resample input PCM to exact matched 24-cell Kelly-Lochbaum lattice clock: f_LPC = (24 * c) / (2 * L_est)!
  const fLpc = (N_ORAL_CELLS * C_SOUND_CM_S) / (2.0 * estTractCm);
  const pcmLpc = resamplePcmHermite(pcm, sr, fLpc);

  const hopSec = 0.005; // 5 ms (200 Hz) high-resolution articulatory motion capture
  const winSamples = Math.max(64, Math.round(0.026 * fLpc));
  const durationSec = pcm.length / sr;
  const nSnapshots = Math.max(1, Math.ceil(durationSec / hopSec));

  // First pass: measure per-snapshot RMS so we normalize subglottal breath pressure to speaker peak
  const rawRms = new Float64Array(nSnapshots);
  let p92Rms = 1e-5;
  for (let s = 0; s < nSnapshots; s++) {
    const tCenter = (s + 0.5) * hopSec;
    const cIdx = Math.round(tCenter * fLpc);
    const i0 = clamp(cIdx - (winSamples >> 1), 0, Math.max(0, pcmLpc.length - winSamples));
    let sq = 0.0, cnt = 0;
    for (let n = 0; n < winSamples && i0 + n < pcmLpc.length; n++) {
      sq += pcmLpc[i0 + n] * pcmLpc[i0 + n];
      cnt++;
    }
    rawRms[s] = Math.sqrt(sq / Math.max(1, cnt));
  }
  const sortedRms = Float64Array.from(rawRms).sort();
  p92Rms = Math.max(1e-4, sortedRms[Math.min(nSnapshots - 1, Math.floor(nSnapshots * 0.92))]);

  const hann = new Float64Array(winSamples);
  for (let n = 0; n < winSamples; n++) {
    hann[n] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * n) / winSamples));
  }
  const preBuf = new Float64Array(winSamples);
  let lastGoodAreas = new Float64Array(N_ORAL_CELLS).fill(1.65);
  let lastValidF0 = anatomy.medianF0Hz;

  const frames = new Array(nSnapshots);
  for (let s = 0; s < nSnapshots; s++) {
    const tCenter = (s + 0.5) * hopSec;
    const koeIdx = clamp(Math.floor((tCenter * sr) / koe.hop), 0, Math.max(0, koe.frames.length - 1));
    const kf = koe.frames[koeIdx] || {
      f0: 0,
      voicedDb: new Float64Array(28).fill(-95),
      airBinDb: new Float64Array(12).fill(-95)
    };

    const rms = rawRms[s];
    const normEnv = clamp(rms / p92Rms, 0.0, 1.45);
    const isSilent = normEnv < 0.018;

    // Lookahead F0 across unvoiced gaps so glottal folds preset to upcoming vowel pitch before VOT onset!
    let f0Hz = kf.f0 > 55 ? kf.f0 : 0.0;
    if (f0Hz > 55) {
      lastValidF0 = f0Hz;
    } else {
      for (let look = koeIdx + 1; look < Math.min(koe.frames.length, koeIdx + 25); look++) {
        if (koe.frames[look].f0 > 55) { lastValidF0 = koe.frames[look].f0; break; }
      }
    }
    const pitchTrackHz = f0Hz > 55 ? f0Hz : lastValidF0;

    // Compute voiced vs aperiodic power & high-frequency noise centroid from KOE1 frame
    let vPow = 0.0, aPow = 0.0, airCentNum = 0.0, airCentDen = 0.0;
    for (let b = 0; b < 28; b++) vPow += Math.pow(10.0, kf.voicedDb[b] / 10.0);
    for (let b = 0; b < 12; b++) {
      const p = Math.pow(10.0, kf.airBinDb[b] / 10.0);
      aPow += p;
      airCentNum += AIR_HZ_GRID[b] * p;
      airCentDen += p;
    }
    const airRatio = aPow / Math.max(1e-12, vPow + aPow);
    const airCentroidHz = airCentDen > 1e-12 ? airCentNum / airCentDen : 1800.0;

    // Adaptive pre-emphasis: voiced speech (~0.93 cancels -6 dB/oct), unvoiced whisper (~0.52)
    const preEmphMu = f0Hz > 55 ? 0.93 : 0.52;
    const cIdx = Math.round(tCenter * fLpc);
    const i0 = clamp(cIdx - (winSamples >> 1), 0, Math.max(0, pcmLpc.length - winSamples));
    preBuf[0] = 0.0;
    for (let n = 1; n < winSamples; n++) {
      const cur = pcmLpc[Math.min(pcmLpc.length - 1, i0 + n)] || 0.0;
      const prv = pcmLpc[Math.min(pcmLpc.length - 1, i0 + n - 1)] || 0.0;
      preBuf[n] = (cur - preEmphMu * prv) * hann[n];
    }

    let areas;
    if (isSilent) {
      // Hold mouth posture smoothly across brief stop closures & pauses
      areas = Float64Array.from(lastGoodAreas);
    } else {
      const solved = solveWakitaTubeAreas(preBuf);
      areas = solved.areas;
      lastGoodAreas = Float64Array.from(areas);
    }

    // Physical disambiguation of single-tube non-uniqueness (fricatives, plosive valleys, nasals):
    let glottalAbduction = 0.04;
    let velumArea = 0.001;
    let accentDrive = 0.0;
    let teethJet = 0.45;
    let edgeDipole = 0.25;

    if (isSilent) {
      // Check if this brief silence is an intra-word stop closure right before an energy jump!
      const prevEnv = s > 1 ? rawRms[s - 2] / p92Rms : 0;
      const nextEnv = s + 3 < nSnapshots ? rawRms[s + 3] / p92Rms : 0;
      if (prevEnv > 0.05 || nextEnv > 0.12) {
        // Occlude narrowest cell to charge intra-oral pressure ODE for authentic release burst!
        let minK = 19, minV = 99;
        for (let k = 8; k < N_ORAL_CELLS; k++) {
          if (areas[k] < minV) { minV = areas[k]; minK = k; }
        }
        areas[minK] = 0.0025;
        glottalAbduction = 0.65;
      } else {
        glottalAbduction = 0.75;
      }
    } else if (f0Hz <= 55) {
      // Unvoiced fricative / burst / whisper
      glottalAbduction = 0.92;
      if (airCentroidHz > 4300) {
        // Alveolar sibilant /s, ts/: narrow alveolar groove k=20 + incisor baffle k=21
        areas[20] = Math.min(areas[20], 0.048);
        areas[21] = Math.min(areas[21], 0.19);
        areas[22] = Math.min(areas[22], 0.32);
        teethJet = 1.85;
        edgeDipole = 0.94;
      } else if (airCentroidHz > 2750) {
        // Postalveolar /sh, ch, hy/: palatal-blade constriction k=16..17 + sublingual pocket k=18..20
        areas[16] = Math.min(areas[16], 0.088);
        areas[17] = Math.min(areas[17], 0.095);
        areas[18] = Math.max(areas[18], 1.45);
        areas[19] = Math.max(areas[19], 1.45);
        areas[21] = Math.min(areas[21], 0.56);
        teethJet = 1.38;
        edgeDipole = 0.30;
      } else {
        // Glottal aspiration /h/ or whispered vowel: keep vowel tract open so breath resonates!
        for (let k = 2; k < N_ORAL_CELLS; k++) areas[k] = Math.max(0.22, areas[k]);
        teethJet = 0.30;
        edgeDipole = 0.12;
      }
    } else {
      // Voiced frame: check mixed voicing (/z, j/ or breathy voice), nasal murmur, and vocal effort
      glottalAbduction = clamp(0.02 + airRatio * 0.52, 0.02, 0.46);
      if (airRatio > 0.32 && airCentroidHz > 3400) {
        areas[20] = Math.min(areas[20], 0.072);
        areas[21] = Math.min(areas[21], 0.28);
        teethJet = 1.35;
        edgeDipole = 0.80;
      }

      // Nasal murmur check: strong <420 Hz foundation with damped 900-2200 Hz oral mid-band
      let lowDb = -95, midDb = 0;
      for (let b = 0; b <= 5; b++) if (kf.voicedDb[b] > lowDb) lowDb = kf.voicedDb[b];
      for (let b = 10; b <= 17; b++) midDb += kf.voicedDb[b];
      midDb /= 8.0;
      if (lowDb - midDb > 18.5 && normEnv < 0.72) {
        velumArea = clamp(((lowDb - midDb) - 18.5) * 0.14, 0.25, 1.10);
      }
      accentDrive = clamp(((midDb - lowDb) + 15.0) * 0.065, -0.45, 0.95);
    }

    // Subglottal driving pressure tracks compressed frame energy (keeping pressure alive during stop charge)
    const pSub = isSilent
      ? (glottalAbduction < 0.70 ? 0.32 : 0.0)
      : clamp(0.24 + 0.72 * Math.pow(normEnv, 0.52), 0.0, 1.15);

    frames[s] = {
      t: Number(tCenter.toFixed(4)),
      f0Hz: Number(pitchTrackHz.toFixed(1)),
      voiced: f0Hz > 55,
      rmsEnv: Number(normEnv.toFixed(4)),
      pSub: Number(pSub.toFixed(3)),
      glottalAbduction: Number(glottalAbduction.toFixed(3)),
      velumArea: Number(velumArea.toFixed(3)),
      accentDrive: Number(accentDrive.toFixed(3)),
      airCentroidHz: Math.round(airCentroidHz),
      teethJet,
      edgeDipole,
      areas: Array.from(areas, x => Number(x.toFixed(3)))
    };
  }

  return {
    durationSec: Number(durationSec.toFixed(3)),
    sourceSampleRate: sr,
    hopSec,
    anatomy,
    sourceTractCm: estTractCm,
    frames
  };
}

/**
 * Stage 3: Continuously re-speak (or body-retarget!) captured 24-cell vocal tract motion through AirTracerTube!
 */
export function retraceVocalTractMotion(motion, opts = {}) {
  const sampleRate = opts.sampleRate ?? 24000;
  const totalSamples = Math.max(1, Math.round(motion.durationSec * sampleRate));
  const pcm = new Float32Array(totalSamples);

  const targetTractCm = clamp(opts.targetTractCm ?? motion.sourceTractCm, 12.0, 20.5);
  const pitchShiftRatio = Math.pow(2.0, clamp(opts.pitchShiftSemi ?? 0.0, -24.0, 24.0) / 12.0);
  const breathScale = clamp(opts.breathScale ?? 1.0, 0.2, 3.5);
  const registerMode = opts.registerMode || 'auto';

  const tube = new AirTracerTube({
    baseTractCm: targetTractCm,
    piriformScale: opts.piriformScale ?? 0.9,
    breathiness: clamp(motion.anatomy.baseBreathiness * breathScale, 0.006, 0.45),
    tension: opts.tension ?? motion.anatomy.baseTension,
    registerMode,
    seed: opts.seed ?? 0x696e7633
  });

  const nFrames = motion.frames.length;
  const hopSec = motion.hopSec;
  const smoothAreas = Float64Array.from(motion.frames[0]?.areas || new Array(N_ORAL_CELLS).fill(1.65));
  let smoothF0 = (motion.frames[0]?.f0Hz || 220) * pitchShiftRatio;
  let smoothPSub = 0.0;
  let smoothAbd = 0.7;
  let smoothVelum = 0.001;
  let smoothAccent = 0.0;

  const captureTelemetry = Boolean(opts.captureTelemetry);
  const telemetry = [];
  let nextTelemTime = 0.0;

  let simTime = 0.0;
  let prevSimTime = 0.0;
  let prevSample = 0.0;
  let aaSample = 0.0;
  let outIdx = 0;
  let subTick = 0;

  const ctrl = {
    customAreas: smoothAreas,
    protrudeCm: 0.0,
    velumArea: 0.001,
    glottalAbduction: 0.7,
    subglottalPressure: 0.0,
    f0Hz: smoothF0,
    accentDrive: 0.0,
    registerMode,
    teethJet: 0.45,
    edgeDipole: 0.25
  };

  while (outIdx < totalSamples) {
    const refreshGeom = (subTick & 7) === 0;
    subTick++;

    if (refreshGeom) {
      const dtBlock = tube.dt * 8.0;
      const fPos = clamp(simTime / hopSec - 0.5, 0.0, Math.max(0.0, nFrames - 1.0001));
      const idx0 = Math.floor(fPos);
      const idx1 = Math.min(nFrames - 1, idx0 + 1);
      const frac = fPos - idx0;
      const fr0 = motion.frames[idx0];
      const fr1 = motion.frames[idx1];

      // Biomechanical 1-pole muscle smoothing (~7.5 ms tau) removes 200Hz frame stepping while keeping sharp bursts!
      const alphaArea = 1.0 - Math.exp(-dtBlock / 0.0075);
      const alphaFast = 1.0 - Math.exp(-dtBlock / 0.0055);
      for (let k = 0; k < N_ORAL_CELLS; k++) {
        const tgtA = fr0.areas[k] + (fr1.areas[k] - fr0.areas[k]) * frac;
        smoothAreas[k] += (tgtA - smoothAreas[k]) * alphaArea;
      }

      const tgtF0 = (fr0.f0Hz + (fr1.f0Hz - fr0.f0Hz) * frac) * pitchShiftRatio;
      const tgtPSub = fr0.pSub + (fr1.pSub - fr0.pSub) * frac;
      const tgtAbd = fr0.glottalAbduction + (fr1.glottalAbduction - fr0.glottalAbduction) * frac;
      const tgtVelum = fr0.velumArea + (fr1.velumArea - fr0.velumArea) * frac;
      const tgtAcc = fr0.accentDrive + (fr1.accentDrive - fr0.accentDrive) * frac;

      smoothF0 = (!fr0.voiced && fr1.voiced) ? tgtF0 : (smoothF0 + (tgtF0 - smoothF0) * Math.min(1.0, alphaFast * 2.2));
      smoothPSub += (tgtPSub - smoothPSub) * alphaFast;
      smoothAbd += (tgtAbd - smoothAbd) * alphaFast;
      smoothVelum += (tgtVelum - smoothVelum) * alphaArea;
      smoothAccent += (tgtAcc - smoothAccent) * alphaArea;

      ctrl.f0Hz = smoothF0;
      ctrl.subglottalPressure = smoothPSub;
      ctrl.glottalAbduction = smoothAbd;
      ctrl.velumArea = smoothVelum;
      ctrl.accentDrive = smoothAccent;
      ctrl.epilarynxArea = undefined;
      ctrl.teethJet = fr0.teethJet;
      ctrl.edgeDipole = fr0.edgeDipole;
    }

    const res = tube.step(ctrl, refreshGeom);
    const alphaAa = tube.alphaAa;
    aaSample = (1.0 - alphaAa) * res.sample + alphaAa * aaSample;

    prevSimTime = simTime;
    simTime += res.dt;

    if (captureTelemetry && simTime >= nextTelemTime) {
      const pProf = tube.snapshotPressureProfile();
      telemetry.push({
        t: Number(simTime.toFixed(4)),
        f0Hz: Number(ctrl.f0Hz.toFixed(1)),
        pSub: Number(ctrl.subglottalPressure.toFixed(3)),
        pOral: Number(tube.pOral.toFixed(3)),
        reynolds: Number(tube.lastReynolds.toFixed(3)),
        velumArea: Number(ctrl.velumArea.toFixed(3)),
        effTractCm: Number(res.effTractCm.toFixed(2)),
        aCT: Number(tube.regState.aCT.toFixed(3)),
        aTA: Number(tube.regState.aTA.toFixed(3)),
        register: tube.regState.registerLabel,
        areas: Array.from(tube.areas, v => Number(v.toFixed(3))),
        pressure: Array.from(pProf, v => Number(v.toFixed(4)))
      });
      nextTelemTime += 0.008;
    }

    while (outIdx < totalSamples) {
      const tOut = outIdx / sampleRate;
      if (tOut > simTime) break;
      const frac = simTime > prevSimTime ? (tOut - prevSimTime) / (simTime - prevSimTime) : 1.0;
      pcm[outIdx] = prevSample + (aaSample - prevSample) * clamp(frac, 0.0, 1.0);
      outIdx++;
    }
    prevSample = aaSample;
  }

  // DC block + gentle syllable-level loudness contour alignment (~25ms window) + mastering limiter
  let dcX = 0.0, dcY = 0.0;
  const rDc = 1.0 - (2.0 * Math.PI * 22.0) / sampleRate;
  for (let i = 0; i < totalSamples; i++) {
    const x = pcm[i];
    const y = x - dcX + rDc * dcY;
    dcX = x; dcY = y;
    pcm[i] = y;
  }

  // Soft prosodic loudness envelope alignment so quiet whispers/consonants & loud vowels keep natural phrasing
  const blockLen = Math.round(0.020 * sampleRate);
  let smoothGain = 1.0;
  for (let i0 = 0; i0 < totalSamples; i0 += blockLen) {
    const i1 = Math.min(totalSamples, i0 + blockLen);
    let sq = 0.0;
    for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
    const localRms = Math.sqrt(sq / Math.max(1, i1 - i0));
    const tMid = ((i0 + i1) * 0.5) / sampleRate;
    const fIdx = clamp(Math.floor(tMid / hopSec), 0, nFrames - 1);
    const targetRms = motion.frames[fIdx].rmsEnv * 0.22;
    const rawGain = localRms > 1e-4 ? clamp(targetRms / localRms, 0.15, 16.0) : (targetRms < 0.005 ? 0.0 : 1.0);
    for (let i = i0; i < i1; i++) {
      smoothGain += (rawGain - smoothGain) * 0.006;
      pcm[i] *= smoothGain;
    }
  }

  let peak = 1e-6;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-4) {
    const normG = clamp(0.68 / peak, 0.2, 12.0);
    for (let i = 0; i < totalSamples; i++) pcm[i] *= normG;
  }
  applyMasteringSoftLimiter(pcm, sampleRate, 0.91);

  return {
    pcm,
    sampleRate,
    targetTractCm,
    pitchShiftSemi: opts.pitchShiftSemi ?? 0.0,
    motion,
    telemetry,
    wavBytes: encodeRiffWav16(pcm, sampleRate)
  };
}

/**
 * End-to-End Inverse Acoustics WTW (`WAV -> 24-Cell Vocal Tract Motion -> Air Tracer Physical WAV`)
 * Also computes perceptual 28-ERB envelope cosine similarity & F0 contour correlation!
 */
export function inverseAirTraceWavToWav(wavOrPcm, sampleRateOpt = 24000, opts = {}) {
  let srcPcm, srcSr;
  if (wavOrPcm instanceof Uint8Array || wavOrPcm instanceof ArrayBuffer) {
    const dec = decodeRiffWav(wavOrPcm);
    srcPcm = dec.pcm;
    srcSr = dec.sr;
  } else {
    srcPcm = wavOrPcm;
    srcSr = sampleRateOpt;
  }

  const motion = invertWavToVocalTract(srcPcm, srcSr, opts);
  const retraced = retraceVocalTractMotion(motion, { ...opts, sampleRate: srcSr });

  // Measure ERB spectral envelope correlation & pitch contour correlation on unshifted WTW
  const srcKoe = parseKoeBytes(encodeWavToKoe(srcPcm, srcSr));
  const outKoe = parseKoeBytes(encodeWavToKoe(retraced.pcm, retraced.sampleRate));
  const nCmp = Math.min(srcKoe.frames.length, outKoe.frames.length);

  let envCosAcc = 0.0, envCount = 0;
  let f0ErrSemiAcc = 0.0, f0Count = 0;
  const shiftSemi = opts.pitchShiftSemi ?? 0.0;

  for (let k = 0; k < nCmp; k++) {
    const sf = srcKoe.frames[k];
    const of = outKoe.frames[k];
    // Compare total perceptual ERB shape (mean-centered dB across 28 bands when voiced, or 12 air bands when whisper)
    if (sf.f0 > 55 && of.f0 > 55) {
      let sm = 0, om = 0;
      for (let b = 0; b < 28; b++) { sm += sf.voicedDb[b]; om += of.voicedDb[b]; }
      sm /= 28; om /= 28;
      let dot = 0, ns = 0, no = 0;
      for (let b = 0; b < 28; b++) {
        const ds = sf.voicedDb[b] - sm;
        const do_ = of.voicedDb[b] - om;
        dot += ds * do_; ns += ds * ds; no += do_ * do_;
      }
      if (ns > 1e-6 && no > 1e-6) {
        envCosAcc += dot / Math.sqrt(ns * no);
        envCount++;
      }
      const expectedF0 = sf.f0 * Math.pow(2.0, shiftSemi / 12.0);
      f0ErrSemiAcc += Math.abs(12.0 * Math.log2(of.f0 / expectedF0));
      f0Count++;
    } else if (motion.anatomy.isWhisper) {
      let sm = 0, om = 0;
      for (let b = 0; b < 12; b++) { sm += sf.airBinDb[b]; om += of.airBinDb[b]; }
      sm /= 12; om /= 12;
      let dot = 0, ns = 0, no = 0;
      for (let b = 0; b < 12; b++) {
        const ds = sf.airBinDb[b] - sm;
        const do_ = of.airBinDb[b] - om;
        dot += ds * do_; ns += ds * ds; no += do_ * do_;
      }
      if (ns > 1e-6 && no > 1e-6) {
        envCosAcc += dot / Math.sqrt(ns * no);
        envCount++;
      }
    }
  }

  return {
    ...retraced,
    metrics: {
      estimatedTractCm: motion.anatomy.estimatedTractCm,
      targetTractCm: retraced.targetTractCm,
      medianF0Hz: motion.anatomy.medianF0Hz,
      isWhisper: motion.anatomy.isWhisper,
      erbShapeCorrelation: Number((envCount > 0 ? envCosAcc / envCount : 0.0).toFixed(3)),
      meanPitchErrorSemi: Number((f0Count > 0 ? f0ErrSemiAcc / f0Count : 0.0).toFixed(2))
    }
  };
}
