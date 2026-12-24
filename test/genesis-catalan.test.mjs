import test from "node:test";
import assert from "node:assert/strict";
import { syllabifyCatalanWord, catalanToParts, synthesizeCatalan } from "../concepts/genesis/kokoro/catalan.mjs";

const flatPhones = (text) =>
  catalanToParts(text).flatMap((p) => p.run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)));

test("Catalan stress: written accents, default penultimate/final rules, clitics", () => {
  assert.equal(syllabifyCatalanWord("català").stressIndex, 2);
  assert.equal(syllabifyCatalanWord("telèfon").stressIndex, 1);
  assert.equal(syllabifyCatalanWord("música").stressIndex, 0);
  assert.equal(syllabifyCatalanWord("ningú").stressIndex, 1);
  // vowel / vowel+s / -en / -in -> penultimate
  assert.equal(syllabifyCatalanWord("casa").stressIndex, 0);
  assert.equal(syllabifyCatalanWord("cases").stressIndex, 0);
  assert.equal(syllabifyCatalanWord("parlen").stressIndex, 0);
  // other consonant and -an/-on/-un -> final
  assert.equal(syllabifyCatalanWord("amic").stressIndex, 1);
  assert.equal(syllabifyCatalanWord("algun").stressIndex, 1);
  assert.equal(syllabifyCatalanWord("parlar").stressIndex, 1);
  // clitics unstressed
  assert.equal(syllabifyCatalanWord("la").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("de").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("pa").stressIndex, 0);
});

test("Catalan vowel reduction: unstressed a/e -> e (schwa), unstressed o -> u", () => {
  assert.deepEqual(flatPhones("casa"), ["k", "A", "z", "e"]);
  assert.deepEqual(flatPhones("català"), ["k", "e", "t", "e", "r", "A"]);
  assert.deepEqual(flatPhones("xocolata"), ["sh", "u", "k", "u", "r", "A", "t", "e"]);
  assert.deepEqual(flatPhones("número"), ["n", "U", "m", "e", "r", "u"]);
  assert.deepEqual(flatPhones("telèfon"), ["t", "e", "r", "E", "f", "u", "N"]);
});

test("Catalan consonants: ç ny ll l·l ix/x tx tg/tj ig g/j s/z qu/gü", () => {
  assert.deepEqual(flatPhones("cançó"), ["k", "e", "n", "s", "O"]);
  assert.deepEqual(flatPhones("any"), ["A", "n", "y"]);
  assert.deepEqual(flatPhones("lluna"), ["ry", "U", "n", "e"]);
  assert.deepEqual(flatPhones("treball"), ["t", "r", "e", "b", "A", "ry"]);
  assert.deepEqual(flatPhones("col·legi"), ["k", "u", "r", "r", "E", "j", "i"]);
  assert.deepEqual(flatPhones("caixa"), ["k", "A", "sh", "e"]);
  assert.deepEqual(flatPhones("peix"), ["p", "E", "sh"]);
  assert.deepEqual(flatPhones("examen"), ["e", "g", "z", "A", "m", "e", "N"]);
  assert.deepEqual(flatPhones("taxi"), ["t", "A", "k", "s", "i"]);
  assert.deepEqual(flatPhones("cotxe"), ["k", "O", "ch", "e"]);
  assert.deepEqual(flatPhones("platja"), ["p", "r", "A", "j", "e"]);
  assert.deepEqual(flatPhones("metge"), ["m", "E", "j", "e"]);
  assert.deepEqual(flatPhones("vaig"), ["b", "A", "ch"]);
  assert.deepEqual(flatPhones("mig"), ["m", "I", "ch"]);
  assert.deepEqual(flatPhones("gent"), ["j", "E", "n", "t"]);
  assert.deepEqual(flatPhones("girafa"), ["j", "i", "r", "A", "f", "e"]);
  assert.deepEqual(flatPhones("setze"), ["s", "E", "d", "z", "e"]);
  assert.deepEqual(flatPhones("què"), ["k", "E"]);
  assert.deepEqual(flatPhones("quatre"), ["k", "w", "A", "t", "r", "e"]);
  assert.deepEqual(flatPhones("pingüí"), ["p", "i", "N", "g", "w", "I"]);
  assert.deepEqual(flatPhones("aquest"), ["e", "k", "E", "s", "t"]);
});

