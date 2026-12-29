import { vocabulary } from "./lexicon.mjs";

// Genesis English reader helpers and Tenko’s independent spelling rules. MIT, see LICENSE.
const phone = /^(?:[BDFGKLMNPRSTVWYZ]|CH|DH|HH|JH|NG|SH|TH|ZH|(?:AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)[012])$/;
const valid = p => typeof p === "string" && phone.test(p);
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
    if (!phones.length || !phones.every(valid))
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
  const expanded = fraction ? words.concat("point", digits(fraction)) : words;
  return expanded.flatMap(w => lexicon.get(w));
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

// Do not split doubled final vowels (need, seed) or common singular endings.
// This is a spelling bias. Morphology remains ambiguous without context.
const unsplit = /(?:ss|us|is|ics|eed)$/;

function derive(key, lookup, steps, dictionary) {
  if (unsplit.test(key)) return;
  const match = /^(.+?)(n't|'s|'m|'ve|'ll|'re|'d|s|ed|ing)$/.exec(key);
  if (!match) return;
  const [, base, suffix] = match;
  const stems = [];
  if (suffix === "s" && /(?:s|x|ch|sh|z|o)e$/.test(base)) stems.push(base.slice(0, -1));
  if (/[^aeiou]i(?:es|ed)$/.test(key)) stems.push(key.slice(0, -3) + "y");
  if (suffix === "ed" || suffix === "ing") {
    stems.push(base + "e");
    if (/([^aeiouy])\1$/.test(base)) stems.push(base.slice(0, -1));
  }
  // Verbs like "use" retain a silent e only in the recovered stem.
  // Prefer the restored form over a short function word such as "us".
  if (suffix === "ing" || suffix === "ed") stems.push(base);
  else stems.unshift(base);
  // Exclude articles and pronouns from productive verb/noun stems.
  // Contractions such as "I'm" still use those exact entries.
  const allowed = k => suffix.includes("'") || (k.length > 1 &&
    !/^(an|the|to|of|he|she|it|we|they|you|us|me|them|my|your|our|their)$/.test(k));
  const stem = stems.find(k => allowed(k) && lookup(k) !== undefined);
  if (stem === undefined) return;
  const root = lookup(stem);
  const last = root.at(-1);
  const ending = {
    s: sEnding(last), "'s": sEnding(last), ed: pastEnding(last), ing: ["IH0", "NG"],
    "'m": ["M"], "'ve": ["V"], "'ll": ["L"], "'re": ["R"], "'d": ["D"], "n't": ["AH0", "N", "T"],
  };
  steps?.push({ rule: "known-stem", stem, source: dictionary?.has(stem) ? "cmu" : "lexicon",
    suffix, last, tail: ending[suffix] });
  return [...root, ...ending[suffix]];
}

const letters = [
  "EY1", "B IY1", "S IY1", "D IY1", "IY1", "EH1 F", "JH IY1", "EY1 CH", "AY1",
  "JH EY1", "K EY1", "EH1 L", "EH1 M", "EH1 N", "OW1", "P IY1", "K Y UW1",
  "AA1 R", "EH1 S", "T IY1", "Y UW1", "V IY1", "D AH1 B AH0 L Y UW0", "EH1 K S", "W AY1", "Z IY1",
];
const spell = (key) => [...key].flatMap((c) => letters[c.charCodeAt(0) - 97].split(" "));

// Ordered, anchored grapheme rules. A weak suffix needs a preceding
// nucleus, otherwise "ture" or "less" would have no stressed vowel.
const short = { a: "AE", e: "EH", i: "IH", o: "AA", u: "AH", y: "IH" };
const long = { a: "EY", e: "IY", i: "AY", o: "OW", u: "UW", y: "AY" };
const consonant = {
  b: "B", c: "K", d: "D", f: "F", g: "G", h: "HH", j: "JH", k: "K",
  l: "L", m: "M", n: "N", p: "P", q: "K", r: "R", s: "S", t: "T",
  v: "V", w: "W", x: "K S", z: "Z",
};
const nucleus = /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)$/;
const weakSuffix = [
  [/^ture$/, "CH ER0"], [/^sure$/, "ZH ER0"], [/^ssion$/, "SH AH0 N"],
  [/^(tion|cian)$/, "SH AH0 N"], [/^sion$/, "ZH AH0 N"],
  [/^[tc]ial$/, "SH AH0 L"], [/^[ct]ious$/, "SH AH0 S"],
  [/^ious$/, "IY AH0 S"], [/^ous$/, "AH0 S"], [/^less$/, "L AH0 S"],
  [/^ness$/, "N AH0 S"], [/^ment$/, "M AH0 N T"], [/^ful$/, "F AH0 L"],
  [/^[ai]ble$/, "AH0 B AH0 L"],
];
const initial = [[/^(kn|gn)/, "N"], [/^wr/, "R"], [/^ps/, "S"]];
const groups = [
  [/^alk(?=$|[st])/, "AO K"], [/^mb$/, "M"], [/^eigh/, "EY"], [/^igh/, "AY"], [/^tch/, "CH"], [/^dge/, "JH"], [/^sch/, "S K"],
  [/^sh/, "SH"], [/^ch/, "CH"], [/^th/, "TH"], [/^ph/, "F"], [/^wh/, "W"], [/^ck/, "K"], [/^qu/, "K W"],
  [/^nk/, "NG K"], [/^ng(?=le$)/, "NG G"], [/^ng(?=e$)/, "N JH"], [/^ng/, "NG"], [/^gh(?=$|[^aeiouy])/, ""],
  [/^ire$/, "AY ER0"], [/^air/, "EH R"], [/^e[ae]r/, "IY R"], [/^are$/, "EH R"], [/^ore$/, "AO R"],
  [/^war/, "W AO R"], [/^ar(?!r)/, "AA R"], [/^or(?!r)/, "AO R"], [/^[eiu]r(?!r)/, "ER"],
  [/^e(?=ation$)/, "IY"], [/^ey$/, "IY"], [/^e[ea]/, "IY"], [/^a[iy]/, "EY"], [/^oa/, "OW"], [/^oe$/, "OW"], [/^o[iy]/, "OY"],
  [/^a[uw]/, "AO"], [/^oo/, "UW"], [/^ew/, "UW"], [/^ue$/, "UW"],
  [/^ow$/, "OW"], [/^o[uw]/, "AW"], [/^ei/, "EY"], [/^ie$/, "AY"],
];

