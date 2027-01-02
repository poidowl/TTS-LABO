import test from "node:test";
import assert from "node:assert/strict";
import {
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthBioReference,
  speakKanaViaKoe2PhaseGestures,
  auditKoe2WithAstraPeaks,
  measureTreblePeaks24k,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  DEFAULT_PROTOCOL,
  evaluateMirror16,
  evaluatePreListeningGate,
  computeLagDiff,
  auditDiscrimination,
  formatDiscriminationMarkdown,
  concatSamplesWithPause,
} from "../src/index.mjs";
import {
  traceSpeechToWav,
  analyzeAirTracerBoundaryAndTiming,
} from "../concepts/koe-script/src/index.mjs";

test("Bio-Acoustic Reference clears all 16 Zero-FFT Mirrors and preserves L2 -> L1+0.3s+L2 tail invariance", () => {
  const s1 = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "female_ideal", sr: 48000 });
  const s2 = synthBioReference(DEFAULT_PROTOCOL.L2, { preset: "female_ideal", sr: 48000 });
  const sc = concatSamplesWithPause(s1.samples, s2.samples, s1.sr, 0.3);

  const m1 = evaluateMirror16(s1.samples, s1.sr);
  const m2 = evaluateMirror16(s2.samples, s2.sr);
  const mc = evaluateMirror16(sc, s1.sr);

  assert.equal(m1.verdict, "SURVIVED_CANDIDATE");
  assert.equal(m2.verdict, "SURVIVED_CANDIDATE");
  assert.equal(mc.verdict, "SURVIVED_CANDIDATE");
  assert.equal(m2.coreVetoCount, 0);
  assert.equal(mc.coreVetoCount, 0);
  assert.ok(
    Math.abs(mc.invariants.localTailMs - m2.invariants.localTailMs) <= 10,
    `Expected pause-invariant tail decay: L2=${m2.invariants.localTailMs}ms vs Concat=${mc.invariants.localTailMs}ms`
  );
});

test("Tier-1 Long-Tract Skeleton mirror catches male falsetto disguise while passing natural short-tract female", () => {
  const fem = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "female_ideal", sr: 48000 });
  const fal = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "male_falsetto", sr: 48000 });

  const mFem = evaluateMirror16(fem.samples, fem.sr);
  const mFal = evaluateMirror16(fal.samples, fal.sr);

  const t2Fem = mFem.mirrors.find((x) => x.id === "T2_LONG_TRACT_SKELETON");
  const t2Fal = mFal.mirrors.find((x) => x.id === "T2_LONG_TRACT_SKELETON");
  const t4Fal = mFal.mirrors.find((x) => x.id === "T4_SYMMETRIC_GLOTTAL_BUZZ");

  assert.equal(t2Fem.triggered, false, t2Fem.evidence);
  assert.ok(t2Fal.triggered || t4Fal.triggered, `Expected falsetto disguise caught by T2 or T4: ${t2Fal.evidence} / ${t4Fal.evidence}`);

  const diff = computeLagDiff(mFem.lag, mFal.lag);
  assert.ok(diff.skeletonDelta.cavityMsDelta > 0.15, `Expected longer cavity lag on male falsetto: delta=${diff.skeletonDelta.cavityMsDelta}ms`);
});

test("auditDiscrimination separates True Discriminators from Ideal Shelf and formats GitHub Issue Markdown", () => {
  const sIdeal = synthBioReference(DEFAULT_PROTOCOL.L2, { preset: "female_ideal", sr: 48000 });
  const sChimera = synthChimera01(DEFAULT_PROTOCOL.L2, { seed: 2024 });
  const sAstra = synthKuda(DEFAULT_PROTOCOL.L2, { preset: "astra", srOut: 44100, seed: 2024 });
  const sHikkoshi = synthHikkoshi(DEFAULT_PROTOCOL.L2, { preset: "kawaii", seed: 2024 });
  const sKusanagi = synthKusanagi(DEFAULT_PROTOCOL.L2, { ...KUSANAGI_PRESETS.toiki, seed: 2024 });

  const idealClips = [
    { id: "id_1", voice: "BioRef", group: "ideal", sentenceKey: "L2", mirror: evaluateMirror16(sIdeal.samples, sIdeal.sr) },
  ];
  const candClips = [
    { id: "c_chim", voice: "chimera", group: "candidate", sentenceKey: "L2", mirror: evaluateMirror16(sChimera.samples, sChimera.sr) },
    { id: "c_ast", voice: "astra", group: "candidate", sentenceKey: "L2", mirror: evaluateMirror16(sAstra.samples, 44100) },
    { id: "c_hik", voice: "hikkoshi", group: "candidate", sentenceKey: "L2", mirror: evaluateMirror16(sHikkoshi.samples, sHikkoshi.sampleRate) },
    { id: "c_kus", voice: "kusanagi", group: "candidate", sentenceKey: "L2", mirror: evaluateMirror16(sKusanagi.samples, KUSANAGI_SR) },
  ];

  const audit = auditDiscrimination(idealClips, candClips);
  assert.equal(audit.idealCoreFpClips, 0);
  assert.ok(audit.trueDiscriminators.length >= 1, "Expected at least 1 true discriminator across parent engines");
  const md = formatDiscriminationMarkdown(audit);
  assert.match(md, /真の欠陥候補軸/);
  assert.match(md, /Goodhart防止ゲート/);
});

