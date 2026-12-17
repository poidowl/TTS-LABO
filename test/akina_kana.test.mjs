import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFs01Bytes, unpackFs01Level } from "../neon/fs01/fs01_codec.mjs";
import { motion } from "../concepts/akina/v12/engine/motion.mjs";
import { compile } from "../concepts/akina/v12/engine/gestures.mjs";
import { example } from "../concepts/akina/v12/example.mjs";
import { wav } from "../concepts/akina/v12/playback/render.mjs";

const file = (path) => readFileSync(new URL("../concepts/akina/v12/" + path, import.meta.url), "utf8");
const settings = JSON.parse(file("engine/settings.json"));
const run = (text) => compile("AKINA 0.12\n" + text, example(), settings);

test("A kana score renders in isolation, with deterministic FS01 bytes", () => {
  const source = file("contrast.akina");
  const a = compile(source, example(), settings);
  const bytes = Buffer.from(a.koe);
  assert(bytes.equals(compile(source, example(), settings).koe));
  assert.equal(bytes.length, 16 + 52 * a.rows);
  const parsed = parseFs01Bytes(bytes);
  assert.equal(parsed.sampleCount, a.rows * 480);
  const pcm = wav(bytes);
  assert(pcm.equals(wav(Uint8Array.from(bytes))));
  assert.equal(pcm.length, 44 + 2 * parsed.sampleCount);
  assert(pcm.subarray(44).some(Boolean));
  assert.deepEqual(a.trace.filter(e => e.tie).map(e => e.tie.weight), [0, 1]);
  assert.deepEqual(a.trace.slice(-5).map(e => e.r), ["イ", "ッ", "テ", "イ", "#"]);
});

test("Only the marked gesture depends on CONTEXT in this example", () => {
  const score = (scope) => run("CONTEXT " + scope + "\nSAY あいあ~い。");
  const a = score("SHORT"), b = score("LONG"), c = score("AUTO");
  const t = c.trace.find(e => e.tie);
  assert.equal(t.tie.weight, 0); // (3,1) clips to SHORT
  assert.deepEqual(c.koe, a.koe);
  assert.equal(a.rows, b.rows);
  assert.notDeepEqual(a.koe, b.koe);
  const [l, r] = [t.from, t.from + t.n].map(n => 16 + 52 * n);
  assert.deepEqual(a.koe.slice(0, l), b.koe.slice(0, l));
  assert.deepEqual(a.koe.slice(r), b.koe.slice(r));
  const mid = run("SAY あいあ~いあい。").trace.find(e => e.tie);
  assert.equal(mid.tie.weight, 3 / 13);
});

test("A pause isolates the following gesture and malformed readings fail", () => {
  const a = run("SAY あい。\nREST 18\nSAY いってい。");
  const b = run("SAY いってい。");
  const suffix = (u) => u.koe.slice(16 + 52 * u.trace.at(-5).from);
  assert.deepEqual(suffix(a), suffix(b));
  for (const s of ["SAY ~あ", "SAY いっ。", "SAY いっって", "SAY よ", "CONTEXT MIDDLE\nSAY あい"])
    assert.throws(() => run(s));
});

test("A tie uses the atlas band count. FS01 still has 52 bytes per row", () => {
  const src = file("contrast.akina");
  for (const dim of [32, 52, 64, 128]) {
    const a = example(dim);
    // A frequency marker in the last band makes a wrong stride visible
    // even for smaller banks, where a bad read can silently yield zero.
    const data = a.tie.data;
    data.fill(0);
    for (let j = dim - 1; j < data.length; j += dim)
      data[j] = j < data.length / 2 ? 120 : 140;
    const raw = motion(src, a, { soft: 0, bridgeMode: "trim" });
    const { curve, trace } = motion(src, a, { soft: 0 });
    assert(curve.every(r => r.length === dim && r.every(Number.isFinite)));
    for (const e of trace.filter(e => e.tie)) {
      const t = e.from + e.tie.left + 2;
      const marker = unpackFs01Level(e.tie.weight ? 140 : 120);
      for (const [j, x] of curve[t].entries()) {
        const expected = 0.3 * raw.curve[t][j] + (j === dim - 1 ? 0.7 * marker : 0);
        assert(Math.abs(x - expected) < 1e-12);
      }
    }
    const r = compile(src, a, settings);
    assert.equal(r.koe.length, 16 + 52 * r.rows);
  }
});

