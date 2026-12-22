// Paired checks on an already measured voice. One deterministic control
// per branch. Only the final turn is ablated. Its prefix always used UAP.
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { session, four, routes, sequence, peak } from "./stories.mjs";
import { direct, synth } from "./voice.mjs";
import { load } from "./run.mjs";
import { generate, encode132, encode8 } from "../algebra/desk-engine.mjs";
import { strict as assert } from "node:assert";
const hash = (x) => createHash("sha256").update(x).digest("hex");

const [rules, units, texts] = process.argv.slice(2);
const { model, unit } = load(rules, units);
const api = session(model, unit, "UAP");
const lines = readFileSync(texts, "utf8").trim().split(/\r?\n/);
for (const text of lines) {
  const begin = { type: "result", text, expected: 0, won: true };
  const start = api.sequence([begin]).state;
  const ref = generate(text, model);
  const focus = Math.floor(api.plan(start).names.length / 2);
  const [first, retry, ask, after] = four(api, begin, unit.longMs, focus);
  const before = ask.before;
  const cases = {
    base: direct(start, model, unit, ""),
    first: first.output,
    retry: retry.output,
    ack: after.output,
    noRepair: direct({ ...before, focus: null, repair: 0 }, model, unit, "UAP"),
    noA: direct(before, model, unit, "UP"),
    memoryOnly: direct(before, model, unit, "UAP", true),
    repair: ask.output,
  };
  const names = cases.base.names;
  const out = {
    text,
    focus,
    kana: names[focus],
    reference: ref.events.filter((e) => e.group >= 0).map((e) => e.spelling),
    cases: {},
  };
  assert(!cases.base.info.substitutes.length);
  assert.deepEqual(encode132(ref.frames), encode132(cases.base.frames));
  assert.deepEqual(encode8(ref.frames).bytes, encode8(cases.base.frames).bytes);
  const a = (c) => c.events.filter((e) => e.group >= 0 && e.focusIndex === focus);
  const prefix = (c) => c.events.filter((e) => e.group >= 0).map((e) => [e.group, e.symbol]);
  const stamp = (c) => c.events.map((e) => [e.group, e.symbol, e.hi - e.lo]);
  assert.deepEqual(stamp(cases.noA), stamp(cases.repair));
  for (const [name, score] of Object.entries(cases)) {
    assert.deepEqual(prefix(score), prefix(cases.base));
    const target = a(score);
    const span = [target[0].lo, target.at(-1).hi];
    const voicedTarget = target.at(-1);
    const row = {
      span,
      focusMs: (span[1] - span[0]) * 10,
      phoneMs: score.info.phoneMs,
      frames: score.frames.length,
      articulationDb: voicedTarget.articulationDb,
      bodyMoves: voicedTarget.bodyMoves,
      output: {},
    };
    out.cases[name] = row;
    for (const route of routes) {
      const t = performance.now();
      const { bytes, samples, audit } = synth(score, route);
      const elapsed = performance.now() - t;
      assert(samples.length === score.frames.length * 480 && peak(samples) < 1 && peak(samples) > 0);
      const data = sequence([samples], 1);
      const hzBounded =
        route === "dm"
          ? score.frames.filter(
              (f) => f && f.row[140] > -83.5 && f.row[129] < 0.5 && (f.hz < 215 || f.hz > 420),
            ).length
          : 0;
      row.output[route] = {
        code: hash(bytes),
        audio: hash(data),
        elapsed,
        audit,
        peak: peak(samples),
        hzBounded,
      };
      process.stdout.write(
        JSON.stringify({ name, route, signal: Buffer.from(data).toString("base64") }) + "\n",
      );
    }
  }
  assert.equal(out.cases.noA.output.dm.code, out.cases.memoryOnly.output.dm.code);
  process.stdout.write(JSON.stringify({ out }) + "\n");
}
