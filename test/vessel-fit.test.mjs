import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadVoice } from "../concepts/akina/neon/voice.mjs";
import { readSet, savePair } from "../concepts/genesis/operators/vessel-data.mjs";
import { checkSplit, fitResidual } from "../concepts/genesis/operators/fit-vessel.mjs";
import { basis, envelope129 } from "../concepts/genesis/operators/vessel-envelope.mjs";

function scratch(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "vessel-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// 512 samples in two ticks. The first two exercise signed normalization.
function wave() {
  const b = Buffer.alloc(44 + 1024);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(1024, 40);
  b.writeInt16LE(-32768, 44);
  b.writeInt16LE(16384, 46);
  return b;
}

test("MoraPlan input respects the manifest, exact samples and even-rounded synthesis ticks", t => {
  const dir = scratch(t);
  for (const key of ["a", "b"]) writeFileSync(join(dir, key + ".wav"), wave());
  const a = { n: 512, text: "あ", rows: [["a", 2.5 / 93.75]] };
  const b = { n: 512, text: "い", sample_rows: [["sil", 31], ["i", 481]] };
  writeFileSync(join(dir, "a.json"), JSON.stringify(a));
  writeFileSync(join(dir, "b.json"), JSON.stringify(b));
  const manifest = join(dir, "groups.jsonl");
  writeFileSync(manifest, '["b"]\n["a"]\n');
  const [first, second] = readSet(dir);
  assert.deepEqual(first.rows, [{ phone: "sil", lo: 0, hi: 31 }, { phone: "i", lo: 31, hi: 512 }]);
  assert.deepEqual(second.rows, [{ phone: "a", lo: 0, hi: 512 }]);
  assert.deepEqual(second.pcm.slice(0, 2), Float32Array.of(-1, 0.5));
  writeFileSync(manifest, '["a","a"]\n');
  assert.throws(() => readSet(dir));
  rmSync(manifest);
  assert.equal(readSet(dir).length, 2);
  const wrongRate = wave();
  wrongRate.writeUInt32LE(48000, 24);
  writeFileSync(join(dir, "b.wav"), wrongRate);
  assert.throws(() => readSet(dir));
  writeFileSync(join(dir, "b.wav"), wave());
  writeFileSync(join(dir, "b.json"), JSON.stringify({ ...b, sample_rows: [["i", 511]] }));
  assert.throws(() => readSet(dir));
  writeFileSync(join(dir, "b.json"), JSON.stringify({ ...a, ...b }));
  assert.throws(() => readSet(dir));
});

test("a new private pair rebinds the units and cannot replace the source or enter Git", t => {
  const dir = scratch(t), out = join(dir, "next");
  const laws = JSON.stringify({ moraPlan: { version: 1 } });
  const model = createHash("sha256").update(laws).digest("hex");
  const scales = JSON.stringify({ model, unit: { effort: 100 } });
  const load = path => loadVoice(join(path, "voice.laws.json"), join(path, "units.json"));
  writeFileSync(join(dir, "voice.laws.json"), laws);
  writeFileSync(join(dir, "units.json"), scales);
  const base = load(dir);
  const profile = { schema: "genesis.vessel.v1", coeffs: Array(9).fill(0) };
  assert.throws(() => savePair(dir, out, profile, { ...base, unitsHash: "" }));
  savePair(dir, out, profile, base);
  const next = load(out);
  assert.deepEqual(next.model, { ...base.model, vesselResidual: profile });
  assert.deepEqual(next.unit, base.unit);
  assert.notEqual(next.modelHash, base.modelHash);
  assert.deepEqual(load(dir), base);
  assert.equal(readFileSync(join(out, ".gitignore"), "utf8").trim(), "*");
  if (process.platform !== "win32") {
    for (const path of [out, join(out, "voice.laws.json"), join(out, "units.json")])
      assert.equal(statSync(path).mode & 0o077, 0);
  }
  assert.throws(() => savePair(dir, out, profile, base));
  writeFileSync(join(dir, ".git"), "gitdir: elsewhere");
  assert.throws(() => savePair(dir, join(dir, "other"), profile, base));
});

test("log-frequency vessel uses the positive DC corner and one turn per two decades", () => {
  assert.deepEqual(basis(0), basis(46.875));
  assert.deepEqual(basis(1000), [-0, 1, 1, 1, 1, 0, 0, 0, 0]);
  const quarter = basis(1000 * Math.sqrt(10));
  assert.ok(Math.abs(quarter[0] + 5) < 1e-12 && Math.abs(quarter[5] - 1) < 1e-12);
  const curve = envelope129([1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(curve.length, 129);
  assert.ok(Math.abs(curve[16] - curve[32] - 10 * Math.log10(2)) < 1e-12);
  assert.throws(() => envelope129(Array(8).fill(0)));
  assert.throws(() => envelope129(Array(9).fill(NaN)));
});

test("residual fit follows the sign of the spectral slope and limits the whole response", () => {
  assert.throws(() => fitResidual([]));
  assert.throws(() => fitResidual([Array(20).fill(NaN)]));
  assert.ok(fitResidual([Array(20).fill(5)]).coeffs.every(x => x === 0));
  for (const slope of [-1, 1]) {
    const delta = Array.from({ length: 20 }, (_, i) => slope * 20 * Math.log10((i + 1) * 0.4));
    const fit = fitResidual([delta, delta.slice()]);
    assert.equal(fit.schema, "genesis.vessel.v1");
    const db = envelope129(fit.coeffs);
    assert.ok(Math.max(...db.map(Math.abs)) <= 3 + 1e-9);
    assert.ok(slope * (db[80] - db[8]) > 0);
  }
});

test("the holdout excludes repeated readings and repeated PCM independently", () => {
  const a = { text: "きゃっ、たー", pcm: Float32Array.of(0, 0.25) };
  const b = { text: "しお", pcm: Float32Array.of(0, -0.25) };
  assert.doesNotThrow(() => checkSplit([a], [b]));
  assert.throws(() => checkSplit([a], []));
  assert.throws(() => checkSplit([a], [{ ...b, text: "キャッター" }]));
  assert.throws(() => checkSplit([a], [{ ...b, pcm: a.pcm.slice() }]));
  assert.throws(() => checkSplit([a], [b, b]));
});

test("teacher morae separate small kana without splitting a glide or removing its hold", async () => {
  const { expandReading } = await import("../concepts/genesis/operators/fit-vessel.mjs");
  const notes = s => s.split("/").map(syll => ({syll}));
  assert.equal(expandReading("きょー、ねぇー",notes("キョ/オ/ネ/エ/エ")), "きょー、ねえー");
  assert.equal(expandReading("シュ、フュー",notes("シュ/フ/ユ/ウ")), "シュ、フユー");
  assert.equal(expandReading("おはよう、きょうもねぇ。",notes("オ/ハ/ヨ/オ/キョ/オ/モ/ネ/エ")), "おはよう、きょうもねえ。");
  assert.throws(() => expandReading("ねぇ",notes("ネ/ア")));
  assert.throws(() => expandReading("きょー",notes("キョ")));
});

test("spoken spelling follows the ordered teacher nuclei, including pauses and repeated vowels", async () => {
  const { spokenReading } = await import("../concepts/genesis/operators/fit-vessel.mjs");
  const ref = {text:"きゃぁ、ふゅー？",rows:"sil ky a a pau f u y u u sil".split(" ").map(phone=>({phone}))};
  const notes = ["キャ","ア","フ","ユ","ウ"].map(syll=>({syll}));
  assert.equal(spokenReading(ref, notes), "キャア、フユウ？");
  assert.throws(() => spokenReading(ref, notes.slice(1)));
  assert.throws(() => spokenReading(ref, [...notes, {syll:"ア"}]));
});

test("vowel responses can have opposite signs and require separate forward evidence", async () => {
  const { vowelFit, validatedProfile } = await import("../concepts/genesis/operators/fit-vessel.mjs");
  const slope = Array.from({length:20}, (_, i) => Math.log((i + 1) * 0.4));
  const fit = vowelFit({a:[slope], i:[slope.map(x=>-x)], u:[], e:[slope], o:[slope]});
  assert.equal(fit.schema, "genesis.vessel.v2");
  assert.ok(fit.byVowel.a[0] * fit.byVowel.i[0] < 0);
  const validated = validatedProfile(fit, {
    a:[-1,-1,-1,1], i:[-1,-1,-1,10], u:[], e:[-9,1,1,1], o:[-1,-1,-1]
  });
  assert.deepEqual(validated.byVowel.a,fit.byVowel.a);
  for(const v of "iueo") assert.deepEqual(validated.byVowel[v], Array(9).fill(0));
});
