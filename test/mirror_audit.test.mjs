import test from "node:test";
import assert from "node:assert/strict";
import {
  synthChimera01,
  synthKuda,
  synthHikkoshi,
  synthKusanagi,
  synthBioReference,
  KUSANAGI_PRESETS,
  KUSANAGI_SR,
  DEFAULT_PROTOCOL,
  evaluateMirror16,
  computeLagDiff,
  auditDiscrimination,
  formatDiscriminationMarkdown,
  concatSamplesWithPause,
} from "../src/index.mjs";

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

test("auditDiscrimination excludes missing observations from both denominators", () => {
  const clip = (observed, triggered) => ({
    engine: "test",
    mirror: { mirrors: [{ id: "T26_BANDPASS_HISS_SHELF", observed, triggered, score: Number(triggered) }] },
  });
  const missing = clip(false, false);
  const hiss = clip(true, true);
  const unavailable = auditDiscrimination([missing], [hiss]);
  assert.equal(unavailable.trueDiscriminators.length, 0);
  assert.equal(unavailable.axisRows[0].idealRate, null);
  assert.equal(unavailable.axisRows[0].discrimGap, null);
  assert.match(formatDiscriminationMarkdown(unavailable), /N\/A（未観測数）/);
  const mixed = auditDiscrimination([missing, clip(true, false)], [missing, hiss]);
  const [r] = mixed.trueDiscriminators;
  assert.equal(r.idealN, 1);
  assert.equal(r.candN, 1);
  assert.equal(r.candRate, 1);
  assert.equal(r.candMeanScore, 1);
  assert.deepEqual(r.byEngine.test, { fire: 1, total: 1 });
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
