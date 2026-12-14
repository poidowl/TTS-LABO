import test from "node:test";
import assert from "node:assert/strict";
import {
  synthAkina,
  AKINA_PRESETS,
  AKINA_SR,
  synthHaruko,
  evaluateAkinaHusky,
  formatAkinaAuditMarkdown,
  evaluateFlight8Corpus,
  evaluateMirror16,
  DEFAULT_PROTOCOL,
  concatSamplesWithPause,
} from "../src/index.mjs";
import { runEngine } from "../cli.mjs";

const BALLAD_PHRASE = "恋なんて、もう、知らないわー。飾りじゃないのよ、涙はー。";

for (const presetKey of Object.keys(AKINA_PRESETS)) {
  test(`akina engine: ${presetKey} passes all 5 Akina physical axes and Anti-Goodhart lab gates`, () => {
    const presetCfg = AKINA_PRESETS[presetKey];
    const res = synthAkina(BALLAD_PHRASE, { preset: presetKey });
    assert.equal(res.sr, AKINA_SR);
    assert.ok(res.samples.length > AKINA_SR * 2, "expected >= 2s synthesized 48 kHz audio");
    assert.ok(res.wav instanceof Uint8Array && res.wav.byteLength > res.samples.length * 2);

    const audit = evaluateAkinaHusky(res.samples, res.sr, { whisperMode: presetCfg.whisperMode });
    assert.equal(
      audit.verdict,
      "AKINA_AUTHENTIC",
      `${presetKey} failed Akina audit:\n${formatAkinaAuditMarkdown(audit, presetKey)}`
    );
    assert.equal(audit.passedAxesCount, 5);
    assert.equal(audit.allGatesClear, true);
    assert.equal(audit.metrics.triggeredMirrors.length, 0);
    assert.ok(audit.metrics.medianF0Hz >= 158 && audit.metrics.medianF0Hz <= 246);
    assert.ok(audit.metrics.highBand4k10kPct >= 0.30);
    assert.ok(audit.metrics.tailExhaleLiftDb >= 1.8);
    assert.ok(audit.metrics.caressScorePct >= 80);
  });
}

test("akina engine: Flight-8 Japanese corpus achieves 8/8 SOBER_CRISP & >= 5D vocal-tract SVD", () => {
  const fl = evaluateFlight8Corpus((txt) => synthAkina(txt, { preset: "akina" }));
  assert.equal(fl.sobrietyPassCount, 8, `expected 8/8 SOBER_CRISP, got ${fl.sobrietyPassCount}/8`);
  assert.ok(fl.pooledTractSvd90 >= 5, `expected tractSvd90 >= 5, got ${fl.pooledTractSvd90}`);
  assert.ok(fl.maxPlateauDriftDb <= 0.58, `expected maxPlateauDriftDb <= 0.58, got ${fl.maxPlateauDriftDb}`);
  assert.ok(fl.maxPharyngealCombDb <= 2.04, `expected maxPharyngealCombDb <= 2.04, got ${fl.maxPharyngealCombDb}`);
});

test("akina engine: DEFAULT_PROTOCOL L1, L2, and CONCAT pass 0/31 Mirrors with <= 15 ms tail drift", () => {
  const l1 = synthAkina(DEFAULT_PROTOCOL.L1, { preset: "akina" });
  const l2 = synthAkina(DEFAULT_PROTOCOL.L2, { preset: "akina" });
  const concatSamples = concatSamplesWithPause(l1.samples, l2.samples, l1.sr, DEFAULT_PROTOCOL.pauseSec);

  const mL1 = evaluateMirror16(l1.samples, l1.sr);
  const mL2 = evaluateMirror16(l2.samples, l2.sr);
  const mCC = evaluateMirror16(concatSamples, l1.sr);

  assert.deepEqual(mL1.mirrors.filter((m) => m.triggered).map((m) => m.id), []);
  assert.deepEqual(mL2.mirrors.filter((m) => m.triggered).map((m) => m.id), []);
  assert.deepEqual(mCC.mirrors.filter((m) => m.triggered).map((m) => m.id), []);

  const tailDriftMs = Math.abs(mL2.invariants.localTailMs - mCC.invariants.localTailMs);
  assert.ok(tailDriftMs <= 15.0, `expected pause-isolated tail drift <= 15 ms, got ${tailDriftMs} ms`);
});

