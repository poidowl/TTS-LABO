// German graphemes -> broad surface IPA. Each array element is one timed
// unit. Word stress is carried by the nucleus, independent of phrase focus.

const nucleus = /au|eu|äu|ai|ei|ay|ey|ie|aa|ee|oo|[aeiouyäöü]/g;
const diphthongs = {ai:"aɪ", ei:"aɪ", ay:"aɪ", ey:"aɪ", au:"aʊ", eu:"ɔʏ", äu:"ɔʏ"};
const long = {a:"aː", ä:"ɛː", e:"eː", i:"iː", o:"oː", ö:"øː", u:"uː", ü:"yː", y:"yː"};
const short = {a:"a", ä:"ɛ", e:"ɛ", i:"ɪ", o:"ɔ", ö:"œ", u:"ʊ", ü:"ʏ", y:"ʏ"};
// Unaccented articles and short prepositional forms. No lookup table.
const weakForm = /^(?:d(?:e[mnrs]|ie|as)|ein(?:e[mnrs]?)?|vo[mn]|a[mn]|i[mn]|zu[mr]?)$/;

function stressIndex(word, nuclei) {
  if (nuclei.length < 2) return 0;
  const ending = /(?:ier(?:e|en|st|t|ung)?|ion(?:en)?|ität(?:en)?|ei)$/.exec(word);
  if (ending) {
    const offset = ending[0].startsWith("io") ? 1 : ending[0].startsWith("itä") ? 2 : 0;
    return nuclei.findIndex(n => n.index >= ending.index + offset);
  }
  const prefix = /^(?:be|ge|ver|zer|emp|ent|er|miss)/.exec(word)?.[0];
  if (prefix && nuclei[0].index + nuclei[0][0].length <= prefix.length &&
      !/^(?:[bg]e(?:h|[lt]t|ld|rg)|er[ds])/.test(word)) return 1;
  return 0;
}

function quality(word, n, between, i, stress, last) {
  const g = n[0];
  if (diphthongs[g]) return diphthongs[g];
  if (i !== stress && g === "e") {
    if (last && between === "r") return "ɐ";
    if ((last && /^(?:n|m|l|s|t|ns|nd|nt)?$/.test(between)) ||
        (i === 0 && /^(?:be|ge)/.test(word))) return "ə";
  }
  // Word-final -um, as in drum or Zentrum. Do not match -uhm or -aum.
  if (last && g==="u" && between==="m") return "ʊ";
  if (g.length === 2 || between.startsWith("h")) return long[g[0]];
  if (last && g==="o" && between==="s" && i!==stress) return "ɔ";
  if (last && i===0 && weakForm.test(word) && /[aiou]/.test(g) && between) return short[g];
  // A single consonant letter between nuclei usually leaves the first
  // syllable open. Double spelling, ck, tz, ch and ng favour lax vowels.
  const tense = between.length <= 1 && !/[xz]/.test(between) || between === "ß";
  if (!tense) return short[g];
  if (i !== stress) return long[g].replace("ː", "");
  return long[g];
}

const simple = {b:"b",d:"d",f:"f",g:"g",h:"h",j:"j",k:"k",l:"l",m:"m",n:"n",
  p:"p",q:"k",r:"ʁ",t:"t",v:"f",w:"v","ß":"s"};
function cluster(raw, prev, next, initial, word) {
  let s = raw;
  if (!initial && s.startsWith("h")) s = s.slice(1);
  if (prev === "ɐ" && s === "r") return [];
  const out = [];
  while (s) {
    const start = initial && !out.length;
    const unit = /^(?:tsch|sch|chs|ch|ck|tz|th|ph|ng|nk|dt|([bcdfgklmnprstz])\1|.)/.exec(s)[0];
    s = s.slice(unit.length);
    const onset = next && !s;
    const c = unit[0];
    if (unit === "sch") out.push("ʃ");
    else if (unit === "tsch") out.push("t","ʃ");
    else if (unit === "chs" && !s.startsWith("t")) out.push("k","s");
    else if (unit.startsWith("ch")) {
      const back = !out.length && /^(?:a|o|u|ɔ|ʊ|aʊ)ː?$/.test(prev);
      out.push(back ? "x" : "ç");
      if (unit === "chs") out.push("s");
    } else if (unit === "ck") out.push("k");
    else if (unit === "ph") out.push("f");
    else if (unit === "th" || unit === "dt") out.push("t");
    else if (unit === "ng" || unit === "nk") {
      out.push("ŋ");
      if (unit === "nk") out.push("k");
    } else if (unit === "tz" || c === "z") out.push("t","s");
    else if (c === "x") out.push("k","s");
    else if (c === "s") out.push(start && /^[tp]/.test(s) ? "ʃ" : onset && unit === "s" ? "z" : "s");
    else if (c === "c") out.push(...(/^[ɛeiɪ]/.test(next) ? ["t","s"] : ["k"]));
    else if (c === "r" && !onset && !out.length && prev.endsWith("ː")) out.push("ɐ̯");
    else if (c === "g" && !next && !s && word.endsWith("ig") && prev === "ɪ") out.push("ç");
    else if ("bdg".includes(c) && !onset && !/^[lr]/.test(s)) out.push({b:"p",d:"t",g:"k"}[c]);
    else out.push(simple[c]);
  }
  return out;
}

