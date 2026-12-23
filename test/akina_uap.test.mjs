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
