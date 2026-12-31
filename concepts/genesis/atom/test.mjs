import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ablate, channel, traceCsv } from "./ablation.mjs";
import { checkWav, stimulus, synthesize } from "./experiment.mjs";
import { flags, load, display } from "./measure.mjs";
import { release } from "./release.mjs";

const opts = flags({ batch: { type: "boolean" } });
const { runs, full } = ablate(opts);
const comparison = release(opts, full);
const all = [...runs, ...comparison.runs];
assert.deepEqual(
  all.map((r) => r.id),
  load("cases").map((r) => r.id),
);
assert.ok(all[0].strict);
assert.ok(!runs.find((r) => r.id === "auto_focus").strict);
for (const id of ["p_off", "p_only", "remove_40ms_cue", "restore_40ms_cue"]) {
  const result = all.find((r) => r.id === id);
  assert.ok(result.strict, id);
  const word = id === "p_off" || id === "remove_40ms_cue" ? "ランク" : "ランプ";
  assert.ok(
    result.asr.every((r) => r.transcript.includes(word)),
    id,
  );
}
display(all);
assert.equal(full.bytes.length, 44 + 2 * 100800);
assert.equal(full.fs01Size, 16 + 210 * 132);
assert.equal(full.fs01Sha256, "fbb7cdc6ab8c7fa67beb39cb443c78da4ab5fd5e06b7b8cf9432250f2be34ee8");
assert.equal(comparison.window.samplesInInterval, 1920);
assert.equal(
  createHash("sha256").update(traceCsv(full)).digest("hex"),
  "5603a11843a5d59965b553bf7553e3894d6a0afb4ef6df8cd5230d9d7656445b",
  "210 exported gesture frames",
);
assert.equal(full.articulation.hopMs, 10);
assert.equal(full.articulation.tracks.length, 210);
assert.ok(
  full.articulation.tracks.every(
    (t) => !t || (t.length === full.articulation.fields.length && t.every(Number.isFinite)),
  ),
);
const lips = channel(full, "lips");
const nose = channel(full, "nasal");
const n = full.events.find((e) => e.spelling === "N");
const p = full.events.find((e) => e.spelling === "p");
assert.equal(n.hi, p.lo);
assert.ok(nose[n.lo - 1] > 0.5);
assert.equal(nose[66], 0.923);
assert.equal(nose[76], 0.066);
assert.ok(lips.slice(66, 77).every((x) => x >= 0.961));
assert.ok(lips[p.hi] < 0.2);
console.log("PASS  FS01, PCM16, gesture timing and release window");

// Vary the upcoming place with the same preceding mora. No /p/ in
// the second utterance means disabling the /p/ spectrum must be inert.
const labial = synthesize("らんぷ");
const dorsal = synthesize("らんく");
assert.notEqual(labial.articulation.commands[0].place, dorsal.articulation.commands[0].place);
assert.deepEqual(dorsal.bytes, synthesize("らんく", { release: "except-p" }).bytes);
assert.ok(!labial.bytes.equals(synthesize("らんぷ", { release: "except-p" }).bytes));
const neutral = synthesize("らんぷ", { delivery: 0 }).articulation;
assert.ok(neutral.tracks.every((t) => !t || t.length === neutral.fields.length));
assert.throws(() => synthesize(""));
assert.throws(() => synthesize(stimulus, { focus: "0,1" }));
assert.throws(() => synthesize(stimulus, { release: "spelling" }));
assert.throws(() => synthesize(stimulus, { tract: 1 }));
assert.throws(() => synthesize(stimulus, { overlap: -1 }));
assert.throws(() => checkWav(full.bytes.subarray(0, -2)));
assert.throws(() => checkWav(Buffer.from(full.bytes).fill(0, 44)));
console.log("PASS  next place, independent controls and invalid inputs");

// The frozen 37 cases already have archived K2 measurements. Never pass
// an archived score through as a new recognition or a new held-out trial.
const validation = load("validation");
const inputs = validation.map(({ class: group, label, text, changes, focus }) => ({
  class: group,
  label,
  text,
  changes,
  focus,
}));
assert.equal(
  createHash("sha256")
    .update(JSON.stringify(inputs, null, 2) + "\n")
    .digest("hex"),
  "0bfb93eea330681125d58c2ab076c11891ec7f78deccc62ba47b0a01b6412de8",
  "The frozen study inputs have changed",
);
const counts = {};
for (const row of validation) {
  const { bytes } = synthesize(row.text, { focus: row.focus ?? "", ...row.changes });
  assert.equal(createHash("sha256").update(bytes).digest("hex"), row.sha256, row.text);
  if (opts.batch) {
    const r = checkWav(bytes);
    assert.equal(r.gate.passedCount, row.passedCount, row.text);
    assert.deepEqual(r.gate.failedIds, row.failedIds, row.text);
    assert.deepEqual(r.warnings, row.warnings, row.text);
    assert.equal(r.writeAllowed, row.writeAllowed, row.text);
    assert.deepEqual(Object.fromEntries(r.gate.checks.map((c) => [c.id, c.value])), row.values, row.text);
  }
  const c = (counts[row.class] ??= [0, 0, 0, 0, 0]);
  c[0]++;
  if (row.passedCount === 8) c[1]++;
  if (row.writeAllowed) c[2]++;
  if (row.kanaEdits === 0) c[3]++;
  if (row.writeAllowed && row.kanaEdits === 0) c[4]++;
}
assert.deepEqual(counts, {
  dev: [11, 2, 1, 3, 0],
  fresh: [12, 1, 1, 4, 0],
  variants: [8, 0, 0, 5, 0],
  stress: [6, 0, 0, 2, 0],
});
console.log("PASS  37 WAV hashes" + (opts.batch ? " and 37 default gate reports" : ""));
console.log("Archived [cases, 8/8, strict, K2 exact, strict + K2 exact]", counts);
