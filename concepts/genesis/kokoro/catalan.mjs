// Catalan (central Catalan) grapheme-to-phoneme front end & CLI for Genesis.
// Builds on the Spanish front end (spanish.mjs): same U/A/P score planner and FS01/DM02 synthesis,
// with Catalan syllabification, stress, vowel reduction and consonant rules in place of the Spanish ones.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wav } from "../../akina/neon/audio.mjs";
import { decodeDm02 } from "../../akina/neon/codec.mjs";
import { DEFAULT_SEED, encode8 } from "../../akina/neon/score.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render-connected.cjs";

const VOWELS = new Set(["a", "e", "i", "o", "u", "à", "è", "é", "í", "ò", "ó", "ú", "ï", "ü"]);
const ACCENTED = new Set(["à", "è", "é", "í", "ò", "ó", "ú"]);
const BASE = { a: "a", e: "e", i: "i", o: "o", u: "u", à: "a", è: "e", é: "e", í: "i", ò: "o", ó: "o", ú: "u", ï: "i", ü: "u" };
const OPEN = new Set(["è", "ò"]); // open-mid è /ɛ/, ò /ɔ/
const isV = (ch) => VOWELS.has(ch);

// Rising diphthongs: unstressed i/u (and written ü) + vowel, after certain onsets.
const RISING_ONSETS = new Set(["", "b", "d", "f", "g", "k", "p", "t"]);

// Unstressed Catalan function words (articles, prepositions, conjunctions, weak pronouns, auxiliaries).
const CLITICS = new Set([
  "el", "la", "els", "les", "l", "un", "uns", "de", "del", "dels", "d", "a", "al", "als", "en", "n",
  "amb", "per", "i", "o", "que", "si", "em", "et", "es", "ens", "us", "m", "t", "s", "hi", "ho",
  "li", "els", "me", "te", "se", "ne", "lo", "los", "pel", "pels",
]);
// Monosyllables where final -r is kept (central Catalan drops final -r in most polysyllables).
const KEEP_FINAL_R = new Set(["mar", "cor", "or", "car", "pur", "dur", "tir", "bar", "futur", "motor", "amor", "favor", "humor"]);
// Intervocalic x read [ks] (mostly loans); regular intervocalic x is [gz].
const X_KS = new Set(["taxi", "saxo", "oxid", "oxidar", "boxa", "boxador", "fixar", "claxon", "maxima", "maxim", "aproximar", "fixa", "fix"]);
// Learned words with intervocalic s read [s], not [z].
const S_VOICELESS = new Set(["falsificar"]);

const ONSET_CLUSTERS = new Set([
  "pr", "br", "tr", "dr", "kr", "gr", "fr",
  "pl", "bl", "kl", "gl", "fl",
]);

/**
 * Tokenize one lowercased Catalan word (apostrophes already split) into orthographic segments.
 * Each segment: { kind: "V", v, accented, diaeresis, raw } or { kind: "C", c, raw } where c is a
 * Catalan phoneme label (before word-level voicing/devoicing).
 */