function match(table, rest, rule) {
  for (const [pattern, out] of table) {
    const m = pattern.exec(rest);
    if (m) return { rule, out, width: m[0].length };
  }
}

function letter(key, i, seenVowel) {
  const c = key[i], prev = key[i - 1], next = key[i + 1], rest = key.slice(i);
  if (rest === "le" && seenVowel && !short[prev]) return { rule: "syllabic-l", out: "AH0 L", width: 2 };
  if (seenVowel && !next && c === "e") return { rule: "silent-e", out: "" };
  if (seenVowel && !next && c === "o") return { rule: "final-o", out: "OW" };
  if (!next && c === "y") return { rule: "final-y", out: seenVowel ? "IY0" : "AY" };
  if (c === "y" && short[next] && !seenVowel) return { rule: "onset-y", out: "Y" };
  if ((c === "c" || c === "g") && /^[eiy]$/.test(next))
    return { rule: "soft-" + c, out: c === "c" ? "S" : "JH" };
  if (c === "s" && short[prev] && short[next]) return { rule: "between-vowels", out: "Z" };
  if (!short[c])
    return { rule: next === c ? "double" : "letter", out: consonant[c], width: next === c ? 2 : 1 };

  // Single written vowels. Avoid lengthening before a weak closed final
  // syllable, or two more syllables (trisyllabic shortening is only a bias).
  const magic = /^[aeiouy][^aeiouy]l?e$/.test(rest) &&
    !(seenVowel && /^(ive|age)$/.test(rest));
  const open = !seenVowel && /^[aeiouy][^aeiouy][aeiouy]/.test(rest)
    && !/(?:ic|ity)$/.test(key) && !/^..(?:[aeo]n|et)$/.test(rest)
    && !/^..[aeiouy]+[^aeiouy]+[aeiouy]/.test(rest);
  // Long u often keeps its glide before a weak suffix, even when the
  // primary stress has moved. Do not apply that shortening bias to u.
  const longU = /^u[^aeiouy][aeiouy]/.test(rest);
  if (magic || open || longU || /^a(?:tion|nge|mous)$/.test(rest)) {
    const glide = c === "u" && (i === 0 || /^[cbmpfvkhg]$/.test(prev));
    return { rule: magic ? "long-before-e" : "open-syllable", out: glide ? "Y UW" : long[c] };
  }
  if (c === "a" && prev === "w" && /^a(?:t|n(?![gk]))/.test(rest))
    return { rule: "rounded-after-w", out: "AA" };
  return { rule: "short", out: short[c] };
}

