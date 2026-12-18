import test from "node:test";
import assert from "node:assert/strict";
import {
  DM01_SR,
  DM01_HEADER_BYTES,
  DM01_ROW_BYTES,
  DM01_F0_MIN,
  DM01_F0_MAX,
  clampDemonF0,
  buildDm01Bytes,
  parseDm01Bytes,
  encodeDm01,
  decodeDm01,
  makeRandomDm01,
} from "../neon/dm01/dm01_codec.mjs";
import { synthesizeDemonDm01 } from "../neon/dm01/demon_dm01_resolver.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";

test("DM01 binary format is 16 B/10ms (12.8 kbps) and strictly clamps any F0 into demon manifold", () => {
  assert.ok(clampDemonF0(90) >= DM01_F0_MIN && clampDemonF0(90) <= DM01_F0_MAX);
  assert.ok(clampDemonF0(1200) >= DM01_F0_MIN && clampDemonF0(1200) <= DM01_F0_MAX);

  const bytes = buildDm01Bytes([
    { f0: 95, gainDb: -12, f1: 500, f2: 1800, f3: 3000 },
    { f0: 1500, gainDb: -12, f1: 20, f2: 9999, f3: 5000 },
  ]);
  assert.equal(bytes.length, DM01_HEADER_BYTES + 2 * DM01_ROW_BYTES);
  const parsed = parseDm01Bytes(bytes);
  for (const r of parsed.rows) {
    assert.ok(r.f0 >= DM01_F0_MIN && r.f0 <= DM01_F0_MAX, `F0 escaped demon manifold: ${r.f0}`);
  }
});

test("DM01 chaos proof: random garbage bytes still decode to finite, click-free demon PCM", () => {
  const chaos = makeRandomDm01(120, 424242);
  const pcm = decodeDm01(chaos, { seed: 424242 });
  assert.equal(pcm.length, 120 * 480);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(pcm[i]), "non-finite sample on chaos input");
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak > 0.02 && peak <= 0.96, `unexpected chaos peak: ${peak}`);
  const caress = measureAirCaress1D(pcm, DM01_SR);
  assert.ok(!caress.electricClickFlag, "Air-Caress detected click on random DM01 bytes");
});

test("DM01 WTW converts even a 110 Hz male buzzer into demon manifold cleanly", () => {
  const n = DM01_SR; // 1 second
  const buzz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / DM01_SR;
    const env = i < 2400 ? i / 2400 : i > n - 4800 ? (n - i) / 4800 : 1;
    // Harsh 110 Hz sawtooth buzzer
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
  assert.ok(!caress.electricClickFlag, "Air-Caress detected click on WTW output");
});

test("synthesizeDemonDm01 produces deterministic, click-free 48 kHz PCM", () => {
  const a = synthesizeDemonDm01("めがくりくりのこ");
  const b = synthesizeDemonDm01("めがくりくりのこ");
  assert.deepEqual(a.dm01, b.dm01, "DM01 output must be deterministic");
  assert.equal(a.sr, DM01_SR);
  let peak = 0;
  for (let i = 0; i < a.pcm.length; i++) {
    assert.ok(Number.isFinite(a.pcm[i]), "non-finite sample");
    const v = Math.abs(a.pcm[i]);
    if (v > peak) peak = v;
  }
  assert.ok(peak > 0.03 && peak <= 0.96, `unexpected peak: ${peak}`);
  const caress = measureAirCaress1D(a.pcm, a.sr);
  assert.ok(!caress.electricClickFlag, "Air-Caress detected click on DM01 TTS");
});
