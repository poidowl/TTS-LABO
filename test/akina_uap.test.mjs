import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unit, rules as model } from "./kokoro-fixture.mjs";
import { compile, compileScore, encode8, extract, inspectScore, render, HEADER } from "../concepts/akina/neon/score.mjs";
import { generate } from "../concepts/akina/neon/algebra.mjs";

const voice = { model, unit };
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const score = (body) => [HEADER, "UAP", body].join("\n");
const phrase = "SAY きいて、できた！";

// Frozen at Genesis 3c90748 with its own artificial test/kokoro-fixture.mjs,
// using generate, generate(params), planLine(direction) then encode8. No WAV,
// learned parameters, fitted voice, rule table hashes or perceptual verdicts.
const prior = [
  ["", 119, "5b0e9700416ca5231308bf440ab0934f55c05f22d24b143d39953b6c8dd1673f"],
  ["U speed=1.25\nP offset=2 contrast=0.75 gain=-3", 99,
    "1e18322c5f8002c924106ec3b4ee718be99e8be407a3877710d0828e5d352f20"],
  ["MIND want=.5 doubt=.5 arousal=.5 valence=-.4 focus=2", 119,
    "a65e1b5627b03e10fecad4f3e5144e68576d80995dd40da6c1ee6e2808b5406f"],
];

test("AKINA emits the pre-move Genesis DM02 bytes for plain, edited and directed kana", () => {
  for (const [controls, length, expected] of prior) {
    const { bytes, phrases: [p] } = compileScore(score(controls + "\n" + phrase), voice);
    assert.equal(hash(bytes), expected);
    assert.equal(inspectScore(bytes).length, length);
    assert.equal(p.events.at(-1).hi, length);
    assert.ok(p.events.some(e => e.contact_keys?.includes("after|i|k")));
    assert.deepEqual(compile(extract(bytes)), bytes);
  }
  assert.notEqual(hash(compile(HEADER + "\n" + phrase)), prior[0][2]);
});

test("A can devoice only the attested unaccented short vowel, U/P and MIND reset at SAY", () => {
  const v = structuredClone(voice);
  const { U, A } = v.model;
  U.centres.I = U.centres.i;
  A.targets.I = A.targets.i.map(row => row.map((x, i) => i === 129 ? 1 : x));
  A.counts.I = A.counts.i;
  A.variants["k|i|t"] = { enabled: true };
  const { bytes, phrases } = compileScore(score([
    "U speed=1.2", "P gain=-3", "MIND want=.5", "A variants=on", "SAY きた",
    "A variants=on", "SAY き'た", "A variants=on", "SAY きーた", "SAY きた",
  ].join("\n")), v);
  const rows = inspectScore(bytes);
  for (const [i, p] of phrases.entries()) {
    const vowel = p.events.find(e => e.spelling === "i");
    assert.equal(vowel.symbol, i === 0 ? "I" : "i");
    assert.equal(rows[p.start + vowel.lo].f0 === 0, i === 0);
  }
  assert.deepEqual(rows.slice(phrases.at(-1).start), inspectScore(compile(score("SAY きた"), voice)));
});

test("PLAY slices the completed source rows, including REST and repeated phrases", () => {
  const body = "REST 3\n" + phrase + "\nROW 300 -40 500 2100 2800 0 0 0";
  const source = inspectScore(compile(score(body), voice));
  const { bytes, play, phrases } = compileScore(score(body + "\nPLAY 122 123\nPLAY 1 28\nPLAY 4 7"), voice);
  assert.equal(phrases[0].start, 3);
  assert.deepEqual(play.map(p => p.at), [0, 1, 28]);
  assert.deepEqual(inspectScore(bytes), [source[122], ...source.slice(1, 28), ...source.slice(4, 7)]);
  assert.deepEqual(render(bytes).full, render(compile(extract(bytes))).full);
});

