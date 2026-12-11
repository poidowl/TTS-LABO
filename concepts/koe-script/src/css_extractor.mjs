/**
 * css_extractor.mjs — .wav / .koe から「声の CSS (@voice)」エキスを逆抽出するアナライザ
 * 100% clean-room pure JavaScript, zero dependencies, 0 KB external audio.
 *
 * Distills raw waveform / KOE1 voice-space trajectories into human- & LLM-editable
 * @voice { pitch; tract; voicing; silk; breath; shimmer; mora; pause-comma; pause-period; swing; hari; tail; vibrato; }
 * declarations — keeping zero recorded waveform bytes.
 */

import {
  N_VOICED_ERB,
  N_AIR_ERB,
  VOICED_ERB_GRID,
  VOICED_HZ_GRID,
  hzToErb,
  encodeWavToKoe,
  parseKoeBytes
} from './koe_codec.mjs';

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0.0;
  const pos = clamp(p, 0.0, 1.0) * (sortedArr.length - 1);
  const i0 = Math.floor(pos);
  const fr = pos - i0;
  return i0 >= sortedArr.length - 1
    ? sortedArr[sortedArr.length - 1]
    : sortedArr[i0] * (1.0 - fr) + sortedArr[i0 + 1] * fr;
}

export function extractVoiceCssFromKoe(koeBytes, voiceName = 'extracted') {
  const safeId = String(voiceName || 'extracted').replace(/[^a-zA-Z0-9_-]/g, '_') || 'extracted';
  const meta = parseKoeBytes(koeBytes);
  const { frames, nFrames, hop, sr } = meta;
  if (nFrames < 3) {
    throw new Error(`Cannot extract Voice CSS: .koe stream has too few frames (${nFrames})`);
  }
  const frameMs = (hop / sr) * 1000.0;

  // 1. De-glitch isolated 1-frame pitch spikes & detect active speech vs voiced frames
  const cleanF0 = new Float64Array(nFrames);
  for (let k = 0; k < nFrames; k++) cleanF0[k] = frames[k].f0;
  for (let k = 1; k < nFrames - 1; k++) {
    if (cleanF0[k] > 0 && cleanF0[k - 1] > 0 && cleanF0[k + 1] > 0) {
      const ref = 0.5 * (cleanF0[k - 1] + cleanF0[k + 1]);
      if (Math.abs(Math.log2(cleanF0[k] / ref)) > 0.45) cleanF0[k] = ref;
    } else if (cleanF0[k] > 0 && cleanF0[k - 1] === 0 && cleanF0[k + 1] === 0) {
      cleanF0[k] = 0.0;
    }
  }
  const rawVoicedF0 = [];
  for (let k = 0; k < nFrames; k++) {
    if (cleanF0[k] >= 60.0 && cleanF0[k] <= 720.0) rawVoicedF0.push(cleanF0[k]);
  }
  if (rawVoicedF0.length >= 6) {
    rawVoicedF0.sort((a, b) => a - b);
    const medRawF0 = rawVoicedF0[rawVoicedF0.length >> 1];
    for (let k = 0; k < nFrames; k++) {
      if (cleanF0[k] > medRawF0 * 1.54 && cleanF0[k] < medRawF0 * 2.36) {
        cleanF0[k] *= 0.5;
      }
    }
  }

  const frameEnergyDb = new Float64Array(nFrames);
  let globalPeakDb = -95.0;
  for (let k = 0; k < nFrames; k++) {
    const fr = frames[k];
    let vMax = -95.0;
    if (cleanF0[k] > 0) {
      for (let b = 2; b < 18; b++) if (fr.voicedDb[b] > vMax) vMax = fr.voicedDb[b];
    }
    let aMax = -95.0;
    for (let b = 2; b < N_AIR_ERB; b++) if (fr.airBinDb[b] + 15.0 > aMax) aMax = fr.airBinDb[b] + 15.0;
    const eDb = Math.max(vMax, aMax);
    frameEnergyDb[k] = eDb;
    if (eDb > globalPeakDb) globalPeakDb = eDb;
  }

  const activeThresholdDb = Math.max(-68.0, globalPeakDb - 25.0);
  let activeCount = 0;
  const voicedIndices = [];
  for (let k = 0; k < nFrames; k++) {
    const isActive = cleanF0[k] > 0 || frameEnergyDb[k] > activeThresholdDb;
    if (isActive) activeCount++;
    if (cleanF0[k] >= 60.0 && cleanF0[k] <= 720.0 && frameEnergyDb[k] > activeThresholdDb - 5.0) {
      voicedIndices.push(k);
    }
  }

  if (globalPeakDb <= -76.0 || activeCount < 3) {
    throw new Error('Cannot extract Voice CSS from silent or near-silent audio stream');
  }
  const voicedRatio = voicedIndices.length / Math.max(1, activeCount);
  const isWhisper = voicedIndices.length < 4 || voicedRatio < 0.16;

  // 2. Pitch (Hz) & Intonation Swing (st) — filter out 20ms consonantal onset micro-kicks via 3-frame median
  let pitchHz = 260.0;
  let swingSemi = 3.0;
  if (!isWhisper) {
    const smoothVoicedF0 = [];
    for (let idx = 0; idx < voicedIndices.length; idx++) {
      const k = voicedIndices[idx];
      if (k > 0 && k < nFrames - 1 && cleanF0[k - 1] > 0 && cleanF0[k + 1] > 0) {
        const a = cleanF0[k - 1], b = cleanF0[k], c = cleanF0[k + 1];
        smoothVoicedF0.push(a < b ? (b < c ? b : Math.max(a, c)) : (a < c ? a : Math.max(b, c)));
      } else {
        smoothVoicedF0.push(cleanF0[k]);
      }
    }
    const sortedF0 = [...smoothVoicedF0].sort((a, b) => a - b);
    pitchHz = clamp(percentile(sortedF0, 0.48), 70.0, 620.0);
    const f0Lo = Math.max(55.0, percentile(sortedF0, 0.10));
    const f0Hi = Math.max(f0Lo, percentile(sortedF0, 0.90));
    const rawSwing = 12.0 * Math.log2(f0Hi / f0Lo);
    swingSemi = clamp(rawSwing < 1.35 ? rawSwing * 0.45 : rawSwing * 0.96, 0.2, 15.0);
  }

  // 3. Vocal Tract Scale (erb), Silk (dB), Breath (0..1), Voicing (0..1), Shimmer, Effort-Coupled Hari (dB)
  let tractErb = 0.60;
  let silkDb = 2.0;
  let breath = isWhisper ? 0.88 : 0.14;
  let voicing = isWhisper ? 0.0 : 0.96;
  let shimmer = 0.04;
  let hariDb = 7.5;

  if (!isWhisper) {
    const normSpec = new Float64Array(N_VOICED_ERB);
    const shims = [];
    const frameEfforts = [];
    const frameTilts = [];
    let breathDiffAcc = 0.0;

    for (const k of voicedIndices) {
      const fr = frames[k];
      let pk = -95.0;
      for (let b = 2; b < 15; b++) if (fr.voicedDb[b] > pk) pk = fr.voicedDb[b];
      for (let b = 0; b < N_VOICED_ERB; b++) {
        normSpec[b] += (fr.voicedDb[b] - pk) / voicedIndices.length;
      }
      shims.push(fr.shimmer);

      // Effort-coupled Hari measurement: compare 1.3..3.5 kHz average against H1 across loud/high vs soft/low frames!
      const h1 = Math.max(fr.voicedDb[2], fr.voicedDb[3], fr.voicedDb[4], fr.voicedDb[5]);
      let midAvg = 0.0;
      for (let b = 12; b <= 19; b++) midAvg += fr.voicedDb[b] / 8.0;
      const effScore = (pk - globalPeakDb) / 16.0 + 0.8 * Math.log2(cleanF0[k] / pitchHz);
      frameEfforts.push(effScore);
      frameTilts.push(midAvg - h1);

      let airMid = 0.0;
      for (let b = 3; b <= 8; b++) airMid += fr.airBinDb[b] / 6.0;
      breathDiffAcc += (airMid - pk) / voicedIndices.length;
    }

    shims.sort((a, b) => a - b);
    // Note: continuous harmonic synthesis naturally yields ~0.04 baseline cycle amplitude slope on glides
    const rawShim = percentile(shims, 0.45);
    shimmer = swingSemi < 1.0 && rawShim < 0.055 ? 0.0 : clamp(rawShim, 0.0, 0.42);

    // Compute Hari adduction swing from 1.3-3.5 kHz dynamic spread gated by F0/energy expressiveness
    if (frameTilts.length >= 6) {
      const sortedTilts = [...frameTilts].sort((a, b) => a - b);
      const tiltSpread = percentile(sortedTilts, 0.88) - percentile(sortedTilts, 0.12);
      const exprGate = clamp(swingSemi / 3.2, 0.15, 1.0);
      hariDb = clamp(1.2 + tiltSpread * 0.62 * exprGate, 1.2, 12.5);
    }

    // De-tilt normSpec by natural -10.5 dB/oct glottal roll-off
    const detilted = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) {
      const f = VOICED_HZ_GRID[b];
      const expectedSlope = -10.5 * Math.log2(Math.max(140.0, f) / Math.max(140.0, pitchHz));
      detilted[b] = normSpec[b] - expectedSlope;
    }

    let numE = 0.0, denE = 1e-9;
    for (let b = 12; b <= 19; b++) {
      const w = Math.pow(10.0, clamp(detilted[b] + 22.0, -20.0, 35.0) / 11.0);
      numE += VOICED_ERB_GRID[b] * w;
      denE += w;
    }
    const centroidErb = numE / denE;
    const neutralErb = hzToErb(2560.0);
    const f0PriorErb = 1.38 * Math.log2(pitchHz / 196.0);
    tractErb = clamp(1.05 * (centroidErb - neutralErb) + 1.08 * f0PriorErb - 0.42, -2.4, 2.8);

    // Piriform silk ridge: 3.0..4.2 kHz (bands 18..20) relative to 1.4..2.7 kHz (bands 13..17)
    const midRef = (detilted[13] + detilted[14] + detilted[15] + detilted[16] + detilted[17]) / 5.0;
    const hiRef = (detilted[18] + detilted[19] + detilted[20]) / 3.0;
    silkDb = clamp((hiRef - midRef - 2.2) * 1.15, -11.0, 11.0);

    breath = clamp(0.14 * Math.pow(10.0, (breathDiffAcc + 27.5) / 14.0), 0.02, 0.72);
    voicing = clamp(0.99 - 0.22 * breath - 0.25 * shimmer, 0.65, 0.99);
  } else {
    let numE = 0.0, denE = 1e-9;
    for (let k = 0; k < nFrames; k++) {
      if (frameEnergyDb[k] <= activeThresholdDb) continue;
      for (let b = 4; b <= 9; b++) {
        const w = Math.pow(10.0, clamp(frames[k].airBinDb[b] + 65.0, -10.0, 40.0) / 14.0);
        numE += (14.0 + b * 2.1) * w;
        denE += w;
      }
    }
    tractErb = denE > 1e-6 ? clamp((numE / denE) - 26.7, -1.5, 2.4) : 1.4;
    pitchHz = Math.round(205.0 * Math.pow(2.0, 0.35 * tractErb));
  }

  // 4. Rhythm Habits: mora (ms), pause-comma (P25 short internal pause), pause-period (P80 long pause)
  const smoothEnv = new Float64Array(nFrames);
  for (let k = 0; k < nFrames; k++) {
    let acc = 0.0, ws = 0.0;
    for (let d = -2; d <= 2; d++) {
      const idx = clamp(k + d, 0, nFrames - 1);
      const w = 3 - Math.abs(d);
      acc += frameEnergyDb[idx] * w;
      ws += w;
    }
    smoothEnv[k] = acc / ws;
  }

  const islands = [];
  let inIsl = false, islStart = 0;
  for (let k = 0; k < nFrames; k++) {
    const on = smoothEnv[k] > activeThresholdDb;
    if (on && !inIsl) { inIsl = true; islStart = k; }
    else if (!on && inIsl) {
      inIsl = false;
      if ((k - islStart) * frameMs >= 55.0) islands.push([islStart, k]);
    }
  }
  if (inIsl && (nFrames - islStart) * frameMs >= 55.0) islands.push([islStart, nFrames]);

  let totalSpeechMs = 0.0;
  let estMoraCount = 0;
  for (const [s, e] of islands) {
    const durMs = (e - s) * frameMs;
    totalSpeechMs += durMs;
    let lastPeakK = s - 8;
    let peaks = 0;
    for (let k = s + 1; k < e - 1; k++) {
      if (
        k - lastPeakK >= Math.round(75.0 / frameMs) &&
        smoothEnv[k] >= smoothEnv[k - 1] &&
        smoothEnv[k] >= smoothEnv[k + 1] &&
        smoothEnv[k] > activeThresholdDb + 3.0
      ) {
        peaks++;
        lastPeakK = k;
      }
    }
    const minMorasByDur = Math.max(1, Math.round(durMs / 170.0));
    estMoraCount += Math.max(peaks, minMorasByDur, 1);
  }
  const moraMs = Math.round(clamp(estMoraCount > 0 ? (totalSpeechMs / estMoraCount) * 1.05 : 126.0, 82.0, 195.0));

  const internalGapsMs = [];
  for (let i = 0; i < islands.length - 1; i++) {
    const gapMs = (islands[i + 1][0] - islands[i][1]) * frameMs;
    if (gapMs >= 75.0 && gapMs <= 800.0) internalGapsMs.push(gapMs);
  }
  internalGapsMs.sort((a, b) => a - b);
  const pauseCommaMs = Math.round(
    internalGapsMs.length > 0
      ? clamp(percentile(internalGapsMs, 0.25) * 0.78, 85.0, 380.0)
      : clamp(moraMs * 1.28, 100.0, 300.0)
  );
  const pausePeriodMs = Math.round(
    internalGapsMs.length >= 2
      ? clamp(percentile(internalGapsMs, 0.82) * 0.85, pauseCommaMs + 45.0, 620.0)
      : clamp(pauseCommaMs * 1.72, 160.0, 620.0)
  );

  // 5. Tail Habit ('flat' | 'bounce' | 'sigh' | 'natural') & Vibrato
  let tail = 'natural';
  if (!isWhisper && swingSemi < 1.1) {
    tail = 'flat';
  } else if (isWhisper) {
    tail = 'sigh';
  } else if (islands.length > 0) {
    // Merge intra-phrase voiceless obstruent closures (< 75ms) into breath-phrase spans
    const phraseIslands = [];
    for (const [s, e] of islands) {
      if (phraseIslands.length > 0 && (s - phraseIslands[phraseIslands.length - 1][1]) * frameMs < 75.0) {
        phraseIslands[phraseIslands.length - 1][1] = e;
      } else {
        phraseIslands.push([s, e]);
      }
    }
    let bounceVotes = 0, sighVotes = 0;
    for (const [s, e] of phraseIslands) {
      const vIsl = [];
      for (let k = s; k < e; k++) if (cleanF0[k] > 0) vIsl.push(k);
      if (vIsl.length < 10) continue;
      // Inspect final mora pitch inflection in Hz (excluding last release frame)
      const nV = vIsl.length;
      const fPre = cleanF0[vIsl[Math.max(0, nV - 10)]];
      const fNeck = Math.min(fPre, cleanF0[vIsl[Math.max(0, nV - 8)]], cleanF0[vIsl[Math.max(0, nV - 7)]]);
      const fPeak = Math.max(cleanF0[vIsl[nV - 3]], cleanF0[vIsl[nV - 4]], cleanF0[vIsl[nV - 5]]);
      const fEnd = cleanF0[vIsl[nV - 2]];
      const humpSemi = 12.0 * Math.log2(fPeak / fNeck);
      const dropSemi = 12.0 * Math.log2(fEnd / fPre);
      if (humpSemi > 0.45) bounceVotes++;
      else if (dropSemi < -1.15) sighVotes++;
    }
    if (bounceVotes > 0 && bounceVotes >= sighVotes) tail = 'bounce';
    else if (sighVotes > 0) tail = 'sigh';
  }

  let vibRateHz = 5.2, vibDepthSemi = 0.20;
  if (tail === 'flat') {
    vibRateHz = 0.0;
    vibDepthSemi = 0.0;
  } else if (!isWhisper) {
    let bestRun = [], curRun = [];
    for (let k = 0; k < nFrames; k++) {
      if (cleanF0[k] > 0) curRun.push(cleanF0[k]);
      else {
        if (curRun.length > bestRun.length) bestRun = curRun;
        curRun = [];
      }
    }
    if (curRun.length > bestRun.length) bestRun = curRun;
    if (bestRun.length >= 18) {
      const semiArr = bestRun.map(f => 12.0 * Math.log2(f / pitchHz));
      const hp = new Float64Array(semiArr.length);
      for (let i = 0; i < semiArr.length; i++) {
        let s = 0, c = 0;
        for (let d = -5; d <= 5; d++) {
          const j = i + d;
          if (j >= 0 && j < semiArr.length) { s += semiArr[j]; c++; }
        }
        hp[i] = semiArr[i] - s / c;
      }
      const trim = hp.subarray(3, hp.length - 3);
      let sq = 0.0, zc = 0;
      for (let i = 0; i < trim.length; i++) {
        sq += trim[i] * trim[i];
        if (i > 0 && ((trim[i - 1] < 0 && trim[i] >= 0) || (trim[i - 1] >= 0 && trim[i] < 0))) zc++;
      }
      const rmsSt = Math.sqrt(sq / Math.max(1, trim.length));
      const durSec = (trim.length * frameMs) / 1000.0;
      const estRate = (0.5 * zc) / Math.max(0.05, durSec);
      if (estRate >= 3.2 && estRate <= 8.8 && rmsSt >= 0.06) {
        vibRateHz = +clamp(estRate, 3.5, 8.5).toFixed(1);
        vibDepthSemi = +clamp(rmsSt * 1.414, 0.10, 1.20).toFixed(2);
      }
    }
  }

  const profile = {
    id: safeId,
    pitchHz: Math.round(pitchHz),
    tractErb: +tractErb.toFixed(2),
    voicing: +voicing.toFixed(2),
    silkDb: +silkDb.toFixed(1),
    breath: +breath.toFixed(2),
    shimmer: +shimmer.toFixed(3),
    moraMs,
    pauseCommaMs,
    pausePeriodMs,
    swingSemi: +swingSemi.toFixed(1),
    hariDb: +hariDb.toFixed(1),
    tail,
    vibRateHz,
    vibDepthSemi
  };

  return {
    profile,
    cssText: formatVoiceCssBlock(profile),
    stats: {
      durationSec: +((nFrames * hop) / sr).toFixed(2),
      activeFrames: activeCount,
      voicedFrames: voicedIndices.length,
      islandsCount: islands.length
    }
  };
}

