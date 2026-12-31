import { ambiguous, localReading } from "./context.mjs";
import { compileSpelling } from "./spelling.mjs";
import { numberWords, quantityPattern } from "./numbers.mjs";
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

export function parseSpelling(data) {
  return compileSpelling(data,p=>phone.test(p));
}

const lexicon = parseCMU(vocabulary);

// Keep punctuation on the preceding token. A line wrap within a paragraph
// is whitespace and a blank line is a break.
function tokenize(text) {
  const tokens = [];
  // Match clock and title dots before punctuation, ordinals before word tails.
  const other = /(?:mr|mrs|ms|dr|prof)\.(?=[ \t]+[a-z])|[A-Za-z]+(?:['’][A-Za-z]+)*|\n[ \t]*\n|\S/u;
  const pattern = new RegExp(quantityPattern.source + "|" + other.source,"giu");
  const source = text.replace(/\r\n?/g, "\n");
  for (const match of source.matchAll(pattern)) {
    const [word] = match;
    // A printed unit identifier retains its own offset. Never silently
    // treat dates, fractions, URLs or hashtags as unit numbers.
    const right = source.slice(match.index+1);
    if (word==="&" ||
        word==="#" && /^[ \t]*[a-z]?\d/i.test(right) ||
        word==="/" && /\s/.test(source[match.index-1] ?? "") && /^\s/.test(right)) {
      tokens.push({word,key:word,after:""});
    } else if (/^(?:[a-z]|-?\$?\d)/i.test(word)) {
      // A clock abbreviation can also terminate a complete sentence.
      const stop = /^\d.*[ap]\.?m\.$/i.test(word) &&
        /^\s+[A-Z]/.test(source.slice(match.index+word.length));
      tokens.push({ word, key: fold(word), after: stop ? "." : "",
        attached: /^[A-Za-z]$/.test(source[match.index-1] ?? "") });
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

// Adapted from poidowl/Genesis (755f30a), concepts/genesis/english/words.mjs.
// Copyright (c) 2026 poidowl, MIT. Only the fallback runs these rules.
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
  [/^ture$/, "CH ER0"], [/^sure$/, "ZH ER0"], [/^ssion(?=al(?:ly)?$|$)/, "SH AH0 N"],
  [/^(tion|cian)(?=al(?:ly)?$|$)/, "SH AH0 N"], [/^sion(?=al(?:ly)?$|$)/, "ZH AH0 N"],
  [/^[tc]ial$/, "SH AH0 L"], [/^[ct]ious$/, "SH AH0 S"],
  [/^ious$/, "IY0 AH0 S"], [/^ous$/, "AH0 S"],
  [/^[ai]ble$/, "AH0 B AH0 L"], [/^al(?=ly$|$)/, "AH0 L"], [/^[ao]r$/, "ER0"],
];
const initial = [[/^(kn|gn)/, "N"], [/^wr/, "R"], [/^ps/, "S"]];
const groups = [
  [/^sc(?=[eiy])/, "S"], [/^cc(?=[eiy])/, "K S"],
  [/^alk(?=$|[st])/, "AO K"], [/^mb$/, "M"], [/^eigh/, "EY"], [/^igh/, "AY"], [/^tch/, "CH"], [/^dge/, "JH"], [/^sch/, "S K"],
  [/^sh/, "SH"], [/^ch(?=[lnr])(?!less)/, "K"], [/^ch/, "CH"], [/^th/, "TH"], [/^ph/, "F"], [/^wh/, "W"], [/^ck/, "K"], [/^qu/, "K W"],
  [/^nk/, "NG K"], [/^ng(?=[lr])/, "NG G"], [/^ng(?=e$)/, "N JH"], [/^ng/, "NG"], [/^gh(?=$|[^aeiouy])/, ""],
  [/^ire$/, "AY ER0"], [/^air/, "EH R"], [/^e[ae]r/, "IY R"], [/^are$/, "EH R"], [/^ore$/, "AO R"],
  [/^war/, "W AO R"], [/^ar(?![aeiouyr])/, "AA R"],
  [/^or(?![aeiouyr])/, "AO R"], [/^[eiu]r(?![aeiouyr])/, "ER"],
  [/^e(?=ation|o(?:logy|graphy)$)/, "IY"], [/^i(?=o(?:logy|graphy)$)/, "AY"],
  [/^ey$/, "IY"], [/^e[ea]/, "IY"], [/^a[iy]/, "EY"], [/^oa/, "OW"], [/^oe$/, "OW"], [/^o[iy]/, "OY"],
  [/^a[uw]/, "AO"], [/^oo(?=k$)/, "UH"], [/^oo/, "UW"], [/^ew/, "UW"], [/^ue$/, "UW"],
  [/^ow$/, "OW"], [/^o[uw]/, "AW"], [/^ei/, "EY"], [/^ie$/, "AY"],
];

function match(table, rest) {
  for (const [pattern, sounds] of table) {
    const found = pattern.exec(rest);
    if (found) return [sounds, found[0].length];
  }
}

// Long u can retain a glide after a labial or a velar. The other
// single vowels usually shorten before two further syllables.
function letter(key, i, seen) {
  const c = key[i], prev = key[i - 1], next = key[i + 1], rest = key.slice(i);
  if (rest === "le" && seen && !short[prev]) return ["AH0 L", 2];
  if (c === "e" && seen && !next) return [""];
  if (c === "o" && !next) return ["OW"];
  if (c === "y" && !next) return [!seen ? "AY" : key.endsWith("ify") ? "AY0" : "IY0"];
  if (c === "y" && short[next] && !seen) return ["Y"];
  if (c === "g" && short[prev] && rest === "ger") return ["G"];
  if ((c === "c" || c === "g") && /^[eiy]$/.test(next)) return [c === "c" ? "S" : "JH"];
  if (c === "s" && short[prev] && short[next]) return ["Z"];
  if (!short[c]) return [consonant[c], next === c ? 2 : 1];

  const magic = /^[aeiouy][^aeiouy]l?e$/.test(rest) && !(seen && /^(ive|age)$/.test(rest));
  const open = !seen && /^.[^aeiouy][aeiouy]/.test(rest)
    && !/(?:ic|ity|ical)$/.test(key) && !/^..(?:[aeo]n|et)$/.test(rest)
    && !/^..[aeiouy]+[^aeiouy]+[aeiouy]/.test(rest);
  if (magic || open || /^u[^aeiouy][aeiouy]/.test(rest) || /^a(?:tion(?:ally|al)?|nge|mous)$/.test(rest)) {
    const glide = c === "u" && (i === 0 || /^[cbmpfvkhg]$/.test(prev));
    return [glide ? "Y UW" : long[c]];
  }
  if (c === "a" && prev === "w" && /^a(?:t|n(?![gk]))/.test(rest)) return ["AA"];
  return [short[c]];
}

// Count only movable nuclei. Weak suffixes and a final unstressed y
// already carry their stress marks and never enter this count.
function primaryIndex(key, count) {
  if (/(?:(?:tion|sion)(?:al(?:ly)?)?|cian|[tc]ial|ious)$/.test(key)) return count - 1;
  if (/(?:ic(?:al)?|ity|graphy|logy|ify)$/.test(key)) return Math.max(0, count - 2);
  if (/(?:ate|ize|ise)$/.test(key) && count >= 3) return count - 3;
  if (count >= 2 && /^(?:a|de|re|con|com|pro|pre|dis|in)[^aeiouy]+/.test(key) &&
      /(?:[aeiou][^aeiouy](?:e|er|or)|[aeo][iw][^aeiouy]+|[st]or|able)$/.test(key)) return 1;
  return 0;
}

function stemPhones(key) {
  const out = [], strong = [];
  for (let i = 0; i < key.length;) {
    const rest = key.slice(i);
    const [sounds, width = 1] = (i === 0 ? match(initial, rest) : undefined)
      ?? (strong.length ? match(weakSuffix, rest) : undefined)
      ?? match(groups, rest) ?? letter(key, i, strong.length > 0);
    if (sounds) for (const sound of sounds.split(" ")) {
      if (nucleus.test(sound)) strong.push({ at: out.length, offset: i, width });
      out.push(sound);
    }
    i += width;
  }
  if (!strong.length) return [];
  const primary = primaryIndex(key, strong.length);
  for (const [n, { at, offset, width }] of strong.entries()) {
    const rest = key.slice(offset);
    // Leave one weak syllable before a later primary accent.
    const stress = n === primary ? 1 : n === primary - 2 ? 2 : 0;
    if (!stress && width === 1) {
      if ((n < primary && offset === 1 && /^[dr]e/.test(key)) || /^(?:age|ive)$/.test(rest))
        out[at] = "IH";
      else if (/^(?:[aeo][nt]|ent|a|ogy|aphy)$/.test(rest) ||
               (offset === 0 && key[0] === "a") ||
               (n < primary && /^(?:co|pro)$/.test(key.slice(0, offset + 1)) && !short[rest[1]]))
        out[at] = "AH";
    }
    out[at] += stress;
  }
  return out;
}

// Stress-neutral suffixes preserve the pronunciation of a silent-e
// stem. Keep the whole derivative on the guess path, even for known roots.
const neutralSuffix = {
  less: ["L", "AH0", "S"], ness: ["N", "AH0", "S"], ment: ["M", "AH0", "N", "T"],
  ful: ["F", "AH0", "L"], ly: ["L", "IY0"],
};
function derivedPhones(key) {
  const m = /^(.{2,})(less|ness|ment|ful|ly)$/.exec(key);
  if (m && /[aeiouy]/.test(m[1]) && (m[2] !== "ly" || !m[1].endsWith("l") || m[1].endsWith("al"))) {
    const root = m[1].replace(/([^aeiou])i$/, "$1y");
    const base = lexicon.get(root) ?? stemPhones(root);
    if (base.length) {
      const tail = neutralSuffix[m[2]];
      return [...base, ...(base.at(-1) === "L" && m[2] === "ly" ? tail.slice(1) : tail)];
    }
  }
  return stemPhones(key);
}

function guess(key) {
  // Undo one spelling change, then choose the ending from the final
  // sound. Common singular endings and doubled final vowels stay intact.
  const m = /^([a-z]{2,}?)(ing|ed|es|s)$/.exec(key);
  if (m && /[aeiouy]/.test(m[1]) && !/(?:ss|us|is|ics|eed)$/.test(key)) {
    const [, raw, ending] = m;
    let stem = raw;
    if (/[^aeiou]i(ed|es)$/.test(key)) stem = stem.slice(0, -1) + "y";
    else if (ending === "ed" || ending === "ing") {
      if (/([^aeiouy])\1$/.test(stem)) stem = stem.slice(0, -1);
      else if (/^(?:a|de|re|com|con|pro|pre|dis|in)?[^aeiouy]*[aeiou][^aeiouywx]$/.test(stem))
        stem += "e";
    } else if (ending === "es" && !/(s|x|ch|sh|z)$/.test(stem)) {
      stem += "e";
    }
    const base = derivedPhones(stem);
    if (base.length) {
      const tail = ending === "ing" ? ["IH0", "NG"] :
        ending === "ed" ? pastEnding(base.at(-1)) : sEnding(base.at(-1));
      return [...base, ...tail];
    }
  }
  const phones = derivedPhones(key);
  return phones.length ? phones : spell(key);
}

/** Return one inspectable pronunciation per spoken token. Strict mode
 * rejects unknown spellings instead of applying the approximate rules. */
export function readEnglish(text, { dictionary, strict = false, previousWords, spelling, pronunciations = [] } = {}) {
  if (spelling!==undefined && typeof spelling!=="function") throw Error("Expected parsed spelling rules");
  const tokens = tokenize(text);
  // Pin an edit to one occurrence of an ordinary word. Refuse stale indices
  // instead of quietly applying the correction to a different word.
  if (!Array.isArray(pronunciations)) throw Error("Expected an array of pronunciations");
  const edits = new Map();
  let size = 0;
  for (const edit of pronunciations) {
    const {index, word, phones} = edit ?? {};
    if (!Number.isInteger(index) || typeof word !== "string" || tokens[index]?.word !== word ||
        !/^[A-Za-z]+(?:['’][A-Za-z]+)*$/.test(word) || edits.has(index))
      throw Error("Invalid pronunciation target");
    if (!Array.isArray(phones) || !phones.length || phones.length > 48 ||
        (size += phones.length) > 480 ||
        ![...phones].every(p=>typeof p === "string" && phone.test(p)))
      throw Error("Invalid pronunciation for " + word);
    edits.set(index, [...phones]);
  }
  const lookup = (key) => dictionary?.get(key) ?? lexicon.get(key);
  const words = tokens.map(({ word, key, after }, i) => {
    const result = (source, phones) => {
      if (!phones.length || !phones.every((p) => phone.test(p)))
        throw new Error(`Invalid English pronunciation: ${word}`);
      return { word, phones, source, after };
    };
    if (edits.has(i)) return result("edited", edits.get(i));
    if (key==="&" || key==="#" || key==="/") {
      const name=key==="&" ? "and" : key==="#" ? "number" : "slash";
      return {...result("symbol", [...lexicon.get(name)]),spoken:[name]};
    }
    if (/^-?\$?\d/.test(key)) {
      if (key.includes("$") && /[a-z%]$/.test(key)) throw Error("Conflicting number units");
      const spoken = numberWords(key);
      const parts = spoken.map(w => lexicon.get(w));
      if (parts.some(p=>!p)) throw Error("Missing pronunciation for " + word);
      return {...result("number", parts.flat()), spoken,
        partLengths:parts.map(p=>p.length)};
    }
    if (key.endsWith(".")) {
      const title = {"mr.":"mister","mrs.":"missus","ms.":"miz","dr.":"doctor","prof.":"professor"}[key];
      return {...result("title", [...lexicon.get(title)]),spoken:[title]};
    }
    // A one-word clarification can quote the last reading. Don't borrow
    // across other turns, conflicting readings, or a new sentence.
    if (tokens.length===1 && after==="?" && previousWords &&
        ambiguous(key)) {
      const prior = previousWords.filter(w=>fold(w.word)===key);
      if (prior.length && prior.every(w=>w.phones.join(" ")===prior[0].phones.join(" ")))
        return result("echo", [...prior[0].phones]);
    }
    const special = localReading(tokens, i);
    if (special) return {...result("context", special.phones), cue:special.cue};
    // An address such as B16 uses the name of the letter, including A.
    if (/^[a-z]$/.test(key) && /^\d/.test(tokens[i+1]?.word) && !after &&
        tokens[i+1].attached) return result("letters", spell(key));
    const exact = lookup(key);
    if (exact) return result(dictionary?.has(key) ? "cmu" : "lexicon", [...exact]);
    if (/^[A-Z]{1,5}$/.test(word)) return result("letters", spell(key));
    const derived = derive(key, lookup);
    if (derived) return result("morphology", derived);
    if (strict) throw new Error(`Unknown English word: ${word}`);
    if (spelling) {
      const proposal=spelling(key);
      if (proposal) return {...result("spelling",proposal.phones),letters:proposal.letters};
    }
    return result("guess", guess(key.replaceAll("'", "")));
  });
  for (const [i, { key, after }] of tokens.entries()) {
    if (key === "the" && !edits.has(i) && !after && vowel(words[i + 1]?.phones[0])) {
      words[i].phones = ["DH", "IY0"];
      words[i].source = "context";
    }
  }
  return words;
}