function tokenize(word) {
  const w = word;
  const segs = [];
  const C = (c, raw) => segs.push({ kind: "C", c, raw });
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    const nx = w[i + 1] ?? "";
    const nx2 = w[i + 2] ?? "";
    const prevSeg = segs.at(-1);
    const prevIsVowel = prevSeg?.kind === "V";
    const atEnd = (n) => i + n >= w.length;

    if (ch === "·") continue; // l·l handled with l
    if (ch === "i" && nx === "g" && i + 2 >= w.length) {
      // final -ig = [tʃ]; the i is silent after a vowel (vaig, lleig), kept after a consonant (mig)
      if (prevIsVowel) { C("ch", "ig"); i++; continue; }
      segs.push({ kind: "V", v: "i", accented: false, open: false, diaeresis: false, raw: "i" });
      C("ch", "ig"); i++; continue;
    }
    if (ch === "i" && nx === "x" && prevIsVowel) { C("sh", "ix"); i++; continue; }
    if (isV(ch)) {
      segs.push({ kind: "V", v: BASE[ch], accented: ACCENTED.has(ch), open: OPEN.has(ch), diaeresis: ch === "ï" || ch === "ü", raw: ch });
      continue;
    }
    if (ch === "h") continue; // silent
    // digraphs
    if (ch === "n" && nx === "y") { C("ny", "ny"); i++; continue; }
    if (ch === "l" && nx === "l") {
      if (nx2 === "·" || w[i + 2] === "·") { C("l", "l·l"); C("l", "l·l"); i += nx2 === "·" ? 3 : 2; continue; }
      C("ll", "ll"); i++; continue;
    }
    if (ch === "t" && (nx === "x" || (nx === "i" && nx2 === "g" && i + 3 >= w.length) || (nx === "g" && i + 2 >= w.length))) {
      C("ch", w.slice(i, i + 2)); i++; continue;
    }
    if (ch === "t" && nx === "j") { C("jj", "tj"); i++; continue; }
    if (ch === "t" && nx === "g" && "eèéií".includes(nx2 || "_")) { C("jj", "tg"); i++; continue; }
    if (ch === "q" && nx === "ü" && isV(nx2)) { C("k", "qü"); C("w", "qü"); i++; continue; }
    if (ch === "q" && nx === "u") {
      if ("eèéií".includes(nx2 || "_")) { C("k", "qu"); i++; continue; }
      if (nx2 === "ü") { C("k", "qü"); C("w", "qü"); i += 2; continue; }
      if ("aàoòó".includes(nx2)) { C("k", "qu"); C("w", "qu"); i++; continue; }
    }
    if (ch === "g" && nx === "ü" && isV(nx2)) { C("g", "gü"); C("w", "gü"); i++; continue; }
    if (ch === "g" && nx === "u") {
      if ("eèéií".includes(nx2 || "_")) { C("g", "gu"); i++; continue; }
      if (nx2 === "ü") { C("g", "gü"); C("w", "gü"); i += 2; continue; }
      if ("aàoòó".includes(nx2)) { C("g", "gu"); C("w", "gu"); i++; continue; }
    }
    if (ch === "r" && nx === "r") { C("rr", "rr"); i++; continue; }
    if (ch === "s" && nx === "s") { C("s", "ss"); i++; continue; }
    if (ch === "x") {
      const nextIsVowel = isV(nx);
      if (i === 0 || !prevIsVowel) C("sh", "x");
      else if (!nextIsVowel) C("ks", "x");
      else if (X_KS.has(w)) C("ks", "x");
      else C("gz", "x");
      continue;
    }
    if (ch === "c") {
      if (nx === "ç") { C("ks", "cc"); i++; continue; }
      C("eèéií".includes(nx || "_") ? "s" : "k", "c");
      continue;
    }
    if (ch === "ç") { C("s", "ç"); continue; }
    if (ch === "g") { C("eèéií".includes(nx || "_") ? "zh" : "g"); continue; }
    if (ch === "j") { C("zh", "j"); continue; }
    if (ch === "z") { C("z", "z"); continue; }
    if (ch === "y") {
      // vowel in final/after vowel position, consonant [j] before a vowel
      if (isV(nx)) C("y", "y");
      else segs.push({ kind: "V", v: "i", accented: false, open: false, diaeresis: false, raw: "y" });
      continue;
    }
    if (ch === "v") { C("b", "v"); continue; }
    if (ch === "q") { C("k", "q"); continue; } // betacism (central Catalan)
    if (ch === "s") { C("s", "s"); continue; }
    if ("pbtdkfmlnr".includes(ch)) { C(ch, ch); continue; }
    if (ch === "w") { C("w", ch); continue; }
    // other letters (foreign) ignored
  }
  return segs;
}

/**
 * Syllabify a Catalan word and choose the stressed syllable (-1 for clitics).
 */
