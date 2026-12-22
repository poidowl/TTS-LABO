// Intervene in one continuous coordinate at a time, before the UP mask.
// Clones of the same history isolate downstream effects. They need not be
// reachable by varying one actual event. No perceptual threshold is used.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { axes, decision, horizon } from "./mind.mjs";
import { readPort } from "./observe.mjs";
import { load } from "./run.mjs";
import { routes, sequence, session } from "./stories.mjs";
import { synth } from "./voice.mjs";
const hash = (x) => createHash("sha256").update(x).digest("hex");
const [path, scales, readings] = process.argv.slice(2);
const { model, unit, modelHash, unitsHash } = load(path, scales);
const api = session(model, unit);
const script = readFileSync(readings, "utf8");
function measure(s) {
  const plan = api.plan(s),
    route = {};
  for (const k of routes) {
    const { samples, bytes } = synth(plan, k);
    route[k] = { code: hash(bytes), pcm: hash(sequence([samples], 1)) };
  }
  return {
    state: s,
    command: readPort(s),
    action: decision(s),
    horizon: horizon(s, api.clock),
    length: plan.frames.length * 10,
    route,
  };
}
function contrast(origin, sign, delta, k) {
  const x = origin.state[k],
    value = x + sign * delta;
  if (value > 1 || value < (k === "valence" ? -1 : 0)) throw Error("Change does not fit state");
  const y = measure({ ...origin.state, [k]: value });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const changed = {
    command: !same(origin.command, y.command),
    action: y.action !== origin.action,
    horizon: y.horizon.ms !== origin.horizon.ms,
    length: y.length !== origin.length,
  };
  for (const route of routes)
    for (const key of ["code", "pcm"])
      changed[route + "_" + key] = origin.route[route][key] !== y.route[route][key];
  return { k, change: sign * delta, values: y, changed };
}
const steps = [0.25, 0.01, 0.0001];
const rows = [];
for (const text of script.trim().split(/\r?\n/)) {
  const events = [
    { type: "begin", text, want: 0.55, doubt: 0.35, arousal: 0.4, valence: -0.15 },
    { type: "orient", strength: 0.35 },
    { type: "try" },
    { type: "wait", ms: unit.longMs / 2 },
  ];
  const s = api.sequence(events).state;
  const origin = measure(s);
  const facts = steps.flatMap((delta) => axes.map((k) => contrast(origin, s[k] > 0.5 ? -1 : 1, delta, k)));
  rows.push({ text, events, origin, facts });
}
const summary = steps.map((delta) => ({
  delta,
  counts: Object.fromEntries(
    axes.map((k) => {
      const changes = rows.map(
        ({ facts }) => facts.find((m) => m.k === k && Math.abs(m.change) === delta).changed,
      );
      return [
        k,
        Object.fromEntries(
          Object.keys(changes[0]).map((field) => [field, changes.filter((v) => v[field]).length]),
        ),
      ];
    }),
  ),
}));
console.log(
  JSON.stringify({
    node: process.version,
    exploratory: true,
    modelHash,
    unitsHash,
    readings: hash(script),
    steps,
    summary,
    rows,
  }),
);
