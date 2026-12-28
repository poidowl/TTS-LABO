/** ヒビキの温室. Separate the reader of 0/1 observations from the source and grader. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runYamato } from "./yamato.mjs";
import { lessons, intervene, readPlant, swapCells, step, score } from "./hibiki_net.mjs";
import { gapAnswer, learnBook, say, words } from "./hibiki_rules.mjs";

const frozen = {
  rules: "fea844e5f9d7fa715d9b6c067d048ace2243f45f0263bb05b5ffab167555ed54",
  coefficients: "399fbf2b1c01c56c54d8f233da0671cb042dd9f0101f1d5d889c706ae7bf1627",
  development: "4b98d45f20b0e5f49e13a1211f81aeb53a2d49fe6b6ced1e3c0810bc24a83556",
  evaluation: "d1a16a6455c48002ff2441a089efc31d3646d3831409368c7bfb165565afeafd",
};
function verify(text, which) {
  if (createHash("sha256").update(text).digest("hex") !== frozen[which]) {
    throw new Error("Changed Hibiki data: " + which);
  }
}

export function plants() {
  const text = readFileSync(new URL("hibiki_seeds.json", import.meta.url), "utf8");
  // git may check out text with CRLF.
  verify(text.replaceAll("\r\n", "\n"), "coefficients");
  return JSON.parse(text);
}

// Only functions predicting a gap threshold enter イミ. The designated read
// callback sees the chosen probe, never the pool of competing hypotheses.
export function askGap(given, read) {
  const gaps = Array.from({ length: 12 }, (_, n) => n);
  const candidates = gaps.map(g => ({ id: String(g), fn: x => [gapAnswer(g, x.join(""))] }));
  const task = { candidates, tol: 0,
    given: given.map(([word, y]) => ({ x: [...word].map(Number), y: [y] })),
    pool: gaps.map(n => [1, ...Array(n).fill(0), 1]) };
  const { remaining: before, probe } = runYamato("イミ", task).result;
  const query = probe?.x.join("") ?? null;
  const observed = query === null ? null : read(query);
  if (query !== null && observed !== 0 && observed !== 1) throw new TypeError("Non-binary reply");
  const after = query === null ? before :
    runYamato("イミレ", { ...task, answer: () => [observed] }).result.remaining;
  return { before, query, observed, after, limit: after.length === 1 ? Number(after[0]) : null };
}

function swapAudit(w) {
  const renamed = swapCells(w);
  let comparisons = 0, changed = 0, maxDelta = 0;
  for (let gap = 0; gap < 12; gap++) {
    const word = "1" + "0".repeat(gap) + "1";
    for (const mask of [0, 1, 2, 3]) {
      const a = intervene(w, word, mask), b = intervene(renamed, word, [0, 2, 1, 3][mask]);
      maxDelta = Math.max(maxDelta, Math.abs(a.p - b.p));
      changed += Number(a.closed !== b.closed);
      comparisons++;
    }
  }
  return { comparisons, changed, maxDelta };
}

function describe({ seed, w }, dev) {
  const read = x => readPlant(w, x);
  const examples = lessons.map(([x]) => [x, read(x)]);
  const gap = askGap(examples, read);
  const observed = dev.map(x => [x, read(x)]);
  const recipe = learnBook(observed, 8);
  for (const [word, y] of observed) {
    if (say(recipe.book, word) !== y) throw new Error("Rulebook lost a known answer");
  }
  const firstGapMiss = gap.limit === null ? null : observed.find(([x,y]) => gapAnswer(gap.limit, x) !== y);
  return { seed, fit: examples.every(([,y],i) => y === lessons[i][1]), examples, gap,
    firstGapMiss: firstGapMiss ?? null, ...recipe,
    atTwo: [0, 1, 2, 3].map(mask => intervene(w, "1001", mask).p), swap: swapAudit(w) };
}

export function prepareHibiki() {
  const dev = [...words(1,8)];
  verify(dev.join("\n") + "\n", "development");
  const rows = plants().map(p => describe(p, dev));
  verify(JSON.stringify(rows.map(({ seed, gap, book }) => ({ seed, gap, book }))), "rules");
  return { frozen: { ...frozen }, rows };
}

export function evaluationWords() {
  // The previous full-state substitution is exactly a leading rest.
  const xs = Array.from(words(9, 16)).filter(x => !(x.length <= 13 && /^[01]0*1$/.test(x)));
  verify(xs.join("\n") + "\n", "evaluation");
  return xs;
}

const counters = () => ({ n: 0, falseOpen: 0, falseClose: 0, first: null });
function mark(c, x, predicted, actual) {
  c.n++;
  if (predicted === actual) return;
  if (predicted) c.falseClose++;
  else c.falseOpen++;
  c.first ??= { x, predicted, actual };
}

// Compute the RNN tree independently of all rulebook transitions. An index
// consists of a leading sentinel 1, then the input bits (including leading 0s).
function neuralTree(w, depth) {
  const size = 2 ** (depth + 1);
  const a = new Float64Array(size), b = new Float64Array(size), out = new Uint8Array(size);
  for (let k = 2; k < size; k++) {
    const h = step(w, [a[k >> 1], b[k >> 1]], k & 1);
    a[k] = h[0];
    b[k] = h[1];
    out[k] = Number(score(w, h) > 0.5);
  }
  return out;
}

function grade(row, w, xs) {
  const truth = neuralTree(w, 16);
  const methods = ["book", "suffix", "open"];
  if (row.gap.limit !== null) methods.push("gap");
  const totals = Object.fromEntries(methods.map(k => [k, counters()]));
  const byLength = {};
  let closed = 0;
  for (const word of xs) {
    const y = truth[parseInt("1" + word, 2)];
    closed += y;
    const predicted = {
      book: say(row.book, word),
      suffix: truth[parseInt("1" + word.slice(-8), 2)], open: 0,
      gap: row.gap.limit === null ? null : gapAnswer(row.gap.limit, word),
    };
    const bucket = byLength[word.length] ??= Object.fromEntries(methods.map(k => [k, counters()]));
    for (const method of methods) {
      mark(totals[method], word, predicted[method], y);
      mark(bucket[method], word, predicted[method], y);
    }
  }
  return { closed, totals, byLength };
}

export function groupBooks(rows, depth = 8) {
  const groups = new Map();
  const xs = [...words(1, depth)];
  for (const { seed, book } of rows) {
    const key = xs.map(x => say(book, x)).join("");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(seed);
  }
  return [...groups.values()];
}

export function runHibiki() {
  // All plants' decisions are fixed before the first evaluation call.
  const plan = prepareHibiki();
  const xs = evaluationWords();
  const frozenPlants = plants();
  const rows = plan.rows.map((r, i) => ({ ...r, audit: grade(r, frozenPlants[i].w, xs) }));
  return { ...plan, n: xs.length, groups: groupBooks(rows), rows };
}