export function readWord(input) {
  const word = input.normalize("NFC").toLowerCase();
  if (!/^[a-zäöüß]+(?:-[a-zäöüß]+)*$/.test(word)) throw Error("Expected one German word");
  // Approximate compounds with a linking -en before a new s-onset
  // or a disyllabic -os stem before a vowel. A hyphen also lets the
  // caller supply an explicit boundary for ambiguous compounds.
  const split = /^([^aeiouyäöü]*[aeiouyäöü][^aeiouyäöü]+en)(s[tp]?[aeiouyäöü].{2,})$/.exec(word)
    ?? /^([^aeiouyäöü]*[aeiouyäöü][^aeiouyäöü]+os)([aeiouyäöü].{3,})$/.exec(word);
  const parts = word.includes("-") ? word.split("-") : split?.slice(1) ?? [word];
  const roots = parts.map(readStem);
  const phones = [], boundaries = [], secondary = [];
  for (const root of roots) {
    if (phones.length) {
      boundaries.push(phones.length);
      secondary.push(phones.length+root.stress);
    }
    phones.push(...root.phones);
  }
  return {word, weak:weakForm.test(word), source:parts.every(p=>Object.hasOwn(lexicon,p))?"lexicon":"guess", phones,
    stress:roots[0].stress, boundaries, secondary};
}

// Locally authored broad IPA. Stress indexes refer to nuclei in phones.
// Compound roots use the same entries as standalone words.
const lexicon = {
  helden:[1,"h ɛ l d ə n"], sagen:[1,"z aː g ə n"], kosmos:[1,"k ɔ s m ɔ s"],
  insel:[0,"ɪ n z ə l"], von:[1,"f ɔ n"], der:[1,"d eː ɐ̯"],
  es:[0,"ɛ s"], gibt:[1,"g iː p t"], mit:[1,"m ɪ t"], im:[0,"ɪ m"],
  sind:[1,"z ɪ n t"], war:[1,"v aː ɐ̯"], wir:[1,"v iː ɐ̯"],
  auf:[0,"aʊ f"], nach:[1,"n aː x"], durch:[1,"d ʊ ʁ ç"], viel:[1,"f iː l"],
  über:[0,"yː b ɐ"], für:[1,"f yː ɐ̯"], himmel:[1,"h ɪ m ə l"], welt:[1,"v ɛ l t"],
  sonne:[1,"z ɔ n ə"], mond:[1,"m oː n t"], meer:[1,"m eː ɐ̯"], vogel:[1,"f oː g ə l"],
};
function readStem(word) {
  if (Object.hasOwn(lexicon,word)) {
    const [stress,ipa]=lexicon[word];
    return {phones:ipa.split(" "),stress};
  }
  // Use a non-vowel placeholder for qu so that the u cannot take stress.
  const letters = word.replaceAll("qu","kw");
  const ns = [...letters.matchAll(nucleus)];
  if (!ns.length) throw Error("Spell out abbreviations: " + word);
  const gaps = ns.map((n,i)=>letters.slice(n.index+n[0].length, ns[i+1]?.index));
  const main = Math.max(0,stressIndex(letters, ns));
  const vs = ns.map((n,i)=>quality(word,n,gaps[i],i,main,i===ns.length-1));
  if (word.endsWith("ig") && ns.length > 1 && ns.at(-1)[0] === "i") vs[vs.length-1] = "ɪ";
  if (/tion(?:en)?$/.test(word) && main>0) {
    // Station, Nationen. Separate /ts/ timing and approximate the glide with short i.
    if (main>1) gaps[main-2] = gaps[main-2].replace(/t$/, "tz");
    vs[main-1] = "i";
    vs[main] = "oː";
  }
  const phones = cluster(letters.slice(0, ns[0].index), "", vs[0], true, word);
  let stress;
  for (const [i,v] of vs.entries()) {
    if (i === main) stress = phones.length;
    phones.push(v,...cluster(gaps[i],v,vs[i+1],false,word));
  }
  return {phones, stress};
}

export function phrases(text) {
  const line = text.normalize("NFC").toLowerCase();
  if (/[^a-zäöüß\s,.;:!?…()«»„“”"—–-]/u.test(line))
    throw Error("Unsupported character. Spell out numbers and abbreviations.");
  const parts = [];
  let group = [];
  for (const token of line.match(/[a-zäöüß]+(?:-[a-zäöüß]+)*|[,.!?;:…—–]+/g) ?? []) {
    if (/[a-zäöüß]/.test(token)) group.push(readWord(token));
    else if (group.length) {
      parts.push({words:group, bound:token.includes("?") ? "?" : token[0]});
      group = [];
    }
  }
  if (group.length) parts.push({words:group,bound:"."});
  if (!parts.length) throw Error("No German words");
  return parts;
}
