import test from "node:test";
import assert from "node:assert/strict";
import { syllabifyCatalanWord, catalanToParts, synthesizeCatalan } from "../concepts/genesis/kokoro/catalan.mjs";

const flatPhones = (text) =>
  catalanToParts(text).flatMap((p) => p.run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)));

test("Catalan stress: written accents, default rules, falling diphthongs, -ment, clitics", () => {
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
  // falling diphthongs at word end -> oxytone (final stress)
  assert.equal(syllabifyCatalanWord("avui").stressIndex, 1);
  assert.equal(syllabifyCatalanWord("estiu").stressIndex, 1);
  assert.equal(syllabifyCatalanWord("palau").stressIndex, 1);
  // silent h hiatus
  assert.equal(syllabifyCatalanWord("ahir").syllables.length, 2);
  assert.equal(syllabifyCatalanWord("ahir").stressIndex, 1);
  // -ment double stress
  const ment = syllabifyCatalanWord("ràpidament");
  assert.equal(ment.extraStress, 0);
  assert.equal(ment.stressIndex, 3);
  // clitics unstressed
  assert.equal(syllabifyCatalanWord("la").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("de").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("he").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("va").stressIndex, -1);
  assert.equal(syllabifyCatalanWord("pa").stressIndex, 0);
});

test("Catalan vowel reduction: unstressed a/e -> @ (schwa), unstressed o -> u, open E/O", () => {
  assert.deepEqual(flatPhones("casa"), ["k", "A", "z", "@"]);
  assert.deepEqual(flatPhones("català"), ["k", "@", "t", "@", "l", "A"]);
  assert.deepEqual(flatPhones("xocolata"), ["sh", "u", "k", "u", "l", "A", "t", "@"]);
  assert.deepEqual(flatPhones("número"), ["n", "U", "m", "@", "r", "u"]);
  assert.deepEqual(flatPhones("telèfon"), ["t", "@", "l", "E", "f", "u", "n"]);
  assert.deepEqual(flatPhones("avui"), ["@", "B", "U", "y"]);
});

test("Catalan consonants: ç ny ll l·l ix/x tx tg/tj ig g/j s/z qu/gü, dark lc, lenition B/D/G", () => {
  assert.deepEqual(flatPhones("cançó"), ["k", "@", "n", "s", "O"]);
  assert.deepEqual(flatPhones("any"), ["A", "ny"]);
  assert.deepEqual(flatPhones("lluna"), ["ll", "U", "n", "@"]);
  assert.deepEqual(flatPhones("treball"), ["t", "r", "@", "B", "A", "ll"]);
  assert.deepEqual(flatPhones("col·legi"), ["k", "u", "lc", "l", "E", "zh", "i"]);
  assert.deepEqual(flatPhones("caixa"), ["k", "A", "sh", "@"]);
  assert.deepEqual(flatPhones("peix"), ["p", "E", "sh"]);
  assert.deepEqual(flatPhones("examen"), ["@", "g", "z", "A", "m", "@", "n"]);
  assert.deepEqual(flatPhones("taxi"), ["t", "A", "k", "s", "i"]);
  assert.deepEqual(flatPhones("cotxe"), ["k", "O", "ch", "@"]);
  assert.deepEqual(flatPhones("platja"), ["p", "l", "A", "jj", "@"]);
  assert.deepEqual(flatPhones("metge"), ["m", "E", "jj", "@"]);
  assert.deepEqual(flatPhones("vaig"), ["b", "A", "ch"]);
  assert.deepEqual(flatPhones("mig"), ["m", "I", "ch"]);
  assert.deepEqual(flatPhones("gent"), ["zh", "E", "n"]);
  assert.deepEqual(flatPhones("girafa"), ["zh", "i", "r", "A", "f", "@"]);
  assert.deepEqual(flatPhones("setze"), ["s", "E", "dz", "@"]);
  assert.deepEqual(flatPhones("què"), ["k", "E"]);
  assert.deepEqual(flatPhones("quatre"), ["k", "w", "A", "t", "r", "@"]);
  assert.deepEqual(flatPhones("pingüí"), ["p", "i", "N", "g", "w", "I"]);
  assert.deepEqual(flatPhones("aquest"), ["@", "k", "E", "s", "t"]);
});

