/** Follow-ups after the finite audit. Keep the first 510 replies and the table fixed. */
import { plants, runHibiki } from "./hibiki.mjs";
import { tryExits } from "./hibiki_edit.mjs";
import { words, compactBook, fixedFutures } from "./hibiki_rules.mjs";
import { certifyBook, certifyPatch } from "./hibiki_bounds.mjs";
import { readPlant, patch } from "./hibiki_net.mjs";

const errors = m => m.falseOpen + m.falseClose;

function totals(rows, method) {
  const scored = rows.filter(r => r.audit.totals[method]);
  const out = { n: 0, falseOpen: 0, falseClose: 0, exact: [], skipped: rows.length - scored.length };
  for (const row of scored) {
    const result = row.audit.totals[method];
    for (const k of ["n", "falseOpen", "falseClose"]) out[k] += result[k];
    if (!errors(result)) out.exact.push(row.seed);
  }
  return out;
}

function summarize(rows) {
  const methods = Object.fromEntries(["book", "suffix", "gap", "open"].map(k => [k, totals(rows, k)]));
  const two = [0, 1, 2, 3].map(mask => rows.filter(r => r.atTwo[mask] > .5).length);
  return { size: rows.length, two, methods };
}

// Require at least one beat *after* the intervention. Count the closed outcomes
// of the two single-coordinate substitutions. That count survives A/B relabelling.
// Reject uninteresting contrasts where either unpatched control already differs.
export function patchWitness(a, b, horizon = 8) {
  for (let length = 2; length <= horizon; length++) {
    for (let cut = 1; cut < length; cut++) {
      for (const x of words(length, length)) {
        const prefix = x.slice(0, cut), tail = x.slice(cut);
        if (!prefix.includes("1")) continue;
        const [l, r] = [a, b].map(w => [0, 1, 2, 3].map(m => patch(w, x, cut, m).closed));
        if (l[0] !== r[0] || l[3] !== r[3] || l[1] + l[2] === r[1] + r[2]) continue;
        const checked = [a, b].map(w => certifyPatch(w, prefix, tail));
        if ([l, r].every((bits, i) => bits.every((v, j) => checked[i][j] === v))) {
          return { x, cut, outcomes: checked };
        }
      }
    }
  }
  return null;
}

function comparePair(a, b, plantMap, certificates) {
  const left = plantMap.get(a.seed), right = plantMap.get(b.seed);
  const provedSame = Boolean(certificates[a.seed] && certificates[b.seed] &&
    JSON.stringify(a.book) === JSON.stringify(b.book));
  let firstSplit = null;
  if (!provedSame) {
    // Full search for the earliest natural split after selecting the pairs.
    // This is separate from the fixed evaluation, including the old 10 inputs.
    for (const x of words(9,16)) {
      const y = [readPlant(left, x), readPlant(right, x)];
      if (y[0] !== y[1]) {
        firstSplit = { x, y };
        break;
      }
    }
  }
  return { seeds: [a.seed, b.seed], provedSame, firstSplit, witness: patchWitness(left, right) };
}

export function studyHibiki() {
  const result = runHibiki();
  const plantMap = new Map(plants().map(m => [m.seed, m.w]));
  const fitted = result.rows.filter(r => r.fit);
  const certificates = {}, tables = {};
  for (const r of result.rows) {
    tables[r.seed] = compactBook(r.book);
    const proof = certifyBook(plantMap.get(r.seed), r.book);
    if (proof) certificates[r.seed] = proof;
  }
  const pairs = [];
  const fixed = {};
  for (const r of fitted) {
    if (!certificates[r.seed]) continue;
    const table = tables[r.seed].rows.map(s => s.edges);
    const behavior = fixedFutures(table);
    fixed[r.seed] = { ...behavior, exits: behavior.locks.length ? tryExits(table) : null };
  }
  for (const group of result.groups) {
    const members = fitted.filter(r => group.includes(r.seed));
    members.forEach((a,i) => {
      for (const b of members.slice(i + 1)) pairs.push(comparePair(a, b, plantMap, certificates));
    });
  }
  const summary = {
    fit: summarize(fitted), other: summarize(result.rows.filter(r => !r.fit)),
    distinct: result.groups.filter(g => fitted.some(r => g.includes(r.seed))).length,
  };
  return { ...result, summary, pairs, certificates, tables, fixed };
}