test("Pre-Listening Gate rejects uncalibrated Carbon and passes Astra-upgraded Carbon .koe2 & Air Tracer with 0 Ideal FP", () => {
  const sIdealL1 = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "female_ideal", sr: 48000 });
  const sIdealL2 = synthBioReference(DEFAULT_PROTOCOL.L2, { preset: "female_ideal", sr: 48000 });
  const sIdealCat = concatSamplesWithPause(sIdealL1.samples, sIdealL2.samples, sIdealL1.sr, 0.3);

  // Uncalibrated pre-Astra koe2 MUST be caught BEFORE listening
  const koeUnpolished = speakKanaViaKoe2PhaseGestures(DEFAULT_PROTOCOL.L1, { sr: 24000, astraSweet12: false });
  assert.equal(koeUnpolished.mirrorAudit.preListeningVerdict, "REJECTED_PRE_LISTEN");

  // Astra Sweet 12/12.1 + Solo 02 upgraded koe2 & Air Tracer MUST pass pre-listening gate
  const koeL1 = speakKanaViaKoe2PhaseGestures(DEFAULT_PROTOCOL.L1, { sr: 24000 });
  const koeL2 = speakKanaViaKoe2PhaseGestures(DEFAULT_PROTOCOL.L2, { sr: 24000 });
  const koeCat = concatSamplesWithPause(koeL1.samples, koeL2.samples, koeL1.sr, 0.3);

  assert.equal(koeL2.auditScope, "steady_vowel_nuclei_only");
  assert.equal(koeL1.mirrorAudit.preListeningVerdict, "PASS_PRE_LISTEN", JSON.stringify(koeL1.mirrorAudit.preListeningReasons));
  assert.equal(koeL2.mirrorAudit.preListeningVerdict, "PASS_PRE_LISTEN", JSON.stringify(koeL2.mirrorAudit.preListeningReasons));
  assert.equal(koeL1.audit.verdict, "PASS_SOBER_CLEAN");

  const airL1 = traceSpeechToWav(DEFAULT_PROTOCOL.L1, { sampleRate: 24000 });
  const airL2 = traceSpeechToWav(DEFAULT_PROTOCOL.L2, { sampleRate: 24000 });
  const airCat = concatSamplesWithPause(airL1.pcm, airL2.pcm, airL1.sampleRate, 0.3);

  const mAirL1 = evaluateMirror16(airL1.pcm, airL1.sampleRate);
  const mAirL2 = evaluateMirror16(airL2.pcm, airL2.sampleRate);
  assert.equal(evaluatePreListeningGate(airL1.pcm, airL1.sampleRate, { mirrorResult: mAirL1 }).verdict, "PASS_PRE_LISTEN");
  assert.equal(evaluatePreListeningGate(airL2.pcm, airL2.sampleRate, { mirrorResult: mAirL2 }).verdict, "PASS_PRE_LISTEN");

  const idealClips = [
    { id: "id_l1", voice: "BioRef", group: "ideal", sentenceKey: "L1", mirror: evaluateMirror16(sIdealL1.samples, sIdealL1.sr) },
    { id: "id_l2", voice: "BioRef", group: "ideal", sentenceKey: "L2", mirror: evaluateMirror16(sIdealL2.samples, sIdealL2.sr) },
    { id: "id_cat", voice: "BioRef", group: "ideal", sentenceKey: "CONCAT", mirror: evaluateMirror16(sIdealCat, sIdealL1.sr) },
  ];
  for (const ic of idealClips) {
    assert.equal(ic.mirror.preListeningVerdict, "PASS_PRE_LISTEN");
  }

  const carbonClips = [
    { id: "koe2_l1", voice: "Carbon-koe2", group: "candidate", sentenceKey: "L1", mirror: evaluateMirror16(koeL1.samples, koeL1.sr) },
    { id: "koe2_l2", voice: "Carbon-koe2", group: "candidate", sentenceKey: "L2", mirror: evaluateMirror16(koeL2.samples, koeL2.sr) },
    { id: "koe2_cat", voice: "Carbon-koe2", group: "candidate", sentenceKey: "CONCAT", mirror: evaluateMirror16(koeCat, koeL1.sr) },
    { id: "air_l1", voice: "Carbon-AirTracer", group: "candidate", sentenceKey: "L1", mirror: mAirL1 },
    { id: "air_l2", voice: "Carbon-AirTracer", group: "candidate", sentenceKey: "L2", mirror: mAirL2 },
    { id: "air_cat", voice: "Carbon-AirTracer", group: "candidate", sentenceKey: "CONCAT", mirror: evaluateMirror16(airCat, airL1.sampleRate) },
  ];

  const disc = auditDiscrimination(idealClips, carbonClips);
  assert.equal(disc.idealCoreFpClips, 0);

  const koePeaks = auditKoe2WithAstraPeaks(DEFAULT_PROTOCOL.L2);
  assert.equal(koePeaks.treblePeakCount, 0);
  assert.equal(koePeaks.cleanFromExposedStopBursts, true);

  const airL2Telem = traceSpeechToWav(DEFAULT_PROTOCOL.L2, { sampleRate: 24000, captureTelemetry: true, telemetryStepSec: 0.001 });
  const airBoundary = analyzeAirTracerBoundaryAndTiming(airL2Telem);
  assert.ok(airBoundary && Array.isArray(airBoundary.boundaries) && airBoundary.telemetryCount > 0);
  const airPeaks = measureTreblePeaks24k(airL2.pcm, { allowLong: true });
  assert.ok(Array.isArray(airPeaks.indices));
});
