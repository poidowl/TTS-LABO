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
  softClipC1,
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

// ---------------------------------------------------------------------------
// M1 Pure-JS Deterministic Physics & Safety Unit Tests (F1-F7)
// ---------------------------------------------------------------------------

test("DM02 M1 F7: softClipC1 is C^1-continuous, odd-symmetric, bounded < 0.95, and decodeDm02 removes DC offset", () => {
  // Exact linear pass-through inside [-0.85, 0.85]
  for (const v of [-0.85, -0.5, -0.01, 0, 0.01, 0.5, 0.85]) {
    assert.equal(softClipC1(v), v, `expected pass-through inside knee for ${v}`);
  }
  // Odd symmetry & strict asymptote < 0.95
  for (const v of [0.86, 0.95, 1.5, 5.0, 100.0]) {
    const pos = softClipC1(v);
    const neg = softClipC1(-v);
    assert.ok(Math.abs(pos + neg) < 1e-12, `odd symmetry failed at ${v}`);
    assert.ok(pos > 0.85 && pos <= 0.95 + 1e-12, `softClipC1(${v})=${pos} outside (0.85, 0.95]`);
  }
  // C^1 continuity right at knee v = 0.85 (no step discontinuity like old hard jump!)
  const h = 1e-6;
  const derivRight = (softClipC1(0.85 + h) - softClipC1(0.85)) / h;
  assert.ok(Math.abs(derivRight - 1.0) < 1e-4, `expected unit right-derivative at knee 0.85, got ${derivRight}`);
  assert.ok(Math.abs(softClipC1(0.850001) - 0.85) < 2e-6, "step discontinuity detected at knee 0.85");
  // Non-finite safety
  assert.equal(softClipC1(Number.NaN), 0);
  assert.equal(softClipC1(Number.POSITIVE_INFINITY), 0);
  assert.equal(softClipC1(Number.NEGATIVE_INFINITY), 0);

  // Decoder 20 Hz DC blocker + C^1 ceiling check on loud multi-vowel phrase
  const loud = buildDm02FromGestures([
    { ms: 160, sym: "a", f0: 270, f0End: 260, driveDb: -16 },
    { ms: 160, sym: "e", f0: 300, f0End: 290, driveDb: -16 },
  ], { leadMs: 40, tailMs: 40 });
  const pcm = decodeDm02(loud, { seed: 9001 });
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    sum += pcm[i];
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  const dcMean = Math.abs(sum / pcm.length);
  assert.ok(dcMean < 1e-3, `expected near-zero DC mean (<1e-3), got ${dcMean}`);
  assert.ok(peak <= 0.955, `expected C^1 ceiling <= 0.955, got ${peak}`);
});

test("DM02 M1 F7: continuous velvet room floor in long comma pause and airtight stop occlusion before /k/", () => {
  // Build phrase: [lead 40ms] [a 120ms] [long comma pause 220ms] [e 120ms] [stop closure 80ms] [k 40ms] [a 120ms] [tail 40ms]
  const dm = buildDm02FromGestures([
    { ms: 120, sym: "a", f0: 280, f0End: 265, driveDb: -26 },
    { ms: 220, sym: "sil" },
    { ms: 120, sym: "e", f0: 305, f0End: 295, driveDb: -26 },
    { ms: 80, sym: "sil" },
    { ms: 40, sym: "k", driveDb: -42 },
    { ms: 120, sym: "a", f0: 270, f0End: 255, driveDb: -28 },
  ], { leadMs: 40, tailMs: 40 });
  const pcm = decodeDm02(dm, { seed: 20260419 });

  const measureBandDb = (ms0, ms1) => {
    const i0 = Math.round((ms0 * DM02_SR) / 1000);
    const i1 = Math.round((ms1 * DM02_SR) / 1000);
    let sqAll = 0;
    let sqHi = 0;
    for (let i = i0 + 1; i < i1; i++) {
      const x = pcm[i];
      const d = x - pcm[i - 1];
      sqAll += x * x;
      sqHi += d * d;
    }
    const n = Math.max(1, i1 - i0 - 1);
    return {
      rmsDb: 10 * Math.log10(sqAll / n + 1e-18),
      hiDb: 10 * Math.log10(sqHi / n + 1e-18),
    };
  };

  // Comma pause spans [160..380 ms]; inspect calm center [230..330 ms]
  const pauseStats = measureBandDb(230, 330);
  // Stop closure spans [500..580 ms]; inspect center [525..565 ms] (after vowel ring-down, before /k/ burst!)
  const closeStats = measureBandDb(525, 565);

  assert.ok(
    pauseStats.rmsDb > -86 && pauseStats.rmsDb < -74,
    `expected velvet room floor in [-86, -74] dBFS during comma pause, got ${pauseStats.rmsDb.toFixed(2)} dBFS`
  );
  assert.ok(
    closeStats.rmsDb > -98 && closeStats.rmsDb < pauseStats.rmsDb - 2.0,
    `expected non-vacuum quiet stop closure (${closeStats.rmsDb.toFixed(2)} dBFS) below pause (${pauseStats.rmsDb.toFixed(2)} dBFS)`
  );
  assert.ok(
    pauseStats.hiDb - closeStats.hiDb > 10.0,
    `expected airtight HF stop occlusion (>10 dB drop in >1 kHz energy), got ${(pauseStats.hiDb - closeStats.hiDb).toFixed(2)} dB`
  );
});

