/** A probe is a question, not an answer. Fit on development pairs only. */
import { distinguish, vector } from "./distinguish.mjs";
import { runYamato } from "./yamato.mjs";
import { nareri } from "./nareri.mjs";

const budget = 6;
const domain = Array.from({ length: 62 }, (_, i) => [...(i + 2).toString(2).slice(1)].map(Number));
const key = x => x.join("");
const allowed = new Set(domain.map(key));
const edits = {
  echoLast: x => [...x, x.at(-1)],
  echoFirst: x => [x[0], ...x],
  reverse: x => x.slice().reverse(),
  negate: x => x.map(v => 1 - v),
  repeat: x => x.concat(x),
  flipFirst: x => [1 - x[0], ...x.slice(1)],
  flipLast: x => [...x.slice(0, -1), 1 - x.at(-1)],
  shift: x => [...x.slice(1), x[0]],
  shorten: x => x.slice(1),
};

function transform(seed, steps) {
  let x = seed.slice();
  for (const step of steps) {
    x = edits[step](x);
    if (!allowed.has(key(x))) return null;
  }
  return x;
}

function* programs(prefix = [], depth = 3) {
  if (!depth) return;
  for (const edit of Object.keys(edits)) {
    const steps = [...prefix, edit];
    yield steps;
    yield* programs(steps, depth - 1);
  }
}

// Human-supplied practice problems. Each pair agrees on the seed.
const echo = {
  id: "echo", title: "もう一拍、待つ", seed: [1, 0],
  a: x => { let s = 0; return x.map(v => (s = v + 0.6 * s)); },
  b: x => x.map((v, i) => v + 0.6 * (x[i - 1] ?? 0)),
};
const total = x => x.reduce((a,b) => a+b, 0);
const practice = [
  echo,
  { seed: [0,1], a: x => [total(x)], b: x => [Math.min(total(x), 1)] },
  { seed: [1,0], a: x => [x[0]], b: x => [Math.max(...x)] },
  { seed: [1,0,1], a: x => [x[0]], b: x => [x.at(-1)] },
  { seed: [0,1,0], a: x => [total(x)], b: x => [total(x.slice(0, 3))] },
  { seed: [0,1,1], a: x => [x.length], b: x => [Math.max(3, x.length)] },
];

function pair(a, b) {
  return [{ id: "A", fn: a }, { id: "B", fn: b }];
}

// Greedy set cover. Equal gains prefer shorter programs, then declaration order.
export function learnQuestions() {
  const todo = new Set(practice.keys());
  const rules = [];
  const choices = [...programs()].sort((a,b) => a.length - b.length);
  const fits = choices.map(steps => practice.flatMap(({ seed, a, b }, i) => {
    const x = transform(seed, steps);
    return x && distinguish(pair(a,b), [], [x]).probe ? [i] : [];
  }));
  while (todo.size && rules.length < budget) {
    let best = [];
    let rule;
    fits.forEach((fit,i) => {
      const newly = fit.filter(n => todo.has(n));
      if (newly.length > best.length) { best = newly; rule = choices[i]; }
    });
    if (!best.length) break;
    rules.push(Object.freeze(rule));
    for (const i of best) todo.delete(i);
  }
  return Object.freeze(rules);
}

// Only the seed and frozen rules enter generation. No pair identities or labels.
export function generateQuestions(seed, rules) {
  if (!Array.isArray(seed) || seed.some(x => x !== 0 && x !== 1) || !allowed.has(key(seed))) {
    throw new TypeError("Expected 1–5 binary digits");
  }
  const used = new Set([key(seed)]);
  const pool = [];
  function add(x, steps) {
    if (x && !used.has(key(x)) && pool.length < budget) {
      pool.push({ x: x.slice(), steps });
      used.add(key(x));
    }
  }
  for (const steps of rules) add(transform(seed, steps), steps);
  for (const x of domain) add(x, null);
  return pool;
}

// Freeze the query and predictions before any measurement. The verifier never
// re-runs or inspects a candidate function once an answer is available.
export function ask({ a, b, seed }, pool) {
  const given = [{ x: seed, y: vector(a(seed.slice())) }];
  const { result } = runYamato("イレテ ミ", { candidates: pair(a,b), given, pool: pool.map(p => p.x) });
  if (result.remaining.length !== 2) throw new Error("The seed already separates the pair");
  return result.probe;
}

export function hear(probe, measure) {
  if (!probe) return { status: "unresolved", remaining: ["A","B"] };
  const saved = probe.predictions.flatMap(p => {
    const prediction = vector(p.y);
    return p.ids.map(id => ({ id, fn: () => prediction.slice() }));
  });
  const x = probe.x.slice();
  const y = vector(measure(x.slice()));
  const { status, remaining } = distinguish(saved, [{x, y}], []);
  return { x, y, status, remaining };
}

function trial(task, rules) {
  const pool = generateQuestions(task.seed, rules);
  const probe = ask(task, pool);
  const answers = [task.a, task.b].map(fn => hear(probe, fn));
  const solved = answers.every((r,i) => r.status === "unique" && r.remaining[0] === ["A","B"][i]);
  return { pool, probe, answers, solved };
}

// Exact probability for a uniform draw of six different non-seed questions.
// Exhaustive enumeration is a post-trial audit, never visible to the planner.
function audit(task) {
  const candidates = pair(task.a, task.b);
  const other = domain.filter(x => key(x) !== key(task.seed));
  const splits = other.filter(x => distinguish(candidates, [], [x]).probe).length;
  let miss = 1;
  for (let i = 0; i < budget; i++) miss *= Math.max(0, other.length - splits - i) / (other.length - i);
  return { splits, randomSuccess: 1 - miss };
}

function match(task, rules) {
  const fixed = trial(task, []);
  const learned = trial(task, rules);
  const without = rules.map((_, i) => trial(task, rules.filter((_, j) => j !== i)));
  const restored = trial(task, rules);
  if (JSON.stringify(restored) !== JSON.stringify(learned)) throw new Error("Non-reproducible trial");
  const { splits, randomSuccess } = audit(task);
  return {
    id: task.id, title: task.title, seed: task.seed.slice(), fixed, learned,
    without, restored: restored.solved, splits, randomSuccess,
  };
}

export function runHoshi(pairs) {
  const rules = learnQuestions();
  const demo = match(echo, rules);
  const trials = pairs.map(task => match(task, rules));
  const count = fn => trials.filter(fn).length;
  return { baseline: nareri(), budget, rules, demo, trials, summary: {
    pairs: trials.length, separable: count(t => t.splits > 0),
    abstained: count(t => !t.learned.probe), correctAbstentions: count(t => !t.splits && !t.learned.probe),
    fixed: count(t => t.fixed.solved), learned: count(t => t.learned.solved),
    gained: count(t => t.learned.solved && !t.fixed.solved),
    lost: count(t => !t.learned.solved && t.fixed.solved),
    randomExpected: trials.reduce((sum, t) => sum + t.randomSuccess, 0),
  }};
}
