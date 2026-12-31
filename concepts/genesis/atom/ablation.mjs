// One change per render. These controls also work for other kana inputs.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { synthesize, stimulus, focus } from "./experiment.mjs";
import { checkCase, display, flags } from "./measure.mjs";

const variants = {
  full: {},
  auto_focus: { focus: "" },
  no_overlap: { overlap: 0 },
  no_nasal: { nasal: 0 },
  no_motion: { motion: 0 },
};

export function channel({ articulation }, name) {
  const ix = articulation.fields.indexOf(name);
  assert.notEqual(ix, -1);
  return articulation.tracks.map((t) => t?.[ix] ?? null);
}

export function ablate(options = {}) {
  const runs = [];
  let full;
  for (const [id, changes] of Object.entries(variants)) {
    const take = synthesize(stimulus, { focus, ...changes });
    if (id === "full") full = take;
    else assert.deepEqual(take.events, full.events);
    if (id === "no_nasal") {
      assert.deepEqual(channel(take, "lips"), channel(full, "lips"));
      assert.ok(channel(take, "nasal").every((n) => n === null || n === 0));
      assert.ok(channel(full, "nasal").some((n) => n > 0.9));
    }
    runs.push(checkCase(id, take, options));
  }
  return { runs, full };
}

export function traceCsv(full) {
  const { fields, tracks, hopMs } = full.articulation;
  const lines = [["frame_start_ms", "phone", "role", ...fields].join(",")];
  let index = 0;
  for (const [i, row] of tracks.entries()) {
    while (full.events[index].hi <= i) index++;
    const event = full.events[index];
    lines.push(
      [i * hopMs, event.spelling ?? "-", event.role, ...(row ?? Array(fields.length).fill(""))].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = flags({ csv: { type: "boolean" } });
  const { full, runs } = ablate(options);
  if (options.csv) process.stdout.write(traceCsv(full));
  else display(runs);
}