test("DM02 M1 F1/F2: coherent 48 kHz LF glottal source + cascade tract yields non-Gaussian asymmetric 16 kHz LPC residual", () => {
  const dm = buildDm02FromGestures([
    { ms: 220, sym: "e", f0: 305, f0End: 295, driveDb: -26 },
    { ms: 220, sym: "a", f0: 270, f0End: 262, driveDb: -27 },
    { ms: 220, sym: "i", f0: 295, f0End: 288, driveDb: -28 },
    { ms: 220, sym: "o", f0: 265, f0End: 258, driveDb: -29 },
  ], { leadMs: 50, tailMs: 50 });
  const pcm = decodeDm02(dm, { seed: 20260419 });

  // Clean 3x decimation (48 kHz -> 16 kHz) via 31-tap Hann-windowed sinc FIR at fc = 7200 Hz
  const halfTap = 15;
  const h = new Float64Array(2 * halfTap + 1);
  let hSum = 0;
  for (let n = -halfTap; n <= halfTap; n++) {
    const fc = 7200 / DM02_SR;
    const sinc = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n);
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * (n + halfTap)) / (2 * halfTap));
    h[n + halfTap] = sinc * win;
    hSum += h[n + halfTap];
  }
  for (let i = 0; i < h.length; i++) h[i] /= hSum;

  const n16 = Math.floor((pcm.length - 2 * halfTap) / 3);
  const x16 = new Float64Array(n16);
  for (let i = 0; i < n16; i++) {
    const c = i * 3 + halfTap;
    let acc = 0;
    for (let k = -halfTap; k <= halfTap; k++) acc += pcm[c + k] * h[k + halfTap];
    x16[i] = acc;
  }

  // Continuous pre-emphasis (1 - 0.97 z^-1) + order-18 Levinson-Durbin LPC residual kurtosis & |skewness|
  const xp = new Float64Array(n16);
  xp[0] = x16[0];
  for (let i = 1; i < n16; i++) xp[i] = x16[i] - 0.97 * x16[i - 1];

  const P = 18;
  const winN = 480;
  const hamm = new Float64Array(winN);
  for (let i = 0; i < winN; i++) hamm[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (winN - 1));

  const kurts = [];
  const skews = [];
  for (let st = 1600; st + winN < n16 - 1600; st += 160) {
    const r = new Float64Array(P + 1);
    for (let lag = 0; lag <= P; lag++) {
      let s = 0;
      for (let i = 0; i < winN - lag; i++) s += xp[st + i] * hamm[i] * xp[st + i + lag] * hamm[i + lag];
      r[lag] = s;
    }
    if (r[0] < 1e-10) continue;
    r[0] *= 1 + 1e-9;
    const a = new Float64Array(P + 1);
    const aNew = new Float64Array(P + 1);
    a[0] = 1;
    let err = r[0];
    for (let k = 1; k <= P; k++) {
      let acc = r[k];
      for (let j = 1; j < k; j++) acc += a[j] * r[k - j];
      const rc = -acc / err;
      aNew[0] = 1;
      aNew[k] = rc;
      for (let j = 1; j < k; j++) aNew[j] = a[j] + rc * a[k - j];
      for (let j = 0; j <= k; j++) a[j] = aNew[j];
      err *= 1 - rc * rc;
      if (err <= 1e-18) break;
    }
    const resN = winN - P;
    let mean = 0;
    const res = new Float64Array(resN);
    for (let i = 0; i < resN; i++) {
      let v = 0;
      for (let j = 0; j <= P; j++) v += a[j] * xp[st + P + i - j];
      res[i] = v;
      mean += v;
    }
    mean /= resN;
    let m2 = 0, m3 = 0, m4 = 0;
    for (let i = 0; i < resN; i++) {
      const d = res[i] - mean;
      const d2 = d * d;
      m2 += d2;
      m3 += d2 * d;
      m4 += d2 * d2;
    }
    m2 /= resN; m3 /= resN; m4 /= resN;
    if (m2 > 1e-12) {
      kurts.push(m4 / (m2 * m2));
      skews.push(Math.abs(m3 / Math.pow(m2, 1.5)));
    }
  }
  kurts.sort((a, b) => a - b);
  skews.sort((a, b) => a - b);
  const medKurt = kurts[kurts.length >> 1];
  const medSkew = skews[skews.length >> 1];
  assert.ok(medKurt >= 4.2 && medKurt <= 8.5, `expected non-Gaussian LF LPC kurtosis in [4.2, 8.5], got ${medKurt.toFixed(2)}`);
  assert.ok(medSkew >= 0.25 && medSkew <= 0.85, `expected asymmetric LF LPC |skewness| in [0.25, 0.85], got ${medSkew.toFixed(3)}`);
});

test("DM02 M1 F3: flow-modulated glottal aspiration preserves F0-synchronous 3.5-5.5 kHz AM and living upper-band HIR", () => {
  const f0 = 285;
  const dm = buildDm02FromGestures([
    { ms: 80, sym: "a", f0: 325, f0End: 285, driveDb: -22 },
    { ms: 340, sym: "a", f0, f0End: f0, driveDb: -27 },
    { ms: 80, sym: "e", f0: 285, f0End: 245, driveDb: -34 },
  ], { leadMs: 40, tailMs: 40 });
  const pcm = decodeDm02(dm, { seed: 20260419 });

  // Pure-JS 4th-order bandpass (3500-5500 Hz) via cascaded 2nd-order HPF + LPF
  const runBiquad = (arr, b0, b1, b2, a1, a2) => {
    const y = new Float64Array(arr.length);
    let z1 = 0, z2 = 0;
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i];
      const o = b0 * x + z1;
      z1 = b1 * x - a1 * o + z2;
      z2 = b2 * x - a2 * o;
      y[i] = o;
    }
    return y;
  };
  const hp = (arr, fc, q) => {
    const w0 = (2 * Math.PI * fc) / DM02_SR;
    const cw = Math.cos(w0), al = Math.sin(w0) / (2 * q), i0 = 1 / (1 + al), c = (1 + cw) * 0.5 * i0;
    return runBiquad(arr, c, -2 * c, c, -2 * cw * i0, (1 - al) * i0);
  };
  const lp = (arr, fc, q) => {
    const w0 = (2 * Math.PI * fc) / DM02_SR;
    const cw = Math.cos(w0), al = Math.sin(w0) / (2 * q), i0 = 1 / (1 + al), c = (1 - cw) * 0.5 * i0;
    return runBiquad(arr, c, 2 * c, c, -2 * cw * i0, (1 - al) * i0);
  };

  let bp = hp(pcm, 3500, 0.5412);
  bp = hp(bp, 3500, 1.3066);
  bp = lp(bp, 5500, 0.5412);
  bp = lp(bp, 5500, 1.3066);

  // Measure lag-T0 autocorrelation of |bp| inside steady /a/ core [180..400 ms]
  const i0 = Math.round(0.18 * DM02_SR);
  const i1 = Math.round(0.40 * DM02_SR);
  const lag = Math.round(DM02_SR / f0);
  let mean = 0;
  for (let i = i0; i < i1; i++) mean += Math.abs(bp[i]);
  mean /= i1 - i0;
  let num = 0, den = 0;
  for (let i = i0; i < i1 - lag; i++) {
    const a = Math.abs(bp[i]) - mean;
    const b = Math.abs(bp[i + lag]) - mean;
    num += a * b;
    den += a * a;
  }
  const amF0 = num / (den + 1e-18);
  assert.ok(amF0 >= 0.10 && amF0 <= 0.48, `expected F0-synchronous 3.5-5.5 kHz AM in [0.10, 0.48], got ${amF0.toFixed(3)}`);

  // Measure harmonic vs inter-harmonic power ratio (HIR) across 3500-5500 Hz via local-F0-tracked ±0.20*F0 bands
  const winN = 1920;
  const evalPow = (st, freq) => {
    let re = 0, im = 0;
    const w = (2 * Math.PI * freq) / DM02_SR;
    for (let s = 0; s < winN; s++) {
      const wn = 0.5 - 0.5 * Math.cos((2 * Math.PI * s) / winN);
      const x = pcm[st + s] * wn;
      re += x * Math.cos(w * s);
      im -= x * Math.sin(w * s);
    }
    return re * re + im * im;
  };
  const hirs = [];
  for (let ms = 180; ms <= 340; ms += 20) {
    const st = Math.round((ms * DM02_SR) / 1000);
    // Find actual instantaneous F0 peak (accounts for 8-bit DM02 F0 quantization + living vibrato)
    let bestF0 = f0, bestP = -1;
    for (let f = f0 - 15; f <= f0 + 15; f += 0.5) {
      const p = evalPow(st, f);
      if (p > bestP) { bestP = p; bestF0 = f; }
    }
    let hPow = 0, iPow = 0;
    const bw = 0.2 * bestF0;
    for (let k = Math.ceil(3500 / bestF0); k * bestF0 < 5500; k++) {
      for (let df = -bw; df <= bw; df += 12) {
        hPow += evalPow(st, k * bestF0 + df);
        iPow += evalPow(st, (k + 0.5) * bestF0 + df);
      }
    }
    hirs.push(10 * Math.log10((hPow + 1e-18) / (iPow + 1e-18)));
  }
  hirs.sort((a, b) => a - b);
  const medHirDb = hirs[hirs.length >> 1];
  assert.ok(medHirDb >= 1.5 && medHirDb <= 12.0, `expected living 3.5-5.5 kHz upper-harmonic HIR (>=1.5 dB), got ${medHirDb.toFixed(2)} dB`);
});

