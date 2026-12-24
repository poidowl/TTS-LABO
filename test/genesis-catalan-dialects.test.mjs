import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalanToParts, planCatalanParts, synthesizeCatalan } from "../concepts/genesis/kokoro/catalan.mjs";
import { demoModel } from "../concepts/genesis/shared/demo-model.mjs";
import { plan } from "../concepts/genesis/shared/languages.mjs";
import { neutral } from "../concepts/genesis/shared/profile.mjs";
import { speak } from "../concepts/genesis/shared/voice.mjs";

// Keep stress distinct from the open-vowel symbols E and O.
const phones = (word, dialect) => catalanToParts(word, { dialect })[0].run
  .map(e => (e.acc ? "ˈ" : "") + e.requested).join(" ");

test("western Catalan contrasts in final vowels, affricates, glides and codas", () => {
  for (const dialect of ["nord-occidental", "valencia"]) {
    assert.equal(phones("gelat", dialect), "jj e l ˈa t");
    assert.equal(phones("peix", dialect), "p ˈe y sh");
    assert.equal(phones("mare", dialect), "m ˈa r e");
    assert.equal(phones("mar", dialect), "m ˈa r");
  }
  assert.equal(phones("xarxa", "nord-occidental"), "ch ˈa r ch E");
  assert.equal(phones("vaca", "valencia"), "v ˈa k a");
  assert.equal(phones("casa", "nord-occidental"), "k ˈa z E");
  assert.equal(phones("casa", "valencia"), "k ˈa z a");
  assert.equal(phones("cantar", "nord-occidental"), "k a n t ˈa");
  assert.equal(phones("cantar", "valencia"), "k a n t ˈa r");
  assert.match(phones("pont", "valencia"), / n t$/);
});

test("northern raising, stressed Balearic schwa and Alghero rhotics", () => {
  assert.equal(phones("cançó", "septentrional"), "k @ n s ˈu");
  assert.equal(phones("gos", "septentrional"), "g ˈu s");
  assert.equal(phones("bosc", "septentrional"), "b ˈo s k");
  assert.equal(phones("terra", "balear"), "t ˈE rr @");
  assert.equal(phones("pera", "balear"), "p ˈ@ r @");
  assert.equal(phones("vida", "balear"), "v ˈi D @");
  assert.match(phones("pont", "balear"), / n t$/);
  assert.equal(phones("vida", "algueres"), "v ˈi r a");
  assert.equal(phones("porta", "algueres"), "p ˈO lc t a");
  assert.equal(phones("pare", "algueres"), "p ˈa r a");
});

test("shared speech keeps the regional phones and stress with an unchanged Central default", () => {
  const text = "La vida. Una pera i una cançó.";
  const voice = neutral(), plain = speak("ca", text, voice);
  assert.deepEqual(catalanToParts(text, { dialect: "central" }), catalanToParts(text));
  assert.deepEqual(speak("ca", text, voice, { dialect: "central" }), plain);
  for (const dialect of ["nord-occidental", "valencia", "septentrional", "balear", "algueres"]) {
    const parts = catalanToParts(text, { dialect });
    assert.ok(parts.every(p => p.dialect === dialect));
    const { bytes, trace } = speak("ca", text, voice, { dialect });
    assert.equal(trace.dialect, dialect);
    assert.deepEqual(trace.events.filter(e => e.phone !== "SIL").map(e => [e.phone, e.stress]),
      parts.flatMap(p => p.run.map(e => [e.requested, e.acc])));
    assert.equal(trace.clipped, 0);
    assert.equal(bytes.length, trace.frames * 960 + 44);
    assert.notDeepEqual(bytes, plain.bytes);
  }
});

test("shared CLI accepts a Catalan dialect and rejects invalid requests before writing", t => {
  const dir = mkdtempSync(join(tmpdir(), "ca-dialects-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (lang, dialect) => spawnSync(process.execPath, [
    "concepts/genesis/shared/cli.mjs", "--neutral", "--lang", lang, "--dialect", dialect,
    "--text", "Pera.", "--out", join(dir, "speech"),
  ], { encoding: "utf8" });
  for (const [lang, dialect] of [["ca", "unknown"], ["es", "balear"]]) {
    assert.throws(() => plan(lang, "Pera.", { dialect }), /dialect/i);
    const result = run(lang, dialect);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /dialect/i);
    assert.equal(existsSync(join(dir, "speech")), false);
  }
  const result = run("ca", "mallorquí");
  assert.equal(result.status, 0, result.stderr);
  const trace = JSON.parse(readFileSync(join(dir, "speech", "ca.json"), "utf8"));
  assert.equal(trace.dialect, "balear");
  assert.ok(trace.events.some(e => e.phone === "@" && e.stress));
});

