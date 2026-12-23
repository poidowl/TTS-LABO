import test from "node:test";
import assert from "node:assert/strict";
import { generate } from "../concepts/akina/neon/algebra.mjs";
import { rules } from "./kokoro-fixture.mjs";

test("per-mora pitch does not leak over a pause and holds keep their own time", () => {
  const text = "きー、た";
  const old = generate(text, rules);
  const k = { vc: "k", v: "i", p: [0, 6, 12], t: 6, pre: 4 };
  const t = { vc: "t", v: "a", p: [0, 0, 0], t: 8, pre: 3 };
  const s = generate(text, { ...rules, moraNotes: [k, k, t] });
  const v = s.events.filter(e => e.spelling === "i" || e.spelling === "a");
  assert.equal(v[0].long, 1);
  assert.equal(s.frames[v[0].hi - 1].hz, 440);
  assert.equal(s.frames[v[0].hi], null);
  assert.equal(s.frames[v[1].lo].hz, 220);
  assert.equal(v[1].hi - v[1].lo, 8);
  assert.throws(() => generate(text, { ...rules, moraNotes: [k, t] }));
  assert.throws(() => generate(text, { ...rules, moraNotes: [k, k, k, t] }));
  assert.deepEqual(generate(text, rules), old);
});
