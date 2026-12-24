import { vocabulary } from "./lexicon.mjs";

const phone = /^(?:[BDFGKLMNPRSTVWYZ]|CH|DH|HH|JH|NG|SH|TH|ZH|(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012])$/;
const vowel = (p) => /[012]$/.test(p);
const fold = (word) => word.toLowerCase().replaceAll("’", "'");

/** Parse CMUdict format, accepting either case and keeping the first reading. */
export function parseCMU(text) {
  const entries = new Map();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const row = line.replace(/\s*#.*$/, "").trim();
    if (!row || row.startsWith(";;;")) continue;
    const [spelling, ...phones] = row.split(/\s+/);
    const key = fold(spelling).replace(/\(\d+\)$/, "");
    if (!phones.length || !phones.every((p) => phone.test(p)))
      throw new Error(`Invalid CMU pronunciation on line ${i + 1}: ${row}`);
    if (!entries.has(key)) entries.set(key, phones);
  }
  return entries;
}

const lexicon = parseCMU(vocabulary);
const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales = ["", "thousand", "million", "billion"];

function cardinal(n) {
  if (n < 20) return [small[n]];
  if (n < 100) return [tens[Math.floor(n / 10)], ...(n % 10 ? [small[n % 10]] : [])];
  const scale = n < 1000 ? 0 : Math.floor(Math.log10(n) / 3);
  const divisor = scale ? 1000 ** scale : 100;
  return [...cardinal(Math.floor(n / divisor)), scales[scale] || "hundred", ...(n % divisor ? cardinal(n % divisor) : [])];
}

function numberPhones(key) {
  const [whole, fraction] = key.replace(/[-,]/g, "").split(".");
  const digits = (s) => [...s].map((d) => small[d]);
  const words = /^0\d/.test(whole) || whole.length > 12 ? digits(whole) : cardinal(Number(whole));
  if (key.startsWith("-")) words.unshift("minus");
  if (fraction) words.push("point", ...digits(fraction));
  return words.flatMap((w) => lexicon.get(w));
}

