import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { boundaryExample } from "../concepts/akina/v12/boundary.mjs";
import { motion } from "../concepts/akina/v12/engine/motion.mjs";
import { compile } from "../concepts/akina/v12/engine/gestures.mjs";
import { approach, redistribute } from "../concepts/akina/v12/engine/contact.mjs";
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