test("no fallthrough to the stock resolver, unused directives, nonfinite frames or silent octave wrap", () => {
  assert.throws(() => compile(score(phrase)), /rule table/);
  assert.throws(() => compile(HEADER + "\n" + phrase, voice), /UAP/);
  assert.throws(() => compile(score("MIND want=0\n" + phrase), { model }), /units/);
  for (const text of [
    "U speed=Infinity", "U speed=0", "A link=on", "A variants=maybe", "P offset=13",
    "P direction=invalid", "U offset=1", "P gain=0 gain=2", "MIND valence=2", "MIND focus=45",
    "MIND want=1\nREST 2", "UAP", "P __proto__=1", "ROW 200 -38 500 2000 3200 0 0 0.4",
  ]) assert.throws(() => compile(score(text + "\n" + phrase), voice), text);
  assert.throws(() => compile(score(phrase + "\nU speed=1"), voice), /Missing SAY/);
  assert.throws(() => compile(score("REST 1"), voice), /requires SAY/);
  const q = generate("い", model).frames.find(Boolean);
  const { bytes, audit } = encode8([{ ...q, hz: 450 }, { ...q, hz: 190 }]);
  assert.deepEqual(inspectScore(bytes).map(r => r.f0), [420, 215]);
  assert.deepEqual(audit.bounded, [0, 1]);
  assert.throws(() => encode8([{ ...q, hz: NaN }]));
  assert.throws(() => encode8([{ ...q, row: [] }]));
});

test("the lab can inspect the actual bounded gesture before quantization", () => {
  const row = Array(141).fill(0);
  row.splice(134, 7, 250, 1735.1, 3890, -0.1, 1.25, 0.3, -83.25);
  const { bytes, score, audit, rows } = encode8([{ row, hz: 212 }, null]);
  assert.deepEqual(audit.bounded, [0]);
  assert.deepEqual(rows[0], { f0: 215, driveDb: -83, f1: 260, f2: 1735.1, f3: 3800,
    nasal: 0, constr: 1, place: 0.3 });
  assert.notEqual(inspectScore(bytes)[0].f2, rows[0].f2);
  assert.equal(row[134], 250);
  assert.deepEqual(compile(score), bytes);
});

