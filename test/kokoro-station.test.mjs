import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { rules, unit } from "./kokoro-fixture.mjs";
import { generate, encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { compileLine } from "../concepts/genesis/kokoro/station-score.mjs";
import { loadPrivate, renderLine } from "../concepts/genesis/kokoro/runtime.mjs";
import { perform, direct } from "../concepts/genesis/kokoro/voice.mjs";
import { proof } from "../concepts/genesis/kokoro/station-probe.mjs";
import render from "../concepts/genesis/on_air/render-connected.cjs";

const model = structuredClone(rules);
for (const [s, like] of [
  ["ky", "k"],
  ["o", "e"],
  ["u", "a"],
  ["s", "sh"],
  ["h", "sh"],
]) {
  model.U.centres[s] = model.U.centres[like];
  model.A.targets[s] = model.A.targets[like];
  model.A.counts[s] = model.A.counts[like];
}
const voice = { model, unit };
const read = { text: "きって、きょーーと。", moras: ["キ", "ッ", "テ", "キョ", "ー", "ー", "ト"] };
const runtime = fileURLToPath(new URL("../concepts/genesis/kokoro/runtime.mjs", import.meta.url));
const spans = ({ marks }) =>
  marks.map(({ from, to, start, cEnd, centre, end }) => [from, to, start, cEnd, centre, end]);
const hash = (data) => createHash("sha256").update(data).digest("hex");

test("Rust source positions, two independent holds, closure and real pause in the same score", () => {
  const line = renderLine(read, voice);
  assert.deepEqual(spans(line), [
    [0, 3, 8, 13, 18, 23],
    [3, 6, 23, 23, 25, 28],
    [6, 9, 28, 33, 38, 43],
    [12, 18, 57, 62, 67, 72],
    [18, 21, 72, 72, 77, 82],
    [21, 24, 82, 82, 87, 92],
    [24, 27, 92, 97, 102, 107],
  ]);
  assert.deepEqual(line.gaps, [
    [0, 8],
    [43, 57],
    [107, 119],
  ]);
  assert.equal(line.pcm.length, 119 * 480);
  assert.deepEqual(line.fs01, Buffer.from(encode132(generate(read.text, model).frames)));
  assert.deepEqual(line.pcm, render(line.fs01));
  assert.ok(line.pcm.subarray(44 * 480, 56 * 480).every((x) => x === 0));
  assert.ok(line.score.frames.every((f) => !f || (!f.db && !f.shift)));
  for (const [a, b] of [
    [8, 13],
    [28, 33],
    [57, 62],
    [92, 97],
  ]) {
    assert.ok(line.pcm.subarray((a + 1) * 480, (b - 1) * 480).some((x) => Math.abs(x) > 1e-6));
  }
});
test("Only explicit intention, heard once. Compare to the original dialogue planner, including focus after holds", () => {
  const direction = { want: 1, doubt: 1, arousal: 0.2, valence: -0.75, focus: 6 };
  const line = renderLine({ ...read, direction }, voice);
  const ref = perform(
    [{ type: "begin", text: read.text, ...direction, focus: 4 }, { type: "try" }],
    model,
    unit,
  );
  assert.equal(ref.log.at(-1).action, "say");
  assert.deepEqual(line.score, ref.log.at(-1).output);
  assert.deepEqual(line.score, direct(line.state, model, unit));
  assert.deepEqual(line.fs01, Buffer.from(encode132(ref.log.at(-1).output.frames)));
  assert.deepEqual(line.pcm, render(line.fs01));
  const flat = renderLine(read, voice);
  assert.notDeepEqual(line.fs01, flat.fs01);
  assert.notEqual(hash(line.pcm), hash(flat.pcm));
  assert.equal(line.marks.length, read.moras.length);
  assert.deepEqual(
    line.marks.map((m) => m.cEnd - m.start),
    flat.marks.map((m) => m.cEnd - m.start),
  );
  assert.equal(line.marks[1].end - line.marks[1].start, 5);
  assert.deepEqual(
    line.marks.slice(3, 6).map((m) => m.end - m.cEnd),
    [12, 12, 12],
  );
  assert.equal(line.marks[3].start - line.marks[2].end, 14);
  assert.deepEqual(
    line.score.events.filter((e) => e.emphasis).map((e) => e.kana),
    ["と"],
  );
  assert.deepEqual(renderLine(read, voice).pcm, flat.pcm);
});
test("Question and punctuation keep their source positions, short onset and nasal survive", () => {
  const short = structuredClone(model);
  short.U.centres.d = 2;
  const line = compileLine(
    { text: "　でん… きょう？", moras: ["デ", "ン", "キョ", "ウ"] },
    { model: short, unit },
  );
  assert.deepEqual(
    line.marks.map((m) => [m.from, m.to]),
    [
      [3, 6],
      [6, 9],
      [13, 19],
      [19, 22],
    ],
  );
  assert.equal(line.marks[0].cEnd - line.marks[0].start, 2);
  assert.equal(line.marks[1].cEnd, line.marks[1].start);
  assert.equal(line.marks[2].start - line.marks[1].end, 70);
  assert.equal(line.score.events.at(-2).spelling, "u");
  const joined = compileLine({ text: "きょー", moras: ["キョ", "ー"] }, voice);
  assert.equal(joined.score.events.at(-2).spelling, "o");
});
test("Reject partial, reordered, aliased, invented and unsupported requests as a whole", () => {
  for (const r of [
    { moras: ["キ", "ッ", "テ", "キョ", "ー", "ー", "テ"] },
    { moras: read.moras.slice(0, -1) },
    { moras: ["キ", "ッ", "テ", "キ", "ョ", "ー", "ー", "ト"] },
    { text: "きって。きょーーと、あ" },
    { text: "ふぁ", moras: ["ファ"] },
    { text: "っっ", moras: ["ッ", "ッ"] },
    { text: "んー", moras: ["ン", "ー"] },
    { text: "あ#い", moras: ["ア", "イ"] },
    { text: "。", moras: [] },
    { speaker: 0 },
    { events: [] },
    { direction: { focus: 4 } },
    { direction: { focus: 1 } },
    { direction: { focus: 8 } },
    { direction: { want: null } },
    { direction: { want: 1.5 } },
    { direction: { valence: -1.1 } },
    { direction: { type: "ask" } },
    { direction: { text: "あ" } },
    { direction: [] },
    { text: "あ".repeat(310), moras: Array(310).fill("ア") },
  ])
    assert.throws(() => compileLine({ ...read, ...r }, voice));
});
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "test-station-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (f, data) => {
    writeFileSync(join(dir, f), data);
    return hash(data);
  };
  const laws = put("voice.laws.json", JSON.stringify(model));
  const units = put("units.json", JSON.stringify({ model: laws, unit }));
  const env = { KOKORO_DIR: dir, KOKORO_LAWS_SHA256: laws, KOKORO_UNITS_SHA256: units };
  const cli = (input = JSON.stringify(read), args = [], overrides = {}) =>
    spawnSync(process.execPath, [runtime, ...args], {
      input,
      env: { ...env, ...overrides },
      cwd: dir,
      maxBuffer: 6000000,
      timeout: 10000,
    });
  return { dir, env, cli, put };
}
test("KKR1 stdin through Float32LE stdout matches station CLI sample for sample, with and without sieve", (t) => {
  const { dir, env, cli, put } = fixture(t);
  const vec = (n) => Array(16).fill(n);
  const sieve = {
    format: "nukumi-sieve-1",
    center: vec(0),
    contour: vec(-18),
    axes: [vec(0)],
    bounds: [[0], [0]],
    tolerance: vec(1),
  };
  put("model.json", JSON.stringify(sieve));
  const bodies = [];
  for (const selected of [false, true]) {
    const out = cli(undefined, selected ? ["--sieve", "model.json"] : []);
    assert.equal(out.status, 0, out.stderr.toString());
    const { stdout: b } = out;
    const line = renderLine(read, loadPrivate(env), selected ? sieve : undefined);
    assert.equal(b.toString("ascii", 0, 4), "KKR1");
    assert.equal(b.readUInt32LE(4), 7);
    assert.equal(b.readUInt32LE(8), line.score.frames.length);
    assert.deepEqual(
      Array.from({ length: 42 }, (_, i) => b.readUInt32LE(12 + 4 * i)),
      spans(line).flat(),
    );
    const body = b.subarray(12 + 24 * 7);
    assert.equal(body.length, 4 * 480 * line.score.frames.length);
    const file = fileURLToPath(new URL("../concepts/genesis/on_air/render-connected.cjs", import.meta.url));
    const raw = spawnSync(process.execPath, [file, ...(selected ? ["model.json"] : [])], {
      input: line.fs01,
      cwd: dir,
    });
    assert.equal(raw.status, 0);
    assert.deepEqual(body, raw.stdout);
    bodies.push(hash(body));
  }
  assert.notEqual(bodies[0], bodies[1]);
});
test("Corrupt pins, scales, sieve and malformed input fail without partial audio or private diagnostics", (t) => {
  const { env, cli, put } = fixture(t);
  const bad = (...args) => {
    const { status, stderr, stdout } = cli(...args);
    assert.equal(status, 1);
    assert.equal(stdout.length, 0);
    assert.match(stderr.toString(), /^Kokoro rejected: (input|voice|sieve|render)\n$/);
  };
  bad("incomplete");
  bad(" ".repeat(16385) + JSON.stringify(read));
  bad(JSON.stringify({ ...read, moras: ["ア"] }));
  bad(undefined, [], { KOKORO_LAWS_SHA256: "0".repeat(64) });
  bad(undefined, [], { KOKORO_UNITS_SHA256: "0".repeat(64) });
  bad(undefined, [], { KOKORO_DIR: "." });
  put("model.json", "null");
  bad(undefined, ["--sieve", "model.json"]);
  const changed = put(
    "units.json",
    JSON.stringify({ model: env.KOKORO_LAWS_SHA256, unit: { ...unit, level: 0 } }),
  );
  bad();
  assert.equal(loadPrivate({ ...env, KOKORO_UNITS_SHA256: changed }).unit.level, 0);
  const swapped = put("units.json", JSON.stringify({ model: "0".repeat(64), unit }));
  bad(undefined, [], { KOKORO_UNITS_SHA256: swapped });
});