test("yes/no question contours reach the last vowel and ignore overt wh questions", () => {
  for (const dialect of ["nord-occidental", "valencia", "septentrional", "balear", "algueres"]) {
    const { events, frames } = plan("ca", "Teniu mandarines?", { dialect });
    const vowels = events.filter(e => /^[aeiouEO@]$/.test(e.phone));
    const stress = vowels.findLast(v => v.stress);
    const at = v => frames[Math.floor((v.lo + v.hi) / 2)].hz;
    const end = frames[vowels.at(-1).hi - 1].hz;
    assert.ok(at(vowels.at(-3)) > at(stress), dialect);
    if (dialect === "valencia" || dialect === "septentrional") assert.ok(end > at(stress), dialect);
    else assert.ok(end < at(vowels.at(-3)), dialect);
    if (dialect === "balear" || dialect === "algueres") assert.ok(end < at(stress), dialect);
    for (const text of ["Quina hora és?", "Per què?", "Com estàs?", "Teniu mandarines."]) {
      assert.equal(catalanToParts(text, { dialect })[0].polar, false);
    }
    const parts = catalanToParts("Que teniu pa?", { dialect });
    const voice = demoModel();
    const generic = parts.map(p => ({ ...p, polar: false }));
    assert.deepEqual(planCatalanParts(parts, voice, { direction: "pooled" }),
      planCatalanParts(generic, voice, { direction: "pooled" }));
  }
});

test("the pair CLI preserves phonemic quality and stress separately and replays the API", t => {
  const dir = mkdtempSync(join(tmpdir(), "ca-pair-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = demoModel(), out = join(dir, "test.wav"), text = "Vida i pera.";
  writeFileSync(join(dir, "voice.laws.json"), JSON.stringify(model));
  const result = spawnSync(process.execPath, [
    "concepts/genesis/kokoro/catalan.mjs", "--pair", dir, "--text", text,
    "--out", out, "--dialect", "balear", "--speed", "0.9", "--print-phones",
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const [{segments}] = JSON.parse(result.stdout.split("\n")[0]);
  assert.ok(segments.some(e => e.phone === "@" && e.stress));
  assert.ok(segments.some(e => e.phone === "v"));
  const expected = synthesizeCatalan(text, model, { dialect: "balear", speed: 0.9 });
  assert.deepEqual(readFileSync(out), Buffer.from(expected.wavBytes));
});

test("pair report exposes proxy contacts and missing releases without rendering audio", t => {
  const dir = mkdtempSync(join(tmpdir(), "ca-report-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const model = demoModel(), rules = join(dir, "voice.laws.json");
  const pe = { ...structuredClone(model.A.stops.p), n: 3, mass: 3 };
  delete model.A.stops["p|e"];
  model.U.effects["before|r|a"] = { offset: -0.2 };
  model.A.pairs["r|a"] = 3;
  function report() {
    writeFileSync(rules, JSON.stringify(model));
    const res = spawnSync(process.execPath, [
      "concepts/genesis/kokoro/catalan.mjs", "--rules", rules,
      "--text", "Sara. Sis peres.", "--print-phones",
    ], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    assert.doesNotMatch(res.stdout, /"law"|"mass"|"offset"|"delta"/);
    return JSON.parse(res.stdout);
  }
  const [first, second] = report();
  const tap = first.rules.find(e => e.phone === "r");
  assert.equal(tap.next, "@");
  assert.equal(tap.lookup, "r|a");
  assert.equal(tap.basePairObserved, true);
  assert.ok(tap.timing.includes("before|r|a"));
  const release = part => part.rules.find(e => e.phone === "p");
  assert.deepEqual(release(second).stop, ["p"]);
  model.A.stops["p|e"] = pe;
  const updated = release(report()[1]);
  assert.deepEqual(updated.stop, ["p", "p|e"]);
  assert.equal(updated.hops, release(second).hops);
  assert.equal(updated.basePairObserved, false);
});