test("akina audit falsifier: rejects 300 Hz soprano (haruko), flat slack mumble, constant warble, and muffled LPF", () => {
  // 1. Soprano 300 Hz reference (Haruko) must fail A1 contralto register
  const har = synthHaruko(BALLAD_PHRASE);
  const audHar = evaluateAkinaHusky(har.samples, har.sr);
  assert.equal(audHar.verdict, "INCOMPLETE_ARCHETYPE");
  assert.equal(audHar.axes.find((a) => a.id === "A1_ALTO_FEMALE_REGISTER").passed, false);

  // 2. Flat uniform-slack mumble (whisperToEdgeSwing = 0) must fail A2 dynamics
  const flat = synthAkina(BALLAD_PHRASE, { preset: "akina", whisperToEdgeSwing: 0.0 });
  const audFlat = evaluateAkinaHusky(flat.samples, flat.sr);
  assert.equal(audFlat.verdict, "INCOMPLETE_ARCHETYPE");
  assert.equal(audFlat.axes.find((a) => a.id === "A2_WHISPER_TO_EDGE_DYNAMICS").passed, false);

  // 3. Constant-onset warble (periodic 6.5 Hz FM from t=0 across entire clip) must fail A3 delayed vibrato
  const base = synthAkina(BALLAD_PHRASE, { preset: "akina", chirimenDepthCents: 0.0 });
  const warbled = new Float32Array(base.samples.length);
  for (let i = 0; i < warbled.length; i++) {
    const t = i / base.sr;
    const delaySamples = 52.0 * (1.0 - Math.cos(2.0 * Math.PI * 6.5 * t));
    const pos = Math.max(0, Math.min(base.samples.length - 2, i - delaySamples));
    const i0 = pos | 0;
    const frac = pos - i0;
    warbled[i] = base.samples[i0] * (1 - frac) + base.samples[i0 + 1] * frac;
  }
  const audWarble = evaluateAkinaHusky(warbled, base.sr);
  assert.equal(audWarble.verdict, "INCOMPLETE_ARCHETYPE");
  assert.equal(audWarble.axes.find((a) => a.id === "A3_DELAYED_CHIRIMEN_VIBRATO").passed, false);

  // 4. Muffled 3.2 kHz LPF ("KOMORU" Goodhart trap) must fail A4 open air >= 0.30%
  const muffled = new Float32Array(base.samples.length);
  const alpha = 1.0 - Math.exp((-2.0 * Math.PI * 2400.0) / base.sr);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < base.samples.length; i++) {
    y1 += alpha * (base.samples[i] - y1);
    y2 += alpha * (y1 - y2);
    muffled[i] = y2;
  }
  const audMuffled = evaluateAkinaHusky(muffled, base.sr);
  assert.equal(audMuffled.verdict, "INCOMPLETE_ARCHETYPE");
  assert.equal(audMuffled.axes.find((a) => a.id === "A4_TURBULENT_HUSK_OPEN_AIR").passed, false);
});

test("cli integration: runEngine supports akina presets and overrides", () => {
  const out = runEngine("akina_desire", "難破船", { huskyBreath: 1.08, chirimenDepthCents: 25 });
  assert.equal(out.sr, 48000);
  assert.ok(out.samples.length > 24000);
});

test("single-variable ablation: 'あのね、ちょっと聞いて？' freezes voiced core (0.00 dB drift) across 0 / 50 / 100 ms tail breath", () => {
  const phrase = "あのね、ちょっと聞いて？";
  const r0 = synthAkina(phrase, { preset: "akina_talk", tailBreathMs: 0, seed: 2026 });
  const r50 = synthAkina(phrase, { preset: "akina_talk", tailBreathMs: 50, seed: 2026, fixedGain: r0.appliedGain });
  const r100 = synthAkina(phrase, { preset: "akina_talk", tailBreathMs: 100, seed: 2026, fixedGain: r0.appliedGain });

  // Voiced core [0 .. curT] must be sample-for-sample identical (zero pitch/timbre/volume confound!)
  const coreEnd = Math.floor(r0.voicedEndSec * r0.sr) - 480;
  assert.ok(coreEnd > r0.sr * 0.8, "expected >= 0.8s voiced core for 'あのね、ちょっと聞いて？'");
  let maxCoreDiff50 = 0, maxCoreDiff100 = 0;
  for (let i = 0; i < coreEnd; i++) {
    maxCoreDiff50 = Math.max(maxCoreDiff50, Math.abs(r50.samples[i] - r0.samples[i]));
    maxCoreDiff100 = Math.max(maxCoreDiff100, Math.abs(r100.samples[i] - r0.samples[i]));
  }
  assert.ok(maxCoreDiff50 < 1e-6, `expected identical voiced core at 50ms, maxDiff=${maxCoreDiff50}`);
  assert.ok(maxCoreDiff100 < 1e-6, `expected identical voiced core at 100ms, maxDiff=${maxCoreDiff100}`);

  // Post-voicing breath tail energy [curT + 45ms .. curT + 185ms] must strictly increase 0 < 50 < 100 ms
  const tStart = Math.floor((r0.voicedEndSec + 0.075) * r0.sr);
  const tEnd = Math.min(r0.samples.length, Math.floor((r0.voicedEndSec + 0.215) * r0.sr));
  const tailEnergy = (arr) => {
    let sq = 0;
    for (let i = tStart; i < tEnd; i++) sq += arr[i] * arr[i];
    return sq / Math.max(1, tEnd - tStart);
  };
  const e0 = tailEnergy(r0.samples);
  const e50 = tailEnergy(r50.samples);
  const e100 = tailEnergy(r100.samples);
  assert.ok(e50 > e0 * 1.35, `expected 50ms breath tail > 0ms (${e50} vs ${e0})`);
  assert.ok(e100 > e50 * 1.25, `expected 100ms breath tail > 50ms (${e100} vs ${e50})`);
});
