import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  compileFoldScanVm, createCodingChallenges, crossHistorySplits, distinguish, inferScanCandidates,
  matchingFoldPrograms, runHodokuStudy, synthesizeFromRawBytecode,
} from "../concepts/genesis/cognition/index.mjs";

test("Existing coding arena: identical dev score, separate one input, then open the old grader", () => {
  const { calibration: c } = runHodokuStudy();
  assert.deepEqual(c.holdout.map(h => h.dev), [1, 1]);
  assert.deepEqual(c.before.probe.x, [100, 10, 100, 1.5]);
  assert.deepEqual(c.before.probe.predictions.map(p => p.y[0]), [215, 115]);
  assert.equal(c.after.status, "unique");
  assert.deepEqual(c.after.remaining, c.holdout.filter(h => h.passed).map(h => h.id));
  assert.equal(c.holdout.find(h => !h.passed).zeroSurgeOutput, 240);
});

test("Transfer to the separate causal scorer with no scores, patch names, or known labels", () => {
  const task = createCodingChallenges().find(t => t.id === "causal_scorer");
  const candidates = Object.values(task.variants).map((code, i) =>
    ({ id: String(i), fn: vm.runInNewContext(code + "\n" + task.exportName) }));
  const seed = [1, 0.5, 0.25];
  const obs = [{ x: seed, y: seed }];
  const pool = [[1, 0.5, 0], [1, 0.5, 4], [1, 1, 1]];
  const { probe } = distinguish(candidates, obs, pool);
  assert.equal(probe.pairs, 3);
  assert.deepEqual(probe.x, pool[1]);
  assert.deepEqual(probe.predictions.map(p => p.y), [[1, 0.5, 4], [0.25, 0.125, 1], [1, 0.5, 1]]);
  assert.deepEqual(distinguish(candidates.reverse(), obs, pool).probe.x, probe.x);
});

test("A tied result on a short pool must reopen on new inputs; copies never vote twice", () => {
  const f = { id: "a", fn: x => x };
  const g = { id: "b", fn: x => x.map(v => v * v) };
  const h = { id: "c", fn: x => x.map(Math.abs) };
  const obs = [{ x: [1], y: [1] }];
  const pool = [[0], [2], [-2]];
  const ab = distinguish([f, g], obs, [[0], [1]]);
  assert.equal(ab.status, "unresolved");
  assert.deepEqual(ab.remaining, ["a", "b"]);
  assert.equal(ab.probe, null);
  const copies = Array.from({ length: 10 }, (_, i) => ({ ...g, id: "copy" + i }));
  const result = distinguish([f, g, h, ...copies], obs, pool);
  assert.equal(result.probe.pairs, 3);
  assert.deepEqual(result.probe.x, [-2]);
  assert.equal(result.remaining.length, 13);
  assert.equal(result.groups.length, 3);
  assert.equal(distinguish([f, g], [...obs, { x: [1], y: [2] }], pool).status, "contradiction");
});

test("A near tie may lack a decisive measurement; reject bad observations and bad IDs", () => {
  const a = { id: "1", fn: () => [0] };
  const b = { id: "2", fn: () => [0.02] };
  assert.equal(distinguish([a, b], [], [[1]], { tol: 0.01 }).probe, null);
  assert.equal(distinguish([a, b], [], [[1]], { tol: 0.009 }).status, "ask");
  assert.throws(() => distinguish([a, a], [], []), /unique/);
  assert.throws(() => distinguish([a], [], [], { tol: NaN }), /tolerance/);
  assert.throws(() => distinguish([{ ...a, fn: () => [Infinity] }], [], [[1]]), /finite/);
  assert.throws(() => inferScanCandidates([{ x: [0, 1], y: [0, 1] }]), /impulse/);
});