test("Expressive closure runs, including initial, final and before a comma, are real measured cl events", () => {
  for (const [text, moras] of [
    ["あっっけ", ["ア", "ッ", "ッ", "ケ"]],
    ["あっ", ["ア", "ッ"]],
    ["あっ、け", ["ア", "ッ", "ケ"]],
    ["っって", ["ッ", "ッ", "テ"]],
    ["あっっあーー", ["ア", "ッ", "ッ", "ア", "ー", "ー"]],
  ]) {
    const line = compileLine({ text, moras }, voice);
    assert.equal(line.marks.length, moras.length);
    const stops = line.score.events.filter((e) => e.symbol === "cl");
    assert.equal(stops.length, moras.filter((x) => x === "ッ").length);
    for (const m of line.marks.filter((x) => x.name === "ッ")) {
      assert.ok(stops.some((e) => e.lo === m.start && e.hi === m.end));
      assert.equal(m.end - m.start, model.U.centres.cl);
    }
    const proofData = proof(text, voice);
    assert.equal(proofData.before_fs01, proofData.fs01);
    assert.equal(proofData.before_pcm_f32, proofData.pcm_f32);
    assert.equal(proofData.marks.length, moras.length);
    assert.deepEqual(
      proofData.moras.map((s) => s.replace(/[ぁ-ゖ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 96))),
      moras,
    );
    assert.deepEqual(
      proofData.marks,
      line.marks.map(({ start, centre, end }) => [start, centre, end]),
    );
  }
  assert.throws(() => generate("あっ", model));
  const absent = structuredClone(model);
  delete absent.A.targets.cl;
  assert.throws(() => compileLine({ text: "あっ", moras: ["ア", "ッ"] }, { model: absent, unit }));
});
test("Use a real glide if the compound is absent. All onset segments belong to one mora", () => {
  const model2 = structuredClone(model);
  model2.A.memory.glide = { k: Array(7).fill(0) };
  for (const s of ["m", "y"]) {
    model2.U.centres[s] = s === "y" ? 2 : 3;
    model2.A.targets[s] = model2.A.targets.d;
    model2.A.counts[s] = 7;
  }
  const input = { text: "みゅーー", moras: ["ミュ", "ー", "ー"] };
  const line = compileLine(input, { model: model2, unit });
  assert.deepEqual(
    line.score.events.map((e) => e.symbol),
    ["_", "m", "y", "u", "_"],
  );
  assert.equal(line.marks[0].cEnd - line.marks[0].start, 5);
  assert.deepEqual(line.score.names, ["みゅーー"]);
  assert.deepEqual(proof(input.text, { model: model2, unit }).moras, ["みゅ", "ー", "ー"]);
  delete model2.A.targets.y;
  assert.throws(() => compileLine(input, { model: model2, unit }));
});

