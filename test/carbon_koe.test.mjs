import test from "node:test";
import assert from "node:assert/strict";
import {
  synthBioReference,
  synthChimera01,
  synthCarbonKoe,
  renderKoeCarbon,
  wtwCarbon,
  measureAirCaress1D,
  evaluateMirror16,
  DEFAULT_PROTOCOL,
  concatSamplesWithPause,
} from "../src/index.mjs";
import { parseKoeBytes, encodeWavToKoe } from "../concepts/koe-script/src/koe_codec.mjs";

test("Air-Caress 1D meter distinguishes smooth mucosal air flow from electric click/step buzzer", () => {
  const bio = synthBioReference(DEFAULT_PROTOCOL.L1, { sr: 48000 });
  const sr = 48000;
  // Construct an electric phase-locked sawtooth/impulse click train at 285 Hz with dead vacuum pause
  const electric = new Float32Array(sr * 2);
  const period = Math.round(sr / 285);
  for (let i = 0; i < electric.length; i++) {
    if (i > sr * 0.8 && i < sr * 1.1) {
      electric[i] = 0.0; // Dead digital vacuum pause (-infinity dB)
      continue;
    }
    const ph = (i % period) / period;
    electric[i] = ph < 0.04 ? 0.85 : -0.05 * Math.sin(2 * Math.PI * ph);
  }

  const cBio = measureAirCaress1D(bio.samples, bio.sampleRate);
  const cElec = measureAirCaress1D(electric, sr);

  assert.ok(cBio.caressScorePct > cElec.caressScorePct + 30, `BioRef caress (${cBio.caressScorePct}%) must beat electric click train (${cElec.caressScorePct}%)`);
  assert.equal(cBio.electricClickFlag, false);
  assert.equal(cElec.electricClickFlag, true);
  assert.equal(cElec.vacuumPauseFlag, true);
});

test("Carbon Phase-Ring White-Noise Crystallizer crystallizes organic seed-dependent waveforms while preserving .koe WTW fidelity", () => {
  const bio = synthBioReference("こんにちは、きょうもいいてんきですね。", { sr: 48000 });
  const koe = encodeWavToKoe(bio.samples, bio.sampleRate);

  const seedA = renderKoeCarbon(koe, { seed: 1001, caressPolish: 0.0 });
  const seedB = renderKoeCarbon(koe, { seed: 7777, caressPolish: 0.0 });

  let diffSq = 0, sigSq = 0;
  for (let i = 0; i < seedA.pcm.length; i++) {
    const d = seedA.pcm[i] - seedB.pcm[i];
    diffSq += d * d;
    sigSq += seedA.pcm[i] * seedA.pcm[i];
  }
  const diffRatio = Math.sqrt(diffSq / Math.max(1e-12, sigSq));
  assert.ok(diffRatio > 0.65, `Distinct white-noise seeds must crystallize distinct organic waveforms (diffRatio=${diffRatio.toFixed(3)})`);

  // Both organic realizations must converge to the target .koe ERB spectral envelope (r >= 0.90)
  const kOrig = parseKoeBytes(koe);
  const kA = parseKoeBytes(encodeWavToKoe(seedA.pcm.subarray(0, bio.samples.length), seedA.sr));
  const nF = Math.min(kOrig.nFrames, kA.nFrames);
  const xs = [], ys = [];
  for (let k = 0; k < nF; k++) {
    if (kOrig.frames[k].f0 > 55 && kA.frames[k].f0 > 55) {
      for (let b = 0; b < 28; b++) {
        xs.push(kOrig.frames[k].voicedDb[b]);
        ys.push(kA.frames[k].voicedDb[b]);
      }
    }
  }
  let mx = 0, my = 0;
  for (let i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
  mx /= xs.length; my /= ys.length;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i] - mx, b = ys[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  const erbCorr = num / Math.sqrt(dx * dy);
  assert.ok(erbCorr >= 0.90, `Carbon WTW must preserve 28-band ERB envelope correlation >= 0.90 (got ${erbCorr.toFixed(3)})`);
});

test("Carbon WTW reduces Chimera electric jerk by >3x and synthCarbonKoe clears Core-6 Mirrors with concatenation invariance", () => {
  const ch = synthChimera01(DEFAULT_PROTOCOL.L1);
  const wtw = wtwCarbon(ch.samples, 44100, { srOut: 48000 });
  const cOrig = measureAirCaress1D(ch.samples, 44100);
  const cWtw = measureAirCaress1D(wtw.samples, wtw.sr);

  assert.ok(cWtw.jerkToVelRatio < cOrig.jerkToVelRatio * 0.35, `Carbon WTW jerk (${cWtw.jerkToVelRatio}) must drop >3x below raw Chimera (${cOrig.jerkToVelRatio})`);
  assert.ok(cWtw.caressScorePct > cOrig.caressScorePct + 30);

  const s1 = synthCarbonKoe(DEFAULT_PROTOCOL.L1);
  const s2 = synthCarbonKoe(DEFAULT_PROTOCOL.L2);
  const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, DEFAULT_PROTOCOL.pauseSec);

  const m1 = evaluateMirror16(s1.samples, s1.sr);
  const m2 = evaluateMirror16(s2.samples, s2.sr);
  const mc = evaluateMirror16(sc, s1.sr);

  assert.equal(m1.verdict, "SURVIVED_CANDIDATE");
  assert.equal(m2.verdict, "SURVIVED_CANDIDATE");
  assert.equal(mc.verdict, "SURVIVED_CANDIDATE");
  assert.ok(Math.abs(m2.invariants.localTailMs - mc.invariants.localTailMs) <= 10.0, "L2 -> L1+0.3s+L2 tail invariance preserved");
});
