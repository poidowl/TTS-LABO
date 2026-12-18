import test from "node:test";
import assert from "node:assert/strict";
import {
  DM01_VERSION,
  DM01_SR,
  DM01_HEADER_BYTES,
  DM01_ROW_BYTES,
  DM01_F0_MIN,
  DM01_F0_MAX,
  DM01_NH,
  DM01_H_CENTERS,
  clampDemonF0,
  buildDm01Bytes,
  parseDm01Bytes,
  encodeDm01,
  decodeDm01,
  makeRandomDm01,
} from "../neon/dm01/dm01_codec.mjs";
import { synthesizeDemonDm01 } from "../neon/dm01/demon_dm01_resolver.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";

test("DM01 v4 stripped physiological sieve format is 16 B/10ms (12.8 kbps) and strictly clamps any F0 into demon manifold", () => {
  assert.equal(DM01_VERSION, 4);
  assert.equal(DM01_ROW_BYTES, 16);
  assert.ok(clampDemonF0(90) >= DM01_F0_MIN && clampDemonF0(90) <= DM01_F0_MAX);
  assert.ok(clampDemonF0(1200) >= DM01_F0_MIN && clampDemonF0(1200) <= DM01_F0_MAX);

  const bytes = buildDm01Bytes([
    { f0: 95, rmsDb: -28 },
    { f0: 1500, rmsDb: -28 },
  ]);
  assert.equal(bytes.length, DM01_HEADER_BYTES + 2 * DM01_ROW_BYTES);
  const parsed = parseDm01Bytes(bytes);
  assert.equal(parsed.version, DM01_VERSION);
  for (const r of parsed.rows) {
    assert.ok(r.f0 >= DM01_F0_MIN && r.f0 <= DM01_F0_MAX, `F0 escaped demon manifold: ${r.f0}`);
  }
});

test("DM01 chaos proof: random garbage bytes still decode to finite, click-free demon PCM", () => {
  const chaos = makeRandomDm01(140, 424242);
  const pcm = decodeDm01(chaos, { seed: 424242 });
  assert.equal(pcm.length, 140 * 480);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(pcm[i]), "non-finite sample on chaos input");
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak > 0.01 && peak <= 0.96, `unexpected chaos peak: ${peak}`);
  const caress = measureAirCaress1D(pcm, DM01_SR);
  assert.ok(!caress.electricClickFlag, `Air-Caress detected click on random DM01 bytes (jerk=${caress.jerkToVelRatio})`);
});

test("DM01 WTW converts even a harsh 110 Hz male sawtooth buzzer into demon manifold cleanly", () => {
  const n = DM01_SR; // 1 second
  const buzz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / DM01_SR;
    const env = i < 2400 ? i / 2400 : i > n - 4800 ? (n - i) / 4800 : 1;
    buzz[i] = 0.25 * env * (2 * ((110 * t) % 1) - 1);
  }
  const dm = encodeDm01(buzz, DM01_SR);
  const parsed = parseDm01Bytes(dm);
  const voiced = parsed.rows.filter((r) => r.f0 > 0);
  assert.ok(voiced.length > 50, "WTW should track voiced frames");
  for (const r of voiced) {
    assert.ok(r.f0 >= DM01_F0_MIN && r.f0 <= DM01_F0_MAX, `WTW F0 escaped manifold: ${r.f0}`);
  }
  const pcm = decodeDm01(dm);
  const caress = measureAirCaress1D(pcm, DM01_SR);
  assert.ok(!caress.electricClickFlag, `Air-Caress detected click on buzzer WTW (jerk=${caress.jerkToVelRatio})`);
});

test("DM01 heppoko rescue: flat 285 Hz monotone with omitted residual is rescued into lively, airy, click-free demon voice", () => {
  const V = { e: [550, 2300], a: [850, 1500], u: [360, 1800], i: [320, 2700], o: [520, 1100] };
  const seq = [["sil", 10], ["e", 14], ["a", 14], ["u", 12], ["i", 14], ["o", 18], ["sil", 10]];
  const rows = [];
  for (const [ph, nF] of seq) {
    for (let j = 0; j < nF; j++) {
      if (ph === "sil") { rows.push({ f0: 0, rmsDb: -96 }); continue; }
      const [f1, f2] = V[ph];
      const h40 = new Float32Array(DM01_NH);
      for (let b = 0; b < DM01_NH; b++) {
        const fc = DM01_H_CENTERS[b];
        h40[b] = -18 * Math.log2(Math.max(1, fc / 300))
          + 14 * Math.exp(-0.5 * ((fc - f1) / 140) ** 2)
          + 12 * Math.exp(-0.5 * ((fc - f2) / 260) ** 2);
      }
      // Deliberately flat 285 Hz, dark tilt, NO resEnv28 / resRmsDb, hard square cuts
      rows.push({ f0: 285, harmRmsDb: -30, harmEnv40: h40 });
    }
  }
  const pcm = decodeDm01(buildDm01Bytes(rows), { seed: 20260419 });
  const caress = measureAirCaress1D(pcm, DM01_SR);
  assert.ok(!caress.electricClickFlag, `Air-Caress detected click on rescued heppoko (jerk=${caress.jerkToVelRatio})`);

  // Re-analyze output to confirm monotone prosody rescue injected living pitch variation (> 2 st)
  const reRows = parseDm01Bytes(encodeDm01(pcm, DM01_SR)).rows;
  const f0s = reRows.filter((r) => r.f0 > 0).map((r) => r.f0).sort((a, b) => a - b);
  assert.ok(f0s.length > 40, "rescued heppoko should produce voiced speech");
  const p10 = f0s[Math.floor(f0s.length * 0.1)];
  const p90 = f0s[Math.floor(f0s.length * 0.9)];
  const swingSt = 12 * Math.log2(p90 / p10);
  assert.ok(swingSt > 1.8, `expected living pitch rescue (>1.8 st), got ${swingSt.toFixed(2)} st`);
});

test("synthesizeDemonDm01 produces deterministic, click-free 48 kHz studio PCM across target and conversational Japanese", () => {
  const a = synthesizeDemonDm01("めがくりくりのこ");
  const b = synthesizeDemonDm01("めがくりくりのこ");
  assert.deepEqual(a.dm01, b.dm01, "DM01 output must be deterministic");
  assert.equal(a.sr, DM01_SR);

  for (const text of [
    "めがくりくりのこ",
    "ねえねえ、きょうもいっしょにあそぼうよ？",
    "おはよー、よくねむれた？またあしたも、おしゃべりしようね。",
  ]) {
    const res = synthesizeDemonDm01(text);
    let peak = 0;
    for (let i = 0; i < res.pcm.length; i++) {
      assert.ok(Number.isFinite(res.pcm[i]), `non-finite sample for "${text}"`);
      const v = Math.abs(res.pcm[i]);
      if (v > peak) peak = v;
    }
    assert.ok(peak > 0.03 && peak <= 0.96, `unexpected peak ${peak} for "${text}"`);
    const caress = measureAirCaress1D(res.pcm, res.sr);
    assert.ok(!caress.electricClickFlag, `Air-Caress click on "${text}" (jerk=${caress.jerkToVelRatio})`);
  }
});
