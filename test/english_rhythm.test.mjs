import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { englishScore } from "../concepts/genesis/english/score.mjs";
import { speakEnglish } from "../concepts/genesis/english/speak.mjs";
import { plan } from "../concepts/genesis/shared/languages.mjs";
import { exampleSpeaker, speak } from "../concepts/genesis/shared/voice.mjs";

// A single measured stressed vowel, with a deliberately moving spectral slope.
function profile(key = "IH1", rhythm = { n: 6, medianMs: 200 }) {
  const rows = Array.from({length: 7}, (_, k) =>
    Array.from({length: 134}, (_, j) => j < 129 ? -20 + (k - 3) * Math.cos(j / 9) : 0.5));
  return {version: "en-1", phones: {[key]: {n: 6, rows, rhythm}}};
}
const lengths = score => score.events.map(e => e.hi - e.lo);
const line = "ship sheep";

test("Rhythm changes only the supported stress, after shrinkage and before rounding", () => {
  const rhythm = profile();
  const plain = englishScore(line);
  assert.deepEqual(lengths(plain), [8, 12, 8, 8, 12, 17, 8, 14]);
  assert.deepEqual(englishScore(line, {rhythm: profile("IH0")}), plain);
  const measured = englishScore(line, {rhythm});
  assert.deepEqual(lengths(measured), [8, 12, 10, 8, 12, 17, 8, 14]);
  assert.deepEqual(measured.events.filter(e => e.rhythm).map(e => e.rhythm),
    [{n: 6, medianMs: 200, baseMs: 100, factor: 1.3}]);
  const sparse = englishScore(line, {rhythm: profile("IH1", {n: 1, medianMs: 15})});
  assert.equal(sparse.events[2].rhythm.factor, 1 + (0.55 - 1) / 7);
  assert.equal(lengths(englishScore(line, {rhythm, focus: 0}))[2], 14);
  const fast = englishScore(line, {rhythm, speed: 1.25, pauses: [{after: 0, ms: 250}]});
  assert.deepEqual(lengths(fast), [8, 10, 10, 6, 25, 10, 14, 6, 14]);
});

test("Full laws and movement leave timing opt-in on both English paths", () => {
  const laws = profile();
  const plain = englishScore(line);
  assert.deepEqual(lengths(englishScore(line, {laws})), lengths(plain));
  const moved = englishScore(line, {movement: laws});
  assert.deepEqual(moved.events, plain.events);
  assert.notDeepEqual(moved.frames, plain.frames);
  const options = {rhythm: laws, movement: laws};
  const timed = englishScore(line, {rhythm: laws, pitch: 220});
  const combined = englishScore(line, {...options, pitch: 220});
  const shared = plan("en", line, options);
  assert.deepEqual(shared.frames, combined.frames);
  assert.deepEqual(shared.events[2].rhythm, timed.events[2].rhythm);
  assert.deepEqual(combined.events, timed.events);
  assert.deepEqual(combined.frames.map(f => f?.hz), timed.frames.map(f => f?.hz));
  assert.notDeepEqual(shared.frames, timed.frames);
  const {profile: speaker} = exampleSpeaker();
  const withMotion = speak("en", line, speaker, options);
  const clockOnly = speak("en", line, speaker, {rhythm: laws});
  assert.deepEqual(withMotion.trace.events, clockOnly.trace.events);
  assert.notDeepEqual(withMotion.bytes, clockOnly.bytes);
});

test("Missing, conflicting and invalid measurements never fall back silently", () => {
  const noRhythm = profile();
  delete noRhythm.phones.IH1.rhythm;
  for (const score of [englishScore, (text, options) => plan("en", text, options)]) {
    assert.throws(() => score(line, {rhythm: noRhythm}), /No measured English rhythm/);
    assert.throws(() => score(line, {laws: profile(), movement: profile()}), /Choose/);
    assert.throws(() => score(line, {movement: {version: "ja"}}), /en-1/);
    for (const data of [null, {n: 7, medianMs: 50}, {n: 0, medianMs: 60},
      {n: 1, medianMs: 14}, {n: 1, medianMs: 451}, {n: 1, medianMs: NaN}]) {
      assert.throws(() => score(line, {rhythm: profile("IH0", data)}), /Invalid English rhythm IH0/);
    }
  }
  for (const lang of ["ja", "es", "ca"])
    for (const key of ["rhythm", "movement"])
      assert.throws(() => plan(lang, undefined, {[key]: profile()}), /--lang en/);
});

test("Both CLIs apply the supplied tables and reject invalid combinations before output", t => {
  const tmp = mkdtempSync(join(tmpdir(), "english-rhythm-"));
  t.after(() => rmSync(tmp, {recursive: true, force: true}));
  const run = (entry, ...args) => spawnSync(process.execPath,
    [fileURLToPath(new URL("../concepts/genesis/" + entry + "/cli.mjs", import.meta.url)), ...args],
    {cwd: tmp, encoding: "utf8"});
  const data = profile(), options = {rhythm: data, movement: data};
  writeFileSync(join(tmp, "table.json"), JSON.stringify(data));
  const flags = ["--rhythm", "table.json", "--movement", "table.json"];
  const a = run("english", line, ...flags, "--fs01", "line.koe");
  assert.equal(a.status, 0, a.stderr);
  assert.deepEqual(readFileSync(join(tmp, "line.koe")), Buffer.from(speakEnglish(line, options).fs01));
  const b = run("shared", "--demo", "--lang", "en", "--text", line, ...flags, "--out", "demo");
  assert.equal(b.status, 0, b.stderr);
  const expected = speak("en", line, exampleSpeaker().profile, options);
  assert.deepEqual(readFileSync(join(tmp, "demo", "en.wav")), Buffer.from(expected.bytes));
  const c = run("english", line, ...flags, "--laws", "table.json", "--wav", "bad.wav");
  assert.notEqual(c.status, 0);
  assert.match(c.stderr, /Choose/);
  const d = run("shared", "--neutral", "--lang", "ja", ...flags, "--out", "bad");
  assert.notEqual(d.status, 0);
  assert.match(d.stderr, /--lang en/);
  for (const name of ["bad", "bad.wav"]) assert.equal(existsSync(join(tmp, name)), false);
});

test("Relative rhythm fits measured phones inside each phrase without moving pauses", () => {
  const rhythm = profile("IH1", {n:6, medianMs:15});
  Object.assign(rhythm.phones, profile("IY1", {n:6, medianMs:400}).phones);
  const text = "Ship sheep. Sheep ship ship.";
  const options = {speed:1.55, pauses:[{after:1,ms:250}]};
  const a = englishScore(text,options), b = englishScore(text,{...options,rhythm,keepTempo:true});
  assert.notDeepEqual(lengths(a),lengths(b));
  assert.equal(a.frames.length,b.frames.length);
  assert.deepEqual(a.phrases,b.phrases);
  b.events.forEach((e,i) => {
    const old = a.events[i];
    if (!e.rhythm) assert.equal(e.hi-e.lo,old.hi-old.lo);
    if (e.phone==="SIL") assert.deepEqual(e,old);
    else {
      assert.ok(e.hi-e.lo>=3);
      assert.equal(e.hz.length,e.hi-e.lo);
      const word = b.words[e.wordIndex];
      assert.ok(word.lo<=e.lo && word.hi>=e.hi);
    }
    assert.equal(e.lo,b.events[i-1]?.hi ?? 0);
  });
  assert.throws(()=>englishScore(line,{keepTempo:true}),/requires measured rhythm/);
});