// Keep punctuation on the preceding token. A line wrap within a paragraph
// is whitespace and a blank line is a break.
function tokenize(text) {
  const tokens = [];
  const pattern = /[A-Za-z]+(?:['’][A-Za-z]+)*|(?:(?<!\w)-)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\n[ \t]*\n|\S/gu;
  for (const [word] of text.replace(/\r\n?/g, "\n").matchAll(pattern)) {
    if (/^(?:[a-z]|-?\d)/i.test(word)) {
      tokens.push({ word, key: fold(word), after: "" });
    } else if (!/^[.,:;?!…—–\n'"“”‘’()[\]{}-]/u.test(word)) {
      throw new Error(`Unsupported English character: ${word}`);
    } else if (tokens.length) {
      const prev = tokens.at(-1);
      if (/[.?!]/.test(word)) prev.after = word;
      else if (word === "…") prev.after = ".";
      else if (!prev.after && /[,;:—–\n]/.test(word)) prev.after = word[0];
    }
  }
  return tokens;
}

// Local cues only. Ambiguous cases without a cue use the usual base form.
function context(tokens, i) {
  const { key, after } = tokens[i];
  const prev = tokens[i - 1]?.after ? "" : tokens[i - 1]?.key;
  const next = after ? "" : tokens[i + 1]?.key;
  if (key === "record" || key === "present") {
    const verb = /^(to|i|we|you|they|can|could|will|would|should|must|please|do|let's)$/.test(prev);
    if (key === "record") return verb ? "R IH0 K AO1 R D" : "R EH1 K ER0 D";
    return verb ? "P R IH0 Z EH1 N T" : "P R EH1 Z AH0 N T";
  }
  if (key === "live") {
    const adj = /^(a|the|are|is|was|were|go|going|it's|we're)$/.test(prev)
      || /^(show|concert|music|broadcast|stream|radio)$/.test(next);
    return adj ? "L AY1 V" : "L IH1 V";
  }
  if (key === "read") {
    if (/^(have|has|had|already|yesterday|i've|we've|they've|you've)$/.test(prev)) return "R EH1 D";
    for (let j = i; j < Math.min(tokens.length, i + 6) && !tokens[j].after; j++)
      if (tokens[j + 1]?.key === "yesterday") return "R EH1 D";
    return "R IY1 D";
  }
}

function sEnding(last) {
  if (["S", "Z", "SH", "ZH", "CH", "JH"].includes(last)) return ["IH0", "Z"];
  return ["P", "T", "K", "F", "TH"].includes(last) ? ["S"] : ["Z"];
}

function pastEnding(last) {
  if (last === "T" || last === "D") return ["IH0", "D"];
  return ["P", "K", "F", "TH", "S", "SH", "CH"].includes(last) ? ["T"] : ["D"];
}

function derive(key, lookup) {
  const match = /^(.+?)(n't|'s|'m|'ve|'ll|'re|'d|s|ed|ing)$/.exec(key);
  if (!match) return;
  const [, base, suffix] = match;
  const stems = [base];
  if (suffix === "s" && base.endsWith("e")) stems.push(base.slice(0, -1));
  if (key.endsWith("ies") || key.endsWith("ied")) stems.push(key.slice(0, -3) + "y");
  if (suffix === "ed" || suffix === "ing") {
    stems.push(base + "e");
    if (/(.)\1$/.test(base)) stems.push(base.slice(0, -1));
  }
  const root = stems.map(lookup).find(Boolean);
  if (!root) return;
  const last = root.at(-1);
  const ending = {
    s: sEnding(last), "'s": sEnding(last), ed: pastEnding(last), ing: ["IH0", "NG"],
    "'m": ["M"], "'ve": ["V"], "'ll": ["L"], "'re": ["R"], "'d": ["D"], "n't": ["AH0", "N", "T"],
  };
  return [...root, ...ending[suffix]];
}

const letters = [
  "EY1", "B IY1", "S IY1", "D IY1", "IY1", "EH1 F", "JH IY1", "EY1 CH", "AY1",
  "JH EY1", "K EY1", "EH1 L", "EH1 M", "EH1 N", "OW1", "P IY1", "K Y UW1",
  "AA1 R", "EH1 S", "T IY1", "Y UW1", "V IY1", "D AH1 B AH0 L Y UW0", "EH1 K S", "W AY1", "Z IY1",
];
const spell = (key) => [...key].flatMap((c) => letters[c.charCodeAt(0) - 97].split(" "));

// Approximate grapheme-to-phone fallback. Scan longest groups first,
// assign stress to the first nucleus, and preserve consonant clusters.
const groups = {
  tion: "SH AH0 N", sion: "ZH AH0 N", igh: "AY", tch: "CH", dge: "JH",
  sh: "SH", ch: "CH", th: "TH", ng: "NG", ph: "F", wh: "W", ck: "K", qu: "K W",
  ee: "IY", ea: "IY", oo: "UW", ai: "EY", ay: "EY", ey: "EY", oa: "OW", ow: "AW",
  ou: "AW", oi: "OY", oy: "OY", aw: "AO", au: "AO", ar: "AA R", or: "AO R",
  ir: "ER", er: "ER", ur: "ER", ew: "Y UW",
  a: "AE", b: "B", c: "K", d: "D", e: "EH", f: "F", g: "G", h: "HH", i: "IH",
  j: "JH", k: "K", l: "L", m: "M", n: "N", o: "AA", p: "P", q: "K", r: "R",
  s: "S", t: "T", u: "AH", v: "V", w: "W", x: "K S", y: "Y", z: "Z",
};
const longVowels = { a: "EY", e: "IY", i: "AY", o: "OW", u: "Y UW" };

function guess(key) {
  const phones = [];
  let stressed = false;
  for (let i = 0; i < key.length;) {
    const c = key[i], next = key[i + 1];
    let width = 1, sounds;
    if (i === 0 && /^(kn|wr|gn)/.test(key)) { i++; continue; }
    if (c === "e" && stressed && !next) break;
    if (c === "y" && !next) sounds = stressed ? "IY" : "AY";
    else if ((c === "c" || c === "g") && /^[eiy]$/.test(next)) sounds = c === "c" ? "S" : "JH";
    else if (longVowels[c] && i === key.length - 3 && /[^aeiou]e$/.test(key)) sounds = longVowels[c];
    else {
      width = Math.min(4, key.length - i);
      while (width > 1 && !groups[key.slice(i, i + width)]) width--;
      sounds = groups[key.slice(i, i + width)];
      if (width === 1 && next === c && !longVowels[c]) width++;
    }
    for (const sound of sounds.split(" ")) {
      if (phone.test(sound)) phones.push(sound);
      else {
        phones.push(sound + (stressed ? "0" : "1"));
        stressed = true;
      }
    }
    i += width;
  }
  return phones.some(vowel) ? phones : spell(key);
}

/** Return one inspectable pronunciation per spoken token. Strict mode
 * rejects unknown spellings instead of applying the approximate rules. */
export function readEnglish(text, { dictionary, strict = false } = {}) {
  const tokens = tokenize(text);
  const lookup = (key) => dictionary?.get(key) ?? lexicon.get(key);
  const words = tokens.map(({ word, key, after }, i) => {
    const result = (source, phones) => {
      if (!phones.length || !phones.every((p) => phone.test(p)))
        throw new Error(`Invalid English pronunciation: ${word}`);
      return { word, phones, source, after };
    };
    if (/^-?\d/.test(key)) return result("number", numberPhones(key));
    const special = context(tokens, i);
    if (special) return result("context", special.split(" "));
    const exact = lookup(key);
    if (exact) return result(dictionary?.has(key) ? "cmu" : "lexicon", [...exact]);
    if (/^[A-Z]{1,5}$/.test(word)) return result("letters", spell(key));
    const derived = derive(key, lookup);
    if (derived) return result("morphology", derived);
    if (strict) throw new Error(`Unknown English word: ${word}`);
    return result("guess", guess(key.replaceAll("'", "")));
  });
  for (const [i, { key, after }] of tokens.entries()) {
    if (key === "the" && !after && vowel(words[i + 1]?.phones[0])) {
      words[i].phones = ["DH", "IY0"];
      words[i].source = "context";
    }
  }
  return words;
}
