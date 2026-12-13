/**
 * test/koe2_coupled_phase_gestures.test.mjs — Automated Verification for 4-Channel Phase-Gesture `.koe2`
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  VOWEL_3PC_MODES,
  modes3PcToFormants,
  solveCoupledMoraPhaseRing,
  compileKanaToKoe2PhaseScore,
  simulateKoe2DynamicsToFrames,
  auditKoe2Coarticulation,
  speakKanaViaKoe2PhaseGestures,
  auditSteadyVowelSobriety,
} from "../src/index.mjs";

test("1. Kuramoto Split-Gesture Phase Ring: Singleton 120° C-Center vs Geminate `っ` >150° Expansion", () => {
  const singleton = solveCoupledMoraPhaseRing({ kCv: 1.0, kCr: 1.0 });
  assert.ok(Math.abs(singleton.cloDeg - (-60.0)) < 0.15, `Expected CLO ~ -60°, got ${singleton.cloDeg}`);
  assert.ok(Math.abs(singleton.relDeg - 60.0) < 0.15, `Expected REL ~ +60°, got ${singleton.relDeg}`);
  assert.ok(Math.abs(singleton.spanDeg - 120.0) < 0.30, `Expected 120° span, got ${singleton.spanDeg}`);
  assert.ok(Math.abs(singleton.cCenterDeg) < 0.05, `Expected C-center ~ 0°, got ${singleton.cCenterDeg}`);

  const geminate = solveCoupledMoraPhaseRing({ kCv: 1.0, kCr: 2.15 });
  assert.ok(geminate.spanDeg > 152.0, `Expected geminate closure span > 152°, got ${geminate.spanDeg}`);
  assert.ok(Math.abs(geminate.cCenterDeg) < 0.05, `Expected symmetric C-center ~ 0°, got ${geminate.cCenterDeg}`);

  const palatal = solveCoupledMoraPhaseRing({ kCv: 1.0, kCr: 1.0, hasPalatalGlide: true });
  assert.ok(palatal.cloDeg < 0 && palatal.glideDeg > 0, "Palatal CCV C1 and C2 must straddle V=0°!");
  assert.ok(Math.abs(palatal.cCenterDeg) < 0.1, `Expected CCV C-center ~ 0°, got ${palatal.cCenterDeg}`);
});

test("2. 3-PC Holistic Lingual Coordinate Basis reproduces Japanese 5-Vowel Formants accurately", () => {
  const fa = modes3PcToFormants(VOWEL_3PC_MODES.a.q);
  const fi = modes3PcToFormants(VOWEL_3PC_MODES.i.q);
  const fu = modes3PcToFormants(VOWEL_3PC_MODES.u.q);
  const fe = modes3PcToFormants(VOWEL_3PC_MODES.e.q);
  const fo = modes3PcToFormants(VOWEL_3PC_MODES.o.q);

  assert.ok(fa.f1 > 700 && fa.f2 > 1200 && fa.f2 < 1500, `Unexpected /a/: ${JSON.stringify(fa)}`);
  assert.ok(fi.f1 < 360 && fi.f2 > 2400, `Unexpected /i/: ${JSON.stringify(fi)}`);
  assert.ok(fu.f1 < 400 && fu.f2 > 1300 && fu.f2 < 1550, `Unexpected /u/: ${JSON.stringify(fu)}`);
  assert.ok(fe.f1 > 450 && fe.f2 > 2000, `Unexpected /e/: ${JSON.stringify(fe)}`);
  assert.ok(fo.f1 > 430 && fo.f2 < 1100, `Unexpected /o/: ${JSON.stringify(fo)}`);
});

test("3. 0° In-Phase CV Co-Initiation & Tokyo High-Vowel Devoicing + Nasal Assimilation", () => {
  const score = compileKanaToKoe2PhaseScore("きっぷとふうせん、さんぽとさんか。");
  const { frames, events } = simulateKoe2DynamicsToFrames(score);
  const audit = auditKoe2Coarticulation(events, frames);

  // `っ` must fold into `っぷ` as a physical geminate mora!
  const ppu = score.find((s) => s.kana === "っぷ");
  assert.ok(ppu && ppu.isGeminate, "Expected `っ` + `ぷ` to fuse into geminate `っぷ`");
  assert.ok(ppu.ring.spanDeg > 150.0);

  // `ん` before `ぽ` ([m] labial 880 Hz) vs `ん` before `か` ([ŋ] velar 1240 Hz)
  const nasals = score.filter((s) => s.kind === "NASAL_MORA");
  assert.equal(nasals.length, 3); // ふうせん, さんぽ, さんか
  assert.equal(nasals[1].velic.nz1, 880);
  assert.equal(nasals[2].velic.nz1, 1240);

  // High-vowel devoicing on `き` before `っぷ` (`k` + `i` + voiceless `pp`)!
  const ki = score.find((s) => s.kana === "き");
  assert.ok(ki && ki.devoiced, "Expected unaccented phrase-initial `き` before `っぷ` to devoice!");

  // 0° In-Phase Coarticulation Proof: at consonant release of `ふ` (after `と`), vowel `/u/` is already well underway!
  const fuTrans = audit.cvTransitions.find((t) => t.kana === "ふ");
  assert.ok(fuTrans && fuTrans.progressAtRelease > 0.35, `Expected >35% vowel progress at /fu/ release, got ${fuTrans?.progressAtRelease}`);
});

test("4. Full `.koe2` Audio Synthesis (ARIS 22P/2Z & VocalTrax44 Passive Waveguide)", () => {
  const resAris = speakKanaViaKoe2PhaseGestures("こんにちは、しゃっきりはるこです！", {
    sr: 24000,
    engine: "aris",
    encodeWav: true,
  });
  assert.ok(resAris.samples.length > 12000);
  assert.ok(resAris.wavBytes && resAris.wavBytes.length === 44 + resAris.samples.length * 2);
  for (let i = 0; i < resAris.samples.length; i++) {
    assert.ok(Number.isFinite(resAris.samples[i]), `Non-finite sample at ${i}`);
  }
  assert.ok(resAris.koe2Script.includes("KOE2-PHASE-GESTURE v2.0"));

  const resVt = speakKanaViaKoe2PhaseGestures("ふうせんとぱん", {
    sr: 24000,
    engine: "vocaltrax44",
  });
  assert.ok(resVt.passivityProof && resVt.passivityProof.passiveVerified === true);
});

test("5. Moraic `ん`, standalone `っ` and mixed phrases synthesize without crashing (every oral channel carries a `kind`)", () => {
  for (const text of ["ん", "っ", "あっ", "さんぽ", "んっ", "こんにちは、しゃっきりはるこです！", "きっぷとふうせん、さんぽとさんか。"]) {
    const score = compileKanaToKoe2PhaseScore(text);
    for (const s of score) assert.equal(typeof s.oral.kind, "string", `oral.kind missing for ${s.kana} in ${text}`);
    for (const engine of ["aris", "vocaltrax44"]) {
      const res = speakKanaViaKoe2PhaseGestures(text, { sr: 24000, engine });
      assert.ok(res.samples.length > 1000, `${text}/${engine}: empty output`);
      let peak = 0;
      for (let i = 0; i < res.samples.length; i++) {
        assert.ok(Number.isFinite(res.samples[i]), `${text}/${engine}: non-finite sample at ${i}`);
        peak = Math.max(peak, Math.abs(res.samples[i]));
      }
      assert.ok(peak > 0.5, `${text}/${engine}: inaudible (peak ${peak})`);
    }
  }
});

test("6. Palatal CCV C-center is exactly symmetric and independent of coupling / initial condition; VocalTrax44 is finite, audible & passive", () => {
  for (const ratio of [0.8, 1.0, 1.15, 1.6]) {
    const r = solveCoupledMoraPhaseRing({ kCv: 1.0, kCr: 1.0, hasPalatalGlide: true, palatalCouplingRatio: ratio });
    assert.ok(Math.abs(r.cCenterDeg) < 0.05, `ratio ${ratio}: C-center ${r.cCenterDeg}`);
    assert.ok(r.cloDeg < 0 && r.glideDeg > 0);
    assert.ok(Math.abs(r.spanDeg - r.exactAnalyticSpanDeg) < 0.5, `ratio ${ratio}: span ${r.spanDeg} vs analytic ${r.exactAnalyticSpanDeg}`);
  }
  const vt = speakKanaViaKoe2PhaseGestures("あいうえお", { engine: "vocaltrax44" });
  assert.equal(vt.passivityProof.passiveVerified, true);
  assert.ok(vt.passivityProof.globalEnergyConserved);
  assert.ok(vt.samples.every((x) => Number.isFinite(x)));
});

test("7. Sobriety audit: steady clean `.koe2` speech passes on both engines", () => {
  for (const engine of ["aris", "vocaltrax44"]) {
    for (const text of ["こんにちは、しゃっきりはるこです！", "きっぷとふうせん、さんぽとさんか。", "あおいえ", "かさたな", "さんぽ", "ありがとうございます、とてもうれしいです。"]) {
      const res = speakKanaViaKoe2PhaseGestures(text, { sr: 24000, engine });
      assert.ok(res.audit, `${text}/${engine}: no audit`);
      assert.equal(res.audit.verdict, "PASS_SOBER_CLEAN", `${text}/${engine}: ${JSON.stringify(res.audit.sobriety)} ${JSON.stringify(res.auditWindow)}`);
    }
  }
  // utterances without any clean voiced vowel have nothing to audit
  assert.equal(speakKanaViaKoe2PhaseGestures("ん").audit, null);
  assert.equal(speakKanaViaKoe2PhaseGestures("っ").audit, null);
});

test("8. Sobriety audit stays a falsifier: formant slur, pharyngeal boom and non-plateau windows do NOT pass", () => {
  const sr = 24000, f0 = 230, N = Math.round(0.4 * sr);
  const make = (fcFn, boom = 0) => {
    const x = new Float64Array(N);
    let ph = 0;
    for (let n = 0; n < N; n++) {
      const t = n / sr, fc = fcFn(t);
      ph += (2 * Math.PI * f0) / sr;
      let v = 0;
      for (let k = 1; k * f0 < 3600; k++) v += Math.exp(-Math.pow((k * f0 - fc) / 350, 2)) * Math.sin(k * ph);
      x[n] = 0.1 * (v + boom * Math.sin(2 * Math.PI * 270 * t));
    }
    return x;
  };
  const win = { centerFrame: { f0, rd: 0.9, f1: 340, f2: 1400, f3: 2800, b1: 100, b2: 150, b3: 200 }, centerSec: 0.2, winSec: 0.08, steady: true };
  assert.equal(auditSteadyVowelSobriety(make(() => 1400), sr, 60, win, "aris").verdict, "PASS_SOBER_CLEAN");
  const slur = auditSteadyVowelSobriety(make((t) => 500 + ((t - 0.16) / 0.08) * 1700), sr, 60, win, "aris");
  assert.equal(slur.verdict, "FAIL_DRUNK_SLUR");
  assert.equal(slur.sobriety.status, "SLURRED_DRUNK_WOBBLE");
  const boomy = auditSteadyVowelSobriety(make(() => 1400, 40), sr, 60, win, "aris");
  assert.equal(boomy.sobriety.status, "BOOMY_PHARYNGEAL_MUD");
  assert.equal(boomy.verdict, "FAIL_DRUNK_SLUR");

  // The harmonic-locked drift is stable where the meter's fixed-grid centroid aliases on a perfectly steady voice
  const steady = make(() => 1400);
  const drifts = [];
  for (const c of [0.17, 0.174, 0.178, 0.182, 0.186, 0.19, 0.194, 0.198, 0.202, 0.206]) {
    drifts.push(auditSteadyVowelSobriety(steady, sr, 60, { ...win, centerSec: c }, "aris").sobriety.centroidDriftHzPer100ms);
  }
  assert.ok(Math.max(...drifts) < 50, `harmonic drift on a steady voice: ${drifts}`);

  // A transition-only window can never be certified: it is INCONCLUSIVE (or FAIL), never PASS_SOBER_CLEAN on a moving window
  const moving = auditSteadyVowelSobriety(make((t) => 500 + ((t - 0.16) / 0.08) * 1700), sr, 60, { ...win, steady: false }, "aris");
  assert.notEqual(moving.verdict, "PASS_SOBER_CLEAN");
});