export function formatVoiceCssBlock(p) {
  const sign = v => (v > 0 ? `+${v}` : `${v}`);
  return [
    `@voice ${p.id} {`,
    `  pitch: ${p.pitchHz}Hz;`,
    `  tract: ${sign(p.tractErb)}erb;`,
    `  voicing: ${p.voicing};`,
    `  silk: ${sign(p.silkDb)}dB;`,
    `  breath: ${p.breath};`,
    `  shimmer: ${p.shimmer};`,
    `  mora: ${p.moraMs}ms;`,
    `  pause-comma: ${p.pauseCommaMs}ms;`,
    `  pause-period: ${p.pausePeriodMs}ms;`,
    `  swing: ${p.swingSemi}st;`,
    `  hari: ${p.hariDb}dB;`,
    `  tail: ${p.tail};`,
    `  vibrato: ${p.vibRateHz}Hz ${p.vibDepthSemi}st;`,
    `}`
  ].join('\n');
}

export function extractVoiceCssFromWav(pcm, sr, voiceName = 'extracted') {
  if (!pcm || (!(pcm instanceof Float32Array) && !(pcm instanceof Float64Array) && !Array.isArray(pcm)) || pcm.length === 0) {
    throw new Error('Invalid or empty PCM buffer for Voice CSS extraction');
  }
  if (!Number.isFinite(sr) || sr < 4000 || sr > 192000) {
    throw new Error(`Invalid sampleRate for Voice CSS extraction: ${sr}`);
  }
  if (pcm.length < Math.round(sr * 0.05)) {
    throw new Error('Audio buffer too short (< 50 ms) for Voice CSS extraction');
  }
  let peak = 0.0, sumSq = 0.0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    if (!Number.isFinite(v)) throw new Error('PCM buffer contains NaN or Infinity samples');
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / pcm.length);
  if (peak < 1e-4 || rms < 3e-5) {
    throw new Error('Cannot extract Voice CSS from silent audio buffer');
  }
  const f32 = pcm instanceof Float32Array ? pcm : Float32Array.from(pcm);
  const koe = encodeWavToKoe(f32, sr);
  return extractVoiceCssFromKoe(koe, voiceName);
}
