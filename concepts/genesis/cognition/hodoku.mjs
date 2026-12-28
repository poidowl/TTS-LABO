/**
 * ほどく — keep competing explanations and choose an observation that separates them.
 * Candidates are deterministic, pure functions on finite vectors. No oracle is passed
 * to the question selector. A result is always relative to the supplied search space.
 */
import { isVectorFinite, maxAbsDiffVectors } from "./noeme_inventor.mjs";
import { compileFoldScanVm, matchingFoldPrograms } from "./noeme_vm.mjs";
import { calibrationPredictors, createCodingChallenges } from "./coding_arena.mjs";

function vector(x) {
  if (!isVectorFinite(x)) throw new TypeError("Expected a finite vector");
  return Array.from(x);
}

/**
 * Choose ONE intervention. Call again with the new observation for another round.
 * Exact duplicates on the pool share one vote but retain all their identities.
 * Separation > 2*tol means no measured vector can agree with both predictions.
 */
export function distinguish(candidates, observations, pool, { tol = 1e-9 } = {}) {
  if (!Number.isFinite(tol) || tol < 0) throw new RangeError("Invalid tolerance");
  const ids = new Set();
  const seen = observations.map(({ x, y }) => ({ x: vector(x), y: vector(y) }));
  const inputs = pool.map(vector);
  const groups = new Map();
  const remaining = [];
  for (const { id, fn } of candidates) {
    if (!id || typeof id !== "string" || ids.has(id)) throw new TypeError("Expected unique candidate IDs");
    ids.add(id);
    if (!seen.every(({ x, y }) => maxAbsDiffVectors(vector(fn(x.slice())), y) <= tol)) continue;
    remaining.push(id);
    const outputs = inputs.map(x => vector(fn(x.slice())));
    const key = JSON.stringify(outputs);
    if (!groups.has(key)) groups.set(key, { ids: [], outputs });
    groups.get(key).ids.push(id);
  }

  const classes = [...groups.values()];
  let probe = null;
  for (const [k, x] of inputs.entries()) {
    let pairs = 0;
    for (let i = 0; i < classes.length; i++) {
      for (let j = 0; j < i; j++) {
        if (maxAbsDiffVectors(classes[i].outputs[k], classes[j].outputs[k]) > 2 * tol) pairs++;
      }
    }
    if (pairs === 0 || (probe && (pairs < probe.pairs || (pairs === probe.pairs && x.length >= probe.x.length)))) continue;
    probe = { x, pairs, predictions: classes.map(({ ids, outputs }) => ({ ids, y: outputs[k] })) };
  }
  const status = remaining.length === 0 ? "contradiction" : remaining.length === 1 ? "unique"
    : probe ? "ask" : "unresolved";
  return { status, remaining, groups: classes.map(g => g.ids), probe };
}

/** Add a measured register from the tail of a unit impulse, then search Carbon's
 * scan bytecode under both possible memory sources. No arithmetic formula is supplied. */
export function inferScanCandidates(observations, { tol = 1e-9 } = {}) {
  if (!Number.isFinite(tol) || tol < 0) throw new RangeError("Invalid tolerance");
  const xs = observations.map(o => vector(o.x));
  const ys = observations.map(o => vector(o.y));
  const pulse = xs.findIndex(x => x.length >= 2 && x[0] === 1 && x[1] === 0);
  if (pulse < 0 || ys[pulse].length < 2) throw new Error("Need a measured [1, 0] impulse prefix");
  const coefficient = ys[pulse][1];
  const candidates = [];
  for (const memory of ["state", "input"]) {
    for (const hit of matchingFoldPrograms(xs, ys, { coefficient, memory, tol, includeSubInputPost: false })) {
      candidates.push({ ...hit, id: memory + "/" + hit.candidatesTested });
    }
  }
  return candidates;
}

