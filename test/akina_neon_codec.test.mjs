import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDm02Bytes, buildDm02FromGestures, parseDm02Bytes,
  decodeDm02, separateDm02, encodeDm02, DM02_HOP,
} from "../concepts/akina/neon/codec.mjs";

const gestures = "sh i d o sil k a z u h i ch i".split(" ").map(sym => ({ sym, ms: 60 }));
const score = buildDm02FromGestures(gestures);
const seed = 2916;

test("S14 taps preserve each path, including the room floor, release and OLA", () => {
  // Snapshot after splitting the noise clock from the periodic source.
  // The old S14 reference at 95de50f includes pitch-synchronous noise.
  const energy = {
    vt_per: 19.071843134584594,
    vt_breath: 0.2754141088029109,
    cloud_per: 0.008431078711763546,
    cloud_noi: 0.015009000661276478,
    air_noi: 0.005721116280349352,
    vfric_rel: 0.062322881469481194,
    unv_ola: 0.24596813985519272,
  };
  const { out, stems, preClipPeak, clipSamples } = separateDm02(score, { seed });
  assert.deepEqual(out, decodeDm02(score, { seed }));
  assert.equal(out.length, 42240);
  assert.ok(Math.abs(preClipPeak - 0.1099910093506456) < 1e-7);
  assert.equal(clipSamples, 0);
  assert.deepEqual(Object.keys(stems), Object.keys(energy));
  const sum = new Float64Array(out.length);
  for (const [path, track] of Object.entries(stems)) {
    assert.equal(track.length, out.length);
    let e = 0;
    for (let i = 0; i < track.length; i++) {
      e += track[i] ** 2;
      sum[i] += track[i];
    }
    assert.ok(Math.abs(e / energy[path] - 1) < 1e-6, path);
  }
  const maxError = out.reduce((m, x, i) => Math.max(m, Math.abs(sum[i] - x)), 0);
  assert.ok(maxError < 1e-7, String(maxError));
});

test("score alone plays after WTW analysis, including the last partial hop", () => {
  const input = decodeDm02(score).slice(0, -17);
  const encoded = encodeDm02(input);
  const { rows, sr, hop } = parseDm02Bytes(encoded);
  assert.equal(rows.length, Math.ceil(input.length / DM02_HOP));
  assert.ok(rows.some(row => row.f0 > 0));
  assert.ok(rows.some(row => row.f0 === 0 && row.driveDb > -82));
  const rebuilt = buildDm02Bytes(rows, sr, hop);
  assert.deepEqual(rebuilt, encoded);
  input.fill(0);
  const { out } = separateDm02(rebuilt, { seed: 17 });
  assert.deepEqual(out, decodeDm02(encoded, { seed: 17 }));
  assert.notDeepEqual(out, decodeDm02(encoded, { seed: 18 }));
  assert.throws(() => separateDm02(encoded.subarray(0, -1)), /truncated/);
});

test("silent DM02 rows produce only the seeded room floor in the breath path", () => {
  const { out, stems } = separateDm02(buildDm02Bytes(Array(6).fill({ f0: 0, driveDb: -96 })));
  assert.ok(out.some(x => x !== 0));
  for (const [key, track] of Object.entries(stems)) {
    if (key === "vt_breath") assert.deepEqual(Float32Array.from(track), out);
    else assert.ok(track.every(x => x === 0), key);
  }
});

test("pitch inspection retains competing lags, exposes fold and cannot change encoded rows", () => {
  const input = Float32Array.from({ length: DM02_HOP * 18 }, (_, i) =>
    i < DM02_HOP * 3 || i > DM02_HOP * 14 ? 0 : 0.15 * Math.sin(2 * Math.PI * i * 150 / 48000));
  const expected = encodeDm02(input);
  const trace = [];
  const actual = encodeDm02(input, 48000, { onPitch: row => trace.push(row) });
  assert.deepEqual(actual, expected);
  const { rows } = parseDm02Bytes(expected);
  assert.equal(trace.length, rows.length);
  for (const [i, row] of trace.entries()) {
    assert.equal(row.frame, i);
    assert.equal(row.ms, i * 10);
    assert.equal(row.encodedHz, rows[i].f0);
    assert.ok(row.peaks.every((peak, j, all) => j === 0 || peak.corr <= all[j - 1].corr));
  }
  assert.equal(trace[0].kind, "silent");
  assert.deepEqual(trace[0].peaks, []);
  assert.equal(trace[0].selectedLag, null);
  assert.equal(trace[0].rawHz, 0);
  const voiced = trace[8];
  assert.equal(voiced.kind, "voiced");
  assert.equal(voiced.peaks[0].lag, 80);
  assert.equal(voiced.peaks[0].hz, 150);
  assert.ok(voiced.peaks[0].corr > 0.999);
  assert.ok(Math.abs(voiced.rawHz - 150) < 0.1);
  assert.equal(voiced.foldedHz, 2 * voiced.rawHz);
  assert.ok(Math.abs(voiced.encodedHz - 300) < 0.1);
});