export function syllabifyCatalanWord(rawWord) {
  const w = rawWord.normalize("NFC").toLowerCase().replace(/[^a-zàèéíòóúïüç·]/g, "");
  const segs = tokenize(w);
  const vIdx = segs.map((s, i) => (s.kind === "V" ? i : -1)).filter((i) => i >= 0);
  if (!vIdx.length) return { syllables: [], stressIndex: -1, segs, word: w };

  // Nucleus grouping: split vowel sequences at hiatus.
  const nuclei = []; // arrays of segment indices
  let cur = [vIdx[0]];
  for (let k = 1; k < vIdx.length; k++) {
    const a = vIdx[k - 1], b = vIdx[k];
    if (b !== a + 1) { nuclei.push(cur); cur = [b]; continue; } // consonant between
    const A = segs[a], B = segs[b];
    const onsetSegs = [];
    for (let j = a - 1; j >= 0 && segs[j].kind === "C"; j--) onsetSegs.unshift(segs[j]);
    const onset = onsetSegs.map((s) => s.c).join("");
    let hiatus = false;
    if (A.diaeresis || B.diaeresis || A.accented || B.accented) hiatus = true;
    else if (A.v === B.v) hiatus = true;
    else if ("iu".includes(A.v) && !"iu".includes(B.v)) {
      // rising diphthong only after allowed onset; otherwise hiatus (e.g. dia, client, suau)
      hiatus = !RISING_ONSETS.has(onset);
    } else if (!"iu".includes(A.v) && !"iu".includes(B.v)) hiatus = true; // e.g. idea, real
    if (hiatus) { nuclei.push(cur); cur = [b]; } else cur.push(b);
  }
  nuclei.push(cur);

  const syllables = nuclei.map((n) => ({ onset: [], nucleus: n.map((i) => segs[i]), coda: [] }));
  for (let k = 0; k < nuclei[0][0]; k++) syllables[0].onset.push(segs[k]);
  for (let s = 0; s < nuclei.length - 1; s++) {
    const cons = segs.slice(nuclei[s].at(-1) + 1, nuclei[s + 1][0]);
    let splitAt = 0;
    if (cons.length === 1) splitAt = 0;
    else if (cons.length === 2) splitAt = ONSET_CLUSTERS.has(cons[0].c + cons[1].c) ? 0 : 1;
    else if (cons.length >= 3) {
      const lastTwo = cons.at(-2).c + cons.at(-1).c;
      splitAt = ONSET_CLUSTERS.has(lastTwo) ? cons.length - 2 : cons.length - 1;
    }
    syllables[s].coda.push(...cons.slice(0, splitAt));
    syllables[s + 1].onset.push(...cons.slice(splitAt));
  }
  for (let k = nuclei.at(-1).at(-1) + 1; k < segs.length; k++) syllables.at(-1).coda.push(segs[k]);

  let stressIndex = syllables.findIndex((sy) => sy.nucleus.some((v) => v.accented));
  if (stressIndex === -1) {
    if (syllables.length === 1) {
      stressIndex = CLITICS.has(w) ? -1 : 0;
    } else {
      const letters = w.replace(/·/g, "");
      const last = letters.at(-1);
      const penultimateByDefault =
        isV(last) ||
        ((last === "s" || last === "n") && isV(letters.at(-2) ?? ""));
      // -en / -in endings: penultimate by default; -an, -on, -un: final.
      const weakEnIn = last === "n" && "ei".includes(BASE[letters.at(-2)] ?? "");
      const strong = isV(last) || (last === "s" && isV(letters.at(-2) ?? "")) || weakEnIn;
      void penultimateByDefault;
      stressIndex = strong ? syllables.length - 2 : syllables.length - 1;
    }
  }
  return { syllables, stressIndex, segs, word: w };
}

// Voicing classes for assimilation.
const VOICELESS = new Set(["p", "t", "k", "f", "s", "sh", "ch", "ks"]);
const VOICED = new Set(["b", "d", "g", "z", "zh", "jj", "m", "n", "ny", "l", "ll", "r", "rr", "y", "w"]);
const DEVOICE = { b: "p", d: "t", g: "k", z: "s", zh: "sh", jj: "ch" };
const VOICE = { p: "b", t: "d", k: "g", s: "z", sh: "zh", ch: "jj", f: "b" };

/**
 * Convert one Catalan word to a sequence of Catalan phoneme tokens with syllable/stress info.
 * nextSound: first phoneme of the next word in the same phrase (for sandhi), or null.
 */
