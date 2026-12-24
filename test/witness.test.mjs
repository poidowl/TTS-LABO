import { test } from "node:test";
import assert from "node:assert/strict";
import { witness } from "../concepts/genesis/fluency/witness.mjs";

const fixture = Float32Array.from({length: 20 * 480}, (_, i) => ((17*i*i + 53*i) % 1009 - 504) / 512);
const close = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-10, x + " vs " + y);

test("PCM steps and direction changes agree with a 1440-point NumPy rFFT reference", () => {
  const { hops } = witness(fixture);
  assert.equal(hops.length, 20);
  // bane_style.py trajectory at 48 kHz. Midpoints 7.5 through 12.5 hops.
  const expected = [0.028073029819168, 0.001311931858771, 0.000266354033730,
    0.000160128271721, 0.000180236567056, 0.173355321972489];
  hops.forEach(({ vane }, i) => {
    if (i < 7 || i >= 13) assert.equal(vane, null);
    else close(vane, expected[i-7]);
  });
  close(hops[7].flux, 0.223476066708765);
  close(hops[12].flux, 0.359035891734997);
});

test("boundary peaks straddle adjacent speech with a vowel, independent of overall gain", () => {
  const events = [
    { lo:0, hi:3, silent:true }, { lo:3, hi:8, vowel:true },
    { lo:8, hi:10 }, { lo:10, hi:12 }, { lo:12, hi:15, vowel:true },
    { lo:16, hi:20, vowel:true },
  ];
  const { hops, boundaries } = witness(fixture.map(x => x / 4), events);
  assert.deepEqual(hops, witness(fixture).hops);
  assert.deepEqual(boundaries, [
    { at:8, flux:hops[8].flux, vane:hops[7].vane },
    { at:12, flux:hops[12].flux, vane:hops[12].vane },
  ]);
});

test("flux localizes a sharp change from a constant to a broadband sequence", () => {
  const data = fixture.slice();
  data.fill(0.125, 0, 10 * 480);
  const { hops, boundaries } = witness(data, [{ lo:0, hi:10, vowel:true }, { lo:10, hi:20 }]);
  assert.equal(hops[5].flux, 0);
  assert.equal(boundaries[0].flux, Math.max(...hops.map(h => h.flux)));
});

test("quiet and unsupported hops stay null in JSON", () => {
  const quiet = new Float32Array(20 * 480);
  const { hops } = witness(quiet);
  assert.ok(hops.every(h => h.flux === null && h.vane === null));
  quiet.set(fixture.map(x => x / 1000));
  quiet.set(fixture.subarray(0, 480));
  const report = witness(quiet);
  assert.equal(report.hops[7].vane, null);
  assert.equal(report.hops[7].flux, null);
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  assert.deepEqual(witness(new Float32Array()), { hops:[], boundaries:[] });
});
