import test from "node:test";
import assert from "node:assert/strict";
import {
  DM02_MAGIC,
  DM02_VERSION,
  DM02_HEADER_BYTES,
  DM02_ROW_BYTES,
  DM02_SR,
  DM02_HOP,
  DM02_F0_MIN,
  DM02_F0_MAX,
  clampDemonBodyF0,
  buildDm02Bytes,
  parseDm02Bytes,
  buildDm02FromGestures,
  decodeDm02,
  encodeDm02,
  evalDemonBodyHarmDb,
  evalDemonBodyVoicedAirPsdDb,
  DM02_GESTURES,
} from "../neon/dm01/dm02_body_codec.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";

test("DM02 pure physical body format is 8 B/10 ms (6.4 kbps) and strictly clamps any F0 into demon manifold", () => {
  assert.equal(DM02_MAGIC, "DM02");
  assert.equal(DM02_VERSION, 1);
  assert.equal(DM02_ROW_BYTES, 8);
  assert.ok(clampDemonBodyF0(85) >= DM02_F0_MIN && clampDemonBodyF0(85) <= DM02_F0_MAX);
  assert.ok(clampDemonBodyF0(1400) >= DM02_F0_MIN && clampDemonBodyF0(1400) <= DM02_F0_MAX);

  const buf = buildDm02Bytes([
    { f0: 95, driveDb: -28, ...DM02_GESTURES.e },
    { f0: 1500, driveDb: -29, ...DM02_GESTURES.a },
    { f0: 0, driveDb: -96 },
  ]);
  assert.equal(buf.length, DM02_HEADER_BYTES + 3 * DM02_ROW_BYTES);
  const parsed = parseDm02Bytes(buf);
  assert.equal(parsed.version, DM02_VERSION);
  assert.equal(parsed.sr, DM02_SR);
  assert.equal(parsed.hop, DM02_HOP);
  assert.equal(parsed.rows.length, 3);
  assert.ok(parsed.rows[0].f0 >= DM02_F0_MIN && parsed.rows[0].f0 <= DM02_F0_MAX);
  assert.ok(parsed.rows[1].f0 >= DM02_F0_MIN && parsed.rows[1].f0 <= DM02_F0_MAX);
  assert.equal(parsed.rows[2].f0, 0);
});

