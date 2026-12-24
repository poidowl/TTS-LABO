import test from "node:test";
import assert from "node:assert/strict";
import { syllabifySpanishWord, spanishToParts, synthesizeSpanish } from "../concepts/genesis/kokoro/spanish.mjs";

const flatPhones = (text) =>
  spanishToParts(text).flatMap((p) => p.run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)));

test("Spanish syllabification and stress rules (accents, vowel/n/s, other consonants, clitics)", () => {
  // Written accent overrides default
  assert.equal(syllabifySpanishWord("cómo").stressIndex, 0);
  assert.equal(syllabifySpanishWord("estás").stressIndex, 1);
  assert.equal(syllabifySpanishWord("música").stressIndex, 0);
  // Ends in vowel/n/s -> penultimate
  assert.equal(syllabifySpanishWord("buenos").stressIndex, 0);
  assert.equal(syllabifySpanishWord("señora").stressIndex, 1);
  assert.equal(syllabifySpanishWord("tortilla").stressIndex, 1);
  assert.equal(syllabifySpanishWord("joven").stressIndex, 0);
  // Ends in other consonant -> ultima
  assert.equal(syllabifySpanishWord("feliz").stressIndex, 1);
  assert.equal(syllabifySpanishWord("Navidad").stressIndex, 2);
  assert.equal(syllabifySpanishWord("hablar").stressIndex, 1);
  // Clitics unstressed, content monosyllables stressed
  assert.equal(syllabifySpanishWord("el").stressIndex, -1);
  assert.equal(syllabifySpanishWord("de").stressIndex, -1);
  assert.equal(syllabifySpanishWord("sol").stressIndex, 0);
});

test("Spanish diphthongs vs hiatus", () => {
  // Diphthongs stay in one syllable with glides w/y
  assert.equal(syllabifySpanishWord("buenos").syllables.length, 2);
  assert.deepEqual(flatPhones("buenos"), ["b", "w", "E", "n", "o", "s"]);
  assert.deepEqual(flatPhones("cielo"), ["s", "y", "E", "r", "o"]);
  assert.deepEqual(flatPhones("hoy"), ["O", "y"]);
  // Accented weak vowel í/ú breaks diphthong into hiatus
  assert.equal(syllabifySpanishWord("días").syllables.length, 2);
  assert.deepEqual(flatPhones("días"), ["d", "I", "a", "s"]);
  assert.equal(syllabifySpanishWord("país").syllables.length, 2);
  assert.deepEqual(flatPhones("país"), ["p", "a", "I", "s"]);
  // Two strong vowels form hiatus (even across silent h)
  assert.equal(syllabifySpanishWord("ahora").syllables.length, 3);
  assert.deepEqual(flatPhones("ahora"), ["a", "O", "r", "a"]);
});

test("Spanish orthography: seseo, c/z/qu/gu/gü/ch/ll/ñ/j/h/rr/r/v/x/y", () => {
  // c/z seseo & cc
  assert.deepEqual(flatPhones("zapato"), ["s", "a", "p", "A", "t", "o"]);
  assert.deepEqual(flatPhones("acción"), ["a", "k", "s", "y", "O", "N"]);
  // qu / gu / gü
  assert.deepEqual(flatPhones("queso"), ["k", "E", "s", "o"]);
  assert.deepEqual(flatPhones("guerra"), ["g", "E", "r", "r", "r", "a"]);
  assert.deepEqual(flatPhones("pingüino"), ["p", "i", "N", "g", "w", "I", "n", "o"]);
  // g before e/i and j -> h
  assert.deepEqual(flatPhones("gente"), ["h", "E", "n", "t", "e"]);
  assert.deepEqual(flatPhones("jamón"), ["h", "a", "m", "O", "N"]);
  // ch & silent h & v -> b
  assert.deepEqual(flatPhones("chico"), ["ch", "I", "k", "o"]);
  assert.deepEqual(flatPhones("hola"), ["O", "r", "a"]);
  assert.deepEqual(flatPhones("huevo"), ["w", "E", "b", "o"]);
  // ll (yeísmo) & ñ -> n + y
  assert.deepEqual(flatPhones("llamo"), ["y", "A", "m", "o"]);
  assert.deepEqual(flatPhones("señora"), ["s", "e", "n", "y", "O", "r", "a"]);
  // trilled rr, word-initial r, post-n r vs intervocalic tap r
  assert.deepEqual(flatPhones("perro"), ["p", "E", "r", "r", "r", "o"]);
  assert.deepEqual(flatPhones("pero"), ["p", "E", "r", "o"]);
  assert.deepEqual(flatPhones("rojo"), ["r", "r", "r", "O", "h", "o"]);
  assert.deepEqual(flatPhones("Enrique"), ["e", "n", "r", "r", "r", "I", "k", "e"]);
  // x (initial vs medial) & nasal coda assimilation
  assert.deepEqual(flatPhones("xilófono"), ["s", "i", "r", "O", "f", "o", "n", "o"]);
  assert.deepEqual(flatPhones("taxi"), ["t", "A", "k", "s", "i"]);
  assert.deepEqual(flatPhones("enviar"), ["e", "m", "b", "y", "A", "r"]);
});

test("Spanish phrase boundaries and question intonation", () => {
  const parts = spanishToParts("¡Feliz Navidad! ¿Cómo estás?");
  assert.equal(parts.length, 2);
  assert.equal(parts[0].bound, "!");
  assert.equal(parts[1].bound, "?");
  assert.deepEqual(
    parts[0].run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)),
    ["f", "e", "r", "I", "s", "n", "a", "b", "i", "d", "A", "d"],
  );
  assert.deepEqual(
    parts[1].run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)),
    ["k", "O", "m", "o", "e", "s", "t", "A", "s"],
  );
});

test("synthesizeSpanish produces valid deterministic 48 kHz WAV on a synthetic v1 rule table", () => {
  const syms = ["a", "e", "i", "o", "u", "p", "t", "k", "b", "d", "g", "f", "s", "h", "ch", "m", "n", "N", "r", "y", "w"];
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

  const a = synthesizeSpanish("¡Feliz Navidad! ¿Cómo estás?", model);
  const b = synthesizeSpanish("¡Feliz Navidad! ¿Cómo estás?", model);
  assert.equal(a.wavBytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(a.wavBytes.toString("ascii", 8, 12), "WAVE");
  assert.ok(a.durationSec > 1.0 && a.durationSec < 10.0);
  assert.ok(Number.isFinite(a.peakDbfs) && a.peakDbfs > -60);
  assert.equal(a.clipped, 0);
  assert.deepEqual(a.wavBytes, b.wavBytes);
});