test("Catalan final devoicing, voicing assimilation, final -r, diphthongs, clitics", () => {
  assert.deepEqual(flatPhones("fred"), ["f", "r", "E", "t"]);
  assert.deepEqual(flatPhones("verd"), ["b", "E", "r", "t"]);
  assert.deepEqual(flatPhones("llarg"), ["ry", "A", "r", "k"]);
  assert.deepEqual(flatPhones("sóc"), ["s", "O", "k"]);
  assert.deepEqual(flatPhones("molt bé"), ["m", "O", "r", "d", "b", "E"]);
  assert.deepEqual(flatPhones("sóc la"), ["s", "O", "g", "r", "e"]);
  assert.deepEqual(flatPhones("els amics"), ["e", "r", "z", "e", "m", "I", "k", "s"]);
  assert.deepEqual(flatPhones("parlar"), ["p", "e", "r", "r", "A"]);
  assert.deepEqual(flatPhones("mar"), ["m", "A", "r"]);
  assert.deepEqual(flatPhones("cuina"), ["k", "U", "y", "n", "e"]);
  assert.deepEqual(flatPhones("escriure"), ["e", "s", "k", "r", "I", "w", "r", "e"]);
  assert.deepEqual(flatPhones("dia"), ["d", "y", "A"]);
  assert.deepEqual(flatPhones("veïna"), ["b", "e", "I", "n", "e"]);
  assert.deepEqual(flatPhones("l'any"), ["r", "A", "n", "y"]);
  assert.deepEqual(flatPhones("d'acord"), ["d", "e", "k", "O", "r", "t"]);
  assert.deepEqual(flatPhones("donar-me"), ["d", "u", "n", "A", "m", "e"]);
});

test("Catalan phrase boundaries", () => {
  const parts = catalanToParts("Bon dia, sóc la Tsumugi. Que tal?");
  assert.deepEqual(parts.map((p) => p.bound), [",", ".", "?"]);
  assert.deepEqual(
    parts[0].run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)),
    ["b", "O", "n", "d", "y", "A"],
  );
});

test("synthesizeCatalan produces valid deterministic 48 kHz WAV on a synthetic v1 rule table", () => {
  const syms = ["a", "e", "i", "o", "u", "p", "t", "k", "b", "d", "g", "f", "s", "h", "ch", "m", "n", "N", "r", "y", "w", "sh", "j", "z", "ry", "ts"];
  const makeTarget = (isVowel) =>
    Array.from({ length: 7 }, () => {
      const row = new Array(141).fill(0);
      for (let k = 0; k < 129; k++) row[k] = isVowel ? -18 - (k / 129) * 24 : -26 - (k / 129) * 18;
      for (let k = 129; k < 134; k++) row[k] = isVowel ? 0.08 : 0.85;
      row[140] = isVowel ? -32 : -40;
      return row;
    });
  const targets = Object.fromEntries(syms.map((s) => [s, makeTarget("aeiou".includes(s))]));
  const centres = Object.fromEntries(syms.map((s) => [s, "aeiou".includes(s) ? 6 : 5]));
  const counts = Object.fromEntries(syms.map((s) => [s, 10]));
  const mem = { k: new Array(7).fill(0.1) };
  const model = {
    version: 1,
    hop_ms: 10,
    U: { centres, effects: {}, short: 20, long: 40 },
    A: {
      targets,
      counts,
      pairs: {},
      effects: {},
      edges: {},
      stops: {},
      memory: { vow: mem, nasal: mem, stop: mem, fric: mem, silent: mem, glide: mem, edge: mem, other: mem },
    },
    P: {
      base: [0, 0],
      inflections: {},
      modes: {
        level: { knots: Array.from({ length: 13 }, () => [0, 0]) },
        pooled: { knots: Array.from({ length: 13 }, (_, i) => [1 - i / 12, 0]) },
        rise: { knots: Array.from({ length: 13 }, (_, i) => [i / 6, 0]) },
      },
    },
  };

  const a = synthesizeCatalan("Bon Nadal i feliç any nou!", model);
  const b = synthesizeCatalan("Bon Nadal i feliç any nou!", model);
  assert.equal(a.wavBytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(a.wavBytes.toString("ascii", 8, 12), "WAVE");
  assert.ok(a.durationSec > 1.0 && a.durationSec < 10.0);
  assert.ok(Number.isFinite(a.peakDbfs) && a.peakDbfs > -60);
  assert.equal(a.clipped, 0);
  assert.deepEqual(a.wavBytes, b.wavBytes);
});
