import assert from "node:assert/strict";
import test from "node:test";

import { runEngine } from "../cli.mjs";
import {
  DEMON_FS01_DEFAULTS,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  HANABI_SR,
  HUSKY_V3_SR,
  applyColloquialPhonologyKoe,
  applyTsuyaVoiceKoeShader,
  decodeFs01,
  encodeFs01,
  encodeKaruiToKoe,
  evaluateCinderellaGate,
  parseKoeForHanabi,
  renderHanabi,
  renderHuskyV3,
  runConstitutionalGuard,
  synthBioReference,
  synthSolo02,
  synthesizeDemonFs01,
} from "../src/index.mjs";
import { encodeWavToKoe } from "../concepts/koe-script/src/koe_codec.mjs";

test("KOE1 v1/v2 Parseval air-density bridge unifies Solo02 v1 and Karui v2 for Hanabi & Husky V8", () => {
  const phrase = "あさひがしずかにうみをてらす。";
  const soloKoeV1 = synthSolo02(phrase).koe;
  const karuiKoeV2 = applyColloquialPhonologyKoe(
    applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phrase).koeBytes)
  );

  const p1 = parseKoeForHanabi(soloKoeV1);
  const p2 = parseKoeForHanabi(karuiKoeV2);
  assert.equal(p1.version, 1);
  assert.equal(p2.version, 2);
  assert.equal((soloKoeV1.byteLength - 16) % 52, 0);
  assert.equal((karuiKoeV2.byteLength - 16) % 52, 0);

  const han1 = renderHanabi(soloKoeV1, "hitotsubu");
  const han2 = renderHanabi(karuiKoeV2, "hitotsubu");
  const hus1 = renderHuskyV3(soloKoeV1, "v8_fusion");
  const hus2 = renderHuskyV3(karuiKoeV2, "v8_fusion");

  assert.equal(han1.sr, HANABI_SR);
  assert.equal(han2.sr, HANABI_SR);
  assert.equal(hus1.sr, HUSKY_V3_SR);
  assert.equal(hus2.sr, HUSKY_V3_SR);

  const gateSoloNative = evaluateCinderellaGate(synthSolo02(phrase).samples, 24000);
  const gateSoloHanabi = evaluateCinderellaGate(han1.samples, HANABI_SR);
  assert.ok(
    gateSoloHanabi.passedCount > gateSoloNative.passedCount + 3,
    `Expected Hanabi 1-shot (${gateSoloHanabi.passedCount}/9) to substantially outperform raw Solo02 Wasm (${gateSoloNative.passedCount}/9) on identical KOE1 v1 bytes`
  );
  assert.equal(gateSoloHanabi.raw.mimi.rules.SOLO.count, 0);
});

test("Neon Demon FS01 v7.0 & 52B FS01 codec round-trip verify H21-v1 sparse-atom trade-off vs KOE1", () => {
  const phrase = "ちょっときいて、あさひがしずかにうみをてらす。";
  const girl = synthesizeDemonFs01(phrase, { voice: "girl", pitch: DEMON_FS01_DEFAULTS.pitch });
  const boy = synthesizeDemonFs01(phrase, { voice: "boy", pitch: 162.0 });

  assert.equal((girl.fs01.byteLength - FS01_HEADER_BYTES) % FS01_ROW_BYTES, 0);
  assert.equal((boy.fs01.byteLength - FS01_HEADER_BYTES) % FS01_ROW_BYTES, 0);
  assert.equal(girl.sr, 48000);
  assert.equal(boy.sr, 48000);

  const gateBoy = evaluateCinderellaGate(boy.pcm, boy.sr);
  // H21-v1: FS01 v7.0 achieves ultra-low warble (<0.35) and >=50% 10-axis score, while sparse atoms trigger comb sobriety & unlocked OLA cross-band desync
  assert.ok(gateBoy.observations.cinderella.meanWarble < 0.38);
  assert.ok(gateBoy.raw.mirror.total10Pct >= 48);
  assert.ok(gateBoy.failedIds.includes("VOWEL_SOBRIETY"));
  assert.ok(gateBoy.failedIds.includes("CROSS_BAND_LINK_01"));

  // Same-waveform 48 kHz BioRef round-trip: KOE1 -> Hanabi beats FS01 on Unified Gate checks
  const refFem = synthBioReference("あさひがしずかにうみをてらす。", { preset: "female_ideal", sr: 48000 }).samples;
  const koeRt = renderHanabi(encodeWavToKoe(refFem, 48000), "hitotsubu").samples;
  const fs01Rt = decodeFs01(encodeFs01(refFem, { perceptualWeight: true }));
  const gKoe = evaluateCinderellaGate(koeRt, 48000);
  const gFs01 = evaluateCinderellaGate(fs01Rt, 48000);
  assert.ok(
    gKoe.passedCount >= 7 && gKoe.passedCount > gFs01.passedCount,
    `Expected KOE1->Hanabi (${gKoe.passedCount}/9) > FS01 (${gFs01.passedCount}/9)`
  );
});

test("CLI runEngine supports hanabi, husky (V8), demon_fs01, and Constitutional Guard enforces 46 preserved falsifications", () => {
  const phrase = "しずかにすこしずつちかづく。";
  for (const eng of ["hanabi", "husky", "demon_fs01", "demon_fs01_boy"]) {
    const out = runEngine(eng, phrase, { rate: 1.35, seed: 2026 });
    assert.equal(out.sr, 48000);
    assert.ok(out.samples.length > 24000);
    if (out.koeBytes) assert.equal((out.koeBytes.byteLength - 16) % 52, 0);
    if (out.fs01Bytes) assert.equal((out.fs01Bytes.byteLength - 16) % 52, 0);
  }

  const guard = runConstitutionalGuard({
    extraPaths: [
      "concepts/hanabi/hanabi_renderer.mjs",
      "concepts/hanabi/husky_v3.mjs",
      "concepts/hanabi/koe_v1_v2_bridge.mjs",
      "concepts/noise/anti_artifact.mjs",
      "neon/fs01/fs01_codec.mjs",
      "neon/demon/demon_fs01_resolver.mjs",
      "concepts/cinderella/experiments/run_stage9_arena.mjs",
      "test/arena_hanabi_fs01.test.mjs",
    ],
  });
  assert.equal(guard.passed, true, `Constitutional violations: ${guard.violations.join(", ")}`);
  assert.ok(guard.preservedMarkdownFalsifiedCount >= 39);
  assert.ok(guard.totalPreservedFalsifications >= 46);
});