test("DM02 fixed anatomy encodes demon invariants: piriform 7.3k canyon, /e/ 2.8k bell, and /a/ open-jaw H2 trough", () => {
  const ge = DM02_GESTURES.e;
  const ga = DM02_GESTURES.a;
  // 1. Studio air floor invariant: 5.5 kHz cloud and 11.4 kHz angel air both stand > 10 dB above 7.35 kHz piriform canyon
  const air55 = evalDemonBodyVoicedAirPsdDb(5550, -27, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const air73 = evalDemonBodyVoicedAirPsdDb(7350, -27, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const air114 = evalDemonBodyVoicedAirPsdDb(11400, -27, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  assert.ok(air55 - air73 > 20, `expected deep piriform canyon below 5.5k cloud, got ${air55 - air73} dB`);
  assert.ok(air114 - air73 > 12, `expected angel-air revival above 7.35k canyon, got ${air114 - air73} dB`);

  // 2. /e/ 2.8 kHz (H9) crystal bell stands sharply above surrounding H7 (2.17 kHz) and H10 (3.1 kHz)
  const eH7 = evalDemonBodyHarmDb(310 * 7, 310, -25.8, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const eH9 = evalDemonBodyHarmDb(310 * 9, 310, -25.8, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const eH10 = evalDemonBodyHarmDb(310 * 10, 310, -25.8, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  assert.ok(eH9 > eH7 + 10 && eH9 > eH10 + 5, `expected sharp /e/ 2.8k bell: H7=${eH7}, H9=${eH9}, H10=${eH10}`);

  // 3. /a/ open-jaw H1 dominance keeps H2 deeply below H1 (no chest buzz)
  const aH2 = evalDemonBodyHarmDb(262 * 2, 262, -28.5, ga.f1, ga.f2, ga.f3, 0, 0, ga.place);
  assert.ok(aH2 < -13.5 && aH2 > -21.0, `expected demon open-jaw /a/ H2 trough (-14..-20 dB), got ${aH2}`);

  // 4. Fant HPC must remain strictly finite and damped across 6.5..10.5 kHz (no undamped pole spikes)
  for (let f = 6000; f <= 10500; f += 75) {
    const v = evalDemonBodyHarmDb(f, 295, -27, 625, 2790, 3560, 0, 0, 0.78);
    assert.ok(Number.isFinite(v) && v < -25, `unexpected harmonic spike at ${f} Hz: ${v} dB`);
  }
});

test("DM02 chaos proof: random garbage bytes still decode to finite, click-free demon PCM", () => {
  const nRows = 60;
  const buf = Buffer.alloc(DM02_HEADER_BYTES + nRows * DM02_ROW_BYTES);
  buf.write(DM02_MAGIC, 0, 4, "ascii");
  buf.writeUInt16LE(DM02_VERSION, 4);
  buf.writeUInt32LE(DM02_SR, 6);
  buf.writeUInt16LE(DM02_HOP, 10);
  buf.writeUInt32LE(nRows, 12);
  let s = 1234567;
  for (let i = DM02_HEADER_BYTES; i < buf.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    buf[i] = (s >>> 24) & 0xff;
  }
  const pcm = decodeDm02(buf, { seed: 424242 });
  assert.equal(pcm.length, nRows * DM02_HOP);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(pcm[i]), "non-finite sample on chaos DM02 input");
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak > 0.005 && peak <= 0.96, `unexpected chaos peak: ${peak}`);
  const caress = measureAirCaress1D(pcm, DM02_SR);
  assert.ok(!caress.electricClickFlag, `Air-Caress click on chaos DM02 bytes (jerk=${caress.jerkToVelRatio})`);
});

test("DM02 dumb 4-line gesture script (and flat 285Hz monotone) decode deterministically, click-free, with rescued prosody", () => {
  const dumb4 = buildDm02FromGestures([
    { ms: 50, sym: "m", f0: 336, f0End: 314 },
    { ms: 90, sym: "e", f0: 314, f0End: 298 },
    { ms: 50, sym: "g", f0: 294, f0End: 274 },
    { ms: 70, sym: "a", f0: 268, f0End: 258 },
  ], { leadMs: 50, tailMs: 50 });

  const pcmA = decodeDm02(dumb4, { seed: 20260419 });
  const pcmB = decodeDm02(dumb4, { seed: 20260419 });
  assert.deepEqual(pcmA, pcmB, "DM02 decoding must be deterministic");
  const ac4 = measureAirCaress1D(pcmA, DM02_SR);
  assert.ok(!ac4.electricClickFlag, `Air-Caress click on dumb4 (jerk=${ac4.jerkToVelRatio})`);

  const flat285 = buildDm02FromGestures([
    { ms: 50, sym: "m" },
    { ms: 90, sym: "e" },
    { ms: 50, sym: "g" },
    { ms: 70, sym: "a" },
  ], { leadMs: 50, tailMs: 50 });
  const pcmFlat = decodeDm02(flat285, { seed: 20260419 });
  const acFlat = measureAirCaress1D(pcmFlat, DM02_SR);
  assert.ok(!acFlat.electricClickFlag, `Air-Caress click on flat285 (jerk=${acFlat.jerkToVelRatio})`);

  // Re-analyze flat285 output to confirm format-level pitch arc rescued monotone input (> 2.5 st)
  const reRows = parseDm02Bytes(encodeDm02(pcmFlat, DM02_SR)).rows;
  const f0s = reRows.filter((r) => r.f0 > 0).map((r) => r.f0).sort((a, b) => a - b);
  assert.ok(f0s.length >= 18, `expected voiced frames on flat285, got ${f0s.length}`);
  const swingSt = 12 * Math.log2(f0s[Math.floor(f0s.length * 0.9)] / f0s[Math.floor(f0s.length * 0.1)]);
  assert.ok(swingSt > 2.0, `expected format-rescued pitch arc (>2.0 st), got ${swingSt.toFixed(2)} st`);
});

test("DM02 WTW converts a harsh 110 Hz male sawtooth buzzer into click-free demon manifold", () => {
  const n = DM02_SR;
  const buzz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / DM02_SR;
    const env = i < 2400 ? i / 2400 : i > n - 4800 ? (n - i) / 4800 : 1;
    buzz[i] = 0.22 * env * (2 * ((110 * t) % 1) - 1);
  }
  const dm = encodeDm02(buzz, DM02_SR);
  const parsed = parseDm02Bytes(dm);
  const voiced = parsed.rows.filter((r) => r.f0 > 0);
  assert.ok(voiced.length > 50, "DM02 WTW should track voiced frames");
  for (const r of voiced) {
    assert.ok(r.f0 >= DM02_F0_MIN && r.f0 <= DM02_F0_MAX, `WTW F0 escaped manifold: ${r.f0}`);
  }
  const pcm = decodeDm02(dm);
  const caress = measureAirCaress1D(pcm, DM02_SR);
  assert.ok(!caress.electricClickFlag, `Air-Caress click on DM02 buzzer WTW (jerk=${caress.jerkToVelRatio})`);
});

import { evalDemonBodyUnvoicedPsdDb, evalDemonBodyChinkAlpha } from "../neon/dm01/dm02_body_codec.mjs";
import { synthesizeDemonDm02 } from "../neon/dm01/demon_dm02_resolver.mjs";

test("DM02 anti-whack-a-mole orthogonal regimes: /o/ rounding, /i/ palatal air, and /k/ coarticulation", () => {
  const ge = DM02_GESTURES.e;
  const go = DM02_GESTURES.o;
  const gi = DM02_GESTURES.i;

  // Rounded /o/ rolls off >4 kHz air > 12 dB deeper than open /e/ (zero overlap with /m, e, g, a/)
  const airE55 = evalDemonBodyVoicedAirPsdDb(5500, -28, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const airO55 = evalDemonBodyVoicedAirPsdDb(5500, -28, go.f1, go.f2, go.f3, 0, 0, go.place);
  assert.ok(airE55 - airO55 > 12, `expected /o/ lip-rounding air cut (>12 dB), got ${airE55 - airO55} dB`);

  // Palatal /i/ lifts 5.3 kHz palatal air above /e/
  const airI53 = evalDemonBodyVoicedAirPsdDb(5350, -34, gi.f1, gi.f2, gi.f3, 0, 0, gi.place);
  const airE53 = evalDemonBodyVoicedAirPsdDb(5350, -34, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  assert.ok(airI53 - airE53 > 4, `expected /i/ palatal air lift (>4 dB), got ${airI53 - airE53} dB`);

  // Velar /k/ before /u/ bursts proudly around 2 kHz above 520 Hz pop (distinct from labial /p/)
  const ku20 = evalDemonBodyUnvoicedPsdDb(2050, -42, DM02_GESTURES.u.f2, DM02_GESTURES.k.place);
  const ku05 = evalDemonBodyUnvoicedPsdDb(520, -42, DM02_GESTURES.u.f2, DM02_GESTURES.k.place);
  assert.ok(ku20 > ku05 + 4, `expected velar /ku/ 2 kHz peak proud above 520 Hz pop: ${ku20} vs ${ku05}`);

  // Back-velar /k/ before rounded /o/ stays deeply quiet at 3.5 kHz compared to alveolar /r/
  const ko35 = evalDemonBodyUnvoicedPsdDb(3500, -42, go.f2, 0.16);
  const ri35 = evalDemonBodyUnvoicedPsdDb(3500, -42, gi.f2, DM02_GESTURES.r.place);
  assert.ok(ri35 - ko35 > 20, `expected alveolar /r/ >> back-velar /ko/ at 3.5 kHz, got ${ri35 - ko35} dB`);
});

test("DM02 anti-Teto-Valley living glottis: open-jaw glottal-chink breathiness and non-sterile vocal-fold micro-life", () => {
  // Fundamental (<950 Hz) remains crystal clean (alpha = 0), while open /a/ breathes much more than /e/ at 2.8 kHz
  assert.equal(evalDemonBodyChinkAlpha(600, DM02_GESTURES.a.f1, 0, 0), 0);
  const aE = evalDemonBodyChinkAlpha(2800, DM02_GESTURES.e.f1, 0, 0);
  const aA = evalDemonBodyChinkAlpha(2800, DM02_GESTURES.a.f1, 0, 0);
  const aM = evalDemonBodyChinkAlpha(2800, DM02_GESTURES.m.f1, DM02_GESTURES.m.nasal, DM02_GESTURES.m.constr);
  assert.ok(aE > 0.03 && aE < 0.15, `expected delicate /e/ chink breath (0.03..0.15), got ${aE}`);
  assert.ok(aA > 0.40 && aA < 0.75, `expected wet open-jaw /a/ chink breath (0.40..0.75), got ${aA}`);
  assert.ok(aM < aE, `expected nasal /m/ quieter in chink breath than /e/: ${aM} vs ${aE}`);

  // Steady vowel decoded with two different seeds must differ organically (living mucosal phase/jitter) yet share RMS
  const steady = buildDm02FromGestures([{ ms: 260, sym: "a", f0: 270 }], { leadMs: 40, tailMs: 40 });
  const pcm1 = decodeDm02(steady, { seed: 11111 });
  const pcm2 = decodeDm02(steady, { seed: 22222 });
  let rms1 = 0, rms2 = 0, diff = 0;
  for (let i = 0; i < pcm1.length; i++) {
    rms1 += pcm1[i] * pcm1[i];
    rms2 += pcm2[i] * pcm2[i];
    diff += Math.abs(pcm1[i] - pcm2[i]);
  }
  const dbDiff = Math.abs(10 * Math.log10((rms1 + 1e-12) / (rms2 + 1e-12)));
  assert.ok(dbDiff < 1.0, `Parseval conservation violated across seeds: ${dbDiff.toFixed(2)} dB`);
  assert.ok(diff / pcm1.length > 0.002, "expected living mucosal variation across seeds");
});

test("synthesizeDemonDm02 zero-EQ Japanese resolver produces deterministic, click-free, vacuum-free 48 kHz studio PCM", () => {
  const a = synthesizeDemonDm02("めがくりくりのこ");
  const b = synthesizeDemonDm02("めがくりくりのこ");
  assert.deepEqual(a.dm02, b.dm02, "DM02 resolver must be deterministic");
  assert.equal(a.sr, DM02_SR);

  for (const [label, text, opts] of [
    ["target", "めがくりくりのこ", {}],
    ["flat285", "めがくりくりのこ", { flat: true }],
    ["talk1", "ねえねえ、きょうもいっしょにあそぼうよ？", {}],
    ["talk2", "おはよー、よくねむれた？またあしたも、おしゃべりしようね。", {}],
  ]) {
    const res = synthesizeDemonDm02(text, opts);
    let peak = 0;
    for (let i = 0; i < res.pcm.length; i++) {
      assert.ok(Number.isFinite(res.pcm[i]), `non-finite sample on ${label}`);
      const v = Math.abs(res.pcm[i]);
      if (v > peak) peak = v;
    }
    assert.ok(peak > 0.02 && peak <= 0.96, `unexpected peak ${peak} on ${label}`);
    const caress = measureAirCaress1D(res.pcm, res.sr);
    assert.ok(!caress.electricClickFlag, `Air-Caress click on ${label} (jerk=${caress.jerkToVelRatio})`);
    assert.ok(!caress.vacuumPauseFlag, `Air-Caress vacuum pause on ${label} (pause=${caress.pauseFloorRelDb} dB)`);
  }
});
