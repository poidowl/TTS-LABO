/**
 * test/ear_broadcast_blindspots.test.mjs — Pure 1D-Waveform Broadcast & Manifold Ear Tests (Blindspots 15–18)
 *
 * Verifies that Core holds strictly "LLMの耳" (perceptual 1D-waveform audition):
 *   - Blindspot 15 (`H27-v1` vs `H27-v0`): 48 kHz lab vs 24 kHz halfband broadcast survival
 *     (`/s, ts/` alveolar Nyquist collapse & decimation glitch detection vs stride-aliasing `H27-v0`).
 *   - Blindspot 16 (`H28-v1` vs `H28-v0`): Contiguous-voiced pitch-floor octave-fold yodel (`216->214->428 Hz`)
 *     & 48-band independent box-clamp two-tongue chimera vowel (`/a/` F1 + `/i/` F2/F3 over mid trough).
 *   - Blindspot 17 (`H29-v1` vs `H29-v0`): Per-utterance auto-normalization dialogue loudness erasure
 *     & breathy whisper close-mic hiss blast under K-weighted active-speech gating.
 *   - Blindspot 18 (`H30-v1` vs `H30-v0a`/`H30-v0b`): Spectral Apparition / Haunted-Voice 1D-waveform Ear
 *     (frozen quadratic Schroeder phase ocarina ghost, mid-formant random-phase mist apparition &
 *     theremin overdamped pitch monorail, with zero false alarms across Core clean & husky voices).
 *   - CLI `--gate --air-24k` 13-gate on-air audit & `--apparition` single-axis CLI audit.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runEngine } from "../cli.mjs";
import {
  AUTOPILOT_CORPUS,
  auditDialogueLoudnessDynamics,
  auditOctaveYodelAndBoxChimera,
  auditOnAir24kSurvival,
  auditSpectralApparition1D,
  createSameMaeDecoyPair,
  decimate48kTo24kAir,
  encodeWav,
  evaluateBroadcastAirGate,
  evaluateCoreBlindspots,
  falsifiedEarBlindspotVariants,
} from "../src/index.mjs";

test("Blindspot 15 (H27-v1 vs H27-v0): catches ultrasonic-only /s/ collapse at 24 kHz air while exposing H27-v0 stride aliasing", () => {
  const sr = 48000;
  const durSec = 0.36;
  const n = Math.round(sr * durSec);
  const ultrasonicSibilantDecoy = new Float32Array(n);

  // Build 120 ms ultrasonic-only /s/ (14.2–17.2 kHz, zero 4–10 kHz ridge) followed by 240 ms /a/ vowel (240 Hz)
  const split = Math.round(0.12 * sr);
  for (let i = 0; i < split; i++) {
    const t = i / sr;
    const env = Math.sin((Math.PI * i) / split);
    ultrasonicSibilantDecoy[i] =
      0.22 *
      env *
      (Math.sin(2 * Math.PI * 14600 * t) +
        0.85 * Math.sin(2 * Math.PI * 15900 * t + 0.7) +
        0.7 * Math.sin(2 * Math.PI * 17100 * t + 1.4));
  }
  for (let i = split; i < n; i++) {
    const t = i / sr;
    const f0 = 240;
    ultrasonicSibilantDecoy[i] =
      0.28 * Math.sin(2 * Math.PI * f0 * t) +
      0.20 * Math.sin(2 * Math.PI * 3 * f0 * t) +
      0.14 * Math.sin(2 * Math.PI * 5 * f0 * t);
  }

  // Self-falsified H27-v0 (unfiltered stride decimation) aliases 14.6–17.1 kHz into 6.9–9.4 kHz!
  const v0Air = falsifiedEarBlindspotVariants.H27_v0_unfilteredStrideDecimate24k(
    ultrasonicSibilantDecoy,
    sr
  );
  const v1Air = decimate48kTo24kAir(ultrasonicSibilantDecoy, sr);
  const sibEnd24 = Math.floor(split / 2);
  let eV0 = 0;
  let eV1 = 0;
  for (let i = 8; i < sibEnd24 - 8; i++) {
    eV0 += v0Air.samples24k[i] * v0Air.samples24k[i];
    eV1 += v1Air.samples24k[i] * v1Air.samples24k[i];
  }
  const aliasHallucinationDb = 10 * Math.log10((eV0 + 1e-12) / (eV1 + 1e-12));
  assert.ok(
    aliasHallucinationDb > 20.0,
    `expected unfiltered H27-v0 stride decimation to hallucinate >20 dB aliased sibilant energy, got ${aliasHallucinationDb.toFixed(2)} dB`
  );

  // H27-v1 catches the on-air alveolar sibilant collapse
  const auditDecoy = auditOnAir24kSurvival(ultrasonicSibilantDecoy, sr);
  assert.equal(auditDecoy.pass, false);
  assert.ok(auditDecoy.reasons.includes("sibilant_24k_nyquist_alveolar_collapse"));
  assert.ok(auditDecoy.collapsedAlveolarFrames >= 2);
  assert.ok(auditDecoy.maxSibilantAirLossDb >= 15.0);

  // Real Full-Ear synthesis survives 24 kHz halfband broadcast cleanly across all 13 on-air gates
  const phrase = "ちょっときいて、あさひがしずかにうみをてらす。";
  const real = runEngine("tsuya_synergy", phrase);
  const auditReal = auditOnAir24kSurvival(real.samples, real.sr);
  assert.equal(auditReal.pass, true);
  assert.equal(auditReal.collapsedAlveolarFrames, 0);

  const gate13 = evaluateBroadcastAirGate(real.samples, real.sr, phrase);
  assert.equal(gate13.passed, true, `expected 13/13 24kHz broadcast gate pass, failed: ${gate13.failedIds}`);
  assert.equal(gate13.totalChecks, 13);
  assert.equal(gate13.passedCount, 13);
});

test("Blindspot 16 (H28-v1 vs H28-v0): catches pitch-floor octave-fold yodel & two-tongue box chimera without post-pause false alarms", () => {
  const sr = 48000;

  // 1. Construct `while (f < 215) f *= 2` pitch-floor octave-fold yodel inside continuous steady voicing:
  //    222 Hz -> 216 Hz -> 213 Hz folded to 426 Hz (+12 st!) with continuous phase and amplitude
  const nYodel = Math.round(sr * 0.32);
  const yodelPcm = new Float32Array(nYodel);
  let phase = 0;
  for (let i = 0; i < nYodel; i++) {
    const t = i / sr;
    const rawF0 = 222 - 18 * (t / 0.32);
    const foldedF0 = rawF0 < 215 ? rawF0 * 2 : rawF0;
    phase += (2 * Math.PI * foldedF0) / sr;
    yodelPcm[i] =
      0.30 * Math.sin(phase) +
      0.16 * Math.sin(2 * phase) +
      0.09 * Math.sin(3 * phase) +
      0.05 * Math.sin(4 * phase);
  }
  const repYodel = auditOctaveYodelAndBoxChimera(yodelPcm, sr);
  assert.equal(repYodel.pass, false);
  assert.ok(repYodel.reasons.includes("voiced_octave_fold_yodel_jump"));
  assert.ok(repYodel.maxContiguousVoicedJumpSt >= 10.5);

  // 2. Natural Japanese post-pause phrase pitch reset (195 Hz phrase end -> 110 ms breath pause -> 330 Hz new phrase)
  //    Self-falsified H28-v0 false-alarms (+9.1 st), whereas H28-v1 passes cleanly!
  const nReset = Math.round(sr * 0.42);
  const resetPcm = new Float32Array(nReset);
  let ph2 = 0;
  for (let i = 0; i < nReset; i++) {
    const t = i / sr;
    if (t < 0.15) {
      const env = t > 0.13 ? (0.15 - t) / 0.02 : 1.0;
      ph2 += (2 * Math.PI * 195) / sr;
      resetPcm[i] = env * (0.28 * Math.sin(ph2) + 0.14 * Math.sin(2 * ph2) + 0.07 * Math.sin(3 * ph2));
    } else if (t >= 0.26) {
      const env = t < 0.28 ? (t - 0.26) / 0.02 : 1.0;
      ph2 += (2 * Math.PI * 330) / sr;
      resetPcm[i] = env * (0.28 * Math.sin(ph2) + 0.14 * Math.sin(2 * ph2) + 0.07 * Math.sin(3 * ph2));
    }
  }
  const v0Reset = falsifiedEarBlindspotVariants.H28_v0_ungatedWholeTracePitchJump(resetPcm, sr);
  assert.equal(v0Reset.pass, false, "expected ungated H28-v0 to false-alarm across natural breath pause reset");

  const v1Reset = auditOctaveYodelAndBoxChimera(resetPcm, sr);
  assert.equal(v1Reset.pass, true, `expected H28-v1 to exempt post-pause reset, got ${v1Reset.reasons}`);

  // Also verify H28-v0 false-alarms on real speech while H28-v1 stays 100% clean
  const realSpeech = runEngine("tsuya_synergy", "ちょっときいて、あさひがしずかにうみをてらす。");
  const v0Real = falsifiedEarBlindspotVariants.H28_v0_ungatedWholeTracePitchJump(realSpeech.samples, realSpeech.sr);
  const v1Real = auditOctaveYodelAndBoxChimera(realSpeech.samples, realSpeech.sr);
  assert.equal(v0Real.pass, false);
  assert.equal(v1Real.pass, true);

  // 3. 48-Band Box-Clamp Two-Tongue Chimera Vowel:
  //    Simultaneous open-pharynx `/a/` F1 (900 Hz) AND high-palatal `/i/` F2/F3 (3000–3300 Hz)
  //    with deep mid-cavity trough (1350–2050 Hz suppressed to -38 dB)
  const nChim = Math.round(sr * 0.20);
  const chimeraPcm = new Float32Array(nChim);
  const f0c = 300;
  for (let i = 0; i < nChim; i++) {
    const t = i / sr;
    chimeraPcm[i] =
      0.10 * Math.sin(2 * Math.PI * f0c * t) + // 300 Hz H1
      0.04 * Math.sin(2 * Math.PI * 2 * f0c * t) + // 600 Hz H2
      0.34 * Math.sin(2 * Math.PI * 3 * f0c * t) + // 900 Hz open /a/ F1 peak
      0.006 * Math.sin(2 * Math.PI * 5 * f0c * t) + // 1500 Hz deep mid trough
      0.006 * Math.sin(2 * Math.PI * 6 * f0c * t) + // 1800 Hz deep mid trough
      0.26 * Math.sin(2 * Math.PI * 10 * f0c * t) + // 3000 Hz palatal /i/ F2/F3 peak
      0.22 * Math.sin(2 * Math.PI * 11 * f0c * t); // 3300 Hz palatal /i/ F3 peak
  }
  const repChimera = auditOctaveYodelAndBoxChimera(chimeraPcm, sr);
  assert.equal(repChimera.pass, false);
  assert.ok(repChimera.reasons.includes("impossible_two_tongue_chimera_vowel"));
  assert.ok(repChimera.maxChimeraRun >= 3);
});

test("Blindspot 17 (H29-v1 vs H29-v0): catches per-utterance autonorm quiet erasure & whisper hiss blast despite trailing silence", () => {
  const sr = 48000;
  const normal = runEngine("tsuya_synergy", "きょうも、きっと、うまくいくよ。").samples;

  // Build an intended QUIET line auto-normalized back to full peak (`0.78 / peak`) but padded with 70% trailing silence
  const activeLen = Math.min(normal.length, Math.round(sr * 0.9));
  const paddedLen = Math.round(activeLen * 3.4);
  const autonormQuietWithPause = new Float32Array(paddedLen);
  let pk = 1e-9;
  for (let i = 0; i < activeLen; i++) pk = Math.max(pk, Math.abs(normal[i]));
  for (let i = 0; i < activeLen; i++) autonormQuietWithPause[i] = normal[i] * (0.78 / pk);

  // Also scale normal to 0.78 peak (simulating `play(x)` normalizing every turn independently)
  const norm78 = new Float32Array(activeLen);
  for (let i = 0; i < activeLen; i++) norm78[i] = normal[i] * (0.78 / pk);

  // Self-falsified H29-v0 is fooled by the trailing silence into reporting >5.3 dB drop!
  const v0Quiet = falsifiedEarBlindspotVariants.H29_v0_ungatedWholeBufferRmsDelta(
    norm78,
    autonormQuietWithPause,
    { expectedMinDropDb: 5.0 }
  );
  assert.equal(v0Quiet.pass, true, "expected ungated H29-v0 to be fooled by trailing silence padding");

  // H29-v1 K-weighted active-speech gate exposes 0.0 dB loudness drop (`per_utterance_autonorm_quiet_erasure`)
  const v1Autonorm = auditDialogueLoudnessDynamics({
    normalPcm: norm78,
    quietPcm: autonormQuietWithPause,
    sr,
    expectedMinDropDb: 6.0,
  });
  assert.equal(v1Autonorm.pass, false);
  assert.ok(v1Autonorm.reasons.includes("per_utterance_autonorm_quiet_erasure"));
  assert.ok(Math.abs(v1Autonorm.activeLoudnessDropDb) < 1.0);

  // Auto-normalized breathy whisper blasts >3.2 kHz close-mic hiss louder than normal voiced speech
  const whisperBlast = new Float32Array(activeLen);
  let s = 20261218 >>> 0;
  let prev = 0;
  for (let i = 0; i < activeLen; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const white = s / 2147483648.0 - 1.0;
    const hp = white - prev;
    prev = white;
    whisperBlast[i] = 0.24 * hp + 0.05 * norm78[i];
  }
  const v1WhisperBlast = auditDialogueLoudnessDynamics({
    normalPcm: norm78,
    quietPcm: whisperBlast,
    sr,
    expectedMinDropDb: 6.0,
  });
  assert.equal(v1WhisperBlast.pass, false);
  assert.ok(v1WhisperBlast.reasons.includes("autonorm_whisper_close_mic_hiss_blast"));

  // Properly gain-staged quiet line (-9.5 dB = 0.335x) passes H29-v1 cleanly
  const trueQuiet = new Float32Array(paddedLen);
  for (let i = 0; i < activeLen; i++) trueQuiet[i] = norm78[i] * 0.335;
  const v1Proper = auditDialogueLoudnessDynamics({
    normalPcm: norm78,
    quietPcm: trueQuiet,
    sr,
    expectedMinDropDb: 6.0,
  });
  assert.equal(v1Proper.pass, true);
  assert.ok(v1Proper.activeLoudnessDropDb >= 8.5);
});

test("Blindspot 18 (H30-v1 vs H30-v0a/H30-v0b): catches Schroeder ocarina ghost, mid-formant mist & theremin monorail with zero Core false alarms", () => {
  const sr = 24000;
  const durSec = 0.56;
  const n = Math.round(sr * durSec);

  // Helper: synthesize 5-formant vowel sequence (/a/ -> /o/ -> /e/ -> /a/) with either:
  //   - haunted options: artificial Schroeder quadratic phase `pi*h*(h-1)/9`, monotone theremin F0 glide, or mid-band mist
  //   - physical default: LF + 5-formant minimum-phase group delay + crisp mora pitch steps + coherent harmonics
  function synthHauntedVsPhysical({ schroeder = false, midMist = false, theremin = false } = {}) {
    const out = new Float32Array(n);
    const vowels = [
      { f: [800, 1590, 2580, 3550, 4450], b: [165, 210, 240, 320, 420], targetSt: 10.5 }, // /a/
      { f: [480, 920, 2520, 3450, 4350], b: [140, 180, 230, 310, 400], targetSt: 14.8 }, // /o/
      { f: [510, 1980, 2680, 3620, 4500], b: [145, 200, 245, 320, 420], targetSt: 11.2 }, // /e/
      { f: [790, 1560, 2560, 3520, 4420], b: [165, 210, 240, 320, 420], targetSt: 13.8 }, // /a/
    ];
    let h1Phase = 0;
    let curSt = 8.5;
    let seed = 20261220 >>> 0;
    let lp30a = 0;
    let lp30b = 0;
    let lp30c = 0;
    let lp18a = 0;
    let lp18b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const seg = Math.min(3, Math.floor((t / durSec) * 4));
      const vw = vowels[seg];
      if (theremin) {
        // Overdamped monotone theremin pitch glide across +9.8 st (zero discrete mora inflection)
        curSt = 8.5 + 9.8 * (t / durSec);
      } else {
        // Crisp Japanese mora pitch step (~14 ms articulatory response)
        const aStep = 1 / (sr * 0.014);
        curSt += aStep * (vw.targetSt - curSt);
      }
      const f0 = 110 * Math.pow(2, curSt / 12);
      h1Phase += (2 * Math.PI * f0) / sr;

      let sample = 0;
      for (let h = 1; h <= 14; h++) {
        const fh = h * f0;
        if (fh > 0.44 * sr) break;
        if (midMist && h >= 9 && fh >= 1750 && fh <= 3300) continue;
        let trGain = 1.0;
        let minPhase = -0.5 * Math.PI - Math.atan(fh / 2600);
        for (let k = 0; k < 5; k++) {
          const r = fh / vw.f[k];
          const q = vw.b[k] / vw.f[k];
          trGain *= 1.0 / Math.hypot(1 - r * r, q * r);
          minPhase -= Math.atan2(q * r, 1 - r * r);
        }
        const amp = (1.0 / Math.pow(h, 1.05)) * Math.min(4.5, trGain * 0.35);
        const phi = schroeder ? (Math.PI * h * (h - 1)) / 9.0 : minPhase;
        sample += amp * Math.cos(h * h1Phase + phi);
      }
      if (midMist) {
        // Band-limited 1.8–3.0 kHz mid-formant mist (steep 3-pole LPF so >3.4 kHz stays quiet)
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = seed / 2147483648.0 - 1.0;
        lp30a += 0.46 * (white - lp30a);
        lp30b += 0.46 * (lp30a - lp30b);
        lp30c += 0.46 * (lp30b - lp30c);
        lp18a += 0.34 * (lp30c - lp18a);
        lp18b += 0.34 * (lp18a - lp18b);
        sample += 0.95 * (lp30c - lp18b);
      }
      out[i] = 0.22 * sample;
    }
    return out;
  }

  // 1. Artificial quadratic Schroeder phase dispersion (`pi*h*(h-1)/9`) -> caught (`chirpAbsMed ~ 0.698 rad, cv ~ 0.001`)
  const schroederOnly = synthHauntedVsPhysical({ schroeder: true, midMist: false, theremin: false });
  const repSch = auditSpectralApparition1D(schroederOnly, sr);
  assert.equal(repSch.pass, false);
  assert.deepEqual(repSch.reasons, ["schroeder_phase_ocarina_ghost"]);
  assert.ok(repSch.chirpAbsMed >= 0.65 && repSch.chirpFrozenCv <= 0.15);

  // 2. Mid-formant (1.15–3.4 kHz) harmonic dematerialization into random-phase mist -> caught (`midCohMed < 0.84`)
  const midMistOnly = synthHauntedVsPhysical({ schroeder: false, midMist: true, theremin: false });
  const repMist = auditSpectralApparition1D(midMistOnly, sr);
  assert.equal(repMist.pass, false);
  assert.ok(repMist.reasons.includes("mid_formant_mist_apparition"));
  assert.ok(repMist.midCohMed < 0.84);

  // 3. Overdamped theremin pitch monorail (continuous smooth glide without discrete mora steps) -> caught (`pitchCurveRatio < 0.22`)
  const thereminOnly = new Float32Array(n);
  let thPh = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f0 = 175 * Math.pow(315 / 175, t / durSec);
    thPh += (2 * Math.PI * f0) / sr;
    thereminOnly[i] =
      0.28 * Math.cos(thPh) +
      0.18 * Math.cos(2 * thPh - 0.7) +
      0.11 * Math.cos(3 * thPh - 1.5) +
      0.07 * Math.cos(4 * thPh - 2.4) +
      0.05 * Math.cos(5 * thPh - 0.4);
  }
  const repTheremin = auditSpectralApparition1D(thereminOnly, sr);
  assert.equal(repTheremin.pass, false);
  assert.ok(repTheremin.reasons.includes("theremin_overdamped_pitch_monorail"));
  assert.ok(repTheremin.pitchCurveRatio < 0.22);

  // 4. Physical LF + 5-formant minimum-phase voice with crisp mora pitch steps -> passes cleanly!
  const physicalVoice = synthHauntedVsPhysical({ schroeder: false, midMist: false, theremin: false });
  const repPhys = auditSpectralApparition1D(physicalVoice, sr);
  assert.equal(repPhys.pass, true, `expected physical LF+minPhase voice to pass H30-v1, got ${JSON.stringify(repPhys)}`);
  assert.ok(repPhys.chirpFrozenCv > 0.60);

  // Expose self-falsified H30-v0a (raw kurtosis < 2.15 false-alarms on tsuya_synergy)
  const synLine = runEngine("tsuya_synergy", AUTOPILOT_CORPUS[0]);
  const syn24 = decimate48kTo24kAir(synLine.samples, synLine.sr);
  const v0aSyn = falsifiedEarBlindspotVariants.H30_v0a_rawGlottalKurtosisThreshold(
    syn24.samples24k,
    syn24.sr24k
  );
  assert.equal(v0aSyn.pass, false, "expected naive H30-v0a kurtosis threshold to false-alarm on tsuya_synergy");
  assert.equal(auditSpectralApparition1D(syn24.samples24k, syn24.sr24k).pass, true);

  // Expose self-falsified H30-v0b (ungated midCohP25 < 0.895 false-alarms on voiced sibilants ず/づ)
  const sibilantSentence = "しずかにすこしずつちかづく。";
  const harukoSib = runEngine("haruko", sibilantSentence);
  const haruko24 = decimate48kTo24kAir(harukoSib.samples, harukoSib.sr);
  const v0bHaruko = falsifiedEarBlindspotVariants.H30_v0b_ungatedVoicedMidCoherence(
    haruko24.samples24k,
    haruko24.sr24k
  );
  assert.equal(v0bHaruko.pass, false, "expected ungated H30-v0b to false-alarm on voiced sibilants ず/づ");

  // H30-v1 passes 100% cleanly across Core clean and husky engines even on sibilant-dense Japanese!
  for (const eng of ["tsuya_synergy", "haruko", "sayo", "solo02", "hanabi", "husky", "bioref"]) {
    const out = runEngine(eng, sibilantSentence);
    const air = decimate48kTo24kAir(out.samples, out.sr);
    const rep = auditSpectralApparition1D(air.samples24k, air.sr24k);
    assert.equal(rep.pass, true, `expected zero H30-v1 false alarm on ${eng}, got ${JSON.stringify(rep)}`);
  }
});

test("evaluateCoreBlindspots & cli.mjs --gate --air-24k / --apparition enforce Blindspots 15–18 end-to-end", () => {
  const pair = createSameMaeDecoyPair();
  const basePass = evaluateCoreBlindspots({
    frames: pair.human.frames,
    pcm: pair.human.pcm,
    sr: pair.sr,
    moras: pair.human.moras,
    f0Hz: pair.f0Hz,
    plateauDb: pair.human.plateauDb,
  });
  assert.equal(basePass.pass, true);

  // CLI `--gate --air-24k --json` exits 0 on tsuya_synergy (13/13) and exits 1 on yodel decoy WAV
  const cliJson = JSON.parse(
    execFileSync(
      process.execPath,
      ["cli.mjs", "--gate", "--air-24k", "--json", "-e", "tsuya_synergy", "ちょっときいて、あさひがしずかにうみをてらす。"],
      { encoding: "utf8" }
    )
  );
  assert.equal(cliJson.passed, true);
  assert.equal(cliJson.totalChecks, 13);
  assert.equal(cliJson.observations.sampleRate, 24000);
  assert.equal(cliJson.observations.spectralApparition.pass, true);

  // CLI `--apparition --air-24k --json` exits 0 on tsuya_synergy
  const appCli = JSON.parse(
    execFileSync(
      process.execPath,
      ["cli.mjs", "--apparition", "--air-24k", "--json", "-e", "tsuya_synergy", "ちょっときいて、あさひがしずかにうみをてらす。"],
      { encoding: "utf8" }
    )
  );
  assert.equal(appCli.pass, true);
  assert.equal(appCli.sampleRate, 24000);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-air24k-"));
  const badWavPath = path.join(tmpDir, "yodel_decoy.wav");
  try {
    const sr = 48000;
    const pcm = new Float32Array(Math.round(sr * 0.30));
    let ph = 0;
    for (let i = 0; i < pcm.length; i++) {
      const f0 = i < pcm.length / 2 ? 216 : 432;
      ph += (2 * Math.PI * f0) / sr;
      pcm[i] = 0.28 * Math.sin(ph) + 0.14 * Math.sin(2 * ph);
    }
    fs.writeFileSync(badWavPath, encodeWav(pcm, sr));
    let exitCode = 0;
    try {
      execFileSync(process.execPath, ["cli.mjs", "--gate", "--air-24k", "--json", badWavPath], {
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (err) {
      exitCode = err.status || 1;
      const errObj = JSON.parse(err.stdout.toString("utf8"));
      assert.ok(errObj.failedIds.includes("MANIFOLD_YODEL_CHIM"));
    }
    assert.equal(exitCode, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
