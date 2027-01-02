import test from "node:test";
import assert from "node:assert/strict";
import { synthSolo02 } from "../../src/engines/solo02.mjs";
import { bake, play } from "../astra/summit-bake/bake.mjs";
import { measureAirCaress1D } from "../../src/air_caress.mjs";
import { HANABI_SR, HANABI_PRESETS, renderHanabi } from "./hanabi_renderer.mjs";

test("CORE LAW: stacking layers (1 -> 4 -> 12) keeps intensity invariant while monotonically extending duration", () => {
  const src = synthSolo02("まだ、かえらへんよ。", { rate: 0.9 }).koe;
  const koe = bake(src, "mirai");

  const r1 = renderHanabi(koe, { preset: "shakudama", layers: 1 });
  const r4 = renderHanabi(koe, { preset: "shakudama", layers: 4 });
  const r12 = renderHanabi(koe, { preset: "shakudama", layers: 12 });

  assert.equal(r1.stats.engine, "hanabi-sky-physics-gt2");

  // 1) Peak & active speech RMS must NOT grow when stacking layers (within +/- 1.2 dB)
  const rmsDiff4 = Math.abs(r4.stats.activeRmsDb - r1.stats.activeRmsDb);
  const rmsDiff12 = Math.abs(r12.stats.activeRmsDb - r1.stats.activeRmsDb);
  assert.ok(rmsDiff4 <= 1.2, `expected layers=4 active RMS within 1.2 dB of layers=1, got ${rmsDiff4.toFixed(2)} dB`);
  assert.ok(rmsDiff12 <= 1.2, `expected layers=12 active RMS within 1.2 dB of layers=1, got ${rmsDiff12.toFixed(2)} dB`);

  const peakDiff12Db = Math.abs(20 * Math.log10((r12.stats.peak + 1e-9) / (r1.stats.peak + 1e-9)));
  assert.ok(peakDiff12Db <= 1.5, `expected layers=12 peak within 1.5 dB of layers=1, got ${peakDiff12Db.toFixed(2)} dB`);

  // 2) Stacking layers MUST strictly extend both vowel sustain & reservoir tail duration
  assert.ok(
    r4.stats.sustainExtendSec > r1.stats.sustainExtendSec && r12.stats.sustainExtendSec > r4.stats.sustainExtendSec,
    `expected sustain extension monotonic: ${r1.stats.sustainExtendSec.toFixed(2)} -> ${r4.stats.sustainExtendSec.toFixed(2)} -> ${r12.stats.sustainExtendSec.toFixed(2)}`
  );
  assert.ok(
    r4.stats.audibleEndSec > r1.stats.audibleEndSec + 0.15,
    `expected layers=4 to extend audible duration: r1=${r1.stats.audibleEndSec.toFixed(2)}s, r4=${r4.stats.audibleEndSec.toFixed(2)}s`
  );
  assert.ok(
    r12.stats.audibleEndSec > r4.stats.audibleEndSec + 0.15,
    `expected layers=12 to extend further than layers=4: r4=${r4.stats.audibleEndSec.toFixed(2)}s, r12=${r12.stats.audibleEndSec.toFixed(2)}s`
  );
  assert.ok(
    r12.stats.tailExtendSec > r4.stats.tailExtendSec,
    `expected layers=12 tail longer than layers=4: r4=${r4.stats.tailExtendSec.toFixed(2)}s, r12=${r12.stats.tailExtendSec.toFixed(2)}s`
  );
});

test("brand-new Sky-Physics engine is genuinely distinct from Summit play() and click-free across all presets", () => {
  const miraiKoe = bake(synthSolo02("たまやー、よぞらに、はなが、さいたよ。", { rate: 0.92 }).koe, "mirai");
  const akinaKoe = bake(synthSolo02("まだ、かえらへんよ。", { rate: 0.88 }).koe, "akina_mc");

  // Verify hitotsubu (1-shot) uses a completely distinct physical synthesis mechanism from Summit play()
  const sumRef = play(miraiKoe);
  const hOne = renderHanabi(miraiKoe, "hitotsubu");
  const nCmp = Math.min(sumRef.samples.length, hOne.samples.length);
  let dot = 0, n1 = 0, n2 = 0;
  for (let i = 0; i < nCmp; i++) {
    dot += sumRef.samples[i] * hOne.samples[i];
    n1 += sumRef.samples[i] * sumRef.samples[i];
    n2 += hOne.samples[i] * hOne.samples[i];
  }
  const corr = Math.abs(dot / Math.sqrt(n1 * n2 + 1e-12));
  assert.ok(corr < 0.35, `expected distinct Sky-Physics waveform vs Summit play(), got |corr|=${corr.toFixed(3)}`);

  const durations = [];
  for (const presetId of Object.keys(HANABI_PRESETS)) {
    const out = renderHanabi(miraiKoe, presetId);
    assert.equal(out.sr, HANABI_SR);
    assert.equal(out.sampleRate, HANABI_SR);
    assert.ok(out.samples.length > 0);
    assert.ok(out.samples.every(Number.isFinite));
    assert.ok(out.stats.peak > 0.1 && out.stats.peak <= 0.89);

    const ac = measureAirCaress1D(out.samples, out.sr);
    assert.equal(ac.electricClickFlag, false, `preset ${presetId} triggered electric click`);
    assert.ok(ac.caressScorePct >= 80, `preset ${presetId} AirCaress too low: ${ac.caressScorePct.toFixed(1)}%`);
    durations.push(out.stats.audibleEndSec);
  }

  // Presets ordered hitotsubu < senko < shakudama < starmine should extend monotonically
  for (let i = 1; i < durations.length; i++) {
    assert.ok(
      durations[i] > durations[i - 1],
      `expected preset duration monotonic increase: ${durations.map(d => d.toFixed(2)).join(" -> ")}`
    );
  }

  // Deterministic replay & akina_mc compatibility
  const a1 = renderHanabi(akinaKoe, "shakudama");
  const a2 = renderHanabi(akinaKoe, "shakudama");
  assert.deepEqual(a1.samples, a2.samples);
  const acA = measureAirCaress1D(a1.samples, a1.sr);
  assert.equal(acA.electricClickFlag, false);
  assert.ok(acA.caressScorePct >= 80, `akina_mc shakudama AirCaress too low: ${acA.caressScorePct.toFixed(1)}%`);

  // Anti-mosquito regression guard: starmine late tail must decay cleanly rather than droning a loud single-tone buzz
  const star = renderHanabi(miraiKoe, "starmine");
  const lateStart = Math.min(star.samples.length - 4096, Math.floor(5.8 * star.sr));
  let lateSq = 0;
  for (let i = 0; i < 4096; i++) lateSq += star.samples[lateStart + i] ** 2;
  const lateDb = 20 * Math.log10(Math.sqrt(lateSq / 4096) + 1e-12);
  assert.ok(lateDb < -45, `expected starmine late tail to decay cleanly (no mosquito drone), got ${lateDb.toFixed(1)} dB`);

  // Error handling
  assert.throws(() => renderHanabi(miraiKoe, "unknown_hanabi"));
  assert.throws(() => renderHanabi(miraiKoe.slice(0, 16), "shakudama"));
});
