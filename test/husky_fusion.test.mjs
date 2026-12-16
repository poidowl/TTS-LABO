import test from "node:test";
import assert from "node:assert/strict";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { measurePredictabilityProfile } from "../concepts/noise/anti_artifact.mjs";
import { synthHuskyFusion, renderHuskyFusion, FUSION_PRESETS } from "../neon/solo02_kawaii/husky_fusion.mjs";

test("Neon Husky V8 Perfect Fusion (v8_fusion & v8_fusion_silk) passes AirCaress, determinism, and natural ERLE gradient", () => {
  const text = "きょうもいちにち、おつかれさま。すこしだけ、いきをぬいていこうね。";

  for (const preset of Object.keys(FUSION_PRESETS)) {
    const res1 = synthHuskyFusion(text, { preset });
    const res2 = renderHuskyFusion(res1.koe, preset);

    assert.equal(res1.sr, 48000);
    assert.ok(res1.samples.length > 48000);
    assert.ok(res1.samples.every(Number.isFinite));
    assert.deepEqual(res1.samples, res2.samples, `${preset} must replay deterministically from KOE1`);

    const ac = measureAirCaress1D(res1.samples, res1.sr);
    assert.equal(ac.electricClickFlag, false, `${preset} must be click-free`);
    assert.ok(ac.caressScorePct >= 80, `${preset} expected AirCaress >= 80%, got ${ac.caressScorePct.toFixed(1)}%`);

    const prof = measurePredictabilityProfile(res1.samples, res1.sr);
    assert.ok(prof.lowToAirDropDb >= 5.0, `${preset} expected natural Low->Air ERLE drop >= 5 dB, got ${prof.lowToAirDropDb.toFixed(1)} dB`);
  }
});