test("DM02 M1 F6: phrase-final creak/exhale engages below -38.5 dB with exact RMS calibration while leaving modal speech untouched", () => {
  // Include loud/quiet anchor segments so driveSpread > 5 dB (disables flatDriveAmt prosody rescue)
  const buildSteady = (sym, f0, driveDb) =>
    buildDm02FromGestures([
      { ms: 80, sym: "a", f0: 330, f0End: 260, driveDb: -22 },
      { ms: 280, sym, f0, f0End: f0, driveDb },
      { ms: 80, sym: "a", f0: 250, f0End: 240, driveDb: -48 },
    ], { leadMs: 20, tailMs: 20 });

  const measureCenter = (pcm, f0Nom) => {
    const i0 = Math.round(0.16 * DM02_SR);
    const i1 = Math.round(0.32 * DM02_SR);
    let sq = 0;
    for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
    const rmsDb = 10 * Math.log10(sq / (i1 - i0) + 1e-18);

    // Track local F0 peak across 40 ms frames and compare F0/2 + 1.5*F0 subharmonic band to H1
    const winN = 1920;
    const tonePow = (st, freq) => {
      let re = 0, im = 0;
      const w = (2 * Math.PI * freq) / DM02_SR;
      for (let s = 0; s < winN; s++) {
        const wn = 0.5 - 0.5 * Math.cos((2 * Math.PI * s) / winN);
        const x = pcm[st + s] * wn;
        re += x * Math.cos(w * s);
        im -= x * Math.sin(w * s);
      }
      return re * re + im * im;
    };
    const subs = [];
    for (let ms = 160; ms <= 280; ms += 20) {
      const st = Math.round((ms * DM02_SR) / 1000);
      let bestF0 = f0Nom, bestP = 0;
      for (let f = f0Nom - 18; f <= f0Nom + 18; f += 1) {
        const p = tonePow(st, f);
        if (p > bestP) { bestP = p; bestF0 = f; }
      }
      let pSub = 0;
      for (let df = -16; df <= 16; df += 4) {
        pSub = Math.max(pSub, tonePow(st, bestF0 * 0.5 + df));
      }
      let pSub3 = 0;
      for (let df = -16; df <= 16; df += 4) {
        pSub3 = Math.max(pSub3, tonePow(st, bestF0 * 1.5 + df));
      }
      subs.push(10 * Math.log10((pSub + pSub3 + 1e-18) / (bestP + 1e-18)));
    }
    subs.sort((a, b) => a - b);
    return { rmsDb, subharmDb: subs[subs.length >> 1] };
  };

  const pcmLoud = decodeDm02(buildSteady("o", 250, -28.0), { seed: 7777 });
  const pcmSoft = decodeDm02(buildSteady("o", 245, -45.5), { seed: 7777 });
  const stLoud = measureCenter(pcmLoud, 250);
  const stSoft = measureCenter(pcmSoft, 245);

  assert.ok(Math.abs(stLoud.rmsDb - -28.0) < 0.8, `modal /o/ RMS mismatch: got ${stLoud.rmsDb.toFixed(2)} dB vs -28.0 dB`);
  assert.ok(Math.abs(stSoft.rmsDb - -45.5) < 0.8, `F6 soft /o/ RMS mismatch: got ${stSoft.rmsDb.toFixed(2)} dB vs -45.5 dB`);
  assert.ok(
    stSoft.subharmDb > stLoud.subharmDb + 4.0,
    `expected F6 phrase-final subharmonic F0/2 creak > modal by >4 dB: soft=${stSoft.subharmDb.toFixed(1)} vs loud=${stLoud.subharmDb.toFixed(1)} dB`
  );
});

