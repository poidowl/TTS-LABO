/**
 * ほどく — keep competing explanations and choose an observation that separates them.
 * Candidates are deterministic, pure functions on finite vectors. No oracle is passed
 * to the question selector. A result is always relative to the supplied search space.
 */

export function isVectorFinite(v) {
  if (!(v instanceof Float64Array || Array.isArray(v))) return false;
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) return false;
  }
  return true;
}

export function maxAbsDiffVectors(a, b) {
  const n = Math.min(a.length, b.length);
  if (a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (!Number.isFinite(d)) return Infinity;
    if (d > m) m = d;
  }
  return m;
}

export function vector(x) {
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
