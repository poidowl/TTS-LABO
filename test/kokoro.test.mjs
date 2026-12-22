import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from "node:fs";
import {
  appraise,
  horizon,
  fresh,
  run,
  axes,
  step,
  drives,
  decision,
  clock,
} from "../concepts/genesis/kokoro/mind.mjs";
import { samplePort, solvePort, readPort, twins } from "../concepts/genesis/kokoro/observe.mjs";
import { contour, middle, direct, perform, synth, timebase } from "../concepts/genesis/kokoro/voice.mjs";
import { session, four, sequence, peak, volume, trace } from "../concepts/genesis/kokoro/stories.mjs";
import { arrange, timeline } from "../concepts/genesis/kokoro/timeline.mjs";
import { execute } from "../concepts/genesis/kokoro/run.mjs";
import { encode8, encode132, generate } from "../concepts/genesis/algebra/desk-engine.mjs";
import { compile } from "../concepts/akina/neon/score.mjs";

const tol = (x, y, limit = 1e-11) => assert.ok(Math.abs(x - y) < limit, x + " ≠ " + y);
const c = clock(140, 700, 1300);
const p = () => ({ spans: [100, -80, 200] });
const begin = { type: "begin", text: "できた！", arousal: 0.7, valence: -0.2 };
const go = { type: "try" },
  probe = { type: "probe" },
  ack = { type: "ack" },
  wait = (ms) => ({ type: "wait", ms });
const seq = (...e) => run(e, c, p);
const state = (...e) => seq(...e).state;
const act = (...e) => seq(...e).log.map((x) => x.action);

test("A pause composes on fixed context. An observation in the middle matters.", () => {
  const t = state(begin, go, { type: "orient", strength: 0.6 });
  assert.strictEqual(step(t, wait(0), c, p).state, t);
  for (const x of [0, 0.5, 30, 699, 2000, 10_000])
    for (const y of [1, 50, 700, 9100]) {
      const split = run([wait(x), wait(y)], c, p, t).state,
        whole = run([wait(x + y)], c, p, t).state;
      axes.forEach((k) => tol(split[k], whole[k]));
      assert.equal(decision(split), decision(whole));
    }
  const o = { type: "orient" };
  assert.notEqual(state(begin, go, o, wait(700)).contact, state(begin, go, wait(700), o).contact);
  tol(state(begin, go, wait(700)).due, 0.5);
  tol(state(begin, go, wait(140)).load, state(begin, go).load / 2);
});

test("Split a story anywhere. Prefix, suffix, state and emission agree.", () => {
  const word = [
    begin,
    go,
    wait(300),
    { type: "busy" },
    wait(800),
    go,
    { type: "free" },
    go,
    { type: "notice", focus: 0 },
    go,
    ack,
    probe,
  ];
  const w = seq(...word);
  for (let i = 0; i <= word.length; i++) {
    const a = run(word.slice(0, i), c, p),
      b = run(word.slice(i), c, p, Object.freeze(a.state));
    assert.deepEqual({ state: b.state, log: [...a.log, ...b.log] }, w);
  }
  assert.deepEqual(seq(), { log: [], state: fresh() });
  assert.equal(step(fresh(), go, c, p).action, "idle");
});

test("Prediction error is a supplied outcome, with its sign kept separate", () => {
  for (const expected of [0, 0.25, 1])
    for (const won of [false, true]) {
      const input = { type: "result", expected, won, text: "あ" };
      const s = state(input),
        delta = Number(won) - expected;
      assert.deepEqual(s, state(appraise(input)));
      assert.equal(s.arousal, Math.abs(delta));
      assert.equal(s.valence, delta);
    }
  assert.throws(() => appraise({ type: "result", won: 1, expected: 0 }));
  assert.throws(() => appraise({ type: "result", won: false, expected: 1.01 }));
});