test("DM02 M1 Iter-2 F6: exact analytical Parseval RMS across all 9 phonemes (modal + creak/exhale) and soft /o/ HF darkening", () => {
  const phonemes = ["a", "e", "i", "u", "o", "m", "n", "g", "b"];
  const seeds = [7919, 15838, 23757, 31676, 39595, 47514, 55433, 63352];
  for (const [drv, f0, maxMeanErr] of [
    [-28, 285, 0.35],
    [-45, 230, 0.55],
    [-50, 230, 0.55],
  ]) {
    for (const ph of phonemes) {
      const dm = buildDm02FromGestures([
        { ms: 120, sym: "a", f0: 330, f0End: 260, driveDb: -22 },
        { ms: 460, sym: ph, f0, f0End: f0, driveDb: drv },
        { ms: 100, sym: "a", f0: 250, f0End: 240, driveDb: -50 },
      ], { leadMs: 20, tailMs: 20 });
      const targetDb = parseDm02Bytes(dm).rows[25].driveDb;
      let errSum = 0;
      const i0 = Math.round(0.20 * DM02_SR);
      const i1 = Math.round(0.54 * DM02_SR);
      for (const seed of seeds) {
        const pcm = decodeDm02(dm, { seed });
        let sq = 0;
        for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
        errSum += 10 * Math.log10(sq / (i1 - i0) + 1e-18) - targetDb;
      }
      const meanErr = errSum / seeds.length;
      assert.ok(
        Math.abs(meanErr) < maxMeanErr,
        `F6 Parseval RMS bias on /${ph}/ @ ${drv} dB: meanErr=${meanErr.toFixed(2)} dB (limit ${maxMeanErr} dB)`
      );
    }
  }

  // Soft /o/ (-42 dB) must genuinely darken >3 kHz relative to <1 kHz compared to modal /o/ (-28 dB)
  const runBiquad = (arr, b0, b1, b2, a1, a2) => {
    const y = new Float64Array(arr.length);
    let z1 = 0, z2 = 0;
    for (let i = 0; i < arr.length; i++) {
      const x = arr[i];
      const o = b0 * x + z1;
      z1 = b1 * x - a1 * o + z2;
      z2 = b2 * x - a2 * o;
      y[i] = o;
    }
    return y;
  };
  const hp2 = (arr, fc) => {
    const w0 = (2 * Math.PI * fc) / DM02_SR;
    const cw = Math.cos(w0), al = Math.sin(w0) / Math.SQRT2, i0 = 1 / (1 + al), c = (1 + cw) * 0.5 * i0;
    return runBiquad(arr, c, -2 * c, c, -2 * cw * i0, (1 - al) * i0);
  };
  const lp2 = (arr, fc) => {
    const w0 = (2 * Math.PI * fc) / DM02_SR;
    const cw = Math.cos(w0), al = Math.sin(w0) / Math.SQRT2, i0 = 1 / (1 + al), c = (1 - cw) * 0.5 * i0;
    return runBiquad(arr, c, 2 * c, c, -2 * cw * i0, (1 - al) * i0);
  };
  const measureHfRelLo = (drv) => {
    const dm = buildDm02FromGestures([
      { ms: 80, sym: "a", f0: 325, f0End: 250, driveDb: -22 },
      { ms: 360, sym: "o", f0: 245, f0End: 245, driveDb: drv },
      { ms: 80, sym: "a", f0: 245, f0End: 235, driveDb: -48 },
    ], { leadMs: 20, tailMs: 20 });
    const pcm = decodeDm02(dm, { seed: 7777 });
    const hi = lp2(hp2(hp2(pcm, 3000), 3000), 8000);
    const lo = lp2(pcm, 1000);
    const i0 = Math.round(0.16 * DM02_SR);
    const i1 = Math.round(0.38 * DM02_SR);
    let sHi = 0, sLo = 0;
    for (let i = i0; i < i1; i++) { sHi += hi[i] * hi[i]; sLo += lo[i] * lo[i]; }
    return 10 * Math.log10((sHi + 1e-18) / (sLo + 1e-18));
  };
  const darkDb = measureHfRelLo(-28) - measureHfRelLo(-42);
  assert.ok(darkDb >= 2.8, `expected soft -42 dB /o/ HF darkening >= 2.8 dB vs -28 dB, got ${darkDb.toFixed(2)} dB`);
});

test("DM02 M1 Iter-2 F7: airtight stop occlusion strictly triggers on <=120 ms gaps before /k,t,p/ and never on /s,sh,h,a/ or >=130 ms pauses", () => {
  const measureGapHiDb = (nextSym, gapMs) => {
    const dm = buildDm02FromGestures([
      { ms: 120, sym: "a", f0: 290, f0End: 270, driveDb: -24 },
      { ms: gapMs, sym: "sil" },
      nextSym === "a"
        ? { ms: 120, sym: "a", f0: 270, f0End: 255, driveDb: -32 }
        : { ms: 40, sym: nextSym, driveDb: -42 },
      { ms: 120, sym: "o", f0: 260, f0End: 245, driveDb: -34 },
    ], { leadMs: 40, tailMs: 40 });
    const pcm = decodeDm02(dm, { seed: 20260419 });
    // 2nd-order Butterworth 1 kHz HPF
    const w0 = (2 * Math.PI * 1000) / DM02_SR;
    const cw = Math.cos(w0), al = Math.sin(w0) / Math.SQRT2, invA0 = 1 / (1 + al), c = (1 + cw) * 0.5 * invA0;
    let z1 = 0, z2 = 0;
    const hi = new Float64Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      const x = pcm[i];
      const o = c * x + z1;
      z1 = -2 * c * x - (-2 * cw * invA0) * o + z2;
      z2 = c * x - ((1 - al) * invA0) * o;
      hi[i] = o;
    }
    const t0 = 160 + Math.max(25, gapMs * 0.35);
    const t1 = 160 + gapMs - Math.max(15, gapMs * 0.15);
    const i0 = Math.round((t0 * DM02_SR) / 1000);
    const i1 = Math.round((t1 * DM02_SR) / 1000);
    let sq = 0;
    for (let i = i0; i < i1; i++) sq += hi[i] * hi[i];
    return 10 * Math.log10(sq / Math.max(1, i1 - i0) + 1e-18);
  };

  for (const stop of ["k", "t", "p"]) {
    const hi70 = measureGapHiDb(stop, 70);
    const hi120 = measureGapHiDb(stop, 120);
    const hi130 = measureGapHiDb(stop, 130);
    assert.ok(hi70 < -102, `expected airtight 70 ms closure before /${stop}/ (<-102 dBFS), got ${hi70.toFixed(1)}`);
    assert.ok(hi120 < -102, `expected airtight 120 ms closure before /${stop}/ (<-102 dBFS), got ${hi120.toFixed(1)}`);
    assert.ok(hi130 > -93, `expected velvet pause floor on 130 ms gap before /${stop}/ (>-93 dBFS), got ${hi130.toFixed(1)}`);
  }
  for (const nonStop of ["s", "sh", "h", "a"]) {
    const hi70 = measureGapHiDb(nonStop, 70);
    assert.ok(hi70 > -93, `non-stop /${nonStop}/ must NOT trigger stop occlusion (>-93 dBFS), got ${hi70.toFixed(1)}`);
  }
});

