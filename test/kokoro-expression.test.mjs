import assert from "node:assert/strict";
import test from "node:test";
import { fresh, step, advanceDelivery } from "../concepts/akina/neon/mind.mjs";
import { timebase } from "../concepts/akina/neon/direction.mjs";
import { planUtterance } from "../concepts/akina/neon/score.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { expressVowels } from "../concepts/genesis/kokoro/vowel-expression.mjs";
import { rules as model, unit } from "./kokoro-fixture.mjs";

const plan = (direction = {}) => planUtterance("きた、きた", { model, unit }, { station: true }, { want: 0, ...direction });
const clock = timebase(unit);

test("speech and pauses in a preview follow the committed Kokoro clock without taking the floor", () => {
  const { score, state } = plan({ arousal: 0.7, valence: -0.4 });
  let at = state;
  for (const ms of score.spans) at = advanceDelivery(at, Math.abs(ms), clock, ms > 0);
  const said = step(state, { type: "try" }, clock, () => score);
  for (const k of ["load", "arousal", "valence"]) assert.equal(at[k], said.state[k]);
  assert.equal(at.turn, 0);
  assert.equal(said.state.turn, 1);
  assert.equal(state.load, 0);
});

test("FS01 expression changes vowel interiors only and preserves timing, pitch, level and noise fractions", () => {
  const { score, state } = plan();
  const before = structuredClone(score);
  expressVowels(score, state, unit);
  const a = Buffer.from(encode132(before.frames)), b = Buffer.from(encode132(score.frames));
  assert.notDeepEqual(a, b);
  assert.deepEqual(score.events, before.events);
  for (const e of score.events) {
    for (let i = e.lo; i < e.hi; ++i) {
      const original = before.frames[i], f = score.frames[i];
      if (!["a", "i"].includes(e.symbol) || i < e.lo + 2 || i >= e.hi - 2) {
        assert.deepEqual(f, original);
        const start = 16 + 132 * i;
        assert.ok(a.subarray(start, start + 132).equals(b.subarray(start, start + 132)));
      } else {
        assert.equal(f.hz, original.hz);
        assert.deepEqual(f.row.slice(129), original.row.slice(129));
        assert.ok(f.row[32] > original.row[32]);
        assert.ok(f.row[32] - original.row[32] <= 2.5 * Math.log10(3) + 1e-10);
      }
    }
  }
});

test("ordinary undirected lines vary with sustained delivery and recover after a pause", () => {
  const { score, state } = plan();
  const vowels = score.events.filter(e => e.symbol === "a" || e.symbol === "i");
  const deltas = (s) => {
    const rendered = structuredClone(score);
    expressVowels(rendered, s, unit);
    return vowels.map(e => rendered.frames[e.lo+4].row[32] - score.frames[e.lo+4].row[32]);
  };
  const x = deltas(state);
  assert.ok(x[0] > x[1] && x[2] > x[1]);
  assert.deepEqual(x, deltas(state));
  assert.ok(deltas({ ...state, arousal: 1 })[0] > x[0]);
  assert.ok(deltas({ ...state, doubt: 1 })[0] < x[0]);
  vowels[0].note = { hi: 1 };
  assert.ok(deltas(state)[0] > x[0]);
});

test("never voice a devoiced or noise-only frame, and skip short nuclei", () => {
  for (const which of ["I","U","noise","short"]) {
    const { score, state } = plan();
    const e = score.events.find(e => e.symbol === "i");
    if (which === "short") e.hi = e.lo + 4;
    else if (which === "noise")
      for (let i=e.lo;i<e.hi;i++) score.frames[i].row.fill(1,129,134);
    else e.symbol = which;
    const original = structuredClone(score.frames.slice(e.lo,e.hi));
    expressVowels(score, state, unit);
    assert.deepEqual(score.frames.slice(e.lo,e.hi), original);
  }
});
