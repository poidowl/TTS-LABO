import test from "node:test";
import assert from "node:assert/strict";
import { read, play, wrap, minimumPhase, SR, HOP } from "./play.mjs";
import { compileScore } from "./resolve.mjs";
import { relay, stage, tune, mix } from "./stage.mjs";
import { addRests, pauses } from "./speech.mjs";
import { wav } from "./wav.mjs";
import { FRAME_BYTES as F, HEADER_BYTES as B } from "../../koe/src/koe_codec.mjs";

function seed(n = 40, sr = 24000) {
  const a = new Uint8Array(B + F * n);
  a.set([75, 79, 69, 49, 1, 0]);
  const d = new DataView(a.buffer);
  d.setUint32(6, sr, true);
  d.setUint32(10, n * (sr / 100), true);
  d.setUint16(14, sr / 100, true);
  for (let j = B; j < a.length; j += F) {
    a[j + 2] = 128;
    a.fill(128, j + 32, j + 40);
  }
  return a;
}
function vowel(a, i = 0, j = (a.length - B) / F) {
  const v = new DataView(a.buffer);
  for (let k = B + i * F; k < B + j * F; k += F) {
    v.setUint16(k, 220 * 32, true);
    for (let h = 0; h < 28; h++) a[k + 4 + h] = 145 - Math.abs(h - 6) * 4;
  }
  return a;
}
function peak(a) {
  return a.reduce((s, x) => Math.max(s, Math.abs(x)), 0);
}
function rms(a) {
  return Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
}

test("one argument, deterministic playback, no previous-voice state or byte changes", () => {
  const a = vowel(seed()),
    before = a.slice();
  const x = play(a);
  play(seed(11));
  const framed = Buffer.concat([Buffer.from("pad"), a, Buffer.from("tail")]);
  assert.deepEqual(play(framed.subarray(3, 3 + a.length)).samples, x.samples);
  assert.deepEqual(play(a.buffer).samples, x.samples);
  assert.equal(play.length, 1);
  assert.deepEqual(a, before);
  assert.equal(x.sr, SR);
  assert.equal(x.samples.length, HOP * 40);
  assert.ok(peak(x.samples) <= 0.871 && rms(x.samples) > 0.02);
  assert.equal(peak(play(seed()).samples), 0);
  assert.equal(wav(x.samples).length, 44 + 2 * x.samples.length);
  assert.throws(() => wav(new Float32Array([NaN])));
});
test("bad magic, empty, short and partial rows and inconsistent timing fail", () => {
  const a = seed(),
    cfg = (x) => new DataView(x.buffer);
  assert.throws(() => read(seed(0)));
  assert.throws(() => read(a.subarray(0, -1)));
  assert.throws(() => read(a.subarray(0, -F)));
  assert.throws(() => read("raw"));
  const other = a.slice();
  cfg(other).setUint16(14, 120, true);
  cfg(other).setUint32(10, 120 * 40, true);
  assert.throws(() => read(other));
  a[1] = 0;
  assert.throws(() => read(a));
});
test("the same F0 and envelope can produce different sound via phase, shimmer or air", () => {
  const a = vowel(seed()),
    x = play(a).samples;
  for (const off of [3, 33, 44, 50]) {
    const b = a.slice();
    for (let j = B + off; j < b.length; j += F) b[j] = off === 3 ? 160 : off === 33 ? 2 : 121;
    const y = play(b).samples;
    assert.ok(rms(y.map((v, i) => v - x[i])) > 0.0001, "byte " + off);
  }
  const air = seed();
  for (let j = B + 45; j < air.length; j += F) air[j] = 110;
  assert.ok(rms(play(air).samples) > 0.01);
});
test("the score writer preserves low phases on a pitch change within rounding tolerance", () => {
  const a = vowel(seed(12)),
    b = tune(a, 62, 1);
  const r = read(a),
    s = read(b);
  for (let k = 0; k < s.frames.length; k++) {
    const u = r.frames[k],
      v = s.frames[k];
    assert.equal(v.f0, 293.65625);
    const p = minimumPhase(u, r.sr),
      q = minimumPhase(v, s.sr);
    for (let h = 0; h < 8; h++)
      assert.ok(Math.abs(wrap(p[h] + u.lowPhase[h] - q[h] - v.lowPhase[h])) < Math.PI / 256 + 1e-9);
  }
});
test("rests accumulate 85 ms within half a KOE1 row and voiced bytes survive intact", () => {
  const a = seed(71);
  vowel(a, 0, 10);
  vowel(a, 23, 25);
  vowel(a, 39, 42);
  vowel(a, 61, 68);
  const cuts = pauses(a);
  assert.deepEqual(cuts, [32, 52]);
  const b = addRests(a, cuts);
  assert.equal(read(b).nFrames, 71 + 17);
  assert.equal(read(addRests(a, cuts.slice(0, 1))).nFrames, 71 + 9);
  const y = read(b);
  assert.ok(y.frames.slice(32, 41).every((f) => !f.f0 && f.airBinDb.every((v) => v === -95)));
  const kept = (x) => read(x).frames.filter((f) => f.f0);
  assert.deepEqual(kept(b), kept(a));
  assert.throws(() => addRests(a, [5, 4]));
});
test("compileScore writes a new standalone file and preserves the source", () => {
  const a = vowel(seed()),
    b = a.slice();
  assert.throws(() => compileScore(a, "other"));
  const z = compileScore(a, "bright");
  assert.deepEqual(a, b);
  assert.ok(peak(play(z).samples) > 0.1);
  assert.notDeepEqual(a, z);
  const off = new Uint8Array(a.length + 9);
  off.set(a, 7);
  assert.deepEqual(z, compileScore(off.subarray(7, 7 + a.length), "bright"));
});