test("A linked local voice directory cannot cause a successful exit with empty stdout", (t) => {
  const { dir, env, cli } = fixture(t);
  const target = join(dir, "entry.mjs");
  symlinkSync(runtime, target);
  const fromLink = spawnSync(process.execPath, [target], {
    input: JSON.stringify(read),
    env,
    cwd: dir,
    timeout: 10000,
  });
  const normal = cli();
  assert.equal(fromLink.status, 0);
  assert.ok(fromLink.stdout.length > 12);
  assert.deepEqual(fromLink.stdout, normal.stdout);
});

test("a directed line uses one AKINA plan for DM02, motion, captions and the real station packet", async (t) => {
  const { env, cli } = fixture(t);
  const { compile, extract, instrument, render: listen } = await import("../concepts/akina/neon/score.mjs");
  const turn = { ...read, direction: { want: 0.5, valence: -0.5, focus: 6 } };
  const line = renderLine(turn, loadPrivate(env), undefined, "dm02");
  assert.ok(!("fs01" in line));
  assert.deepEqual(compile(extract(line.dm02)), line.dm02);
  // After a held vowel the sixth station index is the fourth phrase index.
  const text = ["AKINA NEON 1", "UAP", "MIND want=.5 valence=-.5 focus=4", "SAY " + read.text];
  const expected = compile(text.join("\n"), voice);
  assert.deepEqual(line.dm02, expected);
  assert.deepEqual(line.pcm, instrument({ bytes: expected }, { announcer: true }).full);
  assert.notDeepEqual(line.pcm, listen(expected).full);
  assert.notDeepEqual(line.dm02, compileLine(read, voice, "dm02").dm02);
  const result = cli(JSON.stringify(turn), ["--dm02"]);
  assert.equal(result.status, 0);
  const b = result.stdout;
  assert.equal(b.toString("ascii", 0, 4), "KKR1");
  assert.equal(b.readUInt32LE(4), read.moras.length);
  assert.equal(b.readUInt32LE(8), line.score.frames.length);
  assert.deepEqual(Array.from({ length: 42 }, (_, i) => b.readUInt32LE(12 + 4 * i)), spans(line).flat());
  const data = Buffer.alloc(4 * line.pcm.length);
  line.pcm.forEach((v, i) => data.writeFloatLE(v, i * 4));
  assert.deepEqual(b.subarray(12 + 24 * read.moras.length), data);
  const witness = proof(read.text, voice, undefined, "dm02");
  assert.equal(witness.before_dm02, witness.dm02);
  assert.equal(witness.before_pcm_f32, witness.pcm_f32);
  assert.ok(!("fs01" in witness));
  assert.throws(() => renderLine(read, voice, {}, "dm02"));
  assert.throws(() => compileLine(read, voice, "unknown"));
  for (const [input, args] of [
    [undefined, ["--dm02", "--sieve", "model.json"]],
    [JSON.stringify({ ...read, moras: ["ア"] }), ["--dm02"]],
    [JSON.stringify({ text: "あふぁい", moras: ["ア", "ファ", "イ"] }), ["--dm02"]],
  ]) {
    const bad = cli(input, args);
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout.length, 0);
    assert.match(bad.stderr.toString(), /^Kokoro rejected: (sieve|render)\n$/);
  }
});

