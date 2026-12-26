import assert from "node:assert/strict";
import test from "node:test";
import { step } from "../concepts/akina/neon/mind.mjs";
import { timebase } from "../concepts/akina/neon/direction.mjs";
import { planUtterance } from "../concepts/akina/neon/score.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { advanceDelivery, expressVowels, vesselDb } from "../concepts/genesis/kokoro/vowel-expression.mjs";
import { planLine } from "../concepts/genesis/kokoro/station-score.mjs";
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

const vessel = {schema:"genesis.vessel.v1", coeffs:[0.05, 1, 0, 0, 0, 0.25, 0, 0, 0]};
const byVowel = Object.fromEntries([..."aiueo"].map((v,j) =>
  [v, [0, (j+1)/2, ...Array(7).fill(0)]]));
const vessel2 = {schema:"genesis.vessel.v2", byVowel};

test("vessel v2 requires exactly five bounded responses, even for unused vowels", () => {
  const {o, ...incomplete} = byVowel;
  for (const table of [null, [], incomplete, {...incomplete,O:o}, {...byVowel,I:o},
    {...byVowel,o:o.slice(1)}, {...byVowel,o:[NaN,...o.slice(1)]},
    {...byVowel,o:[-1,...o.slice(1)]}])
    assert.throws(() => vesselDb({...vessel2,byVowel:table}),/vessel|spectral/i);
  assert.throws(() => vesselDb({...vessel2,coeffs:o}));
  assert.throws(() => vesselDb({...vessel2,schema:vessel.schema}));
  assert.throws(() => planLine({text:"きた",moras:["キ","タ"],vesselResidual:vessel2}, {model,unit}));
});

test("vessel v2 selects by realized symbol and shares all v1 guards", () => {
  const table = vesselDb(vessel2);
  const {score,state} = plan();
  const core = score.events.find(e => e.symbol === "i");
  const other = score.events.find(e => e.symbol === "a");
  core.note = {v:"i"};
  other.note = {v:"U"};
  score.frames[core.lo + 4].row.fill(1,129,134);
  for (const symbol of "aiueo") {
    core.symbol = symbol;
    const expected = structuredClone(score), actual = structuredClone(score);
    expressVowels(expected,state,unit,vesselDb({...vessel,coeffs:byVowel[symbol]}));
    expressVowels(actual,state,unit,table);
    assert.deepEqual(actual,expected);
  }
});

test("only annotated private FS01 laws can carry a bounded vessel response", () => {
  const q = { text:"きた", moras:["キ","タ"] };
  for (const request of [{...q,vesselResidual:vessel}, {...q,direction:{vesselResidual:vessel}}])
    assert.throws(() => planLine(request, {model, unit}));
  assert.throws(() => planLine(q, {model:{...model, vesselResidual:vessel}, unit}));
  const voice = {model:{...model, moraPlan:{}, vesselResidual:vessel}, unit};
  assert.throws(() => planLine(q, voice, "dm02"));
  for (const bad of [null, undefined, {...vessel, schema:"v2"}, {...vessel, gain:1},
    ...[Array(8).fill(0), Array(10).fill(0), Array(9), Array(9).fill("0"),
      Array(9).fill(NaN), Array(9).fill(Infinity), Array(9).fill(Number.MAX_VALUE),
      new Float64Array(9)].map(coeffs => ({...vessel, coeffs}))])
    assert.throws(() => planLine(q, {model:{...voice.model, vesselResidual:bad}, unit}),
      /vessel|spectral/i);
  const tilt = db => ({...vessel, coeffs:[db / (-10 * Math.log10(46.875 / 1000)), ...Array(8).fill(0)]});
  for (const sign of [1,-1]) {
    assert.doesNotThrow(() => vesselDb(tilt(sign * 3)));
    assert.throws(() => vesselDb(tilt(sign * 3.000001)), /3 dB/);
  }
});

test("vessel adds fixed dB only inside voiced vowel guards, even at zero acting tilt", () => {
  const moraNotes = ["I","a","i","a"].map((v,j) => ({
    vc:j%2 ? "t" : "k", v, syll:j%2 ? "タ" : "キ", t:9, pre:7, p:[0,0,0], hi:0,
  }));
  const {score, state} = planUtterance("きた、きた", {model:{...model,moraNotes},unit}, {station:true}, {want:0});
  const first = score.events.find(e => e.symbol === "i");
  assert.equal(first.note.v, "I"); // lowercase fallback with a devoiced reading
  const noisy = score.events.find(e => e.symbol === "a").lo + 4;
  score.frames[noisy].row.fill(1,129,134);
  const db = vesselDb(vessel);
  assert.equal(db.length,129);
  const hz = 32 * 93.75, phase = 2 * Math.PI * Math.log(hz / 1000) / Math.log(100);
  assert.ok(Math.abs(db[32] - (-0.5 * Math.log10(3) + Math.cos(phase) + 0.25 * Math.sin(phase))) < 1e-12);
  for (const at of [state, {...state,load:1,doubt:1}]) {
    const before = structuredClone(score), after = structuredClone(score);
    expressVowels(before, at, unit);
    expressVowels(after, at, unit, db);
    assert.deepEqual(after.events, before.events);
    const a = Buffer.from(encode132(before.frames)), b = Buffer.from(encode132(after.frames));
    assert.notDeepEqual(a,b);
    for (const e of score.events) for (let i=e.lo; i<e.hi; i++) {
      const edge = Math.min(i-e.lo, e.hi-1-i);
      const f = before.frames[i], g = after.frames[i];
      if (!["a","i"].includes(e.symbol) || e.note.v==="I" || edge<2 || i===noisy) {
        assert.deepEqual(f,g);
        const start = 16 + 132*i;
        assert.deepEqual(a.subarray(start,start+132),b.subarray(start,start+132));
      } else {
        assert.equal(g.hz,f.hz);
        assert.deepEqual(g.row.slice(129),f.row.slice(129));
        for (let k=0; k<129; k++) assert.equal(g.row[k], f.row[k] + (edge===2 ? 0.5 : 1)*db[k]);
      }
    }
  }
});