function stemPhones(key, log, reduce) {
  const out = [], strong = [];
  for (let i = 0; i < key.length;) {
    const rest = key.slice(i);
    const step = (i === 0 ? match(initial, rest, "initial") : undefined)
      ?? (strong.length ? match(weakSuffix, rest, "weak-suffix") : undefined)
      ?? match(groups, rest, "group") ?? letter(key, i, strong.length > 0);
    const width = step.width ?? 1;
    const grapheme = rest.slice(0, width);
    for (const sound of step.out ? step.out.split(" ") : []) {
      if (nucleus.test(sound)) strong.push({ at: out.length, offset: i, width });
      out.push(sound);
    }
    log?.push({ rule: step.rule, grapheme, out: step.out });
    i += width;
  }
  if (!strong.length) return [];
  let primary = 0;
  if (/(tion|sion|cian|[tc]ial|[ct]ious|ious)$/.test(key)) primary = strong.length - 1;
  else if (/ic$/.test(key)) primary = Math.max(0, strong.length - 2);
  else if (/(ity|ical|graphy|logy|ate|ize|ise|ify)$/.test(key)) primary = Math.max(0, strong.length - 3);
  else if (strong.length === 2 && /^(?:a|de|re)[^aeiouy]+/.test(key) &&
           /(?:[aeiou][^aeiouy]e|[aeo][iw][^aeiouy]+)$/.test(key)) primary = 1;
  for (const [n, { at, offset, width }] of strong.entries()) {
    const rest = key.slice(offset);
    // Reduce only a single written vowel outside the stressed syllable.
    if (reduce && n < primary && offset === 1 && /^[dr]e/.test(key) && width === 1) {
      log?.push({ rule: "reduce-prefix", from: out[at], to: "IH", offset });
      out[at] = "IH";
    } else if (reduce && n !== primary && width === 1 &&
               (/^(?:[aeo][nt]|al|a)$/.test(rest) || (offset === 0 && key[0] === "a"))) {
      log?.push({ rule: "reduce", from: out[at], to: "AH", offset });
      out[at] = "AH";
    }
    out[at] += n === primary ? "1" : "0";
  }
  log?.push({ rule: "primary", offset: strong[primary].offset });
  return out;
}

function guess(key, log, reduce) {
  // Undo a single spelling change, then choose the ending by *sound*.
  const m = /^([a-z]{2,}?)(ing|ed|es|s)$/.exec(key);
  if (m && /[aeiouy]/.test(m[1]) && !unsplit.test(key)) {
    let [, stem, ending] = m;
    if (/[^aeiou]i(ed|es)$/.test(key)) stem = stem.slice(0, -1) + "y";
    else if (ending === "ed" || ending === "ing") {
      if (/([^aeiouy])\1$/.test(stem)) stem = stem.slice(0, -1);
      else if (/^(?:[^aeiouy]*|a[^aeiouy])[aeiou][^aeiouywx]$/.test(stem)) stem += "e";
    } else if (ending === "es" && !/(s|x|ch|sh|z)$/.test(stem)) {
      stem += "e"; // Keep the silent e of the stem, as in hopes.
      ending = "s";
    }
    const base = stemPhones(stem, log, reduce);
    if (base.length) {
      const tail = ending === "ing" ? ["IH0", "NG"] :
        ending === "ed" ? pastEnding(base.at(-1)) : sEnding(base.at(-1));
      log?.push({ rule: "inflection", stem, ending, last: base.at(-1), tail });
      return [...base, ...tail];
    }
  }
  const phones = stemPhones(key, log, reduce);
  if (phones.length) return phones;
  log?.push({ rule: "spell" });
  return spell(key);
}

/** Return one inspectable pronunciation per spoken token. Strict mode
 * rejects unknown spellings instead of applying the approximate rules.
 * Pass an edited Set of normalized dictionary keys to pin those readings
 * even where local context would normally override a dictionary entry. */
export function readEnglish(text, {
  dictionary, edited, strict = false, trace = false, reduceUnstressed = true,
} = {}) {
  const tokens = tokenize(text);
  // Keep external data out of the built-in table. Only validate entries when
  // the reader actually needs them (a caller may supply a large dictionary).
  function external(key) {
    if (!dictionary?.has(key)) return;
    const entry = dictionary.get(key);
    if (!Array.isArray(entry) || !entry.length || !Array.from(entry).every(valid))
      throw new Error("Invalid English pronunciation: " + key);
    return entry;
  }
  const lookup = (key) => external(key) ?? lexicon.get(key);
  const pinned = (key) => edited?.has(key) && dictionary?.has(key);
  const words = tokens.map(({ word, key, after }, i) => {
    const steps = trace ? [] : undefined;
    const result = (source, phones) => {
      if (!phones.length || !phones.every(valid))
        throw new Error(`Invalid English pronunciation: ${word}`);
      return trace ? { word, phones, source, after, steps } : { word, phones, source, after };
    };
    if (pinned(key)) return result("cmu", [...external(key)]);
    if (/^-?\d/.test(key)) return result("number", numberPhones(key));
    const special = context(tokens, i);
    if (special) return result("context", special.split(" "));
    const exact = lookup(key);
    if (exact) return result(dictionary?.has(key) ? "cmu" : "lexicon", [...exact]);
    if (/^[A-Z]{1,5}$/.test(word)) return result("letters", spell(key));
    const derived = derive(key, lookup, steps, dictionary);
    if (derived) return result("morphology", derived);
    if (strict) throw new Error(`Unknown English word: ${word}`);
    return result("guess", guess(key.replaceAll("'", ""), steps, reduceUnstressed));
  });
  for (const [i, { key, after }] of tokens.entries()) {
    if (key === "the" && !pinned(key) && !after && vowel(words[i + 1]?.phones[0])) {
      words[i].phones = ["DH", "IY0"];
      words[i].source = "context";
      words[i].steps?.push({ rule: "before-vowel" });
    }
  }
  return words;
}
export const hasEnglishWord = key => lexicon.has(key);