test("An unanswered call is neither a rejection nor a licence to nag", () => {
  assert.deepEqual(act(begin, go, go, wait(699), go, wait(1), go, wait(9000), go, wait(4700), go), [
    "begin",
    "say",
    "wait",
    "wait",
    "wait",
    "wait",
    "say",
    "wait",
    "hold",
    "wait",
    "hold",
  ]);
  const s = state(begin, go, wait(5000));
  assert.equal(s.repair, 0);
  assert.equal(s.doubt, 0);
  assert.equal(s.want, 1);
  assert.equal(s.valence < 0, true);
  assert.equal(act({ ...begin, want: 0 }, go, wait(9000), go).at(-1), "hold");
  assert.equal(act(begin, go, ack, wait(9000), go).at(-1), "settled");
  assert.equal(act(begin, { type: "cancel" }, go).at(-1), "cancelled");
  assert.equal(act(begin, go, wait(700), go, { type: "ask" }, go).at(-1), "say");
  assert.equal(state(begin, go, { type: "busy" }, wait(9000), go).due, 0);
  assert.equal(act(begin, go, { type: "busy" }, wait(9000), go, { type: "free" }, go).at(-1), "wait");
});

test("Rest follows actually planned durations, preview is not an action", () => {
  const s = run([begin, go], c, () => ({ spans: [1600, 1000] })).state;
  assert.equal(s.load, 0.75);
  const n = step(s, { type: "ask", turn: 1 }, c).state;
  const shot = step(n, probe, c, p);
  assert.equal(shot.action, "probe");
  assert.strictEqual(shot.state, n);
  assert.equal(step(n, go, c, p).action, "rest");
  assert.equal(run([wait(140), go], c, p, n).log.at(-1).action, "say");
  const lighter = run([begin, go], c, () => ({ spans: [1600, -700, 1000] })).state;
  assert.ok(lighter.load < s.load);
  assert.equal(lighter.due, 0);
  for (const spans of [[], [0], [NaN], [1, Infinity], [-1, -2]])
    assert.throws(() => run([begin, go], c, () => ({ spans })));
});

test("Self-correction and a request from outside give distinct evidence", () => {
  const own = state(begin, go, { type: "notice", strength: 0.4, focus: 1 }),
    heard = state(begin, go, { type: "ask", strength: 0.4, focus: 1 });
  assert.equal(own.contact, 0);
  assert.equal(heard.contact, 1);
  assert.equal(own.repair, heard.repair);
  tol(step(own, { type: "notice", strength: 0.5 }, c).state.repair, 0.7);
  assert.equal(step(own, go, c, p).state.repair, 0);
  assert.equal(step(own, go, c, p).state.focus, null);
  assert.throws(() => state(begin, go, wait(900), go, { type: "ack", turn: 1 }));
  assert.throws(() => state(begin, ack));
  assert.throws(() => state(begin, go, ack, { type: "notice" }));
  assert.throws(() => state(begin, { type: "ask" }));
  assert.equal(drives(state(begin, go, { ...begin, text: "デキタ。" })).repeat, 1);
  assert.equal(drives(state(begin, go, { ...begin, text: "できたよ" })).repeat, 0);
});

test("Unspecified inputs never become an inferred human judgement", () => {
  for (const e of [
    wait(-1),
    wait(NaN),
    { type: "smile" },
    { ...begin, kawaii: 1 },
    { ...begin, text: "x" },
    { ...begin, text: "!!" },
    { ...begin, want: 1.1 },
    { type: "feel" },
    { type: "feel", valence: -1.1 },
    { type: "orient", strength: Infinity },
  ])
    assert.throws(() => state(e));
  assert.throws(() => clock(900, 400, 500));
});

