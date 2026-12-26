import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadVoice } from "../concepts/akina/neon/voice.mjs";
import { infer } from "../concepts/genesis/kokoro/accent.mjs";
import { projectBow, phrases, learnBow } from "../concepts/genesis/operators/fit-pitch.mjs";
import { saveMoraPair } from "../concepts/genesis/operators/vessel-data.mjs";

function fixture() {
  const p = { "*": [1, 2, 3], arch: [0.5, 0, -0.5], p1: [-1, 0, 1] };
  const u = { "*": [Math.log(4)], arch: [0.3], roleV: [Math.log(2)] };
  return { moraPlan: { version: 1, weights: { p, u } } };
}

test("a bow shifts all three pitch knots by the same contour and keeps mora timing", () => {
  const model = fixture();
  const phrase = n => ({ accent: 2, moras: Array.from({ length: n },
    () => ({ text: "カ", consonant: "k", vowel: "a" })) });
  // Two accent phrases share a contour. The pause starts a fresh one.
  const phrases = [phrase(2), { ...phrase(3), pause_mora: {} }, phrase(3)];
  const positions = [0, 0.25, 0.5, 0.75, 1, 0, 0.5, 1];
  const before = infer(phrases, model.moraPlan.weights);
  for (const b of [-1, 0, 0.375, 1]) {
    const next = projectBow(model, b);
    const expected = fixture(), p = expected.moraPlan.weights.p;
    p.arch = p.arch.map(x => x + 1.44 * b);
    p["*"] = p["*"].map(x => x - 0.88 * b);
    assert.notEqual(next, model);
    assert.deepEqual(next, expected);
    assert.deepEqual(model, fixture());
    const after = infer(phrases, next.moraPlan.weights);
    assert.equal(after.length, positions.length);
    for (const [i, t] of positions.entries()) {
      const shift = b * (14 - (12 * t - 6) ** 2) / 25;
      assert.deepEqual({ ...after[i], p: before[i].p }, before[i]);
      for (let j = 0; j < 3; j++)
        assert.ok(Math.abs(after[i].p[j] - before[i].p[j] - shift) < 1e-12);
    }
  }
});

test("bow projection rejects invalid controls, versions and pitch knots", () => {
  for (const b of [-1.001, 1.001, Infinity, -Infinity, NaN, "0", null, undefined])
    assert.throws(() => projectBow(fixture(), b));
  const wrong = fixture();
  wrong.moraPlan.version = 2;
  assert.throws(() => projectBow(wrong, 0.5));
  for (const key of ["*", "arch"]) {
    for (const row of [[0, 0], [0, 0, 0, 0], [0, NaN, 0], [Infinity, 0, 0]]) {
      const model = fixture();
      model.moraPlan.weights.p[key] = row;
      assert.throws(() => projectBow(model, 0.5));
    }
  }
});

test("saving a new mora plan preserves the vessel and binds fresh units without overwrites", t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "pitch-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "next");
  const load = path => loadVoice(join(path, "voice.laws.json"), join(path, "units.json"));
  const vesselResidual = { schema: "genesis.vessel.v1", coeffs: Array(9).fill(0.01) };
  const laws = JSON.stringify({ ...fixture(), vesselResidual });
  const model = createHash("sha256").update(laws).digest("hex");
  writeFileSync(join(dir, "voice.laws.json"), laws);
  writeFileSync(join(dir, "units.json"), JSON.stringify({ model, unit: { bow: 0.75 } }));
  const base = load(dir), plan = projectBow(base.model, -0.25).moraPlan;
  for (const key of ["modelHash", "unitsHash"])
    assert.throws(() => saveMoraPair(dir, out, plan, { ...base, [key]: "0".repeat(64) }));
  const pins = saveMoraPair(dir, out, plan, base);
  const next = load(out);
  assert.deepEqual(next.model, { ...base.model, moraPlan: plan });
  assert.deepEqual(next.unit, base.unit);
  for (const key of ["modelHash", "unitsHash"]) {
    assert.equal(pins[key], next[key]);
    assert.notEqual(next[key], base[key]);
  }
  assert.throws(() => loadVoice(join(out, "voice.laws.json"), join(dir, "units.json")));
  assert.throws(() => saveMoraPair(dir, out, base.model.moraPlan, base));
  assert.deepEqual(load(out), next);
  assert.deepEqual(load(dir), base);
});


test("teacher and FS01 segments meet at the same mora despite different lengths", () => {
  const ref = {rows:["sil","k","a","N","pau","s","u","sil"].map((phone,i) =>
    ({phone,lo:i*2400,hi:(i+1)*2400}))};
  const marks = [{start:5,end:12,group:0},{start:12,end:18,group:0},{start:28,end:39,group:1}];
  assert.deepEqual(phrases(ref,{marks}).map(({lo,hi,a,z,count})=>[lo,hi,a,z,count]),
    [[2400,9600,2400,8640,2],[12000,16800,13440,18720,1]]);
  assert.throws(() => phrases(ref,{marks:marks.slice(1)}));
});

test("sentence weighting, neutral case, direction and the upper and lower bounds", () => {
  const line = (...bows) => ({
    spans: bows.map(()=>({count:5})),
    targets: bows.map(bowSt=>({bowSt,activeSpan:33})),
    baseline: bows.map(()=>({bowSt:0,activeSpan:38}))
  });
  assert.equal(learnBow([line(0.32,0.32),line(-0.32)]),0);
  assert.equal(learnBow([line(0.32)]),0.5);
  assert.equal(learnBow([line(4)]),1);
  assert.equal(learnBow([line(-4)]),-1);
  assert.throws(()=>learnBow([line(NaN)]));
  assert.throws(()=>learnBow([]));
});
