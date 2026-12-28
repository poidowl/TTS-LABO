/**
 * A sufficient induction test for the *real* RNN with the stored binary64
 * coefficients treated as exact reals. No floating-point tanh in the proof.
 * BigInt bounds enclose every state in a rectangle. Widening can fail to
 * decide, which is NOT a counterexample. Inputs and predictions are binary.
 */
const Q = 1n << 96n; // coefficient / exponential scale
const G = 1n << 20n; // rectangle grid
const ceil = (a, b) => (a + b - 1n) / b; // a >= 0, b > 0

function exactWeights(w) {
  if (!Array.isArray(w) || w.length !== 11) throw new TypeError("Expected eleven weights");
  return w.map(x => {
    // Scaling a double by a power of two is exact here. Reject values that
    // cannot be represented on this grid, including non-finite numbers.
    if (!Number.isFinite(x) || Math.abs(x) > 64 || !Number.isInteger(x * Number(Q))) {
      throw new RangeError("Unsupported weight");
    }
    return BigInt(x * Number(Q));
  });
}

// x = numerator / (Q*G). Return floor/ceiling bounds in units of 1/G.
function tanhRange(numerator) {
  const a = 2n * (numerator < 0n ? -numerator : numerator);
  let b = Q * G, squares = 0;
  while (a > b) { b *= 2n; squares++; }
  // 0 <= a/b <= 1. Bound exp(a/b) term by term, directed outwards.
  let l = Q, h = Q, low = Q, high = Q;
  for (let i = 1n; i <= 18n; i++) {
    l = (l * a) / (b * i);
    h = ceil(h * a, b * i);
    low += l;
    high += h;
  }
  high += h; // all later terms sum to <= term 18 * (1/19 + 1/19^2 + ...) <= h
  for (let j = 0; j < squares; j++) {
    low = low * low / Q;
    high = ceil(high * high, Q);
  }
  // (e-1)/(e+1) is increasing. Restore the sign using odd symmetry.
  const min = G * (low - Q) / (low + Q);
  const max = ceil(G * (high - Q), high + Q);
  return numerator < 0n ? [-max, -min] : [min, max];
}

// Rectangle = [aLow, aHigh, bLow, bHigh], values in multiples of 1/G.
function affine(box, u, v, bias) {
  const a = u < 0n ? 1 : 0, b = v < 0n ? 3 : 2;
  return [
    u * box[a] + v * box[b] + bias * G,
    u * box[1 - a] + v * box[5 - b] + bias * G,
  ];
}

function move(q, box, bit) {
  return [0, 1].flatMap(i => {
    const [lo, hi] = affine(box, q[i * 2], q[i * 2 + 1], q[6 + i] + (bit ? q[4 + i] : 0n));
    return [tanhRange(lo)[0], tanhRange(hi)[1]];
  });
}

function decision(q, box) {
  const [min, max] = affine(box, q[8], q[9], q[10]);
  if (min > 0n) return 1;
  if (max <= 0n) return 0;
  return null;
}

const origin = () => [0n, 0n, 0n, 0n];
const contains = (outer, inner) => inner.every((v, k) => k % 2 ? v <= outer[k] : v >= outer[k]);
const key = (row, tail) => row + "/" + tail;

function successor(book, row, tail, bit, depth) {
  return { row: book[row].next[bit], tail: depth ? (tail + bit).slice(-depth) : "" };
}

function validBook(book) {
  return Array.isArray(book) && book.length > 1 && Array.from(book).every((r, i) =>
    r && (i ? r.y === 0 || r.y === 1 : r.y === null) &&
    Array.isArray(r.next) && r.next.length === 2 &&
    Array.from(r.next).every(j => Number.isInteger(j) && j > 0 && j < book.length));
}

// Verify the reported boxes alone. Independent of the generation order, rounds,
// data used to learn the book, or any finite-length tests.
export function verifyBoxes(w, book, certificate) {
  if (!validBook(book) || !certificate || certificate.grid !== Number(G)) return false;
  const { depth, cells } = certificate;
  if (!Number.isInteger(depth) || depth < 0 || depth > 8 || !Array.isArray(cells)) return false;
  const q = exactWeights(w);
  const index = new Map();
  for (const cell of cells) {
    if (!cell) return false;
    const { row, tail, box } = cell;
    if (!Number.isInteger(row) || row < 0 || row >= book.length ||
        typeof tail !== "string" || !/^[01]*$/.test(tail) || tail.length > depth ||
        !Array.isArray(box) || box.length !== 4 ||
        !Array.from(box).every(n => Number.isInteger(n) && Math.abs(n) <= Number(G)) ||
        box[0] > box[1] || box[2] > box[3] || index.has(key(row, tail))) return false;
    const bounds = box.map(BigInt);
    if (row && decision(q, bounds) !== book[row].y) return false;
    index.set(key(row, tail), bounds);
  }
  if (!index.has(key(0, "")) || !contains(index.get(key(0, "")), origin())) return false;
  for (const { row, tail } of cells) {
    const bounds = index.get(key(row, tail));
    for (const bit of [0, 1]) {
      const next = successor(book, row, tail, bit, depth);
      const target = index.get(key(next.row, next.tail));
      if (!target || !contains(target, move(q, bounds, bit))) return false;
    }
  }
  return true;
}

function propose(q, book, depth) {
  const index = new Map([[key(0, ""), { row: 0, tail: "", box: origin() }]]);
  for (let round = 0; round < 128; round++) {
    let changed = false;
    for (const { row, tail, box } of index.values()) {
      for (const bit of [0, 1]) {
        const next = successor(book, row, tail, bit, depth);
        const id = key(next.row, next.tail), previous = index.get(id)?.box;
        const found = move(q, box, bit);
        if (previous && contains(previous, found)) continue;
        const wider = previous ? found.map((x,k) =>
          (k % 2 ? previous[k] > x : previous[k] < x) ? previous[k] : x) : found;
        if (decision(q, wider) !== book[next.row].y) return null;
        index.set(id, { ...next, box: wider });
        changed = true;
      }
    }
    if (!changed) {
      const cells = Array.from(index.values(), ({ row, tail, box }) => ({ row, tail, box: box.map(Number) }));
      return { grid: Number(G), depth, cells };
    }
  }
  return null;
}

export function certifyBook(w, book, maxDepth = 3) {
  if (!validBook(book)) throw new TypeError("Invalid rulebook");
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 8) throw new RangeError("Invalid depth");
  const q = exactWeights(w);
  for (let depth = 0; depth <= maxDepth; depth++) {
    const certificate = propose(q, book, depth);
    if (certificate && verifyBoxes(w, book, certificate)) return certificate;
  }
  return null;
}

// Bound a *different* experiment. After a prefix, substitute either or both
// coordinates of the state reached by an equally long all-rest prefix.
export function certifyPatch(w, prefix, tail) {
  if (typeof prefix !== "string" || !/^[01]+$/.test(prefix) ||
      typeof tail !== "string" || !/^[01]*$/.test(tail)) throw new TypeError("Expected bits");
  const q = exactWeights(w);
  const walk = (box, word) => [...word].reduce((h, x) => move(q, h, Number(x)), box);
  const a = walk(origin(), prefix), b = walk(origin(), "0".repeat(prefix.length));
  return [0, 1, 2, 3].map(mask => {
    const mixed = a.map((v,i) => mask & (i < 2 ? 1 : 2) ? b[i] : v);
    return decision(q, walk(mixed, tail));
  });
}