test("The five intervention ports recover the nine continuous coordinates off the singular sets", () => {
  let seed = 207;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 1024; i++) {
    const b = { ...begin, want: 0.1 + 0.9 * rnd(), doubt: rnd(), valence: 2 * rnd() - 1, arousal: rnd() };
    const s = state(
      b,
      { type: "orient", strength: rnd() },
      go,
      wait(1500 * rnd()),
      ...(i % 2 ? [{ type: "notice", strength: rnd() }] : []),
    );
    if (i % 3 === 0) s.text = "きいた";
    Object.freeze(s);
    const obs = samplePort(s, begin.text);
    const { values, unknown, residual } = solvePort(JSON.parse(JSON.stringify(obs)));
    assert.deepEqual(unknown, []);
    for (const k of axes) {
      assert.ok(s[k] <= 1 && s[k] >= (k === "valence" ? -1 : 0));
      tol(values[k], s[k]);
    }
    for (const v of Object.values(residual)) tol(v, 0);
  }
  const none = samplePort(state({ ...begin, want: 0 }));
  assert.deepEqual(solvePort(none, false).unknown, ["doubt", "due", "echo"]);
  const late = state(begin, go, wait(86400000));
  assert.deepEqual(solvePort(samplePort(late, begin.text)).unknown, ["doubt"]);
});

test("Contour basis exactly separates mean, end difference and middle excess at 13 knots", () => {
  const mean = (q) => q.reduce((a, b) => a + b) / q.length;
  for (const [h, f, v] of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [2, -1.5, 3],
    [0, 0, 0],
  ]) {
    const y = Array.from({ length: 13 }, (_, k) => contour(k / 12, h, f, v)),
      a = mean(y.slice(0, 3)),
      b = mean(y.slice(-3));
    tol(mean(y), h);
    tol(b - a, f);
    tol(mean(y.slice(5, 8)) - (a + b) / 2, v);
  }
});

// Tiny artificial tables for port tests. None of the test sounds are
// evidence for naturalness, preference or successful speech recognition.
const U = { centres: {}, effects: {}, short: 14, long: 70 };
const A = { targets: {}, memory: {}, counts: {}, effects: {}, edges: {}, pairs: {}, stops: {}, variants: {} };
const seven = (f) => Array.from({ length: 7 }, (_, i) => f(i));
for (const name of ["other", "vow", "stop", "silent", "nasal", "fric"]) {
  A.memory[name] = { k: seven((j) => 0.5 / (j + 1)) };
}
for (const [i, name] of "d e k i t a cl N sh".split(" ").entries()) {
  const vowel = "e i a N".split(" ").includes(name);
  U.centres[name] = vowel ? 10 : 5;
  A.targets[name] = seven((j) => [
    ...Array.from({ length: 129 }, (_, n) => -n / 3 + Math.sin((n - i) * 0.16) * j),
    ...Array(5).fill(vowel ? 0.12 : 1),
    650,
    1500,
    3200,
    0.1,
    0.4,
    0.5,
    -36,
  ]);
  A.counts[name] = 7;
}
A.effects["after|i|k"] = {
  delta: seven(() => Array.from({ length: 141 }, (_, j) => (j === 135 ? 180 : j === 0 ? 1 : 0))),
};
const P = {
  base: [3, 0],
  modes: { pooled: { knots: Array.from({ length: 13 }, () => [3, 0]) } },
  inflections: {},
};
const rules = { version: 1, hop_ms: 10, U, A, P },
  unit = {
    height: 2,
    level: 3,
    logLength: Math.log(1.2),
    slope: 4,
    bow: 1,
    phraseMs: 1300,
    longMs: 700,
    shortMs: 140,
  };
const api = session(rules, unit);
test("The empty adapter mask is an exact identity for both pre-existing encoders", () => {
  const s = state(begin, go, { type: "ask", focus: 1 });
  const a = direct(s, rules, unit, ""),
    b = generate(s.text, rules);
  assert.deepEqual(encode132(a.frames), encode132(b.frames));
  assert.deepEqual(encode8(a.frames).bytes, encode8(b.frames).bytes);
  assert.ok(a.frames.every((row) => !row || (!row.shift && !row.db)));
  assert.throws(() => direct(s, rules, unit, "AU"));
  assert.throws(() => timebase({ ...unit, height: -1 }));
  assert.throws(() => direct({ ...s, focus: 5 }, rules, unit));
  assert.deepEqual(perform([begin, go], rules, unit), api.sequence([begin, go]));
});

