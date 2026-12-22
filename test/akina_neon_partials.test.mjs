import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { partials, playPartials } from "../concepts/akina/neon/partials.mjs";
import {
  buildFs01Bytes, decodeFs01, FS01_HOP, FS01_SR,
} from "../neon/fs01/fs01_codec.mjs";

test("FS01 replays from the saved score alone, including a partial last row", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "akina-partials-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "take.koe");
  const input = Float32Array.from({ length: FS01_HOP * 23 + 71 }, (_, n) => {
    const a = 2 * Math.PI * n / FS01_SR;
    return n < 3 * FS01_HOP ? 0 :
      0.2 * Math.cos(a * 319.25) + 0.14 * Math.sin(a * 503.5) + (n % 43 === 0 ? 0.065 : 0);
  });
  const seed = 20260419;
  const first = partials(input, seed);
  writeFileSync(file, first.score);
  input.fill(0);
  const replay = playPartials(readFileSync(file), seed);
  assert.deepEqual(replay.score, readFileSync(file));
  for (const name of ["full", "tones", "residual"]) {
    assert.equal(replay[name].length, input.length);
    assert.deepEqual(replay[name], first[name]);
    assert.ok(replay[name].some(x => Math.abs(x) > 0.001));
  }
  const { full, tones, residual } = replay;
  for (let i = 0; i < full.length; i++) {
    // Each decoder rounds its own output to Float32 once.
    const bound = 2 ** -23 * (Math.abs(full[i]) + Math.abs(tones[i]) + Math.abs(residual[i]));
    assert.ok(Math.abs(full[i] - tones[i] - residual[i]) <= bound);
  }
  const other = playPartials(first.score, seed + 1);
  assert.deepEqual(other.tones, tones);
  assert.notDeepEqual(other.residual, residual);
});

test("residual equals a direct render with the atoms absent", () => {
  const resLevels = [0.01, 0, 0.03, 0.012];
  const atoms = [{ freqHz: 314, mag: 0.2, phaseRad: 1.1 }];
  const input = buildFs01Bytes([{ atoms, resLevels }, {}, { atoms, resLevels }]);
  const separate = buildFs01Bytes([{ resLevels }, {}, { resLevels }]);
  const { full, residual } = playPartials(input);
  assert.deepEqual(full, decodeFs01(input));
  assert.deepEqual(residual, decodeFs01(separate));
  assert.throws(() => playPartials(input, -1), /seed/);
  const extended = new Uint8Array(16 + 3 * 132);
  extended.set(input.subarray(0, 16));
  assert.throws(() => playPartials(extended), /payload/);
  assert.throws(() => partials([NaN]), /Non-finite/);
});