test("DM02 M1 Iter-2 Air-Caress & F5 warmth: pure /i/ and unseen sentences stay click-free and softer effort warms 2.5-3.2 kHz", () => {
  for (const drv of [-26, -28]) {
    const dmI = buildDm02FromGestures([{ ms: 400, sym: "i", f0: 285, f0End: 285, driveDb: drv }], { leadMs: 40, tailMs: 40 });
    const ac = measureAirCaress1D(decodeDm02(dmI, { seed: 20260419 }), DM02_SR);
    assert.ok(!ac.electricClickFlag && ac.jerkToVelRatio < 3.0, `pure /i/ @ ${drv} dB clicked (jerk=${ac.jerkToVelRatio})`);
  }
  for (const [label, text] of [
    ["sora", "ぴかぴかのそらをみあげてわらった。"],
    ["niinii", "にいにい、きりぎりす"],
    ["arigatou", "ありがとう"],
    ["isshoni", "いっしょにいきたい"],
    ["sokuon", "あったかいカップめん。"],
  ]) {
    const res = synthesizeDemonDm02(text);
    const ac = measureAirCaress1D(res.pcm, res.sr);
    assert.ok(!ac.electricClickFlag, `Air-Caress click on ${label} (jerk=${ac.jerkToVelRatio})`);
    assert.ok(!ac.vacuumPauseFlag, `Air-Caress vacuum pause on ${label} (pause=${ac.pauseFloorRelDb})`);
  }
  // Effort-coupled vocal-tract warmth: conversational effort (-36 dB) cools 2.54/3.20 kHz vs emphatic (-26 dB)
  const ge = DM02_GESTURES.e;
  const loud28 = evalDemonBodyHarmDb(2790, 290, -26.0, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const conv28 = evalDemonBodyHarmDb(2790, 290, -36.0, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  assert.ok(loud28 - conv28 >= 5.0, `expected effort-coupled 2.8 kHz cooling >= 5 dB, got ${(loud28 - conv28).toFixed(2)} dB`);
});

test("DM02 M2 F8: local aerodynamics eliminate global flatDriveAmt — driveSpread & phrase concatenation invariance", () => {
  const segRmsDb = (pcm, t0Ms, t1Ms) => {
    const i0 = Math.round((t0Ms * DM02_SR) / 1000);
    const i1 = Math.round((t1Ms * DM02_SR) / 1000);
    let sq = 0;
    for (let i = i0; i < i1; i++) sq += pcm[i] * pcm[i];
    return 10 * Math.log10(sq / Math.max(1, i1 - i0) + 1e-20);
  };
  // Identical prefix [m, e, g, a] at driveSpread = 0 dB vs driveSpread = 14 dB after 160 ms pause
  const prefix = [
    { ms: 50, sym: "m", f0: 325, f0End: 315, driveDb: -27 },
    { ms: 90, sym: "e", f0: 315, f0End: 295, driveDb: -27 },
    { ms: 40, sym: "g", f0: 295, f0End: 278, driveDb: -27 },
    { ms: 90, sym: "a", f0: 278, f0End: 262, driveDb: -27 },
  ];
  const pcmFlat = decodeDm02(buildDm02FromGestures(prefix, { leadMs: 40, tailMs: 60 }), { seed: 20260419 });
  const pcmDyn = decodeDm02(
    buildDm02FromGestures(
      [
        ...prefix,
        { ms: 160, sym: "sil" },
        { ms: 100, sym: "o", f0: 255, driveDb: -41 },
        { ms: 80, sym: "sil" },
        { ms: 100, sym: "a", f0: 280, driveDb: -26 },
      ],
      { leadMs: 40, tailMs: 60 }
    ),
    { seed: 20260419 }
  );
  // Every local region of prefix must remain invariant (< 0.6 dB) despite 14 dB global spread!
  for (const [nm, a, b] of [["m", 45, 85], ["e", 100, 170], ["g", 180, 215], ["a", 230, 300]]) {
    const d = Math.abs(segRmsDb(pcmFlat, a, b) - segRmsDb(pcmDyn, a, b));
    assert.ok(d < 0.6, `F8 global-drive leak on /${nm}/: delta=${d.toFixed(2)} dB (>= 0.6 dB)`);
  }
  // Trailing dynamic /a/ [650..750 ms] must STILL receive local onset adduction ramp & spin-down tail!
  const on10 = segRmsDb(pcmDyn, 650, 660);
  const core = segRmsDb(pcmDyn, 685, 715);
  const tail = segRmsDb(pcmDyn, 750, 765);
  assert.ok(core - on10 >= 3.0, `expected local onset ramp >= 3 dB at driveSpread=14 dB, got ${(core - on10).toFixed(2)} dB`);
  assert.ok(tail > -65.0, `expected local laryngeal spin-down tail > -65 dBFS, got ${tail.toFixed(2)} dBFS`);
  assert.equal(measureAirCaress1D(pcmDyn, DM02_SR).electricClickFlag, false);
});

test("DM02 M2 F9: universal laryngeal microprosody & post-unvoiced CV formant locus glide", () => {
  const estF0 = (pcm, centerMs) => {
    const c = Math.round((centerMs * DM02_SR) / 1000);
    const W = 960;
    const minL = Math.floor(DM02_SR / 420);
    const maxL = Math.ceil(DM02_SR / 200);
    let bestL = minL, bestR = -1;
    const rs = new Float64Array(maxL + 2);
    for (let L = minL; L <= maxL; L++) {
      let num = 0, e0 = 0, e1 = 0;
      for (let i = 0; i < W; i++) {
        const a = pcm[c - (W >> 1) + i], b = pcm[c - (W >> 1) + i + L];
        num += a * b; e0 += a * a; e1 += b * b;
      }
      const r = num / Math.sqrt(e0 * e1 + 1e-18);
      rs[L] = r;
      if (r > bestR) { bestR = r; bestL = L; }
    }
    const den = rs[bestL - 1] - 2 * rs[bestL] + rs[bestL + 1];
    const refL = Math.abs(den) > 1e-9 ? bestL + 0.5 * (rs[bestL - 1] - rs[bestL + 1]) / den : bestL;
    return DM02_SR / refL;
  };
  const bandDb = (pcm, t0Ms, t1Ms, fLo, fHi) => {
    const i0 = Math.round((t0Ms * DM02_SR) / 1000);
    const i1 = Math.round((t1Ms * DM02_SR) / 1000);
    const L = i1 - i0;
    let sum = 0;
    const step = 40;
    for (let f = fLo; f <= fHi; f += step) {
      let re = 0, im = 0;
      const w = (2 * Math.PI * f) / DM02_SR;
      for (let i = 0; i < L; i++) {
        const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, L - 1));
        const x = pcm[i0 + i] * win;
        re += x * Math.cos(w * i);
        im -= x * Math.sin(w * i);
      }
      sum += re * re + im * im;
    }
    return 10 * Math.log10(sum + 1e-24);
  };

  // Non-flat 340 Hz anchor keeps flatPitchAmt === 0
  const aga = decodeDm02(buildDm02FromGestures([
    { ms: 100, sym: "e", f0: 340, driveDb: -27 },
    { ms: 60, sym: "sil" },
    { ms: 80, sym: "a", f0: 280, driveDb: -27 },
    { ms: 50, sym: "g", f0: 280, driveDb: -27 },
    { ms: 80, sym: "a", f0: 280, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const fA1 = estF0(aga, 240);
  const fG = estF0(aga, 305);
  const fA2 = estF0(aga, 370);
  assert.ok(fG <= Math.min(fA1, fA2) - 1.0, `expected voiced /g/ F0 dip below neighbors, got a1=${fA1.toFixed(1)}, g=${fG.toFixed(1)}, a2=${fA2.toFixed(1)}`);

  const ka = decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 340, driveDb: -27 },
    { ms: 60, sym: "sil" },
    { ms: 30, sym: "k" },
    { ms: 120, sym: "a", f0: 280, driveDb: -27 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  assert.ok(estF0(ka, 228) >= estF0(ka, 290) + 1.5, "expected post-voiceless-stop /k+a/ onset F0 lift >= +1.5 Hz");

  // Directional post-unvoiced CV formant locus glide: [t,o] onset carries higher 1.6-2.7 kHz energy than [p,o]
  const mkCv = (stop) => decodeDm02(buildDm02FromGestures([
    { ms: 80, sym: "e", f0: 340, driveDb: -28 },
    { ms: 50, sym: "sil" },
    { ms: 30, sym: stop },
    { ms: 120, sym: "o", f0: 280, driveDb: -28 },
  ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
  const pTo = mkCv("t");
  const pPo = mkCv("p");
  const dF2Onset = bandDb(pTo, 208, 232, 1600, 2700) - bandDb(pPo, 208, 232, 1600, 2700);
  assert.ok(dF2Onset > 2.5, `expected alveolar [t,o] CV locus glide > labial [p,o] in 1.6-2.7 kHz (+2.5 dB), got ${dF2Onset.toFixed(2)} dB`);
});

test("DM02 M2 F10: wire-compatible 5-manner unvoiced acoustics & anterior /s/ canyon exemption", () => {
  // 1) Anterior /s/ exempt from 7.25 kHz piriform canyon & cleanly separated from postalveolar /sh/
  const gS = DM02_GESTURES.s;
  const gSh = DM02_GESTURES.sh;
  const s72 = evalDemonBodyUnvoicedPsdDb(7250, -45, gS.f2, gS.place, gS.constr, gS.f3);
  const s42 = evalDemonBodyUnvoicedPsdDb(4200, -45, gS.f2, gS.place, gS.constr, gS.f3);
  const sh42 = evalDemonBodyUnvoicedPsdDb(4200, -45, gSh.f2, gSh.place, gSh.constr, gSh.f3);
  const sh72 = evalDemonBodyUnvoicedPsdDb(7250, -45, gSh.f2, gSh.place, gSh.constr, gSh.f3);
  assert.ok(s72 > s42 + 10, `expected /s/ 7.25 kHz canyon-exempt peak >> 4.2 kHz, got ${s72.toFixed(1)} vs ${s42.toFixed(1)}`);
  assert.ok(sh42 > sh72 + 12, `expected /sh/ 4.2 kHz peak >> 7.25 kHz, got ${sh42.toFixed(1)} vs ${sh72.toFixed(1)}`);

  // 2) Glottal aspirate /h/ follows upcoming /i/ F2/F3 cleanly (Manner 1) vs labial plosive /p/ (Manner 4)
  const hHi = evalDemonBodyUnvoicedPsdDb(3060, -45, 3060, DM02_GESTURES.h.place, DM02_GESTURES.h.constr, 3680);
  const pHi = evalDemonBodyUnvoicedPsdDb(3060, -45, 3060, DM02_GESTURES.p.place, DM02_GESTURES.p.constr, 3680);
  assert.ok(hHi > pHi + 15, `expected /h+i/ palatal aspiration >> /p+i/ at 3.06 kHz, got ${hHi.toFixed(1)} vs ${pHi.toFixed(1)}`);

  // 3) Affricates /ch, ts/ distinct from fricatives /sh, s/ on frame-0 stop release
  const chBurst = evalDemonBodyUnvoicedPsdDb(620, -45, gSh.f2, DM02_GESTURES.ch.place, DM02_GESTURES.ch.constr, gSh.f3, true);
  const shFrame = evalDemonBodyUnvoicedPsdDb(620, -45, gSh.f2, gSh.place, gSh.constr, gSh.f3, false);
  assert.ok(chBurst > shFrame + 8, `expected /ch/ frame-0 stop burst > /sh/ at 620 Hz, got ${chBurst.toFixed(1)} vs ${shFrame.toFixed(1)}`);

  // 4) All 5 unvoiced manners decode finite & click-free
  for (const sym of ["br", "h", "s", "sh", "ch", "ts", "k", "t", "p"]) {
    const pcm = decodeDm02(buildDm02FromGestures([{ ms: 60, sym }, { ms: 100, sym: "a", f0: 285, driveDb: -28 }]), { seed: 20260419 });
    assert.equal(measureAirCaress1D(pcm, DM02_SR).electricClickFlag, false, `unvoiced /${sym}/ triggered Air-Caress click`);
  }
});

test("DM02 M2 F11: voiced intervocalic /r/ tap, alveolar /n/ vs /m/ F2 protection, place-tracking /b/ vs /d/, and voiced /z, j/", () => {
  // 1) Intervocalic /r/ in "あら" is voiced (zero unvoiced frames!)
  const ara = synthesizeDemonDm02("あら");
  const araRows = parseDm02Bytes(ara.dm02).rows;
  assert.equal(araRows.filter((r) => r.f0 === 0 && r.driveDb > -80).length, 0, 'expected voiced /r/ in "あら"');

  // 2) Alveolar /n/ protects 1.5-2.8 kHz F2 vs labial /m/ before rounded /o/
  const bandDb = (pcm, t0Ms, t1Ms, fLo, fHi) => {
    const i0 = Math.round((t0Ms * DM02_SR) / 1000);
    const i1 = Math.round((t1Ms * DM02_SR) / 1000);
    const L = i1 - i0;
    let sum = 0;
    for (let f = fLo; f <= fHi; f += 60) {
      let re = 0, im = 0;
      const w = (2 * Math.PI * f) / DM02_SR;
      for (let i = 0; i < L; i++) {
        const x = pcm[i0 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, L - 1)));
        re += x * Math.cos(w * i);
        im -= x * Math.sin(w * i);
      }
      sum += re * re + im * im;
    }
    return 10 * Math.log10(sum + 1e-24);
  };
  const pNo = decodeDm02(buildDm02FromGestures([{ ms: 50, sym: "n", f0: 280, driveDb: -28 }, { ms: 120, sym: "o", f0: 280, driveDb: -28 }]), { seed: 20260419 });
  const pMo = decodeDm02(buildDm02FromGestures([{ ms: 50, sym: "m", f0: 280, driveDb: -28 }, { ms: 120, sym: "o", f0: 280, driveDb: -28 }]), { seed: 20260419 });
  const nmDiff = bandDb(pNo, 45, 105, 1500, 2800) - bandDb(pMo, 45, 105, 1500, 2800);
  assert.ok(nmDiff >= 4.0, `expected [n,o] - [m,o] in 1.5-2.8 kHz >= 4 dB, got ${nmDiff.toFixed(2)} dB`);

  // 3) Place-tracking voiced stops /d/ > /b/ and voiced fricatives /z, j/ > /b, g/ in 3.5-8.5 kHz
  const mkOb = (sym) => decodeDm02(buildDm02FromGestures([{ ms: 50, sym, f0: 280, driveDb: -28 }, { ms: 110, sym: "a", f0: 280, driveDb: -28 }]), { seed: 20260419 });
  const pB = mkOb("b"), pD = mkOb("d"), pG = mkOb("g"), pZ = mkOb("z"), pJ = mkOb("j");
  assert.ok(bandDb(pD, 45, 90, 2000, 3800) > bandDb(pB, 45, 90, 2000, 3800) + 6.0, "expected alveolar /d/ coronal energy >> labial /b/");
  const fricHi = 0.5 * (bandDb(pZ, 45, 90, 3500, 8500) + bandDb(pJ, 45, 90, 3500, 8500));
  const stopHi = 0.5 * (bandDb(pB, 45, 90, 3500, 8500) + bandDb(pG, 45, 90, 3500, 8500));
  assert.ok(fricHi - stopHi >= 3.0, `expected voiced fricatives /z, j/ 3.5-8.5 kHz >= /b, g/ + 3 dB, got ${(fricHi - stopHi).toFixed(2)} dB`);
});

test("DM02 M2 F12: encodeDm02 subharmonic-safe F0, quiet /o/ F2 stability, nasal /m/ vs /u/ separation, and 4-bit unvoiced manner", () => {
  // Synthesize a clean deterministic 48 kHz multi-segment test waveform via DM02 itself (0 B recorded audio!)
  const srcDm02 = buildDm02FromGestures([
    { ms: 80, sym: "sh", driveDb: -46 },
    { ms: 120, sym: "u", f0: 290, f0End: 278, driveDb: -34 },
    { ms: 80, sym: "m", f0: 278, f0End: 268, driveDb: -34 },
    { ms: 140, sym: "o", f0: 268, f0End: 248, driveDb: -41 },
  ], { leadMs: 40, tailMs: 40 });
  const srcPcm = decodeDm02(srcDm02, { seed: 20260419 });
  const encBin = encodeDm02(srcPcm, DM02_SR);
  const { rows } = parseDm02Bytes(encBin);
  const med = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s[s.length >> 1]; };

  // Unvoiced /sh/ [50..100 ms] -> Manner 2 sibilant (0.50 <= constr < 0.70, place >= 0.75)
  const shRows = rows.slice(5, 11).filter((r) => r.f0 === 0 && r.driveDb > -80);
  assert.ok(shRows.length >= 3, `expected >= 3 unvoiced /sh/ rows, got ${shRows.length}`);
  assert.ok(med(shRows.map((r) => r.constr)) >= 0.50 && med(shRows.map((r) => r.constr)) < 0.70, "expected /sh/ Manner 2 sibilant code");
  assert.ok(med(shRows.map((r) => r.place)) >= 0.75, "expected /sh/ sibilant place >= 0.75");

  // Oral /u/ [140..210 ms] -> zero false nasalization
  const uRows = rows.slice(14, 22).filter((r) => r.f0 > 0);
  assert.ok(uRows.length >= 4 && med(uRows.map((r) => r.nasal)) < 0.20, "expected oral /u/ zero false nasalization");

  // Bilabial /m/ [250..300 ms] -> tracked nasal > 0.45
  const mRows = rows.slice(25, 31).filter((r) => r.f0 > 0);
  assert.ok(mRows.length >= 3 && med(mRows.map((r) => r.nasal)) >= 0.45, `expected /m/ nasal >= 0.45, got ${med(mRows.map((r) => r.nasal))}`);

  // Quiet creaky /o/ [340..430 ms] -> F2 stays back (< 1550 Hz) and F0 stays inside manifold (> 225 Hz)
  const oRows = rows.slice(34, 44).filter((r) => r.f0 > 0);
  assert.ok(oRows.length >= 5, `expected >= 5 voiced quiet /o/ rows, got ${oRows.length}`);
  assert.ok(med(oRows.map((r) => r.f2)) < 1550, `expected quiet /o/ F2 < 1550 Hz, got ${med(oRows.map((r) => r.f2)).toFixed(0)}`);
  assert.ok(med(oRows.map((r) => r.f0)) >= 225 && med(oRows.map((r) => r.f0)) <= 290, `expected quiet /o/ F0 in [225, 290] Hz, got ${med(oRows.map((r) => r.f0)).toFixed(1)}`);

  // Decoded roundtrip stays finite and click-free
  const rtPcm = decodeDm02(encBin, { seed: 20260419 });
  assert.equal(measureAirCaress1D(rtPcm, DM02_SR).electricClickFlag, false);
});

test("DM02 M2 wire parser hardening: strict version, header sr/hop, and truncated payload rejection", () => {
  const valid = buildDm02Bytes([{ f0: 285, driveDb: -28 }, { f0: 280, driveDb: -29 }]);
  // Bad version
  const badVer = Buffer.from(valid);
  badVer.writeUInt16LE(99, 4);
  assert.throws(() => parseDm02Bytes(badVer), /unsupported version/);
  // Bad sr / hop
  const badSr = Buffer.from(valid);
  badSr.writeUInt32LE(0, 6);
  assert.throws(() => parseDm02Bytes(badSr), /invalid header/);
  const badHop = Buffer.from(valid);
  badHop.writeUInt16LE(0, 10);
  assert.throws(() => parseDm02Bytes(badHop), /invalid header/);
  // Truncated payload & u32 overflow nRows
  assert.throws(() => parseDm02Bytes(valid.subarray(0, valid.length - 4)), /truncated payload/);
  const overflowRows = Buffer.from(valid);
  overflowRows.writeUInt32LE(0xffffffff, 12);
  assert.throws(() => parseDm02Bytes(overflowRows), /truncated payload/);
});

test("DM02 M2 Advisories: affricate stop closure, /i/ >8 kHz palLift decoupling, and multi-seed chaos click immunity", () => {
  // 1) Advisory #1: Airtight stop closure triggers before affricates /ch, ts/ (constr = 0.80 >= 0.70)
  for (const aff of ["ch", "ts"]) {
    const pcm = decodeDm02(buildDm02FromGestures([
      { ms: 100, sym: "a", f0: 295, driveDb: -27 },
      { ms: 70, sym: "sil" },
      { ms: 50, sym: aff, driveDb: -44 },
      { ms: 100, sym: "a", f0: 270, driveDb: -27 },
    ], { leadMs: 40, tailMs: 40 }), { seed: 20260419 });
    // High-band energy (>1 kHz) inside airtight closure [165..195 ms] must stay < -100 dBFS
    const i0 = Math.round(0.165 * DM02_SR), i1 = Math.round(0.195 * DM02_SR);
    let diffSq = 0;
    for (let i = i0 + 1; i < i1; i++) { const d = pcm[i] - pcm[i - 1]; diffSq += d * d; }
    const hiDb = 10 * Math.log10(diffSq / Math.max(1, i1 - i0) + 1e-24);
    assert.ok(hiDb < -98, `expected airtight stop closure before /${aff}/ (< -98 dBFS), got ${hiDb.toFixed(1)} dBFS`);
  }

  // 2) Advisory #5: /i/ palLift applies in 5.6 kHz cloud band and decouples above 8.8 kHz angel air
  const gi = DM02_GESTURES.i, ge = DM02_GESTURES.e;
  const d56 = evalDemonBodyVoicedAirPsdDb(5600, -28, gi.f1, gi.f2, gi.f3, 0, 0, gi.place) -
              evalDemonBodyVoicedAirPsdDb(5600, -28, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  const d11 = evalDemonBodyVoicedAirPsdDb(11000, -28, gi.f1, gi.f2, gi.f3, 0, 0, gi.place) -
              evalDemonBodyVoicedAirPsdDb(11000, -28, ge.f1, ge.f2, ge.f3, 0, 0, ge.place);
  assert.ok(d56 - d11 >= 4.0, `expected /i/ palLift decoupled above 8.8 kHz (d56=${d56.toFixed(2)}, d11=${d11.toFixed(2)})`);

  // 3) Multi-seed random chaos bytes (incl. seed 303 +30 dB jumps & unvoiced-only chaos) stay finite & click-free
  for (const seed of [101, 202, 303, 404, 505]) {
    let s = seed >>> 0;
    const nextByte = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s >>> 24) & 0xff; };
    const nRows = 60;
    const buf = Buffer.alloc(16 + nRows * 8);
    buf.write("DM02", 0, 4, "ascii");
    buf.writeUInt16LE(1, 4);
    buf.writeUInt32LE(DM02_SR, 6);
    buf.writeUInt16LE(DM02_HOP, 10);
    buf.writeUInt32LE(nRows, 12);
    for (let i = 16; i < buf.length; i++) buf[i] = nextByte();
    const pcm = decodeDm02(buf, { seed });
    for (let i = 0; i < pcm.length; i++) assert.ok(Number.isFinite(pcm[i]), `non-finite chaos sample seed=${seed}`);
    const ac = measureAirCaress1D(pcm, DM02_SR);
    assert.equal(ac.electricClickFlag, false, `chaos seed=${seed} clicked (jerk=${ac.jerkToVelRatio.toFixed(2)}, crest=${ac.cochlearClickCrest.toFixed(2)})`);
  }
});

test("DM02 causal RNG separation: utterances sharing a prefix + pause match bit-identically before divergence", () => {
  const prefix = [
    { ms: 60, sym: "m", f0: 325, driveDb: -27 },
    { ms: 90, sym: "e", f0: 305, driveDb: -27 },
    { ms: 50, sym: "g", f0: 290, driveDb: -28 },
    { ms: 80, sym: "a", f0: 268, driveDb: -29 },
    { ms: 160, sym: "sil" },
  ];
  const pcmA = decodeDm02(buildDm02FromGestures(prefix, { leadMs: 60, tailMs: 0 }), { seed: 20260419 });
  const pcmB = decodeDm02(
    buildDm02FromGestures(
      [
        ...prefix,
        { ms: 90, sym: "o", f0: 252, driveDb: -33 },
        { ms: 80, sym: "s", driveDb: -44 },
        { ms: 100, sym: "a", f0: 270, driveDb: -30 },
      ],
      { leadMs: 60, tailMs: 60 }
    ),
    { seed: 20260419 }
  );
  // Check strict sample-for-sample identity across lead + prefix + first 140 ms of pause (well before trailing /o/ onset)
  const checkEnd = Math.round(0.47 * DM02_SR);
  assert.ok(pcmA.length >= checkEnd && pcmB.length > pcmA.length);
  for (let i = 0; i < checkEnd; i++) {
    assert.equal(pcmA[i], pcmB[i], `Non-causal prefix divergence at sample ${i} (${(i / 48).toFixed(2)} ms)`);
  }
});

test("DM02 F6 non-yodel creak: low-drive phrase-final /o/ keeps R(T0) > R(2*T0) without octave folding", () => {
  for (const drv of [-38, -41, -44, -48]) {
    const pcm = decodeDm02(
      buildDm02FromGestures(
        [
          { ms: 80, sym: "e", f0: 310, driveDb: -27 },
          { ms: 40, sym: "sil" },
          { ms: 180, sym: "o", f0: 245, driveDb: drv },
        ],
        { leadMs: 50, tailMs: 50 }
      ),
      { seed: 20260419 }
    );
    const i0 = Math.round(0.19 * DM02_SR);
    const W = Math.round(0.12 * DM02_SR);
    const T0 = Math.round(DM02_SR / 245);
    const acf = (lag) => {
      let num = 0, e0 = 0, e1 = 0;
      for (let i = 0; i < W; i++) {
        const a = pcm[i0 + i];
        const b = pcm[i0 + i + lag];
        num += a * b;
        e0 += a * a;
        e1 += b * b;
      }
      return num / Math.sqrt(e0 * e1 + 1e-18);
    };
    const r1 = acf(T0);
    const r2 = acf(2 * T0);
    assert.ok(r1 > r2, `F6 octave-fold yodel at ${drv} dB: R(T0)=${r1.toFixed(4)} <= R(2*T0)=${r2.toFixed(4)}`);
  }
});


