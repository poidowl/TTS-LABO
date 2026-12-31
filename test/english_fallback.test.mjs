import test from "node:test";
import assert from "node:assert/strict";
import { readEnglish } from "../concepts/genesis/english/words.mjs";

function guesses(examples) {
  for (const [word, target] of Object.entries(examples)) {
    const [row] = readEnglish(word);
    assert.equal(row.source, "guess", word);
    assert.equal(row.phones.join(" "), target, word);
  }
}

test("Stress moves in derived words while inflections keep the stem", () => {
  guesses({
    compute: "K AH0 M P Y UW1 T",
    computer: "K AH0 M P Y UW1 T ER0",
    computing: "K AH0 M P Y UW1 T IH0 NG",
    computed: "K AH0 M P Y UW1 T IH0 D",
    computation: "K AA2 M P Y UW0 T EY1 SH AH0 N",
    technology: "T EH0 K N AA1 L AH0 JH IY0",
    technologies: "T EH0 K N AA1 L AH0 JH IY0 Z",
    geography: "JH IY0 AA1 G R AH0 F IY0",
    relation: "R IH0 L EY1 SH AH0 N",
    relational: "R IH0 L EY1 SH AH0 N AH0 L",
  });
});

test("Vowels, consonant groups and endings are chosen before inflection", () => {
  guesses({
    tiger: "T AY1 G ER0",
    tigers: "T AY1 G ER0 Z",
    gentle: "JH EH1 N T AH0 L",
    magical: "M AE1 JH IH0 K AH0 L",
    watches: "W AA1 CH IH0 Z",
    brushed: "B R AH1 SH T",
    saved: "S EY1 V D",
    hopped: "HH AA1 P T",
    carried: "K AE1 R IY0 D",
    hopeful: "HH OW1 P F AH0 L",
    speechless: "S P IY1 CH L AH0 S",
  });
});

test("Fallback preserves strict mode, dictionary priority and known stems", () => {
  for (const word of ["computers", "speechless", "tiger"]) {
    assert.throws(() => readEnglish(word, { strict: true }), /Unknown English word/);
  }
  const dictionary = new Map([["tiger", ["T", "AY1", "G", "AH0"]]]);
  const rows = readEnglish("Tigers, tiger!", { strict: true, dictionary });
  assert.deepEqual(rows.map(w => [w.source, w.phones.join(" "), w.after]), [
    ["morphology", "T AY1 G AH0 Z", ","], ["cmu", "T AY1 G AH0", "!"],
  ]);
});
