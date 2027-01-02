import test from "node:test";
import assert from "node:assert/strict";
import {
  synthKarui,
  KARUI_PRESETS,
  KARUI_SR,
  karuiToHiragana,
  evaluateMimi01,
  measureCrossBandLink1D,
  measureAirCaress1D,
  measureVowelSobriety,
} from "../src/index.mjs";

test("Karui lightweight TTS normalizes kana/romaji and synthesizes deterministic 48 kHz WAV", () => {
  assert.equal(karuiToHiragana("コンニチハ"), "こんにちは");
  assert.equal(karuiToHiragana("ohayou, sekai!"), "おはよう, せかい!");
  assert.equal(karuiToHiragana("kitto"), "きっと");

  const a = synthKarui("あした、すきなけしきをみにいこう。", { preset: "karui", seed: 2026 });
  const b = synthKarui("あした、すきなけしきをみにいこう。", { preset: "karui", seed: 2026 });
  assert.equal(a.sr, KARUI_SR);
  assert.ok(a.samples.length > KARUI_SR * 1.0);
  assert.equal(a.wav[0], 0x52); // 'R' of RIFF
  assert.deepEqual(a.samples, b.samples);

  for (const name of Object.keys(KARUI_PRESETS)) {
    const r = synthKarui("こんにちは、きこえる？", { preset: name, seed: 42 });
    let finite = true;
    for (let i = 0; i < r.samples.length; i++) {
      if (!Number.isFinite(r.samples[i])) { finite = false; break; }
    }
    assert.ok(finite, `preset ${name} produced non-finite samples`);
  }
});

test("Karui clears lab meters (MIMI 0.1, Link 01, Vowel Sobriety, Air-Caress 1D)", () => {
  const r = synthKarui("あした、すきなけしきをみにいこう。", { preset: "karui", seed: 2026 });
  const mimi = evaluateMimi01(r.samples, r.sr);
  const link = measureCrossBandLink1D(r.samples, r.sr);
  const caress = measureAirCaress1D(r.samples, r.sr);
  const sobriety = measureVowelSobriety(r.samples, r.sr);

  assert.equal(mimi.rules.SOLO.status, "PASS", `MIMI failed: count=${mimi.rules.SOLO.count}`);
  assert.equal(link.status, "COHERENT", `Link failed: diffCosine=${link.diffCosine}`);
  assert.equal(sobriety.status, "SOBER_CRISP", `Sobriety failed: ${sobriety.flags.join(",")}`);
  assert.ok(caress.caressScorePct >= 70, `Air-Caress too low: ${caress.caressScorePct}%`);
});
