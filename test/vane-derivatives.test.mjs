import { test } from "node:test";
import assert from "node:assert/strict";
import { kinematics, witness } from "../concepts/genesis/fluency/witness.mjs";

const missing = { d: null, v: null, a: null, j: null };
const options = { kinematics: true };

test("a quadratic reverses velocity and has constant acceleration per 30 ms squared", () => {
  const trajectory = kinematics(Array.from({ length: 25 }, (_, t) => (t-12) ** 2));
  trajectory.forEach(({ d, v, a, j }, t) => {
    const radius = Math.min(t, 24-t);
    assert.equal(d, (t-12) ** 2);
    assert.equal(v, radius >= 3 ? 6*(t-12) : null);
    assert.equal(a, radius >= 3 ? 18 : null);
    assert.equal(j, radius >= 6 ? 0 : null);
  });
});

test("the cubic stencil preserves the sign and scale of jerk", () => {
  for (const sign of [-1, 1]) {
    const trajectory = kinematics(Array.from({ length: 13 }, (_, t) => 1000 + sign * t ** 3));
    assert.deepEqual(trajectory[6], {
      d: 1000 + sign * 216, v: sign * 351, a: sign * 324, j: sign * 162,
    });
  }
});

test("gaps anywhere in the support invalidate only the affected derivatives", () => {
  for (const gap of [null, NaN, Infinity]) {
    const dimensions = Array(29).fill(4);
    dimensions[14] = gap;
    const trajectory = kinematics(dimensions);
    for (let t = 7; t <= 21; t++) {
      const distance = Math.abs(t-14);
      assert.deepEqual(trajectory[t], {
        d: distance ? 4 : null, v: distance > 3 ? 0 : null,
        a: distance > 3 ? 0 : null, j: distance > 6 ? 0 : null,
      });
    }
  }
});

test("trajectory uses frame centers while legacy vane stays on step midpoints", () => {
  const audio = Float32Array.from({ length: 30*480 + 123 }, (_, i) => ((17*i*i + 53*i) % 1009 - 504) / 512);
  const events = [{ lo: 0, hi: 15, vowel: true }, { lo: 15, hi: 30 }];
  const { trajectory, ...report } = witness(audio, events, options);
  assert.deepEqual(report, witness(audio, events));
  assert.equal(trajectory.length, 31);
  trajectory.forEach(({ d, v, a, j }, t) => {
    const radius = Math.min(t, 30-t);
    assert.equal(Number.isFinite(d), radius >= 6);
    assert.equal(Number.isFinite(v), radius >= 9);
    assert.equal(Number.isFinite(a), radius >= 9);
    assert.equal(Number.isFinite(j), radius >= 12);
    if (t >= 6 && t <= 21)
      assert.equal(report.hops[t+1].vane, Math.abs(trajectory[t+3].d - d));
  });
});

test("empty, short, silent and directionless windows retain explicit nulls", () => {
  for (const n of [0, 11, 12, 30]) {
    const { trajectory } = witness(new Float32Array(n*480), [], options);
    assert.deepEqual(trajectory, Array(n+1).fill(missing));
  }
  const constant = new Float32Array(30*480).fill(0.25);
  const { trajectory, hops } = witness(constant, [], options);
  assert.equal(hops[15].vane, 0);
  assert.deepEqual(trajectory[15], missing);
});