test("one AKINA CLI compiles, plays and replays saved rows with no private inputs", t => {
  const folder = mkdtempSync(join(tmpdir(), "akina-uap-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const put = (name, data) => writeFileSync(join(folder, name), data);
  const get = name => readFileSync(join(folder, name));
  const cli = fileURLToPath(new URL("../concepts/akina/akina.mjs", import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd: folder, stdio: "pipe" });
  put("rules", JSON.stringify(model));
  put("units", JSON.stringify({ model: hash(get("rules")), unit }));
  put("score", "# note\n" + score(prior[2][0] + "\n" + phrase));
  run("compile", "score", "take", "rules", "units");
  assert.equal(hash(get("take")), prior[2][2]);
  run("render", "take", "full.wav");
  assert.equal(get("full.wav").length, 44 + 119 * 480 * 2);
  run("extract", "take", "rows");
  run("compile", "rows", "again");
  assert.deepEqual(get("again"), get("take"));
  run("neon", "compile", "score", "compatible", "rules", "units");
  assert.deepEqual(get("compatible"), get("take"));
  assert.throws(() => run("compile", "score", "take", "rules", "units"));
  put("units", JSON.stringify({ model: "another table", unit }));
  assert.throws(() => run("compile", "score", "missing", "rules", "units"));
  assert.equal(existsSync(join(folder, "missing")), false);
});

test("compound kana keep their onset and nucleus together before holds and closures", async () => {
  const { kanaToMoras } = await import("../concepts/akina/neon/resolver.mjs");
  for (const [pair, phones] of [
    ["テャ", ["t", "y", "a"]], ["テュ", ["t", "y", "u"]], ["テョ", ["t", "y", "o"]],
    ["デャ", ["d", "y", "a"]], ["デュ", ["d", "y", "u"]], ["デョ", ["d", "y", "o"]],
    ["イェ", ["y", "e"]],
    ["キェ", ["k", "y", "e"]], ["ヂュ", ["j", "u"]], ["クァ", ["k", "w", "a"]],
    ["グォ", ["g", "w", "o"]], ["スィ", ["s", "i"]], ["ズィ", ["z", "i"]],
  ]) {
    const run = kanaToMoras(pair + "ーッ");
    assert.equal(run.length, 2);
    assert.deepEqual(run[0].syms, phones);
    assert.equal(run[0].long, true);
    assert.equal(run[1].type, "sokuon");
  }
  assert.equal(kanaToMoras("スイ").length, 2);
});

function squaredPulse(x, period) {
  let re = 0, im = 0, power = 0;
  for (let i = 0; i < x.length; i++) {
    const theta = 2 * Math.PI * i / period, p = x[i] ** 2;
    re += p * Math.cos(theta);
    im += p * Math.sin(theta);
    power += p;
  }
  assert.ok(power > 0);
  return { depth: 2 * Math.hypot(re, im) / power, power };
}

test("station overlap removes a hop clock in sustained frication, preserving short attacks", async () => {
  const { DM02_HOP, buildDm02FromGestures, decodeDm02, separateDm02 } =
    await import("../concepts/akina/neon/codec.mjs");
  const station = { announcer: true };
  for (const sym of ["p", "k", "t", "s", "sh", "ts", "h"]) {
    for (const ms of ["p", "k", "t"].includes(sym) ? [10, 20, 100] : [10, 20]) {
      const dm = buildDm02FromGestures([{ sym, ms }]);
      assert.deepEqual(decodeDm02(dm), decodeDm02(dm, station));
    }
  }
  for (const sym of ["s", "h", "sh", "ts"]) {
    const dm = buildDm02FromGestures([{ sym, ms: 1000 }]);
    const pulse = options => {
      const x = separateDm02(dm, options).stems.unv_ola;
      return squaredPulse(x.subarray(6 * DM02_HOP, x.length - 6 * DM02_HOP), DM02_HOP);
    };
    const before = pulse({}), after = pulse(station);
    assert.ok(before.depth > 0.2 && after.depth < 0.1, sym);
    assert.ok(Math.abs(10 * Math.log10(after.power / before.power)) < 0.2, sym);
  }
});

test("announcer retains the actual voice, release, timing and seven-track reconstruction", async () => {
  const { buildDm02FromGestures, decodeDm02 } = await import("../concepts/akina/neon/codec.mjs");
  const { instrument } = await import("../concepts/akina/neon/score.mjs");
  const bytes = buildDm02FromGestures("sh i d o sil k a z u h i ch i".split(" ").map(sym => ({ sym, ms: 80 })));
  const before = instrument({ bytes }), after = instrument({ bytes }, { announcer: true });
  assert.deepEqual(after.rows, before.rows);
  assert.deepEqual(after.full, decodeDm02(bytes, { announcer: true }));
  assert.deepEqual(before.full, decodeDm02(bytes));
  assert.equal(after.audit.clipSamples, 0);
  assert.ok(after.audit.maxErrorAfterLimiter < 1e-7);
  for (const path of ["vt_per", "vt_breath", "cloud_per", "vfric_rel", "air_noi", "cloud_noi"]) {
    assert.deepEqual(after.tracks[path], before.tracks[path], path);
    assert.ok(before.tracks[path].some(x => x !== 0), path);
  }
  {
    const path = "unv_ola";
    const a = before.tracks[path], b = after.tracks[path];
    assert.notDeepEqual(a, b);
    const energy = x => x.reduce((s, y) => s + y * y, 0);
    assert.ok(Math.abs(10 * Math.log10(energy(b) / energy(a))) < 0.5, path);
  }
});

test("station overlap keeps all five noise tracks independent of pitch, including after a rest", async () => {
  const { buildDm02Bytes, separateDm02, decodeDm02 } = await import("../concepts/akina/neon/codec.mjs");
  const options = { seed: 3, announcer: true };
  const row = { driveDb: -30, f1: 650, f2: 1500, f3: 3200, nasal: 0, constr: 0.4, place: 0.8 };
  function score(first, last) {
    return buildDm02Bytes([
      ...Array(18).fill({ ...row, f0: first }),
      ...Array(6).fill({ ...row, f0: first, driveDb: -45 }),
      ...Array(14).fill({ ...row, f0: 0, constr: 0.65 }),
      ...Array(24).fill({ f0: 0, driveDb: -96 }),
      ...Array(24).fill({ ...row, f0: last }),
    ]);
  }
  const a = separateDm02(score(240, 240), options);
  const b = separateDm02(score(360, 360), options);
  assert.notDeepEqual(a.stems.vt_per, b.stems.vt_per);
  for (const name of ["vt_breath", "cloud_noi", "air_noi", "vfric_rel", "unv_ola"]) {
    const track = a.stems[name];
    assert.ok(track.some(x => x !== 0), name);
    assert.equal(track.findIndex((x, i) => !Number.isFinite(x) || x !== b.stems[name][i]), -1, name);
  }
  assert.deepEqual(a.out.slice(0, 20 * 480), decodeDm02(score(240, 360), options).slice(0, 20 * 480));
});

test("a question after an exclamation selects rise without adding a pause", () => {
  const table = structuredClone(model);
  // Artificial ascending knots distinguish the two modes in this fixture only.
  table.P.modes.rise = { knots: table.P.modes.pooled.knots.map(([p, d], i) => [p + i / 12, d]) };
  const plan = (punctuation, options) => generate("きいて" + punctuation + "できた！", table, options);
  const question = plan("？");
  assert.equal(question.events.find(e => e.group === 0).mode, "rise");
  assert.equal(question.events.find(e => e.group === 1).mode, "pooled");
  for (const marks of ["！？", "?!", "!!?", "！?！", "。！？"]) {
    assert.deepEqual(plan(marks).events, question.events, marks);
    assert.deepEqual(encode8(plan(marks).frames).bytes, encode8(question.frames).bytes, marks);
  }
  assert.equal(plan("！！").events.find(e => e.group === 0).mode, "pooled");
  assert.equal(plan("！？", { direction: "pooled" }).events.find(e => e.group === 0).mode, "pooled");
  assert.deepEqual(generate("きいて！？", model).events, generate("きいて！", model).events);
});

test("question boundary acts after learned pitch, within its voiced vowel only", () => {
  const note = v => ({ v, vc:"-", t:12, pre:0, p:[3, 1, -1] });
  const table = { ...model, moraNotes: [note("a"), note("i")] };
  const run = (s, opts) => generate(s, table, opts);
  const plain = run("あい。"), asked = run("あい？");
  assert.deepEqual(run("あい?"), asked);
  assert.deepEqual(run("あい！"), plain);
  const last = asked.events.find(e => e.symbol === "i");
  assert.equal(last.symbol, "i");
  assert.deepEqual(asked.frames.slice(0,last.lo), plain.frames.slice(0,last.lo));
  assert.deepEqual(asked.frames.slice(last.hi), plain.frames.slice(last.hi));
  assert.deepEqual(asked.frames.map(f => f?.row), plain.frames.map(f => f?.row));
  assert.ok(asked.frames[last.hi-1].hz > asked.frames[last.lo].hz * 1.2);
  assert.deepEqual(run("あい?", {direction:"pooled"}), plain);
  const mixed = run("あ？い。");
  const a = mixed.events.find(e => e.symbol === "a");
  assert.ok(mixed.frames[a.hi - 1].hz > mixed.frames[a.lo].hz);
  const up = generate("あ？", {...model,moraNotes:[{...note("a"),p:[0,4,8]}]});
  assert.equal(up.frames.filter(Boolean).at(-1).hz, 220 * 2 ** (8 / 12));
});