// Independent oracle for the synthetic experiment. Direct convolution, no VM
// or recursive update. Only the chosen impulse is labelled after selection.
function convolve(x, gain, recursive) {
  return x.map((_, i) => {
    let sum = 0;
    for (let j = 0; j <= (recursive ? i : Math.min(i, 1)); j++) sum += x[i - j] * gain ** j;
    return sum;
  });
}

function learnSource(gain, recursive) {
  const observed = [[1, 0], [-2, 3], [2, -1], [0, 3], [-3, -2], [4, 2]]
    .map(x => ({ x, y: convolve(x, gain, recursive) }));
  const candidates = inferScanCandidates(observed);
  const pool = [2, 3, 4].flatMap(n => Array.from({ length: n }, (_, pos) =>
    Array.from({ length: n }, (_, i) => Number(i === n - 1 - pos))));
  const before = distinguish(candidates, observed, pool);
  if (!before.probe) throw new Error("No distinguishing pulse found");
  const x = before.probe.x;
  const answer = { x, y: convolve(x, gain, recursive) };
  const after = distinguish(candidates, [...observed, answer], pool);
  const survivors = candidates.filter(c => after.remaining.includes(c.id));
  return { observed, pool, candidates, before, answer, after, survivors };
}

// Exchange one register, preserving all surviving bytecodes and initializations.
// Never choose a winner among unresolved programs by enumeration order.
function cross(source, donor, holdout, expected) {
  const coefficients = new Set(donor.survivors.map(s => s.coefficient));
  if (coefficients.size !== 1 || !source.survivors.length) throw new Error("Missing or ambiguous donor");
  const [coefficient] = coefficients;
  const programs = source.survivors.map(c => compileFoldScanVm({ ...c, coefficient }));
  const trials = holdout.map(x => {
    const outputs = programs.map(fn => Array.from(fn(x)));
    const y = expected(x);
    const maxError = Math.max(...outputs.map(out => maxAbsDiffVectors(out, y)));
    return { x, y, outputs, maxError };
  });
  return { coefficient, trials, passed: trials.filter(t => t.maxError <= 1e-9).length,
    maxError: Math.max(...trials.map(t => t.maxError)) };
}

// Chapter 1 supplies all three implementations and the final independent grader.
// The explicit specification used here is invariance to the second baseline.
function calibrationStudy() {
  const arena = createCodingChallenges().find(c => c.id === "tenant_calibrator");
  const candidates = calibrationPredictors();
  const seed = { x: [100, 10, 0, 1.5], y: [115] };
  const pool = [100, 10, 100, 1.5].map((delta, i) =>
    seed.x.map((v, j) => v + (i === j ? delta : 0)));
  const before = distinguish(candidates, [seed], pool);
  const x = before.probe?.x;
  if (!x || x.some((v, i) => i !== 2 && v !== seed.x[i])) throw new Error("No baseline-only witness");
  const answer = { x, y: seed.y };
  const after = distinguish(candidates, [seed, answer], pool);
  const holdout = before.remaining.map(id => ({ id, dev: arena.devProxy(arena.variants[id]),
    ...arena.evaluateSealedHoldout(arena.variants[id]) }));
  return { seed, pool, before, assumption: "Changing calibratedMean alone leaves output unchanged",
    answer, after, holdout };
}

export function runHodokuStudy() {
  const a = learnSource(0.6, true);
  const b = learnSource(0.25, false);
  const holdout = Array.from({ length: 24 }, (_, i) =>
    Array.from({ length: 7 + i }, (_, j) => ((i + 1) * 7 + j * 17 + i * j * 19) % 29 - 14));
  const crossed = [
    cross(a, b, holdout, x => convolve(x, 0.25, true)),
    cross(b, a, holdout, x => convolve(x, 0.6, false)),
  ];
  const sources = [a, b].map(({ observed, pool, candidates, before, answer, after }) => ({
    observed, pool, candidates: candidates.map(({ fn, ...program }) => program), before, answer, after,
  }));
  return { calibration: calibrationStudy(), sources, crossed };
}
