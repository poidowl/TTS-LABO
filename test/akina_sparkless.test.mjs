import assert from "node:assert/strict";
import test from "node:test";
import { buildFs01Bytes, FS01_HOP } from "../neon/fs01/fs01_codec.mjs";
import { decodeFs01Sparkless as decode } from "../neon/fs01/sparkless.mjs";
import { decodeFs01Sparkless as fromReal } from "../neon/real_dsp/akina_real_dsp.mjs";
import { decodeFs01Sparkless as fromKana } from "../concepts/akina/v12/playback/spark.mjs";
import { wav } from "../concepts/akina/v12/playback/render.mjs";

function row(f, k) {
  const levels = Array(12).fill(0);
  levels[9] = 0.013;
  return {
    atoms: f ? [{ freqHz: f, mag: 0.14, phaseRad: k * 0.73 }] : [],
    resLevels: levels,
  };
}
const run = (f, n) => Array.from({ length: n }, (_, k) => row(f, k));

test("Same decoder, explicit V2, unchanged FS01 and carrier-only playback", () => {
  assert.equal(decode, fromReal);
  assert.equal(decode, fromKana);
  const bytes = buildFs01Bytes(run(465, 12));
  const copy = bytes.slice();
  assert.deepEqual(decode(bytes), decode(bytes, { version: 1 }));
  assert.deepEqual(wav(bytes), wav(bytes, { version: 1 }));
  assert.throws(() => wav(bytes, { version: 3 }), RangeError);
  // The higher atom is outside V1's lock range. Keep the attack constant.
  const unlocked = decode(bytes, { glottalDepth: 0 });
  assert.deepEqual(unlocked, decode(bytes));
  assert.notDeepEqual(unlocked, decode(bytes, { version: 2, plosiveGuard: false }));
  assert.deepEqual(unlocked, decode(bytes, { version: 2, glottalDepth: 0, plosiveGuard: false }));
  assert.deepEqual(decode(bytes, { atomsOnly: true }), decode(bytes, { atomsOnly: true, version: 2 }));
  assert.notDeepEqual(wav(bytes), wav(bytes, { version: 2 }));
  assert.deepEqual(bytes, copy);
});

test("The V2 burst guard changes the first residual window only", () => {
  const bytes = buildFs01Bytes([{}, {}, ...run(0, 8)]);
  const old = decode(bytes);
  const guarded = decode(bytes, { version: 2 });
  assert.deepEqual(old, decode(bytes, { version: 2, plosiveGuard: false }));
  assert.notDeepEqual(old, guarded);
  assert.deepEqual(guarded.slice(0, 1.5 * FS01_HOP), old.slice(0, 1.5 * FS01_HOP));
  assert.deepEqual(guarded.slice(3.5 * FS01_HOP), old.slice(3.5 * FS01_HOP));
});

test("Both versions isolate a later phrase and respect the overlap boundary", () => {
  for (const version of [1, 2]) for (const rowLocal of [false, true]) {
    const synth = rows => decode(buildFs01Bytes(rows), { version, rowLocal, restartAfterRest: true });
    const tail = [...run(0, 2), ...run(240, 9)];
    const a = synth([...run(200, 6), {}, {}, ...tail]);
    const b = synth([...run(450, 9), {}, {}, ...tail]);
    assert.deepEqual(a.slice(-tail.length * FS01_HOP), b.slice(-tail.length * FS01_HOP));
    const c = synth([...run(200, 6), {}, {}, ...run(490, 11)]);
    const first = (8 - 0.5) * FS01_HOP;
    assert.deepEqual(a.slice(0, first), c.slice(0, first));
    assert.notDeepEqual(a.slice(first), c.slice(first));
  }
});