test("0.13 targets movement within the tie and preserves the surrounding score", () => {
  const say = "SAY あいあ~い。";
  const render = (intent) => compile("AKINA 0.13\n" + intent + "\n" + say, example(), settings);
  const base = run(say);
  for (const instr of ["", "INTENT LINGER 0", "INTENT REACH 0"])
    assert.deepEqual(render(instr).koe, base.koe);
  const a = render("INTENT REACH"), b = render("INTENT LINGER");
  for (const x of [a, b]) {
    const {from, n, tie: {intent: i}} = x.trace.find(e => e.tie);
    assert(Math.abs(i.achieved - i.target) < Math.abs(i.before - i.target));
    assert(i.goal === "REACH" ? i.achieved < i.before : i.achieved > i.before);
    assert.equal(x.rows, base.rows);
    assert.deepEqual(x.koe.slice(0, 16 + 52*from), base.koe.slice(0, 16 + 52*from));
    assert.deepEqual(x.koe.slice(16 + 52*(from+n)), base.koe.slice(16 + 52*(from+n)));
  }
  assert(!wav(a.koe).equals(wav(b.koe)));
  const pair = compile(file("intent.akina"), example(), settings);
  assert.deepEqual(pair.trace.filter(e => e.tie).map(e => e.tie.intent.goal), ["REACH","LINGER"]);
});

test("intent is scoped to the next SAY, requires ties and reports no movement", () => {
  const make = text => compile("AKINA 0.13\n" + text, example(), settings);
  const say = "SAY あ~い";
  assert.throws(() => run("INTENT REACH\n" + say));
  for (const bad of ["INTENT REACH", "INTENT REACH\nSAY あい", "INTENT X\n"+say,
      "INTENT LINGER 1.2\n"+say, "INTENT LINGER\nREST 3\n"+say])
    assert.throws(() => make(bad));
  const x = make("LEVEL 0\nINTENT REACH\nSAY あ~いあ~い\n"+say);
  const ties = x.trace.filter(e => e.tie).map(e => e.tie.intent);
  assert.equal(ties.length, 3);
  assert.notEqual(ties[0], ties[1]);
  assert.equal(ties[0].achieved, null);
  assert.equal(ties[1].warp, 0);
  assert.equal(ties[2], undefined);
});

test("0.14 allocates the same quiet budget differently for simultaneous goals", () => {
  const line = "SAY いってい。";
  const run14 = s => compile("AKINA 0.14\n"+s, example(), settings);
  const quiet = run14("INTENT QUIET\n"+line);
  const both = run14("INTENT DICTION\nINTENT QUIET\n"+line);
  const q = quiet.trace[0].allocation, b = both.trace[0].allocation;
  assert(Math.abs(q.power-b.power)<1e-7);
  assert(b.power<=b.budget && b.cue.achieved>q.cue.achieved);
  assert(b.cue.shortfall>0);
  assert.equal(both.rows,quiet.rows);
  assert(!wav(quiet.koe).equals(wav(both.koe)));
  assert.deepEqual(run14("INTENT QUIET\nINTENT DICTION\n"+line).koe,both.koe);
  assert.deepEqual(run14("INTENT QUIET 0\nINTENT DICTION 0\n"+line).koe,run(line).koe);
  const trio = compile(file("competition.akina"),example(),settings);
  assert.equal(trio.trace.filter(e=>e.allocation).length,3);
});

test("0.14 scopes goals to one SAY, preserves ties and isolates pauses", () => {
  const run14 = s => compile("AKINA 0.14\n"+s,example(),settings);
  const s = "INTENT REACH\nSAY あいあ~い。\nREST 20\nSAY いってい。";
  const x = run14("INTENT QUIET\n"+s), y = run14(s);
  assert.equal(x.trace.find(e=>e.tie).tie.intent.goal,"REACH");
  const second = x.trace.filter(e=>e.l==="#")[1];
  assert(!second.goals);
  const start = 16+52*second.from;
  assert.deepEqual(x.koe.slice(start),y.koe.slice(start));
  assert.equal(run14("LEVEL 0\nINTENT DICTION\nSAY あい").trace[0].allocation.cue,null);
  for(const bad of ["INTENT QUIET","INTENT QUIET 2\nSAY あい",
    "INTENT QUIET\nINTENT QUIET\nSAY あい","INTENT DICTION\nREST 3\nSAY あい"])
    assert.throws(()=>run14(bad));
  assert.throws(()=>compile("AKINA 0.13\nINTENT QUIET\nSAY あい",example(),settings));
});
