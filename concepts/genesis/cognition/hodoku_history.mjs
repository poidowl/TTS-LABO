/**
 * Cross two histories with their train/holdout assignments. Exchange only the
 * assignment of a shared transition ID. Its data and order stay with its source.
 */
import { discoverThoughtLaws } from "./law_inducer.mjs";
import { GenesisCodingAgent } from "./coding_agent.mjs";
import { createCodingChallenges } from "./coding_arena.mjs";

function assignment(corpus) {
  const byId = new Map();
  for (const split of ["trainTransitions", "holdoutTransitions"]) {
    for (const { id } of corpus[split]) {
      if (!id || byId.has(id)) throw new Error("Invalid or repeated transition ID");
      byId.set(id, split);
    }
  }
  const all = new Set(corpus.allTransitions.map(t => t.id));
  if (all.size !== corpus.allTransitions.length || all.size !== byId.size ||
      [...all].some(id => !byId.has(id))) throw new Error("Inconsistent transition partition");
  return byId;
}

export function crossHistorySplits(a, b, evaluate) {
  const sa = assignment(a);
  const sb = assignment(b);
  const shared = [...sa.keys()].filter(id => sb.has(id));
  const moved = shared.filter(id => sa.get(id) !== sb.get(id));
  function trial(source, own, donor) {
    const split = { trainTransitions: [], holdoutTransitions: [] };
    for (const row of source.allTransitions) {
      split[donor.get(row.id) ?? own.get(row.id)].push(row);
    }
    return evaluate(split);
  }
  return {
    shared: shared.length, moved,
    A: { rows: sa.size, own: trial(a, sa, sa), swapped: trial(a, sa, sb) },
    B: { rows: sb.size, own: trial(b, sb, sb), swapped: trial(b, sb, sa) },
  };
}

/** Re-run chapter one's symbolic agent without changing its policy, tasks, or graders. */
export function auditHistorySplits(a, b) {
  const task = createCodingChallenges().find(t => t.id === "tenant_calibrator");
  return crossHistorySplits(a, b, split => {
    const lawBook = discoverThoughtLaws(split);
    const agent = new GenesisCodingAgent({ mode: "symbolic_law", lawBook });
    const result = agent.solveChallenge(task);
    return {
      rule: lawBook.rules.find(r => r.id === task.requiredLawId)?.noemes ?? [],
      actions: result.noemeSequence, variant: result.finalVariant,
      dev: result.devProxyScore, holdout: result.holdoutDetails,
    };
  });
}
