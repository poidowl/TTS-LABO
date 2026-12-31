import { test } from "node:test";
import assert from "node:assert/strict";
import { articulate } from "../concepts/genesis/english/instrument.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import sparkless from "../concepts/genesis/on_air/sparkless.cjs";

const inventory = "AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH";
function plan(text, rows = 10) {
  return text.split(" ").map((phone, i) => ({
    phone, lo: rows * i, hi: rows * (i + 1), stress: 1, db: 0,
    hz: Array.from({ length: rows }, (_, j) => 165 + j * 0.25),
  }));
}

test("all 39 phones round-trip through the Genesis encoder and Sparkless", () => {
  const events = plan("SIL " + inventory + " SIL");
  const frames = articulate(events);
  assert.equal(frames.length, 410);
  for (const { lo, hi, phone, hz } of events) {
    const segment = frames.slice(lo, hi);
    if (phone === "SIL") assert.ok(segment.every(x => x === null));
    else assert.deepEqual(segment.map(x => x.hz), hz);
  }
  const code = encode132(frames);
  assert.deepEqual(code, encode132(articulate(events)));
  const pcm = sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  assert.equal(pcm.length, frames.length * 480);
  assert.ok(pcm.every(x => Math.abs(x) < 1));
  for (const { lo, hi, phone } of events) {
    const body = pcm.subarray(480 * (lo + 1), 480 * (hi - 1));
    assert.equal(body.some(x => Math.abs(x) > 0.005), phone !== "SIL", phone);
  }
});

test("offglides, schwa, rhotic and lateral cues survive in the spectral envelope", () => {
  const row = (phone, i = 5, props = {}) => articulate([{ ...plan(phone)[0], ...props }])[i].row;
  const band = (r, hz) => r[Math.round(hz / 93.75)];
  assert.ok(band(row("AY", 8), 2250) > band(row("AY", 1), 2250) + 8);
  assert.ok(band(row("AH", 5, { stress: 0 }), 470) > band(row("AH"), 470) + 6);
  assert.ok(band(row("R"), 1590) > band(row("L"), 1590) + 5);
  assert.ok(band(row("L", 5, { isCoda: true }), 940) > band(row("L"), 940) + 8);
  assert.ok(band(row("S"), 6469) > band(row("SH"), 6469) + 8);
  assert.equal(row("S")[129], 1);
  assert.ok(row("Z")[129] < 0.5);
});

test("a coda stop has one audible release then fades without an added vowel", () => {
  for (const p of ["P", "T", "K", "B", "D", "G"]) {
    const events = plan("AE " + p + " SIL", 6);
    events[1].isCoda = true;
    const stop = articulate(events).slice(6, 12).map(x => x.row);
    const peaks = stop.filter(r => r[140] >= -36 && r[132] === 1);
    assert.equal(peaks.length, 1, p);
    assert.equal(stop.at(-1)[129], 1);
    assert.ok(stop.at(-1)[140] < -55);
  }
});

test("silence bounds coarticulation and malformed plans are rejected", () => {
  const phrase = articulate(plan("W AY SIL"));
  assert.deepEqual(phrase, articulate(plan("W AY SIL R")).slice(0, phrase.length));
  assert.notDeepEqual(articulate(plan("W AY"))[10], articulate(plan("Y AY"))[10]);
  assert.throws(() => articulate(plan("Q")), /phone/);
  assert.throws(() => articulate([{ ...plan("R")[0], lo: 1 }]), /contiguous/);
  assert.throws(() => articulate([{ ...plan("R")[0], hz: [165] }]), /prosody/);
  assert.throws(() => articulate(plan("R"), { tract: NaN }), /tract/);
});

test("intervocalic consonants retain the transition on each side", () => {
  const middle = (before, phone, after) =>
    articulate(plan([before, phone, after].join(" "))).slice(10, 20).map(f => f.row.slice(0, 129));
  for (const p of ["L", "R", "N", "M", "W", "Y"]) {
    const original = middle("AA", p, "IY");
    const onset = middle("UW", p, "IY");
    const offset = middle("AA", p, "UW");
    assert.notDeepEqual(original[0], onset[0], p);
    assert.deepEqual(original[0], offset[0], p);
    assert.notDeepEqual(original[9], offset[9], p);
    assert.deepEqual(original[9], onset[9], p);
  }
  // The tongue moves between two different places of velar closure.
  const f2 = articulate(plan("UW NG IY")).slice(10, 20).map(f => f.row[135]);
  assert.ok(f2[0] < f2[5] && f2[5] < f2[9]);
  // Air through the following vowel remains the special case.
  assert.deepEqual(middle("AA", "HH", "IY"), middle("UW", "HH", "IY"));
});
