import test from "node:test";
import assert from "node:assert/strict";
import {
  auditKoe3SignalPair,
  runWorkbenchVoicePipeline,
} from "../src/index.mjs";

function makeSyntheticSpeechLikePcm(sr = 24000) {
  const n = Math.round(sr * 0.6);
  const pcm = new Float32Array(n);
  const lead = Math.round(sr * 0.12);
  const activeEnd = Math.round(sr * 0.48);
  const f0 = 260.0;
  for (let i = lead; i < activeEnd; i++) {
    const t = i / sr;
    const u = (i - lead) / Math.max(1, activeEnd - lead);
    const env = Math.sin(Math.PI * u);
    let v = 0.0;
    for (let k = 1; k <= 12; k++) {
      const f = k * f0;
      const w = 1.0 / (1.0 + Math.pow((f - 760.0) / 240.0, 2)) + 0.35 / (1.0 + Math.pow((f - 1900.0) / 360.0, 2));
      v += w * Math.sin(2.0 * Math.PI * f * t);
    }
    pcm[i] = 0.18 * env * v;
  }
  return pcm;
}

test("koe3_common_bench: identity and KOE3 pipeline satisfy per-frame spectral MAE (<= 2.0 dB) and silence floor", () => {
  const sr = 24000;
  const orig = makeSyntheticSpeechLikePcm(sr);

  const selfAudit = auditKoe3SignalPair(orig, orig, sr);
  assert.ok(selfAudit.specActDb <= 2.0, `Expected self specActDb <= 2.0 dB, got ${selfAudit.specActDb}`);
  assert.ok(selfAudit.quietEnv < 0.2, `Expected quietEnv < 0.2 on silence floor, got ${selfAudit.quietEnv}`);

  const pipe = runWorkbenchVoicePipeline({ samples: orig, sampleRate: sr });
  assert.ok(pipe.audit, "Pipeline should emit audit metrics");
  assert.ok(
    Number.isFinite(pipe.audit.specActDb) && pipe.audit.specActDb <= 2.0,
    `Expected KOE3 roundtrip spec MAE <= 2.0 dB, got ${pipe.audit.specActDb}`
  );
  assert.ok(
    Number.isFinite(pipe.audit.quietEnv) && pipe.audit.quietEnv < 0.2,
    `Expected KOE3 roundtrip quiet silence floor < 0.2, got ${pipe.audit.quietEnv}`
  );
});

test("koe3_common_bench: detects silence floor leak and heavy spectral MAE distortion", () => {
  const sr = 24000;
  const orig = makeSyntheticSpeechLikePcm(sr);

  // Inject noise into silent lead/tail frames -> must violate quiet/silence floor gate
  const leaky = new Float32Array(orig);
  let seed = 0x51a7beef;
  for (let i = 0; i < Math.round(sr * 0.12); i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    leaky[i] = 0.08 * ((seed / 4294967296.0) * 2.0 - 1.0);
  }
  const leakAudit = auditKoe3SignalPair(orig, leaky, sr);
  assert.ok(
    leakAudit.quietEnv >= 0.2,
    `Expected silence-floor leak to trigger quietEnv >= 0.2, got ${leakAudit.quietEnv}`
  );

  // Heavy spectral warp/suppression -> must exceed per-frame spectral MAE <= 2.0 dB
  const distorted = new Float32Array(orig.length);
  for (let i = 0; i < orig.length; i++) {
    distorted[i] = orig[i] * (i % 2 === 0 ? 1.0 : -1.0) * 0.25;
  }
  const distAudit = auditKoe3SignalPair(orig, distorted, sr);
  assert.ok(
    distAudit.specActDb > 2.0,
    `Expected spectral MAE distortion > 2.0 dB, got ${distAudit.specActDb}`
  );
});
