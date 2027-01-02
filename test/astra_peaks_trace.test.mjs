import test from "node:test";
import assert from "node:assert/strict";
import {
  compute960DftPower,
  measureTreblePeaks24k,
  traceTrebleCrossings24k,
  auditKoe2WithAstraPeaks,
  compareSub10msPhaseOffsetEffect,
} from "../src/index.mjs";
import {
  compileAirGesturePlan,
  traceGesturePlanToAudio,
  analyzeAirTracerBoundaryAndTiming,
} from "../concepts/koe-script/src/index.mjs";

const SR = 24000;

test("measureTreblePeaks24k stays quiet on clean harmonic vowel and flags localized 5.5 kHz burst", () => {
  const n = SR * 0.4; // 400 ms
  const clean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    clean[i] = 0.35 * Math.sin(2 * Math.PI * 220 * t) + 0.15 * Math.sin(2 * Math.PI * 660 * t);
  }
  const cleanRes = measureTreblePeaks24k(clean);
  assert.equal(cleanRes.indices.length, 0);

  const bursty = Float32Array.from(clean);
  const center = Math.round(0.2 * SR);
  for (let i = center - 120; i <= center + 120; i++) {
    const env = 0.5 * (1 - Math.cos((2 * Math.PI * (i - (center - 120))) / 240));
    bursty[i] += 0.12 * env * Math.sin(2 * Math.PI * 5500 * (i / SR));
  }
  const burstRes = measureTreblePeaks24k(bursty);
  assert.ok(burstRes.indices.length >= 1, "expected at least 1 treble peak");
  assert.ok(Math.abs(burstRes.peaksSec[0] - 0.2) < 0.02);

  // Verify 960-point DFT power helper directly
  const p = compute960DftPower(bursty.subarray(center - 240, center + 240));
  assert.equal(p.length, 481);
  // Bin 220 = 5500 Hz / 25 Hz
  assert.ok(p[220] > p[100] * 10);
});

test("traceTrebleCrossings24k detects threshold crossing with identical 480-sample centre window", () => {
  const n = SR * 0.4;
  const base = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    base[i] = 0.30 * Math.sin(2 * Math.PI * 220 * t);
  }
  // Inject a localized 5.5 kHz burst at frame 38 (centre = 38*120 + 240 = 4800 -> t = 0.200 s)
  const centre = 38 * 120 + 240;
  for (let i = centre - 240; i < centre + 240; i++) {
    const env = 0.5 * (1 - Math.cos((2 * Math.PI * (i - (centre - 240))) / 480));
    base[i] += 0.025 * env * Math.sin(2 * Math.PI * 5500 * (i / SR));
  }
  // Put a broad 5.5 kHz pedestal at the +/-5-frame flanks (600 samples away) so prominence is ~12 dB
  const before = Float32Array.from(base);
  const after = Float32Array.from(base);

  // Add a small flank tone ONLY outside the [centre-240, centre+240) window:
  // `before` has slightly stronger flank (prominence < 12 dB), `after` has weaker flank (prominence > 12 dB)
  for (let i = centre - 840; i < centre - 240; i++) {
    before[i] += 0.008 * Math.sin(2 * Math.PI * 5500 * (i / SR));
    after[i] += 0.002 * Math.sin(2 * Math.PI * 5500 * (i / SR));
  }
  for (let i = centre + 240; i < centre + 840; i++) {
    before[i] += 0.008 * Math.sin(2 * Math.PI * 5500 * (i / SR));
    after[i] += 0.002 * Math.sin(2 * Math.PI * 5500 * (i / SR));
  }

  const trace = traceTrebleCrossings24k(before, after);
  assert.equal(trace.beforeCount, 0);
  assert.ok(trace.afterCount >= 1);
  const cross = trace.added.find((e) => e.frameIndex === 38);
  assert.ok(cross, "expected frame 38 to cross into added");
  assert.equal(cross.sameCentreSamples, true);
  assert.equal(cross.maxCentreWindowDiff, 0);
  assert.ok(cross.before.prominenceMarginDb <= 0);
  assert.ok(cross.after.prominenceMarginDb > 0);
  assert.equal(cross.after.isLocalMax, true);
});

test("auditKoe2WithAstraPeaks and compareSub10msPhaseOffsetEffect run on .koe2 utterances", () => {
  const audit = auditKoe2WithAstraPeaks("かたくて");
  assert.equal(audit.kanaText, "かたくて");
  assert.ok(audit.durationSec > 0.2);
  assert.ok(Number.isFinite(audit.refDb));
  assert.ok(Array.isArray(audit.postStopPeaks));

  const cmp = compareSub10msPhaseOffsetEffect("きみのこえ");
  assert.ok(cmp.continuousFrames > cmp.quantized10msFrames);
  assert.ok(Number.isFinite(cmp.lingual3PcRmsDiff));
  assert.ok(cmp.trebleTrace && typeof cmp.trebleTrace.finalPeakDiffDb === "number");
});

test("air_tracer 1 ms telemetry + analyzeAirTracerBoundaryAndTiming (IDEAS #31 & #32)", () => {
  const plan = compileAirGesturePlan("ぱたかま");
  const traced = traceGesturePlanToAudio(plan, {
    captureTelemetry: true,
    telemetryStepSec: 0.001,
  });
  assert.ok(traced.telemetry.length > 200, "expected ~1 ms telemetry resolution");
  const sampleRow = traced.telemetry[10];
  assert.equal(typeof sampleRow.sampleAbs, "number");
  assert.equal(typeof sampleRow.lipArea, "number");
  assert.equal(typeof sampleRow.oralArea, "number");

  const analysis = analyzeAirTracerBoundaryAndTiming(traced);
  assert.ok(analysis.telemetryStepEstSec < 0.002);
  assert.equal(analysis.timingTable.length, plan.consEvents.length);
  for (const row of analysis.timingTable) {
    assert.equal(typeof row.tCommanded, "number");
    assert.ok(row.tTractMoved === null || typeof row.lagTractMs === "number");
    assert.ok(row.tAcousticEmerged === null || typeof row.lagAcousticMs === "number");
  }
  assert.ok(analysis.boundaries.length > 10);
  assert.ok(analysis.maxAbsJump.lipArea >= 0);
  assert.ok(analysis.maxAbsJump.velumArea >= 0);
  assert.ok(analysis.maxAbsJump.minArea >= 0);
});
