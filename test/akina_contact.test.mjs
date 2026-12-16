import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { boundaryExample } from "../concepts/akina/v12/boundary.mjs";
import { motion } from "../concepts/akina/v12/engine/motion.mjs";
import { compile } from "../concepts/akina/v12/engine/gestures.mjs";
import { approach, redistribute, anticipate } from "../concepts/akina/v12/engine/contact.mjs";
import { wav } from "../concepts/akina/v12/playback/render.mjs";

const file = name => readFileSync(new URL("../concepts/akina/v12/" + name, import.meta.url), "utf8");
const opts = JSON.parse(file("engine/settings.json"));
const trial = { ...opts, contact: true };
const text = file("boundary.akina");

test("A short ridge shares power inside a contact and cannot cross a rest", () => {
  const atlas = boundaryExample();
  const before = motion(text, atlas, opts);
  const after = motion(text, atlas, trial);
  const e = after.trace.find(x => x.spreadRow != null);
  assert.equal(e.l + e.r, "チニ");
  const t = e.spreadRow;
  const peak = a => Math.max(...a.curve[t].slice(4, 15));
  assert(peak(after) < peak(before));
  const sum = (a, k) => a.curve.slice(t - 2, t + 3).reduce((p, row) => p + row[k] ** 2, 0);
  for (const [j, f] of atlas.centres.entries()) {
    assert(Math.abs(sum(before, j) - sum(after, j)) < 1e-14);
    if (f < 180 || f >= 1200)
      for (let i = t - 2; i <= t + 2; i++) assert.equal(after.curve[i][j], before.curve[i][j]);
  }
  const broken = structuredClone(before.trace);
  broken[0].n -= 1;
  const copy = structuredClone(before.curve);
  redistribute(copy, broken, atlas);
  assert.deepEqual(copy, before.curve);
});

test("Transfer only a mismatched approach, keeping the stop, clock and real fricative", () => {
  const atlas = boundaryExample();
  const before = compile(text, atlas, opts);
  const after = compile(text, atlas, trial);
  const e = after.trace.find(x => x.entry);
  assert.equal(e.l + e.r, "ミッ");
  assert.equal(e.entry.leadRows, 2);
  assert.equal(atlas.edges[e.edge][1], "シ");
  assert.equal(atlas.edges[e.entry.edge][1], "イ");
  assert.equal(after.trace.filter(x => x.entry).length, 1);
  const clock = x => x.trace.map(t => [t.from, t.n, t.edge]);
  assert.deepEqual(clock(before), clock(after));
  assert.notDeepEqual(before.koe, after.koe);
  const last = after.trace.find(x => x.r === "シ").from;
  const offset = 16 + 52 * last;
  assert.deepEqual(before.koe.slice(offset), after.koe.slice(offset));
  assert.deepEqual(wav(before.koe).subarray(44 + last * 960), wav(after.koe).subarray(44 + last * 960));
  assert.deepEqual(compile(text, atlas, { ...opts, contact: false }).koe, before.koe);
  const fallback = boundaryExample();
  fallback.closures.clear();
  const sentence = "AKINA 0.12\nSAY みって。";
  assert.deepEqual(compile(sentence, fallback, opts).koe, compile(sentence, fallback, trial).koe);
});

test("An ordinary vowel keeps its norm. A tied re-entry can only get quieter", () => {
  const a = boundaryExample();
  const [e] = a.closures.get("iテ")[0];
  const rows = Array.from({ length: e.len }, () => Array(52).fill(0.01));
  const loud = x => x.map(r => Math.hypot(...r));
  const initial = loud(rows);
  for (const tied of [false, true]) {
    const got = approach([{left:"イ", right:"ッ", e}, {right:"テ"}], 0, a, rows, tied, 1);
    assert.equal(got.reentry, tied);
    loud(rows).forEach((v, j) => assert(tied ? v < initial[j] : Math.abs(v - initial[j]) < 1e-12));
  }
});

test("A compatible approach needs no borrowed sound", () => {
  const a = boundaryExample(1);
  const src = "AKINA 0.12\nSAY みって。";
  const out = compile(src, a, trial);
  assert(!out.trace.some(e => e.entry));
  assert.deepEqual(out.koe, compile(src, a, opts).koe);
});

test("Anticipation reads ahead within a closure and respects phrase boundaries", () => {
  const a = boundaryExample();
  const src = Array.from({ length: 18 }, (_, i) => [0.01 * (i + 1)]);
  const prev = { from: 0, n: 7, r: "ミ" };
  const edge = { from: 7, n: 6, l: "ミ", r: "ッ", entry: { borrowed: true } };
  const after = structuredClone(src);
  anticipate(after, [prev, structuredClone(edge)], a);
  for (const [i, [x]] of after.entries()) {
    if (i < 4 || i > 10) assert.equal(x, src[i][0]);
    else assert(Math.abs(x ** 2 - (3 * src[i][0] ** 2 + src[i + 2][0] ** 2) / 4) < 1e-14);
  }
  for (const patch of [{ tie: {} }, { comma: {} }, { n: 6 }, { from: 5, n: 2 }, { r: "イ" }]) {
    const copy = structuredClone(src);
    anticipate(copy, [{ ...prev, ...patch }, structuredClone(edge)], a);
    assert.deepEqual(copy, src);
  }
});