test("Carbonell & Llisterri (1992) rules: devoicing, fricative vs plosive sandhi, final -r/-rs, cluster drop, clitics", () => {
  assert.deepEqual(flatPhones("fred"), ["f", "r", "E", "t"]);
  assert.deepEqual(flatPhones("verd"), ["b", "E", "r", "t"]);
  assert.deepEqual(flatPhones("llarg"), ["ll", "A", "r", "k"]);
  assert.deepEqual(flatPhones("sóc"), ["s", "O", "k"]);
  assert.deepEqual(flatPhones("sóc la"), ["s", "O", "g", "l", "@"]);
  // Fricatives voice before a vowel, plosives stay voiceless before a vowel
  assert.deepEqual(flatPhones("els amics"), ["@", "lc", "z", "@", "m", "I", "k", "s"]);
  assert.deepEqual(flatPhones("cap a"), ["k", "A", "p", "@"]);
  // Final -r and plural -rs dropped in polysyllables; kept in monosyllables/exceptions
  assert.deepEqual(flatPhones("parlar"), ["p", "@", "r", "l", "A"]);
  assert.deepEqual(flatPhones("carrers"), ["k", "@", "rr", "E", "s"]);
  assert.deepEqual(flatPhones("mar"), ["m", "A", "r"]);
  assert.deepEqual(flatPhones("futur"), ["f", "u", "t", "U", "r"]);
  // Final nasal/lateral + stop simplification
  assert.deepEqual(flatPhones("pont"), ["p", "O", "n"]);
  assert.deepEqual(flatPhones("molt"), ["m", "O", "lc"]);
  assert.deepEqual(flatPhones("endormiscant a"), ["@", "n", "d", "u", "r", "m", "i", "s", "k", "A", "n", "@"]);
  assert.deepEqual(flatPhones("molt aviat"), ["m", "O", "lc", "@", "B", "i", "A", "t"]);
  assert.deepEqual(flatPhones("alts"), ["A", "lc", "s"]);
  assert.deepEqual(flatPhones("muntanyes"), ["m", "u", "n", "t", "A", "ny", "@", "s"]);
  assert.equal(syllabifyCatalanWord("hivern").stressIndex, 1);
  // amb before consonant vs vowel
  assert.deepEqual(flatPhones("amb pa"), ["@", "m", "p", "A"]);
  assert.deepEqual(flatPhones("amb els"), ["@", "m", "b", "@", "lc", "s"]);
  // Apostrophe clitics including silent h
  assert.deepEqual(flatPhones("l'any"), ["l", "A", "ny"]);
  assert.deepEqual(flatPhones("d'acord"), ["d", "@", "k", "O", "r", "t"]);
  assert.deepEqual(flatPhones("s'ha"), ["s", "@"]);
  assert.deepEqual(flatPhones("donar-me"), ["d", "u", "n", "A", "m", "@"]);
  assert.deepEqual(flatPhones("veuen"), ["b", "E", "w", "@", "n"]);
  assert.deepEqual(flatPhones("moment"), ["m", "u", "m", "E", "n"]);
  assert.deepEqual(flatPhones("viatger"), ["b", "i", "@", "jj", "E"]);
});

test("Catalan phrase boundaries", () => {
  const parts = catalanToParts("Bon dia, sóc la Tsumugi. Que tal?");
  assert.deepEqual(parts.map((p) => p.bound), [",", ".", "?"]);
  assert.deepEqual(
    parts[0].run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)),
    ["b", "O", "n", "d", "I", "@"],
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