test("The fixed-register counterexample and the old first-match order are preserved", () => {
  const xs = [[2, 0, 0, 0, 0], [0, -2, 3, 2, -1], [2, -1, 0, 7, -4], [-2, 3, 1, -4, 0]];
  for (const coefficient of [0.5, 0.6]) {
    const ys = xs.map(x => { let s = 0; return x.map(v => s = v + coefficient * s); });
    const old = synthesizeFromRawBytecode(xs, ys);
    assert.equal(old.solved, coefficient === 0.5);
    assert.equal(old.candidatesTested, coefficient === 0.5 ? 2373 : 4670);
    const fits = Array.from(matchingFoldPrograms(xs, ys, { coefficient, includeSubInputPost: false }));
    assert.ok(fits.length > 0);
    for (const p of fits) assert.deepEqual(compileFoldScanVm(p)(xs[1]), p.fn(xs[1]));
  }
});

test("Held-out negative gain, immediate memory and reverse direction survive recompilation", () => {
  const xs = [[1, 0], [2, -3], [-1, 5], [3, 7], [8, -6]];
  const law = x => x.map((v, i) => v - 0.375 * (x[i - 1] ?? 0));
  const obs = xs.map(x => ({ x, y: law(x) }));
  const fits = inferScanCandidates(obs);
  const pool = [[0, 1, 0], [1, 0, 0, 0], [1, 0, 0]];
  const { probe } = distinguish(fits, obs, pool);
  assert.deepEqual(probe.x, [1, 0, 0]);
  const result = distinguish(fits, [...obs, { x: probe.x, y: law(probe.x) }], pool);
  assert.ok(result.remaining.length > 0);
  for (const fit of fits.filter(f => result.remaining.includes(f.id))) {
    const x = [4, 2, -3, -7, 2, 0];
    assert.equal(fit.memory, "input");
    assert.deepEqual(Array.from(compileFoldScanVm(fit)(x)), law(x));
    assert.deepEqual(Array.from(compileFoldScanVm({ ...fit, dir: -1 })(x)), law(x.toReversed()).reverse());
  }
});

test("One extra observation identifies the memory source and leaves the initialization undecided", () => {
  const r = runHodokuStudy();
  for (const source of r.sources) {
    assert.equal(source.before.remaining.length, 4);
    assert.equal(source.before.groups.length, 2);
    assert.deepEqual(source.before.probe.x, [1, 0, 0]);
    assert.equal(source.after.status, "unresolved");
    assert.equal(source.after.remaining.length, 2);
    assert.equal(source.after.groups.length, 1);
  }
  assert.deepEqual(r.sources[0].before.probe.predictions.map(p => p.y[2]), [0.36, 0]);
  for (const c of r.crossed) {
    assert.equal(c.passed, 24);
    assert.ok(c.trials.every(t => t.x.length >= 7 && t.outputs.length === 2));
    assert.ok(c.maxError < 1e-9);
  }
});

test("Split exchange swaps only shared assignments, preserving content, row order and unique rows", () => {
  const a = [{ id: "p", value: 1 }, { id: "q", value: 2 }, { id: "r", value: 3 }];
  const b = [{ id: "q", value: 4 }, { id: "p", value: 5 }, { id: "s", value: 6 }];
  const left = { allTransitions: a, trainTransitions: [a[0], a[2]], holdoutTransitions: [a[1]] };
  const right = { allTransitions: b, trainTransitions: [b[0]], holdoutTransitions: [b[1], b[2]] };
  const result = crossHistorySplits(left, right, s => s.trainTransitions.map(t => t.value));
  assert.deepEqual(result.moved, ["p", "q"]);
  assert.deepEqual(result.A, { rows: 3, own: [1, 3], swapped: [2, 3] });
  assert.deepEqual(result.B, { rows: 3, own: [4], swapped: [5] });
  assert.throws(() => crossHistorySplits(left, { ...right, holdoutTransitions: b }, () => 0), /repeated/);
  assert.throws(() => crossHistorySplits(left, { ...right, allTransitions: a }, () => 0), /partition/);
});
