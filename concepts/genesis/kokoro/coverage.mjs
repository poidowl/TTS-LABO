// Optional report on the already opened, smoothed contour coordinates.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reach, nearest } from "./reach.mjs";
const root = process.argv[2];
const load = (k) => JSON.parse(readFileSync(join(root, k)));
const summary = load("summary.json");
const modes = {
  preview: { speak: false },
  auto: {},
  ending: { ending: true },
  delivery: { delivery: true },
  both: { delivery: true, ending: true },
};
const result = {
  scope: "Relaxed four commands only. The rest of the measured phrase is unknown to the model.",
  units: summary.unit,
  scales: summary.scales,
  sets: {},
};
for (const k of Object.keys(summary.sets)) {
  const q = load(k + "-curves.json");
  const rows = q.groups.map(({ group, normal }) => {
    if (Object.values(normal).some((x) => x === null)) return { group, normal, unknown: true };
    return {
      group,
      normal,
      closest: nearest(normal),
      limits: Object.fromEntries(Object.entries(modes).map(([mode, opt]) => [mode, reach(normal, opt)])),
    };
  });
  const counts = {};
  for (const mode in modes) {
    const failures = {};
    let possible = 0,
      unknown = 0;
    for (const r of rows) {
      if (r.unknown) {
        unknown++;
        continue;
      }
      const f = r.limits[mode];
      if (f.possible) possible++;
      for (const issue of f.reasons) failures[issue] = (failures[issue] || 0) + 1;
    }
    counts[mode] = { n: rows.length, possible, unknown, failures };
  }
  const scaling = [1, 1.5, 2, 4].map((factor) => {
    const scaled = rows
      .filter((q) => !q.unknown)
      .map((row) => Object.fromEntries(Object.entries(row.normal).map(([k, v]) => [k, v / factor])));
    const count = (opt) => scaled.filter((y) => reach(y, opt).possible).length;
    return { factor, auto: count({}), both: count(modes.both) };
  });
  result.sets[k] = { counts, scaling, rows };
}
console.log(JSON.stringify(result));