function wordToCatalanPhones(word, nextSound) {
  const { syllables, stressIndex } = syllabifyCatalanWord(word);
  const out = [];
  syllables.forEach((sy, s) => {
    const stressed = s === stressIndex;
    for (const c of sy.onset) out.push({ c: c.c, raw: c.raw, coda: false, syl: s });
    // nucleus
    const nuc = sy.nucleus;
    let mainIdx = nuc.findIndex((v) => v.accented);
    if (mainIdx === -1) {
      mainIdx = nuc.findIndex((v) => !"iu".includes(v.v));
      if (mainIdx === -1) mainIdx = 0;
      if (nuc.length === 2 && "iu".includes(nuc[0].v) && !"iu".includes(nuc[1].v)) mainIdx = 1;
    }
    nuc.forEach((v, k) => {
      if (nuc.length > 1 && k !== mainIdx && "iu".includes(v.v)) {
        out.push({ glide: v.v === "i" ? "y" : "w", raw: v.raw, syl: s });
      } else {
        out.push({ vowel: v.v, open: v.open, raw: v.raw, stressed, syl: s });
      }
    });
    for (const c of sy.coda) out.push({ c: c.c, raw: c.raw, coda: true, syl: s });
  });

  // Expand clusters written as one letter.
  const exp = [];
  for (const t of out) {
    if (t.c === "ks") exp.push({ ...t, c: "k" }, { ...t, c: "s" });
    else if (t.c === "gz") exp.push({ ...t, c: "g" }, { ...t, c: "z" });
    else exp.push(t);
  }

  const isFinalWord = (i) => exp.slice(i + 1).every((t) => t.glide);
  for (let i = 0; i < exp.length; i++) {
    const t = exp[i];
    if (!t.c) continue;
    const next = exp[i + 1];
    const prev = exp[i - 1];
    const wordFinal = isFinalWord(i);
    const nextC = next?.c ?? (wordFinal && !next ? nextSound : null);
    const nextIsVowelOrGlide = next ? Boolean(next.vowel || next.glide) : false;

    // final -r deletion in polysyllables (not before a vowel-initial following word: kept as liaison? dropped too in casual speech; dropped)
    if (t.c === "r" && wordFinal && syllables.length > 1 && !KEEP_FINAL_R.has(syllabifyCatalanWord(word).word)) {
      t.drop = true;
      continue;
    }
    // intervocalic s → z (and single s between vowel and voiced consonant is kept s)
    if (t.c === "s" && prev && (prev.vowel || prev.glide) && nextIsVowelOrGlide && t.raw !== "ss" && t.raw !== "c" && t.raw !== "ç") {
      t.c = "z";
    }
    if (t.c === "s" && t.raw === "s" && prev && (prev.vowel || prev.glide) && nextIsVowelOrGlide && S_VOICELESS.has(word)) t.c = "s";
    if (t.coda || wordFinal) {
      // regressive voicing before a voiced consonant (within word or across words)
      if (nextC && VOICED.has(nextC) && VOICE[t.c] && !(t.c === "f")) t.c = VOICE[t.c];
      // final devoicing at word end before pause/voiceless, and before voiceless consonants
      if ((wordFinal && (!nextC || VOICELESS.has(nextC))) || (nextC && VOICELESS.has(nextC))) {
        if (DEVOICE[t.c]) t.c = DEVOICE[t.c];
      }
    }
    // b/d/g softening between vowels is not represented (Japanese inventory keeps b/d/g).
  }
  return { phones: exp.filter((t) => !t.drop), syllables: syllables.length, stressIndex };
}

function pushGenesis(out, requested, raw, durScale, acc = false) {
  out.push({ requested, kana: raw, long: 0, acc, durScale });
}

function emitConsonant(out, t, ctx) {
  const c = t.c, raw = t.raw;
  const coda = t.coda;
  switch (c) {
    case "ny":
      pushGenesis(out, "n", raw, 0.75);
      pushGenesis(out, "y", raw, 0.65);
      return;
    case "ll":
      // palatal lateral /ʎ/ -> ry (palatalized liquid), approximation
      pushGenesis(out, "ry", raw, coda ? 0.8 : 1.0);
      return;
    case "l":
      pushGenesis(out, "r", raw, coda ? 0.8 : 1.0);
      return;
    case "r":
      pushGenesis(out, "r", raw, coda ? 0.7 : 0.6);
      return;
    case "rr":
      for (let k = 0; k < 3; k++) pushGenesis(out, "r", raw, 0.55);
      return;
    case "sh":
      pushGenesis(out, "sh", raw, coda ? 0.8 : 1.0);
      return;
    case "zh":
      pushGenesis(out, "j", raw, coda ? 0.8 : 1.0); // voiced /ʒ/ -> Japanese j [dʑ~ʑ]
      return;
    case "jj":
      pushGenesis(out, "j", raw, coda ? 0.85 : 1.05); // /dʒ/
      return;
    case "z":
      pushGenesis(out, "z", raw, coda ? 0.75 : 1.0);
      return;
    case "ch":
      pushGenesis(out, "ch", raw, coda ? 0.8 : 1.0);
      return;
    case "n":
      if (coda) {
        let sym = "N";
        if (ctx.nextC && "pbm".includes(ctx.nextC)) sym = "m";
        else if (ctx.nextC && ["t", "d", "s", "z", "r", "rr", "l", "n", "ch"].includes(ctx.nextC)) sym = "n";
        pushGenesis(out, sym, raw, 0.75);
        return;
      }
      pushGenesis(out, "n", raw, 1.0);
      return;
    case "w":
      pushGenesis(out, "w", raw, 0.7);
      return;
    case "y":
      pushGenesis(out, "y", raw, 0.7);
      return;
    default: {
      const known = new Set(["p", "t", "k", "b", "d", "g", "f", "s", "m"]);
      const sym = known.has(c) ? c : "h";
      pushGenesis(out, sym, raw, coda ? (sym === "s" ? 0.75 : 0.65) : 1.0);
    }
  }
}

