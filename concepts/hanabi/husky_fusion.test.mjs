import test from "node:test";
import assert from "node:assert/strict";
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";
import { parseKoeBytes, HEADER_BYTES, FRAME_BYTES } from "../koe/src/koe_codec.mjs";
import { bakeHusky, renderHusky } from "./husky_renderer.mjs";
import { renderHuskyV3, renderHuskyV4, HUSKY_V3_PRESETS } from "./husky_v3.mjs";
import { measurePredictabilityProfile } from "../noise/anti_artifact.mjs";

test("bakeHusky preserves KOE1 v1 invariants, 1/32 Hz F0 range, and expressive IQR", () => {
  const src = synthSolo02("きょうもいちにち、おつかれさま。すこしだけ、いきをぬいていこうね。", { rate: 0.88 }).koe;
  const before = Uint8Array.from(src);
  const dst = bakeHusky(src);

  assert.deepEqual(Uint8Array.from(src), before);
  assert.equal(dst.length, src.length);
  assert.equal((dst.length - HEADER_BYTES) % FRAME_BYTES, 0);

  const { frames } = parseKoeBytes(dst);
  const f0s = frames.filter(f => f.f0 > 60).map(f => f.f0).sort((a, b) => a - b);
  assert.ok(f0s.length > 30);
  const med = f0s[f0s.length >> 1];
  const iqrSt = 12 * Math.log2(f0s[Math.floor(f0s.length * 0.75)] / f0s[Math.floor(f0s.length * 0.25)]);
  assert.ok(med >= 175 && med <= 235, `expected female husky median F0 in 175..235 Hz, got ${med.toFixed(1)}`);
  assert.ok(iqrSt >= 4.0, `expected expressive IQR >= 4.0 st, got ${iqrSt.toFixed(2)}`);
});

test("V8 Perfect Fusion (v8_fusion & v8_fusion_silk) renders deterministic, click-free audio with natural ERLE drop", () => {
  const src = synthSolo02("あんまりこう、じょせいとしたり、ははおやとしたりしては、もくひょうにはしたくないんです。", { rate: 0.88 }).koe;
  const huskyKoe = bakeHusky(src);

  for (const preset of ["v8_fusion", "v8_fusion_silk"]) {
    assert.ok(HUSKY_V3_PRESETS[preset], `preset ${preset} should exist`);
    const out1 = renderHuskyV4(huskyKoe, preset);
    const out2 = renderHuskyV4(huskyKoe, preset);

    assert.equal(out1.sr, 48000);
    assert.ok(out1.samples.length > 48000);
    assert.ok(out1.samples.every(Number.isFinite));
    assert.deepEqual(out1.samples, out2.samples, "renderHuskyV4 must be deterministic");

    const ac = measureAirCaress1D(out1.samples, out1.sr);
    assert.equal(ac.electricClickFlag, false, `${preset} must be click-free`);
    assert.ok(ac.caressScorePct >= 80, `${preset} expected AirCaress >= 80%, got ${ac.caressScorePct.toFixed(1)}%`);

    const prof = measurePredictabilityProfile(out1.samples, out1.sr);
    assert.ok(prof.lowToAirDropDb >= 5.0, `${preset} expected natural Low->Air ERLE drop >= 5 dB, got ${prof.lowToAirDropDb.toFixed(1)} dB`);
  }
});

test("V2 renderHusky and V3 renderHuskyV3 remain clean and click-free", () => {
  const src = synthSolo02("まだかな、もういいよ。", { rate: 0.88 }).koe;
  const huskyKoe = bakeHusky(src);
  for (const out of [renderHusky(huskyKoe, "unity_velvet"), renderHuskyV3(huskyKoe, "crystal_velvet")]) {
    assert.equal(out.sr, 48000);
    assert.ok(out.samples.every(Number.isFinite) && out.samples.some(x => Math.abs(x) > 0.1));
    const ac = measureAirCaress1D(out.samples, out.sr);
    assert.equal(ac.electricClickFlag, false);
    assert.ok(ac.caressScorePct >= 75);
  }
});
