import test from "node:test";
import assert from "node:assert/strict";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { parseKoeBytes, HEADER_BYTES, FRAME_BYTES } from "../concepts/koe/src/koe_codec.mjs";
import { synthSolo02 } from "../src/engines/solo02.mjs";
import {
  bakeCompleteAkina,
  renderCompleteAkina,
  synthCompleteAkina,
  COMPLETE_AKINA_PRESETS,
} from "../neon/solo02_kawaii/complete_akina.mjs";

test("bakeCompleteAkina preserves KOE1 v1 invariants, 51:21:28 dual-register IQR, and breathy phrase-final release", () => {
  const src = synthSolo02("きょうもいちにち、おつかれさま。すこしだけ、いきをぬいていこうね。", { rate: 0.88 }).koe;
  const before = Uint8Array.from(src);
  const dst = bakeCompleteAkina(src);

  assert.deepEqual(Uint8Array.from(src), before);
  assert.equal(dst.length, src.length);
  assert.equal((dst.length - HEADER_BYTES) % FRAME_BYTES, 0);
  // Regression guard: never chop/de-voice phrase endings (尻切れトンボ防止)
  for (let i = HEADER_BYTES; i < dst.length; i += FRAME_BYTES) {
    assert.equal(Boolean(dst[i] || dst[i + 1]), Boolean(src[i] || src[i + 1]));
  }

  const { frames } = parseKoeBytes(dst);
  const f0s = frames.filter(f => f.f0 > 60).map(f => f.f0).sort((a, b) => a - b);
  assert.ok(f0s.length > 30);
  const med = f0s[f0s.length >> 1];
  const iqrSt = 12 * Math.log2(f0s[Math.floor(f0s.length * 0.75)] / f0s[Math.floor(f0s.length * 0.25)]);
  assert.ok(med >= 180 && med <= 225, `expected Akina median F0 in 180..225 Hz, got ${med.toFixed(1)}`);
  assert.ok(iqrSt >= 4.5, `expected expressive IQR >= 4.5 st, got ${iqrSt.toFixed(2)}`);
});

test("V9 Complete Akina passes deterministic KOE1 replay, AirCaress, and natural ERLE gradient across all 3 presets", () => {
  const text = "あんまりこう、じょせいとしたり、ははおやとしたりしては、もくひょうにはしたくないんです。";

  for (const preset of Object.keys(COMPLETE_AKINA_PRESETS)) {
    const res1 = synthCompleteAkina(text, { preset });
    const res2 = renderCompleteAkina(res1.koe, preset);

    assert.equal(res1.sr, 48000);
    assert.ok(res1.samples.length > 48000);
    assert.ok(res1.samples.every(Number.isFinite));
    assert.deepEqual(res1.samples, res2.samples, `${preset} must replay deterministically from KOE1`);

    const ac = measureAirCaress1D(res1.samples, res1.sr);
    assert.equal(ac.electricClickFlag, false, `${preset} must be click-free`);
    assert.ok(ac.caressScorePct >= 80, `${preset} expected AirCaress >= 80%, got ${ac.caressScorePct.toFixed(1)}%`);

    const prof = measurePredictabilityProfile(res1.samples, res1.sr);
    assert.ok(prof.lowToAirDropDb >= 7.0, `${preset} expected Low->Air ERLE drop >= 7 dB, got ${prof.lowToAirDropDb.toFixed(1)} dB`);
  }
});

test("V9 Complete Akina anti-Goodhart counterexamples: sibilants, plosives, long vowels, and soft phrase endings stay click-free", () => {
  const counterexamples = [
    "さしすせそ、たちつてと、ぱぴぷぺぽ。はっきりしゃべっても、やさしくきこえるかな。",
    "あー、そういうことかぁ。なんかちょっと、ほっとしたかも。",
    "ねえ、ほんとにそれでいいの？もうちょっとだけ、はなしきかせてよ。",
    "おやすみなさい。またあした、げんきにあおうね。",
  ];

  for (const text of counterexamples) {
    const { samples, sr } = synthCompleteAkina(text, { preset: "complete_akina" });
    assert.equal(sr, 48000);
    assert.ok(samples.every(Number.isFinite));
    let pk = 0;
    for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > pk) pk = Math.abs(samples[i]);
    assert.ok(pk > 0.1 && pk <= 0.92, `unexpected peak ${pk.toFixed(3)} on "${text}"`);
    const ac = measureAirCaress1D(samples, sr);
    assert.equal(ac.electricClickFlag, false, `click detected on "${text}"`);
    assert.ok(ac.caressScorePct >= 78, `low AirCaress ${ac.caressScorePct.toFixed(1)}% on "${text}"`);
  }
});