test("station loanword pairs share one onset and preserve exact phones and byte spans", () => {
  const table = structuredClone(model);
  table.A.memory.glide = table.A.memory.stop;
  for (const symbol of ["g", "n", "m", "r", "b", "p", "j", "z", "w", "y"]) {
    for (const bag of [table.U.centres, table.A.targets, table.A.counts]) bag[symbol] = bag.d;
  }
  const v = { model: table, unit };
  for (const [row, onsets, vowels] of [
    ["キギニヒミリビピ", ["ky", "g y", "n y", "h y", "m y", "r y", "b y", "p y"], [["ェ", "e"]]],
    ["ヂ", ["j"], [["ャ", "a"], ["ュ", "u"], ["ェ", "e"], ["ョ", "o"]]],
    ["クグ", ["k w", "g w"], [["ァ", "a"], ["ィ", "i"], ["ェ", "e"], ["ォ", "o"]]],
    ["スズ", ["s", "z"], [["ィ", "i"]]],
  ]) {
    for (const [i, head] of [...row].entries()) for (const [tail, vowel] of vowels) {
      const pair = head + tail;
      const input = { text: "あっ、" + pair + "ー", moras: ["ア", "ッ", pair, "ー"] };
      const line = compileLine(input, v, "dm02");
      assert.deepEqual(line.marks.map(m => m.name), input.moras);
      const m = line.marks[2];
      assert.deepEqual([m.from, m.to, m.end], [9, 15, line.marks[3].start]);
      const phones = line.score.events.filter(e => e.group === 1);
      assert.deepEqual(phones.map(e => e.symbol), [...onsets[i].split(" "), vowel]);
      assert.equal(m.start, phones[0].lo);
      assert.equal(m.cEnd, phones.at(-1).lo);
    }
  }
  const input = { text: "くぁ", moras: ["クァ"] };
  assert.throws(() => compileLine({ ...input, moras: ["ク", "ァ"] }, v, "dm02"));
  delete table.A.targets.w;
  assert.throws(() => compileLine(input, v, "dm02"));
});

