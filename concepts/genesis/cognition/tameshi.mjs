/** アソビ　タメシ。Freeze every choice before evaluating any final example. */
import { isDeepStrictEqual as same } from "node:util";
import { joinsEvidence, musubu, tellShinwa } from "./shinwa.mjs";
import { counts } from "./tameshi_counts.mjs";
import { events } from "./tameshi_events.mjs";
import { texts } from "./tameshi_text.mjs";

export const tameshiTasks = [...events, ...texts, ...counts];

function evaluate(fn, input, expected) {
  const actual = fn(structuredClone(input));
  return { actual, ok: same(actual, expected) };
}

// This function receives only executable alternatives and the two public sets.
// The initial label and the order of tied peers may not encode a correct answer.
export function planTameshi({ candidates, dev, checks }, carry) {
  const options = candidates.map((code, i) => ({ action: String.fromCharCode(65 + i), code }));
  const scores = options.map(({ code }) =>
    dev.reduce((n, [x,y]) => n + Number(evaluate(code, x, y).ok), 0));
  const top = options.filter((_, i) => scores[i] === Math.max(...scores));
  const run = (code, i) => evaluate(code, checks[i].input, checks[i].expected);
  const signs = carry.split(" ");
  const controls = [null, ...signs.map((_, i) => signs.filter((_, j) => j !== i).join(" ")),
    carry + " ホドク"];
  const trials = top.map(proposal => {
    const { action: first, code } = proposal;
    const observations = checks.map((_, i) => run(code, i));
    const failures = observations.flatMap((result, i) => result.ok ? [] : [{ code, noeme: i }]);
    const others = top.filter(p => p !== proposal);
    const decide = sign => {
      let extra = 0;
      const link = joinsEvidence(sign) ? musubu(proposal, others, failures,
        fn => scores[candidates.indexOf(fn)], (i, fn) => {
          extra++;
          return { caught: !run(fn, i).ok };
        }) : { status: "unbound" };
      return { selected: link.action ?? first, extra, link };
    };
    const myth = decide(carry);
    const removed = controls.map(sign => ({ sign, ...decide(sign) }));
    // Naive control reuses the initial observation, then tests every other
    // tied option on ALL checks. It does not preferentially replay a failure.
    const matrix = top.map(p => ({ action: p.action,
      outcomes: p === proposal ? observations : checks.map((_, i) => run(p.code, i)) }));
    const eligible = matrix.filter(row => row.outcomes.every(out => out.ok));
    const exhaustive = { selected: eligible.length === 1 ? eligible[0].action : first,
      extra: checks.length * others.length };
    return { first, myth, removed, exhaustive, matrix };
  });
  return { scores, trials };
}

function compare(rows, method) {
  const sums = { gained: 0, lost: 0, kept: 0, missed: 0, extra: 0 };
  const byTask = [];
  for (const { id, trials, final } of rows) {
    const tally = { gained: 0, lost: 0, kept: 0, missed: 0 };
    for (const trial of trials) {
      const before = final[trial.first].ok, after = final[trial[method].selected].ok;
      const outcome = before ? (after ? "kept" : "lost") : (after ? "gained" : "missed");
      tally[outcome]++;
      sums[outcome]++;
      sums.extra += trial[method].extra;
    }
    byTask.push({ id, n: trials.length, ...tally });
  }
  // Weight tasks equally even when the number of tied leaders varies.
  const weighted = key => byTask.reduce((total, t) => total + t[key] / t.n, 0);
  return { ...sums, byTask, meanBefore: (weighted("kept") + weighted("lost")) / rows.length,
    meanAfter: (weighted("kept") + weighted("gained")) / rows.length };
}

export async function runTameshi(tasks = tameshiTasks) {
  const { carry } = await tellShinwa();
  if (!carry || !tasks.length || new Set(tasks.map(t => t.id)).size !== tasks.length) {
    throw new Error("Missing story or invalid task list");
  }
  const plans = tasks.map(({ candidates, dev, checks }) => planTameshi({ candidates, dev, checks }, carry));
  const rows = tasks.map(({ id, title, spec, candidates, dev, checks, holdout }, i) => {
    const publicInputs = [...dev.map(([x]) => x), ...checks.map(c => c.input)];
    const overlap = holdout.flatMap(([x], j) => publicInputs.some(p => same(x, p)) ? [j] : []);
    const final = Object.fromEntries(candidates.map((fn, j) => {
      const outcomes = holdout.map(([x,y]) => evaluate(fn, x, y));
      return [String.fromCharCode(65 + j), { ok: outcomes.every(t => t.ok), outcomes }];
    }));
    return { id, title, spec, dev, checks, ...plans[i], holdout, final, overlap };
  });
  const trials = rows.flatMap(r => r.trials);
  const flags = rows.filter(r => r.overlap.length || !Object.values(r.final).some(f => f.ok)).map(r => r.id);
  return { carry, tasks: rows.length, starts: trials.length,
    checks: rows.reduce((n, r) => n + r.checks.length, 0),
    holdouts: rows.reduce((n, r) => n + r.holdout.length, 0),
    removedChanges: trials.flatMap(t => t.removed.filter(c => c.selected !== t.first)).length,
    disagreements: trials.filter(t => t.myth.selected !== t.exhaustive.selected).length,
    flags, myth: compare(rows, "myth"), exhaustive: compare(rows, "exhaustive"), rows };
}
