import { buildDm02Bytes, separateDm02 } from "../concepts/akina/neon/codec.mjs";
import assert from "node:assert/strict";
import test from "node:test";
test("pitch changes periodic stems without moving the noise clock", () => {
  function render(f0) {
    const vowel = { f0, driveDb: -30, f1: 650, f2: 1500, f3: 3200, nasal: 0, constr: 0.4, place: 0.8 };
    const rows = [...Array(18).fill(vowel), ...Array(6).fill({...vowel, driveDb:-45}),
      ...Array(6).fill({...vowel, f0:0, constr:1})];
    return separateDm02(buildDm02Bytes(rows), {seed: 3}).stems;
  }
  const a = render(240), b = render(360);
  assert.notDeepEqual(a.vt_per, b.vt_per);
  for (const k of ["vt_breath", "cloud_noi", "air_noi", "vfric_rel", "unv_ola"]) {
    assert.ok(a[k].some(x => x !== 0), k + " must be active");
    assert.equal(a[k].findIndex((x, i) => x !== b[k][i]), -1, k);
  }
});
