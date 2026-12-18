#!/usr/bin/env node
/**
 * Helium Experiment 4: Monotonicity audit of host_trial.json (AKINA timing-01).
 *
 * Reads the committed public data in concepts/live/host_trial.json (no network, no private data)
 * and checks whether all 4 selection metrics (vowel margin, -curvature, spectral spread, upper band)
 * vary strictly monotonically with transition time T across the 9 unique sentences in both rounds.
 *
 * If all 4 metrics strictly improve as T -> 10 ms, the hill-climber in host_trial.mjs:advance()
 * is guaranteed to walk straight into the lower boundary clamp (T=10 ms) — a classic Goodhart trap
 * with no articulatory/intelligibility counter-force.
 */

import fs from "node:fs";

const data = JSON.parse(fs.readFileSync(new URL("../live/host_trial.json", import.meta.url), "utf8"));
const metricNames = ["vowel_margin (↑)", "frame_curvature (↓)", "spectral_spread (↑)", "upper_band_retention (↑)"];

const summary = data.rounds.map((round, ri) => {
  const [a, b] = round.reports;
  const times = a.times; // [center, center-stride, center+stride]
  const rows = a.result.concat(b.result.slice(1)); // 9 unique sentences
  // Sort indices by increasing T
  const order = times.map((t, idx) => ({ t, idx })).sort((x, y) => x.t - y.t);
  const perMetric = metricNames.map((name, mj) => {
    let monoAsTDecreases = 0;
    const meanByT = order.map(({ t, idx }) => ({
      T: t,
      mean: Number((rows.reduce((s, r) => s + r[idx][mj], 0) / rows.length).toFixed(5)),
    }));
    for (const r of rows) {
      const vLo = r[order[0].idx][mj];
      const vMid = r[order[1].idx][mj];
      const vHi = r[order[2].idx][mj];
      const wantsUp = mj !== 1;
      const ok = wantsUp ? vLo > vMid && vMid > vHi : vLo < vMid && vMid < vHi;
      if (ok) monoAsTDecreases++;
    }
    return { metric: name, meanByT, strictlyMonotonicCount: `${monoAsTDecreases}/${rows.length}` };
  });
  return {
    round: ri,
    sha: round.sha.slice(0, 7),
    timesTestedSorted: order.map((o) => o.t),
    chosenNextT: round.next,
    nextStep: round.step,
    perMetric,
  };
});

console.log(
  JSON.stringify(
    {
      experiment: "Helium Exp 4 — host_trial.json (AKINA timing-01) monotonicity / Goodhart clamp audit",
      episode: data.episode,
      rounds: summary,
      conclusion:
        "Both rounds step strictly downward (30 -> 20 -> 15 ms). Inspect strictlyMonotonicCount to see whether metrics provide any interior optimum or simply reward shrinking T toward the 10 ms clamp.",
    },
    null,
    2
  )
);