test("Four parallel replies protect consonants, stops, punctuation and the dialogue clock", () => {
  const b = { ...begin, text: "できた、できたっけー？" };
  const [a, z, r, x] = four(api, b, 700, 1);
  assert.deepEqual(
    [a, z, r, x].map((e) => e.decision),
    ["speak", "speak", "speak", "settled"],
  );
  assert.deepEqual(r.output.names, ["で", "き", "た", "で", "き", "た", "っ", "けー"]);
  assert.ok(r.output.spans.includes(-140));
  assert.equal(r.output.spans.length, r.output.events.length - 2);
  assert.equal(r.output.info.mask, "UP");
  const i = r.output.events.find((e) => e.focusIndex === 1 && e.symbol === "i");
  assert.equal(i.hi - i.lo, 12);
  assert.equal(i.clear, 0);
  assert.ok(i.emphasis);
  const s = r.output.events.map((e) => [e.symbol, e.hi - e.lo]);
  for (const e of [a, z, r, x]) {
    e.output.events.forEach((v, k) => {
      if (["cl", "k", "d", "t", "_"].includes(v.symbol)) assert.deepEqual(s[k], [v.symbol, v.hi - v.lo]);
    });
    assert.deepEqual(
      e.output.frames.map((z) => z?.hz ?? null),
      trace(e.output).lanes.map((z) => z?.[0] ?? null),
    );
  }
  assert.equal(x.before.turn, 1);
});

test("A is opt-in. Memory-only has no DM02 coordinate, the left terms do.", () => {
  const s = state(begin, go, { type: "ask", focus: 1 });
  const nominal = direct(s, rules, unit),
    memory = direct(s, rules, unit, "UAP", true),
    all = direct(s, rules, unit, "UAP");
  const bytes = (q) => encode8(q.frames).bytes;
  assert.deepEqual(bytes(nominal), bytes(memory));
  assert.notDeepEqual(encode132(nominal.frames), encode132(memory.frames));
  assert.notDeepEqual(bytes(memory), bytes(all));
  assert.equal(all.info.changed, 1);
  for (const e of all.events) {
    if (e.symbol === "i") {
      tol(e.bodyMoves[1], 180);
      continue;
    }
    assert.deepEqual(nominal.frames.slice(e.lo, e.hi), all.frames.slice(e.lo, e.hi));
  }
});

test("Two distinct causes give the exact same first bytes and different continuations", () => {
  const [a, b, c, d] = twins(api, begin.text, unit.longMs);
  assert.notDeepEqual(a.before, b.before);
  assert.deepEqual(readPort(a.before), readPort(b.before));
  assert.equal(decision(c.before), "speak");
  assert.equal(decision(d.before), "hold");
  assert.notEqual(c.output.frames.length, d.output.frames.length);
  for (const route of ["dm", "fs"]) {
    const sounds = [a, b, c, d].map((e) => synth(e.output, route));
    const [j, k, l, m] = sounds;
    assert.deepEqual(j.bytes, k.bytes);
    assert.deepEqual(j.samples, k.samples);
    assert.notDeepEqual(l.bytes, m.bytes);
    assert.equal(j.samples.length, a.output.frames.length * 480);
    if (route === "dm") assert.deepEqual(compile(j.akina), j.bytes);
    const y = sounds.map((e) => e.samples),
      wav = sequence(y, volume(y));
    assert.ok(peak(j.samples) > 0);
    assert.equal(Buffer.from(wav).readUInt32LE(40), 2 * (y.reduce((n, e) => n + e.length, 0) + 43200));
    assert.throws(() => sequence(y, 1e30));
  }
});