function emitVowel(out, t) {
  let v = t.vowel;
  if (!t.stressed && (v === "a" || v === "e")) v = "e"; // schwa /ə/ -> e (approximation)
  if (v === "o" && !t.stressed) v = "u"; // unstressed o -> u
  pushGenesis(out, v, t.raw, t.stressed ? 1.25 : 0.95, t.stressed);
}

function firstSoundOf(word) {
  const { phones } = wordToCatalanPhones(word, null);
  const t = phones[0];
  if (!t) return null;
  if (t.vowel) return "V";
  if (t.glide) return t.glide;
  return t.c;
}

const WORD_RE = /[a-zàèéíòóúïüç]+(?:[·'-][a-zàèéíòóúïüç]*)*|[,.;:!?…()«»"—–-]/giu;

/**
 * Convert Catalan text into Genesis algebra parts: [{ run: [...], bound }].
 * Apostrophes split clitics (l'any, d'acord, se'n); hyphens join (verb-clitic) and are dropped.
 */
export function catalanToParts(text) {
  if (typeof text !== "string" || !text.trim()) throw Error("Catalan text is required");
  const normalized = text.normalize("NFC").replace(/[’‘]/g, "'").replace(/ŀ/g, "l·").trim();
  const parts = [];
  let words = []; // words of the current phrase
  const flush = (bound) => {
    if (!words.length) return;
    const run = [];
    words.forEach((wd, k) => {
      if (typeof wd !== "string") {
        pushGenesis(run, wd.bare === "l" ? "r" : wd.bare, wd.bare, 0.8);
        return;
      }
      const nxw = words[k + 1];
      const next = k + 1 < words.length ? (typeof nxw === "string" ? firstSoundOf(nxw) : nxw.bare === "l" ? "r" : "n") : null;
      const { phones } = wordToCatalanPhones(wd, next === "V" ? null : next);
      const nextVowel = next === "V";
      phones.forEach((t, i) => {
        if (t.vowel) emitVowel(run, t);
        else if (t.glide) pushGenesis(run, t.glide, t.raw, 0.6);
        else {
          // word-final obstruent before a vowel-initial next word: keep voiced (liaison), e.g. els amics
          let tt = t;
          if (i === phones.length - 1 && nextVowel) {
            const base = wordToCatalanPhones(wd, "b").phones;
            tt = base[base.length - 1] ?? t;
            if (tt.vowel || tt.glide) tt = t;
          }
          const nx = phones[i + 1];
          emitConsonant(run, tt, { nextC: nx?.c ?? (i === phones.length - 1 ? (nextVowel ? null : next) : null) });
        }
      });
    });
    parts.push({ run, bound });
    words = [];
  };
  for (const m of normalized.matchAll(WORD_RE)) {
    const tok = m[0];
    if (/^[,.;:!?…()«»"—–-]$/.test(tok)) {
      if (tok === "¿" || tok === "¡" || "()«»\"".includes(tok)) continue;
      const bound = tok === "?" ? "?" : tok === "!" ? "!" : /[.;:…]/.test(tok) ? "." : ",";
      if (words.length) flush(bound);
      else if (parts.length && (bound === "?" || ("!.".includes(bound) && !"!?".includes(parts.at(-1).bound)))) parts.at(-1).bound = bound;
      continue;
    }
    const pieces = tok.toLowerCase().split(/[']/);
    pieces.forEach((piece, pi) => {
      const following = pieces[pi + 1] ?? "";
      for (const sub of piece.split(/-/)) {
        const letters = sub.replace(/[^a-zàèéíòóúïüç·]/g, "");
        if (!letters) continue;
        if (![...letters].some(isV)) {
          // vowel-less clitic: l' [l], n' [n], and d'/m'/t'/s' [də mə tə sə] before a consonant
          if (letters === "l" || letters === "n") words.push({ bare: letters });
          else if (pi + 1 < pieces.length && isV(following[0] ?? "")) words.push({ bare: letters });
          else words.push(letters + "e");
          continue;
        }
        words.push(letters);
      }
    });
  }
  flush("");
  if (!parts.length) throw Error("No Catalan words found in input");
  return parts;
}



// Self-contained U/A/P score planner for arbitrary phoneme parts (mirrors concepts/akina/neon/algebra.mjs
// without modifying synced AKINA source files).
const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const median = (x) => {
  const a = x.slice().sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const isp = (s, v) => v.split(" ").includes(s);
const isVowelSym = (s) => isp(s, "a i u e o");
const phoneFamily = (s) =>
  isVowelSym(s)
    ? "vow"
    : isp(s, "m n N my ny")
      ? "nasal"
      : isp(s, "k p t ky py ty kw")
        ? "stop"
        : isp(s, "s sh h hy f fy ch ts")
          ? "fric"
          : isp(s, "I U cl")
            ? "silent"
            : isp(s, "r y w ry")
              ? "glide"
              : s === "#"
                ? "edge"
                : "other";
const PHASE_GRID = array(7, (i) => 0.05 + 0.15 * i);
const CURVE_GRID = array(13, (i) => i / 12);
const lerp = (a, b, t) => a + t * (b - a);
function sampleGrid(x, grid, t) {
  let i = 0;
  while (i < grid.length - 2 && grid[i + 1] < t) i++;
  const u = clamp((t - grid[i]) / (grid[i + 1] - grid[i]), 0, 1);
  return typeof x[i] === "number" ? lerp(x[i], x[i + 1], u) : x[i].map((v, j) => lerp(v, x[i + 1][j], u));
}
const PHONE_ALIAS = {
  z: "j", j: "z", f: "h", v: "b", ts: "ch", ch: "sh", b: "d", p: "t", g: "d", d: "g",
  w: "u", y: "i", N: "n", r: "d", h: "s", m: "n", n: "m", cl: "k", I: "i", U: "u", kw: "k", gw: "g",
};
function proxyPhone(s, A) {
  const q = s.length > 1 && s.endsWith("y") ? s.slice(0, -1) : s;
  for (const key of [s, q, PHONE_ALIAS[q]]) if (A.targets[key]) return key;
  throw Error("実例も代用先もない音です  " + s);
}

function generateParts(parts, model, { options = "UAP", speed = 1, direction = "auto", offset = 0, contrast = 1, gain = 0, link = false } = {}) {
  if (model?.version !== 1 || model.hop_ms !== 10 || !model.U || !model.A || !model.P)
    throw Error("Expected v1 and 10 ms per hop");
  if (!(speed >= 0.5 && speed <= 2) || !["auto", "level", "pooled", "rise", "fall"].includes(direction))
    throw Error("速度か抑揚指定が範囲外です");
  if (!/^(U?A?P?)$/.test(options)) throw Error("操作は U A P の順で指定してください");
  if (!(offset >= -12 && offset <= 12 && gain >= -30 && gain <= 6 && contrast >= 0 && contrast <= 2))
    throw Error("音高・音量・抑揚の指定範囲外");
  const { U, A, P } = model;
  if (link && (!options.includes("AP") || !P.link)) throw Error("連動は発音と韻律を有効にしてください");
  if (link) gain += P.link.slope * offset;

  const events = [];
  let now = 0;
  const append = (q, hops) => {
    if (!Number.isSafeInteger(hops) || hops <= 0) throw Error("Invalid phone duration");
    events.push({ ...q, lo: now, hi: now + hops });
    now += hops;
  };
  const pause = (hops) => append({ symbol: "_", group: -1 }, hops);
  pause(8);
  parts.forEach(({ run, bound = "" }, group) => {
    let mode = direction === "auto" ? (bound === "?" ? "rise" : "pooled") : direction;
    if (!options.includes("P")) mode = "level";
    if (!P.modes[mode]) {
      if (direction !== "auto") throw Error("この抑揚の実例が足りません");
      mode = "pooled";
    }
    const phones = run.map((e) => proxyPhone(e.requested, A));
    run.forEach((e, i) => {
      const symbol = phones[i], prev = phones[i - 1] ?? "#", post = phones[i + 1] ?? "#";
      const zone = phones.length === 1 ? "solo" : !i ? "start" : i === phones.length - 1 ? "end" : "middle";
      const keys = [
        "zone|" + phoneFamily(symbol) + "|" + zone,
        "left|" + phoneFamily(symbol) + "|" + phoneFamily(prev),
        "right|" + phoneFamily(symbol) + "|" + phoneFamily(post),
        "after|" + symbol + "|" + prev,
        "before|" + symbol + "|" + post,
      ];
      const durationKeys = options.includes("U") ? keys.filter((k) => U.effects[k]) : [];
      const centre = U.centres[symbol];
      if (!Number.isFinite(centre) || centre <= 0) throw Error("Missing duration for " + symbol);
      const baseT =
        clamp(centre * Math.exp(durationKeys.reduce((v, k) => v + U.effects[k].offset, 0)), 2, 40) +
        (e.long ?? 0) * centre;
      const hops = baseT * (e.durScale ?? 1);
      append({ ...e, spelling: e.requested, symbol, prev, post, group, mode, keys }, Math.max(2, even(hops / speed)));
    });
    if (group < parts.length - 1) {
      const end = "。.!?".includes(bound);
      const gap = options.includes("U") ? U[end ? "long" : "short"] : end ? 55 : 20;
      pause(Math.max(1, even(gap / speed)));
    }
  });
  pause(12);
  if (now > 3000) throw Error("30秒以内に収まるように入力を短くしてください");

  const frames = [];
  for (let start = 0; start < events.length; ) {
    const e0 = events[start];
    if (e0.group < 0) {
      for (let j = e0.lo; j < e0.hi; j++) frames.push(null);
      start++;
      continue;
    }
    let end = start + 1;
    while (end < events.length && events[end].group === e0.group) end++;
    const begin = e0.lo, size = events[end - 1].hi - begin;
    let previous = null;
    for (const e of events.slice(start, end)) {
      const s = e.symbol, kind = phoneFamily(s), n = e.hi - e.lo;
      const law = A.targets[s].map((row) => row.slice());
      if (options.includes("A")) {
        if (previous) {
          const k = A.memory[kind].k;
          for (let i = 0; i < 7; i++)
            for (let j = 0; j < 129; j++) law[i][j] = k[i] * previous[j] + (1 - k[i]) * law[i][j];
        }
        for (const key of e.keys.slice(1)) {
          if (!A.effects[key]) continue;
          const { delta } = A.effects[key];
          for (let i = 0; i < 7; i++) for (let j = 0; j < 141; j++) law[i][j] += delta[i][j];
        }
        const mid = law[3][140];
        for (const [pr, t] of [[kind, 12], [s, 5]]) {
          const v = A.edges[pr + "|" + phoneFamily(e.post)];
          if (!v) continue;
          const w = v.mass / (v.mass + t);
          for (let i = 0; i < 7; i++) law[i][140] = (1 - w) * law[i][140] + w * (mid + v.shape[i]);
        }
      }
      const rows = array(n, (i) => sampleGrid(law, PHASE_GRID, (i + 0.5) / n));
      if (options.includes("A") && A.stops[s]) {
        const base = A.stops[s], loc = A.stops[s + "|" + e.post];
        const w = loc ? loc.mass / (loc.mass + 4) : 0;
        const stop = loc ? base.law.map((v, i) => v.map((a, j) => (1 - w) * a + w * loc.law[i][j])) : base.law;
        const r = Math.max(1, n - base.to), u = Math.max(r + 4, n - 1);
        const knots = [r - 2, r - 1, r, r + 1, r + 2, 0.5 * (r + 2 + u), u];
        for (let j = 0; j < n; j++) {
          if (j < r - 2) rows[j][140] = Math.min(rows[j][140], stop[0][140]);
          else rows[j] = sampleGrid(stop, knots, j);
        }
      }
      previous = law.at(-1);
      const st = [];
      rows.forEach((row, i) => {
        const x = (i + 0.5) / rows.length;
        let [pitch, db] = sampleGrid(P.modes[e.mode].knots, CURVE_GRID, (e.lo + i + 0.5 - begin) / size);
        if (options.includes("P")) {
          const z = P.inflections[phoneFamily(e.prev)];
          if (isVowelSym(e.symbol) && z) pitch += sampleGrid(z.st, PHASE_GRID, x);
          if (e.acc) pitch += 2 * Math.sin(Math.PI * x);
        }
        st.push(contrast * pitch + (1 - contrast) * P.base[0] + offset);
        row[140] += db * contrast + (1 - contrast) * P.base[1] + gain;
      });
      if (link && P.link?.by_phone[e.symbol]) {
        const m = P.link, info = m.by_phone[e.symbol];
        const x = [median(st), median(rows.map((q) => q[140]))].map((v, i) =>
          clamp(v - info.centre[i], m.limits[0][i], m.limits[1][i]),
        );
        for (const row of rows)
          for (let j = 0; j < 134; j++) {
            row[j] += x[0] * m.beta[0][j] + x[1] * m.beta[1][j];
            if (j >= 129) row[j] = clamp(row[j], 0, 1);
          }
      }
      rows.forEach((row, i) => frames.push({ row, hz: 220 * 2 ** (st[i] / 12) }));
    }
    start = end;
  }
  return { events, frames };
}

/**
 * Synthesize Catalan text with a loaded Genesis voice model ({ model }) into 48 kHz mono PCM16 WAV.
 */
export function synthesizeCatalan(text, voice, { format = "fs01", speed = 1, options = "UAP", direction = "auto", gain = 0 } = {}) {
  const model = voice?.model ?? voice;
  if (!model || model.version !== 1) throw Error("Expected a Genesis v1 voice.laws.json model");
  const parts = catalanToParts(text);
  // Do not use Japanese OpenJTalk moraNotes for Catalan.
  const score = generateParts(parts, model, { options, speed, direction, gain });
  let pcm;
  if (format === "dm02") {
    const { bytes } = encode8(score.frames);
    pcm = decodeDm02(bytes, { seed: DEFAULT_SEED, announcer: true });
  } else if (format === "fs01") {
    const fs01 = Buffer.from(encode132(score.frames));
    pcm = render(fs01);
  } else {
    throw Error("Unknown format: " + format);
  }
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  const { bytes: wavBytes, clipped } = wav(pcm);
  return {
    pcm,
    wavBytes,
    clipped,
    durationSec: pcm.length / 48000,
    peakDbfs: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    frames: score.frames.length,
    parts,
  };
}

function checkOutsideGit(dest) {
  const full = resolve(dest);
  const parent = dirname(full);
  mkdirSync(parent, { recursive: true });
  let p = realpathSync(parent);
  for (;;) {
    const g = join(p, ".git");
    if (
      (existsSync(g) && (statSync(g).isFile() || existsSync(join(g, "HEAD")))) ||
      ["HEAD", "objects", "refs"].every((k) => existsSync(join(p, k)))
    ) {
      throw Error("Gitの外に保存してください");
    }
    if (dirname(p) === p) break;
    p = dirname(p);
  }
  return join(realpathSync(parent), basename(full));
}

function parseCli(argv) {
  const opts = { format: "fs01", speed: 1, printPhones: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pair") opts.pair = argv[++i];
    else if (a === "--rules") opts.rules = argv[++i];
    else if (a === "--text") opts.text = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--format") opts.format = argv[++i];
    else if (a === "--speed") opts.speed = Number(argv[++i]);
    else if (a === "--print-phones") opts.printPhones = true;
    else throw Error("Unknown argument: " + a);
  }
  return opts;
}

function main(argv) {
  const opts = parseCli(argv);
  if (!opts.text) {
    throw Error('Usage: node concepts/genesis/kokoro/catalan.mjs --pair DIR --text "Bon dia!" --out /path/outside/git/out.wav');
  }
  const parts = catalanToParts(opts.text);
  if (opts.printPhones) {
    console.log(
      JSON.stringify(
        parts.map((p) => ({
          bound: p.bound,
          phones: p.run.map((e) => (e.acc ? e.requested.toUpperCase() : e.requested)),
        })),
      ),
    );
    if (!opts.pair && !opts.rules) return;
  }
  const rulesPath = opts.rules ?? (opts.pair ? join(opts.pair, "voice.laws.json") : null);
  if (!rulesPath) throw Error("Specify --pair DIR or --rules voice.laws.json");
  if (!opts.out) throw Error("Specify --out /path/outside/git/out.wav");
  const outPath = checkOutsideGit(opts.out);
  const model = JSON.parse(readFileSync(rulesPath, "utf8"));
  const res = synthesizeCatalan(opts.text, model, { format: opts.format, speed: opts.speed });
  writeFileSync(outPath, res.wavBytes, { mode: 0o600 });
  console.log(
    JSON.stringify({
      out: outPath,
      format: opts.format,
      duration_sec: Number(res.durationSec.toFixed(3)),
      peak_dbfs: Number(res.peakDbfs.toFixed(2)),
      clipped: res.clipped,
      frames: res.frames,
    }),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main(process.argv.slice(2));
}
