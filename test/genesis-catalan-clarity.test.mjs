import test from "node:test";
import assert from "node:assert/strict";
import { catalanToParts, planCatalanParts, synthesizeCatalan } from "../concepts/genesis/kokoro/catalan.mjs";
import { demoModel } from "../concepts/genesis/shared/demo-model.mjs";

const text = "Sara parla de tres caixes de sal.";
const clarity = { clarity: true };

function brightModel() {
  const model = demoModel();
  // Give the synthetic voice a deliberately high /s/ peak near 9.5 kHz.
  for (const row of model.A.targets.s)
    for (let k = 0; k <= 128; k++) row[k] = -Math.min(70, ((k - 101) / 7) ** 2);
  return model;
}

function band(row, start = 17, end = 128) {
  let power = 0, moment = 0;
  for (let k = start; k < end; k++) {
    const p = 10 ** (row[k] / 10);
    power += p;
    moment += p * k * 93.75;
  }
  return { power, centroid: moment / power };
}

test("Catalan clarity redistributes bright /s/ power and marks only two-hop taps", () => {
  const model = brightModel(), parts = catalanToParts(text);
  assert.ok(band(model.A.targets.s[3], 32, 129).centroid > 8000);
  const original = structuredClone({ model, parts });
  const plain = planCatalanParts(parts, model);
  const clear = planCatalanParts(parts, model, clarity);
  assert.deepEqual(clear.events, plain.events);
  assert.equal(clear.frames.length, plain.frames.length);
  const taps = new Set();
  let changed = 0;
  for (const e of plain.events) {
    for (let i = e.lo; i < e.hi; i++) {
      const before = plain.frames[i], after = clear.frames[i];
      if (e.requested === "s") {
        assert.equal(after.hz, before.hz);
        assert.deepEqual(after.row.slice(0, 17), before.row.slice(0, 17));
        assert.deepEqual(after.row.slice(128), before.row.slice(128));
        const a = band(before.row), b = band(after.row);
        assert.ok(b.centroid < 8000 && a.centroid > 8000);
        assert.ok(Math.abs(b.power / a.power - 1) < 1e-9);
        changed++;
      } else if (e.requested === "r" && e.hi - e.lo === 2 && i === e.lo) {
        const dip = e.prev === "t" ? 7.5 : 4;
        taps.add(dip);
        assert.deepEqual(after.row.slice(0, 140), before.row.slice(0, 140));
        assert.equal(after.hz, before.hz);
        assert.ok(Math.abs(before.row[140] - after.row[140] - dip) < 1e-9);
      } else assert.deepEqual(after, before);
    }
  }
  assert.ok(changed > 0);
  assert.deepEqual(taps, new Set([4, 7.5]));
  assert.deepEqual({ model, parts }, original);
  assert.deepEqual(planCatalanParts(parts, model, { clarity: false }), plain);
});

test("a low /s/ midpoint and longer taps retain their original frames", () => {
  const model = brightModel(), parts = catalanToParts(text);
  model.A.targets.s[3] = demoModel().A.targets.s[3];
  assert.ok(band(model.A.targets.s[3], 32, 129).centroid < 8000);
  model.U.centres.r = 5;
  const plain = planCatalanParts(parts, model);
  assert.ok(plain.events.some(e => e.requested === "r" && e.hi - e.lo > 2));
  assert.deepEqual(planCatalanParts(parts, model, clarity), plain);
});

test("Catalan clarity is opt-in for the speaker-adapted FS01 path only", () => {
  const model = brightModel();
  const plain = synthesizeCatalan("Sal.", model);
  const clear = synthesizeCatalan("Sal.", model, clarity);
  assert.equal(clear.frames, plain.frames);
  assert.notDeepEqual(clear.wavBytes, plain.wavBytes);
  assert.deepEqual(synthesizeCatalan("Sal.", model, { clarity: false }).wavBytes, plain.wavBytes);
  assert.throws(() => planCatalanParts(catalanToParts("Sal."), model, { ...clarity, direct: true }), /FS01/);
  assert.throws(() => synthesizeCatalan("Sal.", model, { ...clarity, format: "dm02" }), /FS01/);
});