test("Offline CLI rejects mismatches, Git and clobbering. Settling never delivers a second sound.", (t) => {
  const home = mkdtempSync(join(tmpdir(), "g-voice-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const f = (k) => join(home, k);
  const put = (k, x) => writeFileSync(f(k), JSON.stringify(x));
  const data = JSON.stringify(rules);
  const model = createHash("sha256").update(data).digest("hex");
  put("r", rules);
  put("s", { model, unit });
  put("e", [begin, go, ack, go]);
  const cmd = ["r", "s"].map(f).concat(["events", f("e")]);
  assert.deepEqual(execute([...cmd, f("out")]), {
    mode: "events",
    count: 1,
    mask: "UP",
    actions: ["begin", "say", "ack", "settled"],
  });
  assert.equal(JSON.parse(readFileSync(f("out/trace.json"))).takes.length, 1);
  assert.ok(existsSync(f("out/01.akina")));
  assert.ok(!existsSync(f("out/02-fs.wav")));
  assert.throws(() => execute([...cmd, f("out")]), /新しい/);
  mkdirSync(f("repo"));
  writeFileSync(f("repo/.git"), "test");
  assert.throws(() => execute([...cmd, f("repo/out")]), /Git/);
  put("s", { model: "bad", unit });
  assert.throws(() => execute([...cmd, f("bad")]), /組み合わせ/);
});
test("A one-use ending acts only on its own phrase and leaves the nine coordinates, timing and level intact", () => {
  const b = { ...begin, text: "できた、できた？" },
    edge = { type: "ending", group: 1, slope: -1 };
  const a = state(b),
    z = state(b, edge);
  assert.deepEqual(readPort(a), readPort(z));
  assert.deepEqual(state(b, edge, { ...edge, slope: null }), a);
  const scores = [a, z].map(api.plan);
  for (const e of scores[0].events)
    for (let i = e.lo; i < e.hi; i++) {
      const [left, right] = scores.map((s) => s.frames[i]);
      if (e.group !== 1) assert.deepEqual(left, right);
      else assert.deepEqual(left.row, right.row);
    }
  assert.notDeepEqual(scores[0].frames, scores[1].frames);
  assert.deepEqual(scores[0].spans, scores[1].spans);
  assert.deepEqual(api.sequence([b, edge, go]).state, api.sequence([b, go]).state);
  assert.deepEqual(api.sequence([b, edge, probe]).state, z);
  assert.throws(() => state(b, { ...edge, slope: -2 }));
  assert.throws(() => api.sequence([b, { ...edge, group: 2 }, go]));
  assert.throws(() => api.sequence([{ ...b, text: "きった", focus: 1 }, go]));
});
test("Direction overrides express lower and louder in one clause without rewriting the speaker", () => {
  const line = { ...begin, text: "できた、できた！", want: 0, arousal: 0, valence: 0 };
  const direction = { type: "delivery", group: 1, height: -1, level: 1 };
  const ref = state(line),
    chosen = state(line, direction);
  assert.deepEqual(drives(ref), drives(chosen));
  assert.deepEqual(
    state(line, { type: "delivery", group: 1, height: -1 }, { type: "delivery", group: 1, level: 1 }),
    chosen,
  );
  assert.deepEqual(state(line, direction, { ...direction, height: null, level: null }), ref);
  assert.deepEqual(api.sequence([line, direction, go]).state, api.sequence([line, go]).state);
  assert.deepEqual(api.sequence([line, direction, probe]).state, chosen);
  const a = api.plan(ref),
    b = api.plan(chosen);
  assert.deepEqual(a.spans, b.spans);
  for (const e of a.events)
    for (let i = e.lo; i < e.hi; i++) {
      const x = a.frames[i],
        y = b.frames[i];
      if (e.group !== 1) assert.deepEqual(x, y);
      else {
        tol(12 * Math.log2(y.hz / x.hz), -unit.height);
        tol(y.row[140] - x.row[140], unit.level);
        assert.deepEqual(x.row.slice(0, 140), y.row.slice(0, 140));
      }
    }
  assert.deepEqual(direct(chosen, rules, unit, "U").frames, a.frames);
  assert.throws(() => state(line, { ...direction, level: 1.01 }));
  assert.throws(() => state(line, { type: "delivery", group: 0 }));
  assert.throws(() => api.sequence([line, { ...direction, group: 2 }, go]));
  assert.deepEqual(state(line, direction, { type: "cancel" }).delivery, {});
});
test("The comparison focus never lands on an unpronounceable geminate stop", () => {
  assert.equal(middle(["き", "っ", "た"]), 0);
  assert.equal(middle(["き", "っ", "て", "よ"]), 2);
  assert.throws(() => middle(["っ"]));
});
test("Invert the two clocks together; an external event has no invented deadline", () => {
  const long = run([begin, go], c, () => ({ spans: [2600] })).state;
  const again = step(long, { type: "ask" }, c).state;
  assert.equal(horizon(again, c).ms, Math.ceil(140 * Math.log2(1.5)));
  assert.equal(horizon(long, c).ms, 700);
  for (const s of [
    fresh(),
    state(begin, go, ack),
    state(begin, go, { type: "busy" }),
    state({ ...begin, want: 0 }, go),
    state(begin, go, wait(700), go),
  ]) {
    assert.equal(horizon(s, c).ms, null);
    assert.notEqual(decision(step(s, wait(86400000), c).state), "speak");
  }
  for (const delay of [0, 0.01, 1, 12.8, 110, 699.9, 700, 800, 915])
    for (const volume of [0, 0.5, 0.500012, 0.662, 0.95, 1]) {
      const s = { ...step(long, wait(delay), c).state, load: volume };
      const next = horizon(s, c);
      const brute = Array.from({ length: 701 }, (_, n) => n).find(
        (n) => decision(step(s, wait(n), c).state) === "speak",
      );
      assert.equal(next.ms, brute);
    }
});
test("Delivered speech respects the clock. Previews are absent, including from gain.", () => {
  const e = [begin, go, wait(700), probe, go, ack, probe];
  const out = api.sequence(e);
  const timing = arrange(out.log);
  assert.deepEqual(
    timing.track.map((q) => q.take),
    [0, 2],
  );
  const [a, b] = timing.track;
  assert.equal(b.first - a.last, 700 * 48);
  assert.equal(timing.extraSamples, 0);
  const takes = out.log
    .filter((t) => t.output)
    .map((t) => (t.action === "probe" ? null : synth(t.output, "fs").samples));
  const rx = timeline(timing, takes);
  assert.equal(rx.wav.length, 44 + 2 * timing.samples);
  assert.deepEqual(rx.wav, sequence([takes[0], takes[2]], rx.gain, 500 * 48));
  const short = arrange(api.sequence([begin, go, { type: "ask" }, go]).log);
  assert.equal(short.extraSamples, 200 * 48);
  assert.throws(() => timeline(arrange(api.sequence([begin, probe]).log), []));
  assert.throws(() => timeline({ ...timing, samples: 181 * 48000 }, takes));
});

import { reach, nearest } from "../concepts/genesis/kokoro/reach.mjs";
test("Reachability in the relaxed state box: raw commands round-trip and incompatible requests are witnessed", () => {
  const options = [{}, { ending: true }, { delivery: true }, { ending: true, delivery: true }];
  for (const load of [0, 0.25, 0.5, 0.75, 1])
    for (const val of [0, 0.1, 0.7, 1])
      for (const echo of [0, 0.4, 0.9, 1])
        for (const doubt of [0, 0.25, 0.5, 1]) {
          const s = {
            ...fresh(),
            text: "あ",
            last: "あ",
            want: 1,
            contact: 1,
            arousal: val,
            load,
            echo,
            doubt,
            valence: val - 1,
            repair: val,
          };
          const typed = readPort(s);
          for (const opts of options) {
            const cmd = { ...typed };
            if (opts.delivery) {
              cmd.height = -1;
              cmd.level = 1;
            }
            if (opts.ending) cmd.slope = -0.8;
            const back = reach(cmd, { ...opts, speak: load <= 0.5 });
            assert.ok(back.possible, JSON.stringify({ s, opts, cmd, back }));
            for (const k of Object.keys(typed)) tol(cmd[k], back.actual[k]);
            const { length, ...partial } = cmd;
            assert.ok(reach(partial, { ...opts, speak: load <= 0.5 }).possible);
          }
        }
  const q = { height: 0, level: 0, bow: 0, slope: 0 };
  for (const bad of [
    { height: -0.4, level: 0.15 },
    { slope: -0.2 },
    { bow: 1.2 },
    { height: -0.6, level: -0.7 },
    { height: 0.9, level: -0.3 },
    { length: 0.1 },
    { length: -0.2, level: -0.4 },
  ])
    assert.equal(reach({ ...q, ...bad }).possible, false);
  assert.equal(reach({ ...q, level: 1 }, { delivery: true }).possible, true);
  assert.equal(reach({ ...q, slope: 0.7, length: -0.5 }, { ending: true }).possible, false);
  assert.throws(() => reach({ ...q, height: null }));
});

import { transplant, curve } from "../concepts/genesis/kokoro/transfer.mjs";
test("Projection minimises each normalised displacement on the polygon; transfer preserves the other clause", () => {
  for (const height of [-2, -0.2, 0.3, 1.1])
    for (const level of [-2, -0.7, 0.4, 1.8]) {
      const p = nearest({ height, level, slope: -0.2, bow: 1.1 });
      assert.ok(reach(p.fit).possible);
      for (let i = -5; i <= 10; i++)
        for (let j = -10; j <= 10; j++) {
          if (!reach({ height: i / 10, level: j / 10, slope: 0, bow: 1 }).possible) continue;
          assert.ok((height - i / 10) ** 2 + (level - j / 10) ** 2 + 0.05 + 1e-12 >= p.squared);
        }
    }
  const plan = api.plan(state({ ...begin, text: "できた、できた！", arousal: 0, valence: 0, want: 0 }));
  const wide = { height: -0.75, level: 1, slope: -0.5, bow: 1.1 };
  const knots = Array.from({ length: 13 }, (_, i) => curve(wide, i / 12));
  knots[3][1] += 1;
  knots[4][1] -= 1;
  const a = transplant(plan, { knots, wide }, unit);
  for (const [i, x] of a.entries()) {
    assert.deepEqual(x.frames.slice(0, x.info.transfer.lo), plan.frames.slice(0, x.info.transfer.lo));
    assert.deepEqual(x.events, plan.events);
    assert.deepEqual(x.spans, plan.spans);
    if (i === 0) assert.deepEqual(x.frames, plan.frames);
    for (const [j, r] of x.info.transfer.applied.entries())
      if (i === 3) {
        tol(r[0], knots[j][0]);
        tol(r[1], knots[j][1]);
      }
  }
  assert.notDeepEqual(a[2].frames, a[3].frames);
  assert.equal(
    reach({ height: 0.3, level: -0.23, slope: 1 - 1e-15, bow: 0.2, length: 1 - 1.6e-15 }).possible,
    true,
  );
});

import { script as movedEvents } from "../concepts/genesis/kokoro/transfer.mjs";
test("One four-number direction takes the measured broad contour back into ordinary speech exactly once", () => {
  const text = "できた、できた！";
  const wide = { height: -2.8, level: 4.5, slope: -3, bow: 2.2 };
  const knots = Array.from({ length: 13 }, (_, i) => curve(wide, i / 12));
  const [init, g] = movedEvents(text, 1, wide);
  const reference = transplant(api.plan(state(init)), { wide, knots }, unit)[2];
  const row = api.sequence([init, g, probe, go, wait(700), go]);
  assert.deepEqual(row.log[2].output.frames, reference.frames);
  assert.deepEqual(row.log[3].output.frames, reference.frames);
  for (const k of ["dm", "fs"]) {
    const x = synth(row.log[3].output, k),
      y = synth(reference, k);
    assert.deepEqual(x.bytes, y.bytes);
    assert.deepEqual(x.samples, y.samples);
  }
  assert.deepEqual(row.log[3].state, api.sequence([init, go]).state);
  assert.deepEqual(row.log.at(-1).output, api.sequence([init, go, wait(700), go]).log.at(-1).output);
  assert.deepEqual(state(init, g, { ...g, movement: null }), state(init));
  assert.deepEqual(state(init, g, { type: "cancel" }).intonation, {});
  assert.deepEqual(state(init, g, init).intonation, {});
  for (const conflict of [
    { type: "delivery", group: 1, level: 0 },
    { type: "ending", group: 1, slope: 0 },
  ]) {
    assert.throws(() => state(init, g, conflict));
    assert.throws(() => state(init, conflict, g));
  }
  for (const movement of [
    { ...wide, level: 64 },
    { ...wide, bow: Infinity },
    { ...wide, height: null },
    { height: 1 },
    [],
    {},
    undefined,
  ])
    assert.throws(() => state(init, { ...g, movement }));
  assert.throws(() => api.sequence([init, { ...g, group: 2 }, go]));
  assert.deepEqual(
    direct(state(init, g), rules, unit, "U").frames,
    direct(state(init), rules, unit, "U").frames,
  );
});
import { outcomes } from "../concepts/genesis/kokoro/stories.mjs";
test("Same prediction error can carry distinct values. Equal evaluation leaves a separate surprise effect.", () => {
  const legacy = outcomes(api, "できた！", { explicit: false });
  const cross = outcomes(api, "できた！");
  assert.deepEqual(legacy[0].output.frames, legacy[1].output.frames);
  assert.deepEqual(legacy[0].before, legacy[1].before);
  assert.deepEqual(
    cross.map((x) => x.before.arousal),
    [0, 0, 1, 1],
  );
  assert.deepEqual(
    cross.map((x) => x.before.valence),
    [1, -1, 1, -1],
  );
  for (const [i, take] of cross.entries()) {
    assert.deepEqual(take.output.spans, cross[0].output.spans);
    assert.equal(take.output.info.controls.level, Number(i >= 2));
    for (const [j, f] of take.output.frames.entries()) {
      if (!f) continue;
      const ref = cross[0].output.frames[j];
      assert.deepEqual(f.row.slice(0, 140), ref.row.slice(0, 140));
      tol(f.row[140] - ref.row[140], i >= 2 ? unit.level : 0);
      if (i >= 2) tol(f.shift - cross[i - 2].output.frames[j].shift, unit.height);
    }
  }
  for (const i of [2, 3]) assert.deepEqual(legacy[i].output, cross[i].output);
  const out = outcomes(session(rules, unit, "U"), "できた！");
  for (const y of out) assert.deepEqual(y.output.frames, out[0].output.frames);
  const same = outcomes(api, "できた！", { intensity: 0 });
  assert.deepEqual(same[0].output.frames, same[1].output.frames);
  for (const r of ["fs", "dm"]) {
    const enc = new Set(
      cross.map((t) => createHash("sha256").update(synth(t.output, r).bytes).digest("hex")),
    );
    assert.equal(enc.size, 4);
  }
  const q = { type: "result", text: "できた！", won: true, expected: 0.25, value: -0.5 };
  const t = state(q);
  assert.equal(t.arousal, 0.75);
  assert.equal(t.valence, -0.5);
  assert.deepEqual(t, state({ ...q, won: false, expected: 0.75 }));
  for (const value of [NaN, 1.1, -1.1, null]) assert.throws(() => state({ ...q, value }));
});
