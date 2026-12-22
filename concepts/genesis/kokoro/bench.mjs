// Keep speed claims local, separate small state transitions, base planning,
// adjusted planning, and code emission plus DSP. No timing pass mark.
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { load } from "./run.mjs";
import { session } from "./stories.mjs";
import { direct, synth } from "./voice.mjs";
import { decision, run, drives } from "./mind.mjs";
import { generate } from "../algebra/desk-engine.mjs";

const [rules, scales, kana = "できた！"] = process.argv.slice(2);
const { model, unit } = load(rules, scales);
const api = session(model, unit);
const begin = { type: "begin", text: kana, want: 1, arousal: 1, valence: 1 };
const prefix = [begin, { type: "try" }, { type: "wait", ms: unit.longMs }];
const first = api.sequence(prefix);
const events = [...prefix, { type: "ask", focus: Math.floor(first.log[1].output.names.length / 2) }];
const { state } = api.sequence(events);
const expected = direct(state, model, unit);
const stub = () => ({ spans: first.log[1].output.spans });
let check = 0;
const tasks = {
  control: {
    n: 1000,
    call: () => {
      const s = run(events, api.clock, stub).state;
      return drives(s).height + Number(decision(s) === "speak");
    },
  },
  base: { n: 40, call: () => generate(kana, model).frames.length },
  adjusted: { n: 40, call: () => direct(state, model, unit).frames.length },
  withA: { n: 20, call: () => direct(state, model, unit, "UAP").frames.length },
  fs: { n: 1, call: () => synth(expected, "fs").samples.length },
  dm: { n: 1, call: () => synth(expected, "dm").samples.length },
};
const sets = Object.entries(tasks);
for (const [, entry] of sets) entry.batchMs = [];
for (let i = -4; i < 17; i++) {
  for (const [, { n, call, batchMs }] of i % 2 ? sets.slice().reverse() : sets) {
    const t = performance.now();
    for (let j = 0; j < n; j++) check += call();
    const dt = performance.now() - t;
    if (i >= 0) batchMs.push(dt);
  }
}
for (const [, entry] of sets) {
  const times = entry.batchMs.map((t) => t / entry.n).sort((a, b) => a - b);
  entry.ms = [times[4], times[8], times[12]];
}
const size = Object.fromEntries(
  ["mind.mjs", "voice.mjs"].map((k) => [k, readFileSync(new URL(k, import.meta.url)).length]),
);
console.log(
  JSON.stringify({ node: process.version, kana, soundMs: 10 * expected.frames.length, size, tasks, check }),
);
