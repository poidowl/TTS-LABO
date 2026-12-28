import { test } from "node:test";
import assert from "node:assert/strict";
import { askRho, compareGreek, readVerbs } from "../concepts/genesis/cognition/socrates.mjs";
import { readDcc } from "../concepts/genesis/cognition/socrates_cli.mjs";

// Invented spellings and arbitrary labels to test mechanics independently of DCC.
const row = (word, movement = true) =>
  [word, "ρ", "verb: test", movement ? "Movement" : "Other"];
const rho = lab => lab.letters.find(x => x.letter === "ρ");

test("first form only, no examples, no normalized collisions", () => {
  const { kept, dropped } = readVerbs([
    row("ἄγω, ἐρῶ"), row("ἄρω"), row("ἅρω", false), row("τρέχω"), row("ῥέω"),
    row("ὍΣ"), ["ῥήτωρ", "", "noun", "Movement"],
  ]);
  assert.deepEqual(kept.map(x => x.key), ["αγω","οσ"]);
  assert.deepEqual(dropped, ["ἄρω","ἅρω","τρέχω","ῥέω"]);
});

test("ミ asks about a disagreement using spellings only", () => {
  assert.equal(askRho(["αγω"]), null);
  const q = askRho(["μακρο","αγω","χρη"]);
  assert.equal(q.key,"χρη");
  assert.deepEqual(q.predictions.map(p => p.y[0]), [0,1]);
});

test("all length-matched pairs, both kinds of ties and no unmatched questions", () => {
  const lab = compareGreek([row("ρα"), row("βω"), row("τρι",false), row("ρι",false), row("ξη",false)]);
  assert.equal(lab.verbs,5);
  assert.equal(lab.compared,4);
  assert.deepEqual(rho(lab), { letter: "ρ", wins: 1, ties: 2, losses: 1 });
  assert.equal(lab.p,5/6);
  assert.equal(lab.letters.length,24);
  assert.equal(lab.pairs[lab.probe].move, "ρα");
});

test("exact upper tail across two lengths agrees with hand enumeration", () => {
  // In each length one of three words is labelled. Rho hits with probability 1/3.
  // At least one hit occurs for 5 out of 9 assignments. Pairs within a length share a word.
  const lab = compareGreek([row("ρα"),row("βω",false),row("δη",false),
    row("αβγ"),row("δερ",false),row("θεζ",false)]);
  assert.equal(lab.atLeast,"5");
  assert.equal(lab.total,"9");
  assert.deepEqual(rho(lab), { letter: "ρ", wins: 2, losses: 1, ties: 1 });
});

test("abstentions and invalid or changed inputs cannot masquerade as evidence", () => {
  const lab = compareGreek([row("αω"),row("βω",false)]);
  assert.equal(lab.p,1);
  assert.equal(lab.probe,-1);
  assert.equal(lab.question,null);
  assert.throws(() => compareGreek([row("αω"),row("βγω",false)]), /length-matched/);
  assert.throws(() => readDcc(Buffer.from("new revision")), /SHA-256/);
});
