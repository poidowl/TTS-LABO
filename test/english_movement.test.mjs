import test from "node:test";
import assert from "node:assert/strict";
import { planEnglish } from "../concepts/genesis/english/prosody.mjs";
import { articulate } from "../concepts/genesis/english/instrument.mjs";
import { applyMovement } from "../concepts/genesis/english/movement.mjs";

const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} vs ${y}`);
const sum = (a, b) => a + b;
const pair = j => j === 4 ? 1 : j === 5 ? -1 : 0;
const events = [{ phone: "IH", stress: 1, lo: 0, hi: 10 }];

function laws(delta, n = 6) {
  const rows = Array.from({ length: 7 }, (_, k) =>
    Array.from({ length: 134 }, (_, j) => j < 129 ? -30 + delta(k, j) : 0.8));
  return { version: "en-1", phones: { IH1: { n, rows } } };
}
function frames(slope = 0) {
  return Array.from({ length: 10 }, (_, i) => ({
    hz: 180 + i,
    row: Array.from({ length: 141 }, (_, j) =>
      j < 129 ? -40 + slope * (2 * i / 3 - 3) * pair(j) : 0),
  }));
}

test("A supported trajectory replaces part of the authored movement without doubling it", () => {
  const target = laws((k, j) => (k - 3) * pair(j));
  const same = frames(1);
  applyMovement(events, same, target);
  assert.deepEqual(same, frames(1));
  const half = frames(0.5);
  applyMovement(events, half, target);
  // Six observations give 50% weight. At 5% and 95% the ramp is ±3 dB.
  near(half[0].row[4], -40 - 2.25);
  near(half[9].row[4], -40 + 2.25);
  near(half[3].row[4], -40 - 0.75);
});

test("Static band offsets and common frame levels do not transfer", () => {
  const a = frames(), b = frames();
  const motion = (k, j) => (k - 3) * pair(j);
  applyMovement(events, a, laws(motion));
  applyMovement(events, b, laws((k, j) => motion(k, j) + j / 10 - 2 * k));
  for (const [i, frame] of a.entries())
    for (const [j, d] of frame.row.entries()) near(b[i].row[j], d);
  const flat = frames(1);
  applyMovement(events, flat, laws((k, j) => j / 10 - 2 * k));
  assert.deepEqual(flat, frames(1));
});

test("The 6–7 kHz taper excludes unsupported bands and the phone-wide cap survives sparse data", () => {
  const a = frames();
  applyMovement(events, a, laws((k, j) => j === 4 || j >= 74 ? k - 3 : 0));
  const delta = j => a[9].row[j] + 40;
  assert.ok(delta(4) > 1 && delta(74) > 0 && delta(74) < delta(4) / 50);
  assert.equal(delta(75), 0);
  for (const n of [1, 6, 500]) {
    const loud = frames();
    applyMovement(events, loud, laws((k, j) => (k - 3) * 12 * pair(j), n));
    const peak = Math.max(...loud.flatMap(f => f.row.slice(0, 129).map(x => Math.abs(x + 40))));
    near(peak, 6 * n / (n + 6));
  }
});

test("Real articulation retains the phone and frame dB means, clock, pitch and auxiliary controls", () => {
  const plan = planEnglish("Ship, ship.");
  const audio = articulate(plan.events);
  const original = structuredClone(audio), before = structuredClone(plan.events);
  applyMovement(plan.events, audio, laws((k, j) => (k - 3) * Math.cos(j / 9)));
  assert.deepEqual(plan.events, before);
  assert.notDeepEqual(audio, original);
  for (const { phone, lo, hi } of plan.events) {
    if (phone !== "IH") {
      assert.deepEqual(audio.slice(lo, hi), original.slice(lo, hi));
      continue;
    }
    const totals = Array(129).fill(0);
    for (let i = lo; i < hi; i++) {
      const a = audio[i], b = original[i];
      assert.equal(1200 * Math.log2(a.hz / b.hz), 0);
      assert.deepEqual(a.row.slice(75), b.row.slice(75));
      near(a.row.slice(0, 129).reduce(sum, 0), b.row.slice(0, 129).reduce(sum, 0));
      for (let j = 0; j < 129; j++) totals[j] += a.row[j] - b.row[j];
    }
    for (const total of totals) near(total, 0);
  }
});

test("Missing stress support, insufficient frames and invalid target profiles", () => {
  const a = frames(0.5), target = laws((k, j) => (k - 3) * pair(j));
  for (const edit of [{ stress: 0 }, { hi: 1 }, { hi: 11 }])
    applyMovement([{ ...events[0], ...edit }], a, target);
  const gap = frames(0.5);
  gap[3] = null;
  const before = structuredClone(gap);
  applyMovement(events, gap, target);
  assert.deepEqual(gap, before);
  assert.throws(() => applyMovement(events, a, { version: "ja" }), /English en-1/);
  target.phones.IH1.rows[4][2] = NaN;
  assert.throws(() => applyMovement(events, a, target), /IH1/);
  assert.deepEqual(a, frames(0.5));
});
