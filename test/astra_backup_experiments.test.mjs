import test from "node:test";
import assert from "node:assert/strict";
import {
  runIdea30And31SubPulseNoteDelayExperiment,
  runIdea32ArticulatoryJerkAndHermiteExperiment,
  encodeKoe1UnvoicedLookahead36B,
  decodeKoe1UnvoicedLookahead36B,
  runIdea33UnvoicedLookaheadExperiment,
} from "../src/index.mjs";
import { encodeWavToKoe, parseKoeBytes, renderKoeToWav } from "../concepts/koe-script/src/koe_codec.mjs";

test("IDEAS #30 & #31: 10 ms (240-sample) pulse + 1-byte sub-pulse note delay reduces boundary spectral error & captures 1 ms Air Tracer 3-timestamp telemetry", () => {
  const res = runIdea30And31SubPulseNoteDelayExperiment({
    kana: "ままま",
    lipDelaySamples: 60,
    velumDelaySamples: 108,
  });

  assert.equal(res.pulseSamples, 240);
  assert.equal(res.noteOffsets.asynchronyMs, 2.0);
  assert.equal(res.noteOffsets.extraBytesPerNote, 1);
  assert.ok(res.airTracer1ms.telemetryCount > 300, "Expected 1 ms Air Tracer telemetry");
  assert.ok(res.airTracer1ms.telemetryStepSec <= 0.0015);
  assert.ok(res.airTracer1ms.timingTable.length >= 3);
  assert.ok(Number.isFinite(res.airTracer1ms.koe1RoundTripMaeDb));

  // Sub-pulse 1-byte note delay must outperform 10 ms-rounded boundary reconstruction
  assert.equal(res.delayNoteReducesBoundaryError, true);
  assert.ok(res.boundaryComparison.maeReductionDb > 0.1, `Expected positive MAE reduction, got ${res.boundaryComparison.maeReductionDb} dB`);
});

test("IDEAS #32: Articulatory jerk J & 10 ms boundary acceleration jump \\Delta a_k — C2 quintic Hermite beats C1 cubic & pulse-stopped quintic under fixed source/RNG", () => {
  const res = runIdea32ArticulatoryJerkAndHermiteExperiment();
  const v = res.variants;

  // Stopping at every 10 ms pulse (v_k=0, a_k=0) severely inflates jerk (>10x) and spectral error
  assert.equal(res.conclusions.stoppingAtEveryPulseInflatesJerk, true);
  assert.ok(v.stopAtEvery10msPulse.jerkIntegral > v.cubicHermiteC1.jerkIntegral * 10);

  // Sharing acceleration across 10 ms boundaries (C2 quintic Hermite) reduces boundary \Delta a_k, trajectory RMSE, oral pressure RMSE, and spectral MAE
  assert.equal(res.conclusions.quinticEliminatesBoundaryAccelJump, true);
  assert.ok(v.quinticHermiteC2SharedAccel.maxBoundaryAccelJump < v.cubicHermiteC1.maxBoundaryAccelJump * 0.5);
  assert.ok(v.quinticHermiteC2SharedAccel.trajRmse < v.cubicHermiteC1.trajRmse * 0.5);
  assert.ok(v.quinticHermiteC2SharedAccel.pOralRmse < v.cubicHermiteC1.pOralRmse * 0.5);
  assert.ok(v.quinticHermiteC2SharedAccel.spectralMaeDb <= v.cubicHermiteC1.spectralMaeDb);
});

test("IDEAS #33: 36-byte unvoiced preparation in fixed 52-byte KOE1 rows stays 100% bit-identical on legacy renderer and improves sub-frame voicing onset", () => {
  const res = runIdea33UnvoicedLookaheadExperiment({ subFrameOffsetSamples: 48 });

  assert.equal(res.frameBytesPreserved, true, "KOE1 52-byte row layout must not grow by a single byte");
  assert.ok(res.annotatedUnvoicedFrames >= 5);
  assert.equal(res.legacyRendererCompatibility.bitIdentical, true, "Legacy renderKoeToWav must produce bit-identical PCM");
  assert.equal(res.legacyRendererCompatibility.maxSampleDiff, 0);
  assert.equal(res.unvoicedBreathPreservationMaeDb, 0, "Unvoiced aspiration/frication lanes (airErb[12]) must stay untouched");

  // Explicit 36B preparation reduces voicing onset timing error compared to no-lookahead & simple 1-row peek
  const c = res.threeConditionComparison;
  assert.ok(
    c.explicit36BytePreparation.onsetTimingErrorMs < c.noLookahead.onsetTimingErrorMs,
    `Expected explicit 36B onset error (${c.explicit36BytePreparation.onsetTimingErrorMs}ms) < no-lookahead (${c.noLookahead.onsetTimingErrorMs}ms)`
  );

  // Verify CRC-8 guard rejects unannotated legacy zeroed F0=0 rows
  const silentPcm = new Float32Array(2400);
  const rawKoe = encodeWavToKoe(silentPcm, 24000);
  assert.equal(parseKoeBytes(rawKoe).frames[0].f0, 0);
  assert.equal(decodeKoe1UnvoicedLookahead36B(rawKoe, 0), null, "Unannotated F0=0 row must never be misread as lookahead");
  const keepLegacy = renderKoeToWav(rawKoe);
  assert.equal(keepLegacy.pcm.length, 2400);
});