test("mixed question marks preserve the station clock and original UTF-8 spans", () => {
  const table = structuredClone(model);
  table.P.modes.rise = { knots: table.P.modes.pooled.knots.map(([p, d], i) => [p + i / 12, d]) };
  const line = (punct, format) => renderLine(
    { text: "えっ" + punct + "きいて", moras: ["エ", "ッ", "キ", "イ", "テ"] },
    { model: table, unit }, undefined, format,
  );
  for (const format of ["dm02", "fs01"]) {
    const ref = line("？", format);
    const mixed = line("！？", format);
    assert.deepEqual(mixed[format], ref[format]);
    assert.deepEqual(mixed.pcm, ref.pcm);
    assert.deepEqual(spans(mixed), spans(ref).map(([a, b, ...ticks], i) =>
      i < 2 ? [a, b, ...ticks] : [a + 3, b + 3, ...ticks]));
    assert.notDeepEqual(mixed[format], line("！", format)[format]);
  }
});

test("FS01 removes false voicing only at supported fricative boundaries and keeps the station clock", () => {
  const m = structuredClone(model);
  for (let j = 0; j < 3; j++) m.A.targets.sh[j].fill(0.35, 129, 134);
  const req = { text: "さし、しっしあっさ、た", moras: [..."サシシッシアッサタ"] };
  const old = renderLine(req, { model: m, unit });
  const dm = renderLine(req, { model: m, unit }, undefined, "dm02");
  m.A.pairs = { "#|s": 1, "#|sh": 1, "cl|sh": 1, "cl|s": 1, "a|sh": 1 };
  const v = { model: m, unit };
  const snapshot = structuredClone(m);
  const line = renderLine(req, v);
  const ranges = [0, 2, 4].map((idx) => line.marks[idx]);
  const inside = (i) => ranges.some(({ start, cEnd }) => i >= start && i < cEnd);
  assert.deepEqual(line.marks, old.marks);
  assert.deepEqual(line.score.events, compileLine(req, v, "dm02").score.events);
  assert.deepEqual(renderLine(req, v, undefined, "dm02").pcm, dm.pcm);
  assert.notDeepEqual(line.pcm, old.pcm);
  for (let i = 0; i < line.score.frames.length; i++) {
    const at = 16 + 132 * i;
    assert.equal(line.fricativeFrames.has(i), inside(i));
    if (inside(i)) {
      const frame = line.score.frames[i], original = old.score.frames[i];
      assert.equal(frame.hz, original.hz);
      assert.deepEqual(frame.row.slice(134), original.row.slice(134));
      assert.ok(line.fs01.subarray(at, at + 96).every((x) => !x));
      assert.ok(line.fs01.subarray(at + 96, at + 132).some(Boolean));
    } else {
      assert.deepEqual(line.fs01.subarray(at, at + 132), old.fs01.subarray(at, at + 132));
    }
  }
  for (const { start } of ranges) {
    const offset = 16 + 132 * start;
    assert.ok(old.fs01.subarray(offset, offset + 96).some(Boolean));
  }
  const p = proof(req.text, v);
  assert.equal(p.before_fs01, p.fs01);
  assert.equal(p.before_pcm_f32, p.pcm_f32);
  assert.equal(p.fs01, line.fs01.toString("base64"));
  assert.deepEqual(m, snapshot);
  m.A.targets.sh[3][129] = 0.4;
  assert.equal(compileLine(req, v).fricativeFrames.size, 0);
});