const neonRoot = process.env.LINE_DANCE_NEON;
test(
  "two parts, twelve third intervals, one pitch relay and no dropped rows",
  { skip: !neonRoot },
  async () => {
    const { upstream } = await import("./upstream.mjs");
    const { resolve } = await upstream(neonRoot);
    const r = relay(resolve);
    const notes = read(r.bytes).frames;
    assert.deepEqual([...new Set(notes.filter((f) => f.f0 > 60).map((f) => f.f0))], [293.65625]);
    const one = play(r.bytes).samples;
    const segments = r.log.map((c) => one.slice(c.start * HOP, (c.start + c.len) * HOP));
    const env = segments.map((x) => rms(x));
    assert.ok(Math.max(...env) / Math.min(...env) < 1.1);
    const harmonic = (x, h) => {
      let re = 0,
        im = 0;
      for (let i = 0; i < x.length; i++) {
        const t = (2 * Math.PI * h * 293.65625 * i) / SR;
        const v = x[i] * (1 - Math.cos((2 * Math.PI * i) / x.length));
        re += v * Math.cos(t);
        im += v * Math.sin(t);
      }
      return Math.hypot(re, im);
    };
    const color = segments.map((x) => harmonic(x, 3) / harmonic(x, 1));
    assert.ok(Math.min(color[0], color[2]) > 10 * Math.max(color[1], color[3]));
    const { bend } = await import("./bend.mjs");
    const glide = bend(r);
    const f0 = read(glide).frames.map((r) => r.f0);
    assert.ok(f0.slice(12, 332).every((f) => f === 293.65625));
    assert.equal(f0.filter(Boolean).length, 320);
    const pcm = play(glide).samples;
    for (let i = 20; i < 320; i++) assert.ok(rms(pcm.slice(i * HOP, (i + 1) * HOP)) > 0.07);
    const ratios = [33, 170, 300].map((i) => {
      const x = pcm.slice((i - 7) * HOP, (i + 7) * HOP);
      return harmonic(x, 3) / harmonic(x, 1);
    });
    assert.ok(Math.min(ratios[0], ratios[2]) > 10 * ratios[1]);
    const { tracks, log } = stage(resolve);
    const voices = tracks.map((x) => play(x).samples);
    assert.equal(voices[0].length, 2040 * HOP);
    const both = mix(...voices);
    assert.equal(both.length, 2 * voices[0].length);
    assert.ok(peak(both) < 0.881);
    const upper = log.filter((c) => c.note && c.part === 0);
    assert.equal(upper.length, 12);
    for (const l of upper) {
      const r = log.find((c) => c.part === 1 && c.start === l.start);
      assert.ok(r && [3, 4].includes(l.note - r.note));
    }
  },
);
