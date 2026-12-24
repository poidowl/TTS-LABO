// Catalan (Central Catalan by default, regional profiles in catalan-dialects.mjs) G2P & speaker-adapted articulatory synthesizer for Genesis.
// Phonology follows Carbonell & Llisterri (1992) "Catalan", Illustrations of the IPA, JIPA 22(1-2):53-56:
//   - 7 stressed vowels /i e ɛ a ɔ o u/; unstressed /a e ɛ/ -> [ə], /o ɔ/ -> [u]
//   - Voiced plosives /b d g/ -> approximants [β ð ɣ] after vowel or liquid (not after pause; /d/ not after /l/)
//   - Voiceless plosives /p t k/ unaspirated
//   - Word-final obstruent devoicing & voicing assimilation (fricatives also voice before a vowel; plosives stay voiceless before a vowel)
//   - Velarized dark /l/ [ɫ] (darker in coda), palatal lateral /ʎ/ (ll), palatal nasal /ɲ/ (ny), voiced /z ʒ dʒ dz/
//   - Final nasal/lateral + stop clusters drop the stop (pont [pɔn], molt [moɫ], moment [muˈmen])
//   - Final -r and plural -rs dropped in polysyllables (parlar, carrers) with exceptions (futur, mar, cor)
//   - Falling diphthongs at word end are oxytone (avui [əˈβuj], estiu, palau); -ment adverbs double-stressed
//   - Speaker-adapted articulatory tract renders 141-dim FS01/DM02 frames calibrated to the loaded Genesis voice table
//     (inherits speaker F0, vocal-tract scale, spectral tilt, and breathiness from voice.laws.json).
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wav } from "../../akina/neon/audio.mjs";
import { decodeDm02 } from "../../akina/neon/codec.mjs";
import { DEFAULT_SEED, encode8 } from "../../akina/neon/score.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render-connected.cjs";
import { applyDialect, resolveCatalanDialect, CATALAN_DIALECTS } from "./catalan-dialects.mjs";
import { polarContour } from "./catalan-intonation.mjs";

const VOWELS = new Set(["a", "e", "i", "o", "u", "à", "è", "é", "í", "ò", "ó", "ú", "ï", "ü"]);
const ACCENTED = new Set(["à", "è", "é", "í", "ò", "ó", "ú"]);
const BASE = { a: "a", e: "e", i: "i", o: "o", u: "u", à: "a", è: "e", é: "e", í: "i", ò: "o", ó: "o", ú: "u", ï: "i", ü: "u" };
const OPEN = new Set(["è", "ò"]);
const isV = (ch) => VOWELS.has(ch);

// Rising diphthongs (unstressed i/u + vowel) allowed after these onsets.
const RISING_ONSETS = new Set(["", "b", "d", "f", "g", "k", "p", "t"]);

// Unstressed Catalan function words (articles, prepositions, conjunctions, weak pronouns, auxiliaries).
const CLITICS = new Set([
  "el", "la", "els", "les", "l", "un", "una", "uns", "unes",
  "de", "del", "dels", "d", "a", "al", "als", "en", "n",
  "amb", "per", "pel", "pels", "des", "com", "i", "o", "que", "si",
  "em", "et", "es", "ens", "us", "m", "t", "s", "hi", "ho",
  "li", "me", "te", "se", "ne", "lo", "los", "nos", "vos",
  "he", "ha", "hem", "heu", "han",
  "va", "vas", "vam", "vau", "van",
]);

// Words where final -r (and -rs) is pronounced in Central Catalan.
const KEEP_FINAL_R = new Set([
  "mar", "mars", "cor", "cors", "or", "car", "pur", "dur", "tir", "bar", "bars",
  "per", "futur", "futurs", "motor", "motors", "amor", "amors", "favor", "favors", "humor",
  "flor", "flors", "factor", "factors", "doctor", "doctors", "actor", "actors", "autor", "autors",
  "hivern", "fort", "forts",
]);

// Intervocalic x read [ks] (mostly loans); regular intervocalic x is [gz].
const X_KS = new Set([
  "taxi", "taxis", "saxo", "òxid", "oxid", "oxidar", "boxa", "boxador",
  "fixar", "clàxon", "claxon", "màxima", "màxim", "aproximar", "fixa", "fix",
]);

// Common words with open stressed /ɛ/ or /ɔ/ not marked by a grave accent.
const OPEN_E_WORDS = new Set([
  "terra", "cel", "mel", "pell", "fel", "gel", "vel", "set", "setze", "verd", "verda", "verds", "fred", "freda", "freds",
  "temps", "vent", "cent", "dent", "gent", "ment", "lent", "lenta", "tren", "trens", "nen", "nena", "nens", "nenes",
  "vella", "vell", "vells", "bell", "bella", "hivern", "obert", "oberta", "cert", "certa",
  "aquest", "aquesta", "aquests", "aquestes", "aquell", "aquella", "aquells", "aquelles",
  "metge", "col·legi", "peu", "deu", "veu", "veuen", "treu", "seva", "meva", "teva", "guerra", "festa",
  "projecte", "objecte", "correcte", "perfecte", "directe", "exemple", "sempre", "febre",
]);
const OPEN_O_WORDS = new Set([
  "sol", "cor", "or", "por", "fort", "forta", "forts", "mort", "morta", "port", "nord", "sort", "hort",
  "foc", "joc", "jocs", "lloc", "llocs", "groc", "groga", "nou", "nova", "nous", "noves", "ou", "ous", "bou", "pou",
  "bon", "bona", "bons", "bones", "dona", "dones", "home", "homes", "poble", "pobles", "escola", "roda", "rosa", "cosa", "coses",
  "nota", "porta", "hora", "hores", "fora", "aleshores", "volta", "molta", "ploure", "moure", "coure", "còrrer",
  "cotxe", "cotxes", "roig", "roja", "boig", "boja", "noi", "noia", "nois", "noies", "oli", "ull", "ulls", "full", "fulls",
  "sofà", "fosc", "fosca", "bosc", "boscos", "costa", "acosta", "dijous", "nostra", "vostra", "pot", "pots", "vol", "vols", "dorm", "dorms",
  "troba", "prova", "jove", "joves", "pobre", "pobra", "doble", "noble",
]);

const ONSET_CLUSTERS = new Set([
  "pr", "br", "tr", "dr", "kr", "gr", "fr",
  "pl", "bl", "kl", "gl", "fl",
  "kw", "gw",
]);

function tokenize(word) {
  const w = word;
  const segs = [];
  const C = (c, raw) => segs.push({ kind: "C", c, raw });
  let pendingHiatus = false;

  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    const nx = w[i + 1] ?? "";
    const nx2 = w[i + 2] ?? "";
    const prevSeg = segs.at(-1);
    const prevIsVowel = prevSeg?.kind === "V";

    if (ch === "·") continue;
    if (ch === "i" && nx === "g" && i + 2 >= w.length) {
      if (prevIsVowel) { C("ch", "ig"); i++; continue; }
      segs.push({ kind: "V", v: "i", accented: false, open: false, diaeresis: pendingHiatus, raw: "i" });
      pendingHiatus = false;
      C("ch", "ig"); i++; continue;
    }
    if (ch === "i" && nx === "x" && prevIsVowel) { C("sh", "ix"); i++; continue; }

    if (isV(ch)) {
      segs.push({
        kind: "V",
        v: BASE[ch],
        accented: ACCENTED.has(ch),
        open: OPEN.has(ch),
        diaeresis: ch === "ï" || ch === "ü" || pendingHiatus,
        raw: ch,
      });
      pendingHiatus = false;
      continue;
    }
    if (ch === "h") {
      if (prevIsVowel && isV(nx)) pendingHiatus = true;
      continue;
    }
    pendingHiatus = false;

    if (ch === "n" && nx === "y") { C("ny", "ny"); i++; continue; }
    if (ch === "l" && nx === "·" && nx2 === "l") { C("l", "l·l"); C("l", "l·l"); i += 2; continue; }
    if (ch === "l" && nx === "l") { C("ll", "ll"); i++; continue; }
    if (ch === "t" && nx === "x") { C("ch", "tx"); i++; continue; }
    if (ch === "t" && nx === "j") { C("jj", "tj"); i++; continue; }
    if (ch === "t" && nx === "g" && "eèéií".includes(nx2 || "_")) { C("jj", "tg"); i++; continue; }
    if (ch === "t" && nx === "g" && i + 2 >= w.length) { C("ch", "tg"); i++; continue; }
    if (ch === "t" && nx === "s") { C("ts", "ts"); i++; continue; }
    if (ch === "t" && nx === "z") { C("dz", "tz"); i++; continue; }
    if (ch === "q" && nx === "ü" && isV(nx2)) { C("k", "qü"); C("w", "qü"); i++; continue; }
    if (ch === "q" && nx === "u") {
      if ("eèéií".includes(nx2 || "_")) { C("k", "qu"); i++; continue; }
      if ("aàoòó".includes(nx2 || "_")) { C("k", "qu"); C("w", "qu"); i++; continue; }
    }
    if (ch === "g" && nx === "ü" && isV(nx2)) { C("g", "gü"); C("w", "gü"); i++; continue; }
    if (ch === "g" && nx === "u") {
      if ("eèéií".includes(nx2 || "_")) { C("g", "gu"); i++; continue; }
      if ("aàoòó".includes(nx2 || "_")) { C("g", "gu"); C("w", "gu"); i++; continue; }
    }
    if (ch === "r" && nx === "r") { C("rr", "rr"); i++; continue; }
    if (ch === "s" && nx === "s") { C("s", "ss"); i++; continue; }
    if (ch === "x" && nx === "c" && "eèéií".includes(nx2 || "_")) { C("ks", "xc"); i++; continue; }
    if (ch === "x") {
      const nextIsVowel = isV(nx);
      if (i === 0 || !prevIsVowel) C("sh", "x");
      else if (!nextIsVowel) C("ks", "x");
      else if (X_KS.has(w)) C("ks", "x");
      else C("gz", "x");
      continue;
    }
    if (ch === "c") {
      if (nx === "ç") { C("ks", "cç"); i++; continue; }
      C("eèéií".includes(nx || "_") ? "s" : "k", "c");
      continue;
    }
    if (ch === "ç") { C("s", "ç"); continue; }
    if (ch === "g") {
      const afterN = segs.length > 0 && segs[segs.length - 1].c === "n";
      C("eèéií".includes(nx || "_") ? (afterN ? "jj" : "zh") : "g", "g");
      continue;
    }
    if (ch === "j") {
      const afterN = segs.length > 0 && segs[segs.length - 1].c === "n";
      C(afterN ? "jj" : "zh", "j");
      continue;
    }
    if (ch === "z") { C("z", "z"); continue; }
    if (ch === "y") {
      if (isV(nx)) C("y", "y");
      else segs.push({ kind: "V", v: "i", accented: false, open: false, diaeresis: false, raw: "y" });
      continue;
    }
    if (ch === "v") { C("b", "v"); continue; }
    if (ch === "q") { C("k", "q"); continue; }
    if (ch === "s") { C("s", "s"); continue; }
    if ("pbtdkfmlnr".includes(ch)) { C(ch, ch); continue; }
    if (ch === "w") { C("w", ch); continue; }
  }
  return segs;
}

/**
 * Syllabify a Catalan word and choose stressed syllable index (-1 for clitics).
 */
export function syllabifyCatalanWord(rawWord) {
  const w = rawWord.normalize("NFC").toLowerCase().replace(/[^a-zàèéíòóúïüç·]/g, "");
  const segs = tokenize(w);
  const vIdx = segs.map((s, i) => (s.kind === "V" ? i : -1)).filter((i) => i >= 0);
  if (!vIdx.length) return { syllables: [], stressIndex: -1, extraStress: -1, segs, word: w };

  const nuclei = [];
  let cur = [vIdx[0]];
  for (let k = 1; k < vIdx.length; k++) {
    const a = vIdx[k - 1], b = vIdx[k];
    if (b !== a + 1) { nuclei.push(cur); cur = [b]; continue; }
    const A = segs[a], B = segs[b];
    const onsetSegs = [];
    for (let j = a - 1; j >= 0 && segs[j].kind === "C"; j--) onsetSegs.unshift(segs[j]);
    const onset = onsetSegs.map((s) => s.c).join("");
    const C = segs[b + 1];
    const nextIsV = C && C.kind === "V";
    let hiatus = false;
    if (A.diaeresis || B.diaeresis || A.accented || B.accented) hiatus = true;
    else if (A.v === B.v) hiatus = true;
    else if ("iu".includes(B.v) && nextIsV) hiatus = true; // ve-uen, no-ia, fe-ia, di-uen -> onset glide of next syllable
    else if ("iu".includes(A.v) && !"iu".includes(B.v)) hiatus = a > 0 && !(a > 0 && cur.length === 1 && segs[a - 1]?.kind === "V"); // hiatus except word-initial iogurt or after hiatus (ve-uen)
    else if (!"iu".includes(A.v) && !"iu".includes(B.v)) hiatus = true;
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
  let extraStress = -1;
  if (stressIndex === -1) {
    if (syllables.length === 1) {
      stressIndex = CLITICS.has(w) ? -1 : 0;
    } else if (w.endsWith("ment") && w.length > 6 && !/(oment|ement|iment|ument)$/.test(w)) {
      stressIndex = syllables.length - 1;
      const root = syllabifyCatalanWord(w.slice(0, -4));
      if (root.stressIndex >= 0 && root.stressIndex < stressIndex) extraStress = root.stressIndex;
    } else {
      const letters = w.replace(/·/g, "");
      const last = letters.at(-1);
      const lastSyl = syllables.at(-1);
      const endsInFallingDiphthong =
        lastSyl.nucleus.length >= 2 &&
        "iu".includes(lastSyl.nucleus.at(-1).v) &&
        (lastSyl.coda.length === 0 || (lastSyl.coda.length === 1 && lastSyl.coda[0].c === "s"));
      const weakEnIn = last === "n" && "ei".includes(BASE[letters.at(-2)] ?? "_");
      const penult = !endsInFallingDiphthong && (isV(last) || (last === "s" && isV(letters.at(-2) ?? "")) || weakEnIn);
      stressIndex = penult ? syllables.length - 2 : syllables.length - 1;
    }
  } else if (w.endsWith("ment") && w.length > 6 && !/(oment|ement|iment|ument)$/.test(w) && stressIndex < syllables.length - 1) {
    extraStress = stressIndex;
    stressIndex = syllables.length - 1;
  }
  return { syllables, stressIndex, extraStress, segs, word: w };
}

const VOICELESS = new Set(["p", "t", "k", "f", "s", "sh", "ch", "ts", "ks"]);
const VOICED = new Set(["v", "b", "d", "g", "z", "zh", "jj", "dz", "m", "n", "ny", "l", "ll", "r", "rr", "y", "w"]);
const PLOSIVES = new Set(["p", "t", "k", "b", "d", "g"]);
const FRICATIVES = new Set(["v", "s", "sh", "f", "z", "zh"]);
const DEVOICE = { v: "f", b: "p", d: "t", g: "k", z: "s", zh: "sh", jj: "ch", dz: "ts" };
const VOICE = { p: "b", t: "d", k: "g", s: "z", sh: "zh", ch: "jj", ts: "dz" };

function wordToCatalanPhones(word, nextSound, prevSound = null, { keepFinalR = false, dialect } = {}) {
  const { syllables, stressIndex, extraStress, word: clean } = syllabifyCatalanWord(word);
  const out = [];

  if (clean === "amb") {
    const phones = [{ vowel: "a", raw: "a", stressed: false, open: false, syl: 0 }, { c: "m", raw: "m", coda: true, syl: 0 }];
    if (nextSound === "V") phones.push({ c: "b", raw: "b", coda: true, syl: 0 });
    applyDialect(phones, clean, dialect);
    return { phones, syllables: 1, stressIndex: -1 };
  }

  let prevConsInWord = null;
  syllables.forEach((sy, s) => {
    const stressed = s === stressIndex || s === extraStress;
    for (let i = 0; i < sy.onset.length; i++) {
      const c = sy.onset[i];
      let clab = c.c;
      if (clab === "r" && ((s === 0 && i === 0) || prevConsInWord === "l" || prevConsInWord === "n" || prevConsInWord === "s")) {
        clab = "rr";
      }
      out.push({ c: clab, raw: c.raw, coda: false, syl: s });
      prevConsInWord = clab;
    }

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
        const isOpen = v.open || (stressed && ((v.v === "e" && OPEN_E_WORDS.has(clean)) || (v.v === "o" && OPEN_O_WORDS.has(clean))));
        out.push({ vowel: v.v, open: isOpen, raw: v.raw, stressed, syl: s });
      }
    });
    prevConsInWord = null;

    for (const c of sy.coda) {
      out.push({ c: c.c, raw: c.raw, coda: true, syl: s });
      prevConsInWord = c.c;
    }
  });

  const exp = [];
  for (const t of out) {
    if (t.c === "ks") exp.push({ ...t, c: "k" }, { ...t, c: "s" });
    else if (t.c === "gz") exp.push({ ...t, c: "g" }, { ...t, c: "z" });
    else exp.push(t);
  }

  // Final -r and plural -rs deletion in polysyllables.
  if ((syllables.length > 1 || clean === "dir" || clean === "fer") && dialect !== "valencia" && !keepFinalR && !KEEP_FINAL_R.has(clean)) {
    const last = exp.at(-1);
    const prev = exp.at(-2);
    if (last?.c === "r") last.drop = true;
    else if (last?.c === "s" && prev?.c === "r" && clean.endsWith("rs")) prev.drop = true;
  }

  // Final nasal/lateral + stop cluster simplification in Central Catalan (also before a vowel and before plural -s):
  // endormiscant a [ənduɾmisˈkan ə], pont [pɔn], molt [moɫ], alts [aɫs], moment [muˈmen], fort [fɔr].
  // Exceptions keeping -t before a vowel (per eSpeak-NG ca_rules .L25): sant, cent, vint.
  if (exp.length >= 2 && dialect !== "valencia" && dialect !== "balear") {
    const last = exp.at(-1);
    const prev = exp.at(-2);
    const prev2 = exp.at(-3);
    const keepBeforeV = nextSound === "V" && (clean === "sant" || clean === "cent" || clean === "vint");
    if (!keepBeforeV && last?.c && (last.c === "t" || last.c === "d") && prev?.c && (prev.c === "n" || prev.c === "l")) {
      last.drop = true;
    } else if (last?.c === "ts" && prev?.c === "n") {
      last.c = "s";
    } else if (exp.length >= 3 && last?.c === "s" && (prev?.c === "t" || prev?.c === "d") && (prev2?.c === "n" || prev2?.c === "l")) {
      prev.drop = true;
    } else if ((last?.c === "p" || last?.c === "b") && prev?.c === "m") {
      last.drop = true;
    } else if (exp.length >= 3 && last?.c === "s" && (prev?.c === "p" || prev?.c === "b") && prev2?.c === "m") {
      prev.drop = true;
    } else if (nextSound !== "V" && clean === "fort" && last?.c === "t" && prev?.c === "r") {
      last.drop = true;
    }
  }

  const kept = exp.filter((t) => !t.drop);
  applyDialect(kept, clean, dialect);

  for (let i = 0; i < kept.length; i++) {
    const t = kept[i];
    if (!t.c) continue;
    const next = kept[i + 1];
    const prev = kept[i - 1];
    const wordFinal = i === kept.length - 1;
    const nextC = next?.c ?? (wordFinal ? nextSound : null);
    const nextIsVowelOrGlide = next ? Boolean(next.vowel || next.glide || next.c === "w" || next.c === "y") : nextSound === "V";

    if (t.c === "s" && prev && (prev.vowel || prev.glide) && next && (next.vowel || next.glide) && t.raw !== "ss" && t.raw !== "c" && t.raw !== "ç") {
      t.c = "z";
    }

    if (t.coda || wordFinal) {
      if (wordFinal && nextSound === "V") {
        // Fricatives voice before a vowel; plosives stay voiceless before a vowel (Carbonell & Llisterri 1992).
        if (FRICATIVES.has(t.c) && VOICE[t.c]) t.c = VOICE[t.c];
        else if (PLOSIVES.has(t.c) && DEVOICE[t.c]) t.c = DEVOICE[t.c];
      } else if (nextC && nextC !== "V" && VOICED.has(nextC) && VOICE[t.c]) {
        const isSonorant = "mnlrywh".includes(nextC[0]) || nextC === "ny" || nextC === "ll" || nextC === "rr";
        if ((t.c === "k" && isSonorant) || (t.c === "t" && (nextC === "l" || nextC === "ll"))) {
          if (DEVOICE[t.c]) t.c = DEVOICE[t.c];
        } else {
          t.c = VOICE[t.c];
        }
      } else if ((wordFinal && (!nextC || VOICELESS.has(nextC))) || (nextC && VOICELESS.has(nextC))) {
        if (DEVOICE[t.c]) t.c = DEVOICE[t.c];
      }
    }

    // Voiced plosive lenition /b d g/ -> [β ð ɣ] after vowel or liquid (not after pause; /d/ not after /l/).
    if (!t.coda && (t.c === "b" || t.c === "d" || t.c === "g") && nextIsVowelOrGlide && (prev || CLITICS.has(clean))) {
      const pType = prev ? (prev.vowel || prev.glide ? "V" : prev.c) : prevSound;
      if (pType === "V" || pType === "r" || pType === "rr" || (pType === "l" && t.c !== "d")) {
        t.c = t.c === "b" ? "B" : t.c === "d" ? "D" : "G";
      }
    }
  }
  return { phones: kept, syllables: syllables.length, stressIndex };
}

function pushPhone(out, requested, raw, durScale, { acc = false, isCoda = false } = {}) {
  out.push({ requested, kana: raw, long: 0, acc, durScale, isCoda });
}

function emitConsonant(out, t, ctx) {
  const c = t.c, raw = t.raw, isCoda = Boolean(t.coda);
  switch (c) {
    case "ny":
      pushPhone(out, "ny", raw, isCoda ? 1.15 : 1.0, { isCoda });
      return;
    case "ll":
      pushPhone(out, "ll", raw, isCoda ? 1.0 : 1.0, { isCoda });
      return;
    case "l":  pushPhone(out, isCoda ? "lc" : "l", raw, 1.0, { isCoda }); return;
    case "r":  pushPhone(out, "r", raw, 1.0, { isCoda }); return;
    case "rr": pushPhone(out, "rr", raw, 1.0, { isCoda }); return;
    case "sh": pushPhone(out, "sh", raw, 1.0, { isCoda }); return;
    case "zh": pushPhone(out, "zh", raw, 1.0, { isCoda }); return;
    case "jj": pushPhone(out, "jj", raw, 1.0, { isCoda }); return;
    case "dz": pushPhone(out, "dz", raw, 1.0, { isCoda }); return;
    case "ts": pushPhone(out, "ts", raw, 1.0, { isCoda }); return;
    case "v":  pushPhone(out, "v", raw, 1.0, { isCoda }); return;
    case "z":  pushPhone(out, "z", raw, 1.0, { isCoda }); return;
    case "ch": pushPhone(out, "ch", raw, 1.0, { isCoda }); return;
    case "B":
    case "D":
    case "G":  pushPhone(out, c, raw, 1.0, { isCoda }); return;
    case "n":
      if (isCoda) {
        let sym = "n";
        if (ctx.nextC && "pbmB".includes(ctx.nextC)) sym = "m";
        else if (ctx.nextC && "kgG".includes(ctx.nextC)) sym = "N";
        pushPhone(out, sym, raw, 1.0, { isCoda: true });
        return;
      }
      pushPhone(out, "n", raw, 1.0, { isCoda: false });
      return;
    case "w": pushPhone(out, "w", raw, 1.0, { isCoda }); return;
    case "y": pushPhone(out, "y", raw, 1.0, { isCoda }); return;
    default: {
      const known = new Set(["p", "t", "k", "b", "d", "g", "f", "s", "m"]);
      pushPhone(out, known.has(c) ? c : "h", raw, 1.0, { isCoda });
    }
  }
}

function emitVowel(out, t) {
  let sym = t.vowel;
  if (!t.stressed) {
    if (sym === "a" || sym === "e") sym = "@";
    else if (sym === "o") sym = "u";
  } else {
    if (sym === "e" && t.open) sym = "E";
    else if (sym === "o" && t.open) sym = "O";
  }
  pushPhone(out, t.regional ?? sym, t.raw, 1.0, { acc: t.stressed, isCoda: false });
}

function firstSoundOf(wd, dialect) {
  if (typeof wd !== "string") return wd.bare ? wd.bare[0] : firstSoundOf(wd.word, dialect);
  const { phones } = wordToCatalanPhones(wd, null, null, { dialect });
  const t = phones[0];
  if (!t) return null;
  if (t.vowel) return "V";
  if (t.glide) return t.glide;
  return t.c;
}

const WORD_RE = /[a-zàèéíòóúïüç]+(?:[·'-][a-zàèéíòóúïüç]*)*|[,.;:!?…()«»"—–-]/giu;

/**
 * Convert Catalan text into Genesis algebra parts: [{ run: [...], bound }].
 */
export function catalanToParts(text, { dialect: requestedDialect } = {}) {
  const dialect = resolveCatalanDialect(requestedDialect);
  if (typeof text !== "string" || !text.trim()) throw Error("Catalan text is required");
  const normalized = text.normalize("NFC").replace(/[’‘]/g, "'").replace(/ŀ/g, "l·").trim();
  const parts = [];
  let words = [];
  const flush = (bound) => {
    if (!words.length) return;
    const run = [];
    let prevSound = null;
    words.forEach((wd, k) => {
      const next = k + 1 < words.length ? firstSoundOf(words[k + 1], dialect) : null;
      if (typeof wd !== "string" && wd.bare) {
        const isEnc = Boolean(wd.enclitic);
        for (let ci = 0; ci < wd.bare.length; ci++) {
          let ch = wd.bare[ci];
          if (isEnc && ch === "l") ch = "lc";
          if (isEnc && ch === "s" && ci === wd.bare.length - 1 && (next === "V" || (next && VOICED.has(next)))) ch = "z";
          pushPhone(run, ch, ch, isEnc ? 0.95 : 0.9, { isCoda: isEnc });
          prevSound = ch === "lc" ? "l" : ch;
        }
        if (run.length) run[run.length - 1].wordEnd = true;
        return;
      }
      const wStr = typeof wd === "string" ? wd : wd.word;
      const keepFinalR = typeof wd === "string" ? false : Boolean(wd.keepFinalR);
      const { phones } = wordToCatalanPhones(wStr, next, prevSound, { keepFinalR, dialect });
      phones.forEach((t, i) => {
        if (t.vowel) {
          emitVowel(run, t);
          prevSound = "V";
        } else if (t.glide) {
          pushPhone(run, t.glide, t.raw, 0.85, { isCoda: false });
          prevSound = "V";
        } else {
          const nx = phones[i + 1];
          const nextC = nx?.c ?? (i === phones.length - 1 ? (next === "V" ? null : next) : null);
          const nextVowel = nx?.vowel ? (nx.stressed ? nx.vowel : (nx.vowel === "a" || nx.vowel === "e" ? "@" : nx.vowel === "o" ? "u" : nx.vowel)) : (i === phones.length - 1 && next === "V" ? "a" : null);
          emitConsonant(run, t, { nextC, nextVowel });
          prevSound = t.c;
        }
      });
      if (run.length) run[run.length - 1].wordEnd = true;
    });
    // Cross-word Central Catalan connected-speech rules (Carbonell & Llisterri 1992):
    // Coalesce adjacent unstressed @+@ ("he anat", "va haver", "que el", "era el") and
    // degeminate identical cross-word sonorants/fricatives ("Bon Nadal", "hem menjat", "com més").
    const merged = [];
    for (let i = 0; i < run.length; i++) {
      const cur = run[i];
      const nx = run[i + 1];
      if (cur.wordEnd && nx) {
        if (cur.requested === "@" && !cur.acc && nx.requested === "@" && !nx.acc) {
          const prev = merged.at(-1);
          if (prev && isVowelSym(prev.requested)) {
            cur.durScale = (cur.durScale ?? 1) * 0.90;
            nx.durScale = (nx.durScale ?? 1) * 0.95;
          } else {
            nx.durScale = Math.max(nx.durScale ?? 1, 1.85);
            continue;
          }
        }
        if (cur.requested === nx.requested && ["n", "m", "s", "l", "lc", "f"].includes(cur.requested)) {
          cur.durScale = (cur.durScale ?? 1) * 0.85;
          nx.durScale = (nx.durScale ?? 1) * 0.90;
        }
      }
      merged.push(cur);
    }
    const part = { run: merged, bound };
    if (dialect !== "central") {
      part.dialect = dialect;
      // Heuristic only. Do not apply the yes/no model to overt wh-questions.
      const first = words.slice(0, 3).map(w => typeof w === "string" ? w : w.word ?? w.bare);
      const start = /^(a|de|des|en|per|amb|cap)$/.test(first[0]) ? 1 : 0;
      part.polar = bound === "?" && !/^(què|qui|quin[ase]*|com|on|quan|quant[ase]*|perquè)$/.test(first[start]);
    }
    parts.push(part);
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
      const following = (pieces[pi + 1] ?? "").replace(/^h+/, "");
      const subs = piece.split(/-/);
      subs.forEach((sub, si) => {
        const letters = sub.replace(/[^a-zàèéíòóúïüç·]/g, "");
        if (!letters) return;
        if (![...letters].some(isV)) {
          if (pi > 0) {
            words.push({ bare: letters, enclitic: true });
          } else if (letters === "l" || letters === "n" || (pi + 1 < pieces.length && isV(following[0] ?? ""))) {
            words.push({ bare: letters });
          } else {
            words.push(letters + "e");
          }
          return;
        }
        if (words.length >= 6 && (letters === "i" || letters === "però")) flush(",");
        const keepFinalR = si + 1 < subs.length && letters.endsWith("r");
        words.push(keepFinalR ? { word: letters, keepFinalR: true } : letters);
      });
    });
  }
  flush("");
  if (!parts.length) throw Error("No Catalan words found in input");
  return parts;
}

// ---------------------------------------------------------------------------
// Genesis pair-table (U / A / P) score planner for Central Catalan.
// Every spectral frame is rendered strictly from the loaded Genesis voice's
// own measured rule table (A.targets, A.memory, A.effects, A.edges, A.stops,
// U.centres, U.effects, P.base, P.modes, P.inflections, P.link).
// Catalan vowels & liquids not native to Japanese (/ə/, /ɛ/, /ɔ/, rounded /u/,
// /l/, dark [ɫ]) are derived by smooth low-band frequency-axis warping of the
// speaker's own measured A.targets units (preserving upper-tract harmonics,
// spectral tilt, formant bandwidths, and voice identity).
// ---------------------------------------------------------------------------
const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const median = (x) => {
  const a = x.slice().sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const lerp = (a, b, t) => a + t * (b - a);
const PHASE_GRID = array(7, (i) => 0.05 + 0.15 * i);
const CURVE_GRID = array(13, (i) => i / 12);
const BIN_HZ = 93.75; // 24000 Hz / 256 = 93.75 Hz per FS01 spectral bin

function sampleGrid(x, grid, t) {
  let i = 0;
  while (i < grid.length - 2 && grid[i + 1] < t) i++;
  const u = clamp((t - grid[i]) / (grid[i + 1] - grid[i]), 0, 1);
  return typeof x[i] === "number" ? lerp(x[i], x[i + 1], u) : x[i].map((v, j) => lerp(v, x[i + 1][j], u));
}

const CAT_VOWEL_SYMS = new Set(["a", "e", "i", "o", "u", "E", "O", "@"]);
const isVowelSym = (s) => CAT_VOWEL_SYMS.has(s);
const isp = (s, v) => v.split(" ").includes(s);
const phoneFamily = (s) =>
  isVowelSym(s)
    ? "vow"
    : isp(s, "m n N my ny")
      ? "nasal"
      : isp(s, "k p t ky py ty kw")
        ? "stop"
        : isp(s, "s sh h hy f v fy ch ts")
          ? "fric"
          : isp(s, "I U cl")
            ? "silent"
            : isp(s, "r y w ry")
              ? "glide"
              : s === "#"
                ? "edge"
                : "other";

const CAT_BASE_SYMBOL = {
  "@": "a", E: "e", O: "o",
  l: "r", lc: "r", ll: "ry", ny: "ny",
  rr: "r", zh: "z", jj: "j", dz: "z",
  B: "b", D: "d", G: "g", v: "f",
};

const PHONE_ALIAS = {
  z: "j", j: "z", f: "h", v: "b", ts: "ch", ch: "sh", b: "d", p: "t", g: "d", d: "g",
  w: "u", y: "i", N: "n", r: "d", h: "s", m: "n", n: "m", cl: "k", I: "i", U: "u",
  kw: "k", gw: "g", ry: "r", ny: "n",
};

function proxyPhone(s, A) {
  const mapped = CAT_BASE_SYMBOL[s] ?? s;
  const q = mapped.length > 1 && mapped.endsWith("y") ? mapped.slice(0, -1) : mapped;
  for (const key of [s, mapped, q, PHONE_ALIAS[q]]) if (A.targets[key]) return key;
  throw Error("実例も代用先もない音です  " + s);
}

// Piecewise-linear frequency-axis warp of a speaker's own 7x141 A.targets law.
// Maps output frequency anchors dstHz back to input frequency anchors srcHz,
// leaving bins above the highest anchor (>= 3400 Hz) and aperiodicity untouched
// so the speaker's upper-tract timbre and voice identity stay intact.
function warpLaw(srcLaw, srcHz, dstHz, dbShift = 0) {
  const mapBin = new Float64Array(129);
  for (let k = 0; k < 129; k++) {
    const f = k * BIN_HZ;
    if (f <= dstHz[0] || f >= dstHz[dstHz.length - 1]) {
      mapBin[k] = k;
    } else {
      let idx = 0;
      while (idx < dstHz.length - 2 && dstHz[idx + 1] < f) idx++;
      const t = (f - dstHz[idx]) / Math.max(1, dstHz[idx + 1] - dstHz[idx]);
      const sf = lerp(srcHz[idx], srcHz[idx + 1], t);
      mapBin[k] = clamp(sf / BIN_HZ, 0, 128);
    }
  }
  return srcLaw.map((row) => {
    const out = row.slice();
    for (let k = 0; k < 129; k++) {
      const b = mapBin[k];
      const b0 = Math.floor(b);
      const b1 = Math.min(128, b0 + 1);
      out[k] = lerp(row[b0], row[b1], b - b0);
    }
    out[140] += dbShift;
    return out;
  });
}

function blendLaws(A, weights, dbShift = 0) {
  const items = [];
  let total = 0;
  for (const [sym, w] of weights) {
    const key = A.targets[sym] ? sym : proxyPhone(sym, A);
    items.push([A.targets[key], w]);
    total += w;
  }
  const out = array(7, () => new Array(141).fill(0));
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < 141; j++) {
      let acc = 0;
      for (const [law, w] of items) acc += (w / total) * law[i][j];
      if (j >= 129 && j < 134) acc = clamp(acc, 0, 1);
      if (j === 140) acc += dbShift;
      out[i][j] = acc;
    }
  }
  return out;
}

function transitionLaws(lawA, lawB, weightsB, dbShift = 0) {
  const out = array(7, () => new Array(141).fill(0));
  for (let i = 0; i < 7; i++) {
    const wb = weightsB[i];
    const wa = 1 - wb;
    for (let j = 0; j < 141; j++) {
      let v = wa * lawA[i][j] + wb * lawB[i][j];
      if (j >= 129 && j < 134) v = clamp(v, 0, 1);
      if (j === 140) v += dbShift;
      out[i][j] = v;
    }
  }
  return out;
}

// Build a 7x141 law for a Catalan phone strictly from model.A.targets.
function buildCatalanLaw(requested, symbol, A, isCoda = false, isPostVocalic = false) {
  const get = (k) => A.targets[k] ?? A.targets[proxyPhone(k, A)];
  switch (requested) {
    case "@": { // Central Catalan unstressed schwa /ə/: blend speaker's own central vowels + gentle F1 centralization
      const mix = blendLaws(A, [["a", 0.45], ["e", 0.25], ["o", 0.20], ["u", 0.10]], -2.6);
      return warpLaw(mix, [0, 300, 980, 1920, 2800], [0, 300, 655, 1600, 2800], 0);
    }
    case "E": // Stressed open-mid /ɛ/: open speaker's own /e/
      return warpLaw(get("e"), [0, 280, 845, 2625, 2800], [0, 280, 1030, 2150, 2800], 0.6);
    case "O": { // Stressed open-mid /ɔ/: warped /o/, high-band >=6.1kHz blended with speaker /a/
      const oW = warpLaw(get("o"), [0, 280, 1030, 2200, 2800], [0, 280, 1160, 1950, 2800], 0.4);
      const aOwn = get("a");
      return oW.map((row, i) => row.map((v, j) => (j >= 65 && j < 125) ? 0.45 * v + 0.55 * aOwn[i][j] : v));
    }
    case "u": { // Catalan rounded back /u/: 50% gently-rounded speaker /u/ (high F1) + 50% darkened speaker /o/
      const uBack = warpLaw(get("u"), [0, 280, 2063, 2900], [0, 280, 1250, 2900], 1.2);
      const oHigh = warpLaw(get("o"), [0, 250, 1030, 2400, 2800], [0, 250, 740, 2050, 2800], -0.8);
      return transitionLaws(uBack, oHigh, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 0);
    }
    case "l": // Onset lateral /l/: lower F2 of speaker's own /r/ into alveolar lateral resonance
      return warpLaw(get("r"), [0, 280, 2060, 2800], [0, 340, 1320, 2800], -0.4);
    case "lc": // Coda dark velarized [ɫ]: further retract F2 of speaker's own /r/
      return warpLaw(get("r"), [0, 280, 2060, 2800], [0, 370, 920, 2800], -0.5);
    case "w": { // Rounded Catalan glide [w]: post-vocalic blends rounded back /u/ in <2.8kHz only, keeping speaker >=2.8kHz
      const uBack = warpLaw(get("u"), [0, 280, 2063, 2800], [0, 280, 1250, 2800], 0.5);
      const wOwn = get("w");
      const wbLo = isPostVocalic ? 0.62 : 0.08;
      const wbHi = 0.08;
      const out = array(7, () => new Array(141).fill(0));
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 141; j++) {
          const wb = (j < 30 || j >= 129) ? wbLo : wbHi;
          let v = (1 - wb) * wOwn[i][j] + wb * uBack[i][j];
          if (j >= 129 && j < 134) v = clamp(v, 0, 1);
          out[i][j] = v;
        }
      }
      return out;
    }
    case "ll": { // Palatal lateral /ʎ/: use speaker's own ry when well-populated, else warped l->y
      const ryCount = A.counts?.ry?.n ?? 0;
      if (ryCount >= 8 && A.targets.ry) {
        return transitionLaws(A.targets.ry, get("y"), [0.0, 0.1, 0.2, 0.3, 0.4, 0.45, 0.45], 0);
      }
      const baseL = warpLaw(get("r"), [0, 280, 2060, 2800], [0, 340, 1320, 2800], 0);
      return transitionLaws(baseL, get("y"), [0.15, 0.25, 0.40, 0.58, 0.72, 0.80, 0.82], 0);
    }
    case "ny": { // Palatal nasal /ɲ/: onset uses speaker's own ny; coda ("any") blends n+ny to avoid Japanese vocalic offglide
      if ((A.counts?.ny?.n ?? 0) >= 8 && A.targets.ny) {
        if (isCoda) {
          const tr = transitionLaws(get("n"), A.targets.ny, [0.20, 0.45, 0.65, 0.75, 0.65, 0.45, 0.30], 0);
          return tr.map((row, i) => row.map((v, j) => (j >= 30 && j < 129) ? A.targets.ny[i][j] : v));
        }
        return A.targets.ny.map((r) => r.slice());
      }
      return transitionLaws(get("n"), get("y"), [0.08, 0.14, 0.24, 0.42, 0.62, 0.76, 0.82], 0);
    }
    case "v": {
      if (A.targets.v) return A.targets.v.map(row => row.slice());
      // Use labiodental noise above the voicing band. Avoid a /b/ closure.
      const friction = get("f");
      return get("z").map((row, i) => row.map((v, k) => {
        if (k >= 129) return v;
        const mix = clamp((k * BIN_HZ - 1000) / 1000, 0, 1);
        return lerp(v, friction[i][k], mix);
      }));
    }
    case "f": { // Labiodental [f]: speaker's own /f/ + slight /s/, upper-band matched to JA /f/
      const law = blendLaws(A, [["f", 0.95], ["s", 0.05]], 9.5);
      for (const r of law) { for (let j = 30; j < 126; j++) r[j] -= 1.5; for (let j = 126; j < 129; j++) r[j] -= 6.5; r[129] = 1.0; }
      return law;
    }
    case "z": // Speaker's own /z/, ensure glottal voicing in low band (0-1 kHz)
      return get("z").map((r) => { const c = r.slice(); c[129] = Math.min(c[129], 0.15); c[140] += 5.0; return c; });
    case "zh": { // Voiced postalveolar /ʒ/: speaker's own /sh/ + /z/ with low-band voicing
      const law = blendLaws(A, [["sh", 0.55], ["z", 0.45]], 4.5);
      for (const r of law) r[129] = Math.min(r[129], 0.15);
      return law;
    }
    case "jj": // Voiced postalveolar affricate /dʒ/: speaker's own /j/ with low-band voicing
      return get("j").map((r) => { const c = r.slice(); c[129] = Math.min(c[129], 0.18); c[140] += 4.5; return c; });
    case "dz": { // Voiced alveolar affricate /dz/
      const law = blendLaws(A, [["z", 0.55], ["ts", 0.45]], 3.5);
      for (const r of law) r[129] = Math.min(r[129], 0.22);
      return law;
    }
    case "B": // Lenited bilabial approximant [β]: speaker's own /b/ softened (no stop closure)
      return get("b").map((r) => { const c = r.slice(); c[140] += 1.5; return c; });
    case "D": // Lenited dental approximant [ð]: speaker's own /d/ softened (no stop closure)
      return get("d").map((r) => { const c = r.slice(); c[140] += 1.5; return c; });
    case "G": // Lenited velar approximant [ɣ]: speaker's own /g/ with velar constriction dip
      return get("g").map((r, idx) => { const c = r.slice(); c[140] += (idx >= 1 && idx <= 4) ? -3.0 : 0.0; return c; });
    default:
      return A.targets[symbol].map((row) => row.slice());
  }
}

const CAT_DUR_SCALE = {
  "@": 0.80, E: 1.10, O: 1.10, u: 1.22, t: 1.08,
  r: 0.65, rr: 2.15, l: 1.15, lc: 1.30, ll: 1.05, ny: 0.95, w: 1.22,
  B: 0.85, D: 0.85, G: 1.00, N: 0.78,
  f: 0.95, s: 0.95, sh: 0.95, z: 1.05, zh: 1.05, jj: 0.95, dz: 1.00,
};

// A high /s/ can lose most of its energy at an 8 kHz playback cutoff.
// Anchor the warp once per voice to avoid moving peaks between adjacent hops.
// 5.4 kHz is an experimental mapping point, not a target for every speaker.
function sibilantAnchor(A) {
  const centre = A.targets.s?.[3];
  if (!centre) return null;
  let sum = 0, moment = 0;
  for (let k = 32; k <= 128; k++) {
    const power = 10 ** (centre[k] / 10);
    sum += power;
    moment += power * k * BIN_HZ;
  }
  const hz = moment / sum;
  return hz > 8000 && hz < 12000 ? hz : null;
}

function focusSibilant(row, anchor) {
  const band = row.slice(0, 129);
  let before = 0, after = 0;
  // Inverse piecewise-linear map, fixed below 1.5 kHz and at Nyquist.
  for (let k = 17; k < 128; k++) {
    const f = k * BIN_HZ;
    const src = (f <= 5400
      ? lerp(1500, anchor, (f - 1500) / (5400 - 1500))
      : lerp(anchor, 12000, (f - 5400) / (12000 - 5400))) / BIN_HZ;
    row[k] = lerp(band[Math.floor(src)], band[Math.ceil(src)], src % 1);
    before += 10 ** (band[k] / 10);
    after += 10 ** (row[k] / 10);
  }
  const correction = 10 * Math.log10(before / after);
  for (let k = 17; k < 128; k++) row[k] += correction;
}

function usesStop(A, event) {
  return A.stops[event.symbol] && !["v", "B", "D", "G"].includes(event.requested);
}

export function planCatalanParts(parts, model, { direct = false, clarity = false, options = "UAP", speed = 0.80, direction = "auto", offset = 0, contrast = 1, gain = 0, link = true } = {}) {
  if (model?.version !== 1 || model.hop_ms !== 10 || !model.U || !model.A || !model.P)
    throw Error("Expected v1 and 10 ms per hop");
  if (!(speed >= 0.5 && speed <= 2) || !["auto", "level", "pooled", "rise", "fall"].includes(direction))
    throw Error("速度か抑揚指定が範囲外です");
  if (!/^(U?A?P?)$/.test(options)) throw Error("操作は U A P の順で指定してください");
  if (!(offset >= -12 && offset <= 12 && gain >= -30 && gain <= 6 && contrast >= 0 && contrast <= 2))
    throw Error("音高・音量・抑揚の指定範囲外");
  const { U, A, P } = model;
  if (clarity && direct) throw Error("Clarity requires FS01 with a proxy voice");
  const sAnchor = clarity ? sibilantAnchor(A) : null;
  const useLink = Boolean(link && options.includes("AP") && P.link);
  if (useLink) gain += P.link.slope * offset;

  const events = [];
  let now = 0;
  const append = (q, hops) => {
    if (!Number.isSafeInteger(hops) || hops <= 0) throw Error("Invalid phone duration");
    events.push({ ...q, lo: now, hi: now + hops });
    now += hops;
  };
  const pause = (hops) => append({ symbol: "_", group: -1 }, hops);
  pause(8);
  const totalPh = parts.reduce((v, p) => v + p.run.length, 0);

  parts.forEach(({ run, bound = "" }, group) => {
    let mode = direction === "auto" ? (bound === "?" ? "rise" : "pooled") : direction;
    if (!options.includes("P")) mode = "level";
    if (!P.modes[mode]) {
      if (direction !== "auto") throw Error("この抑揚の実例が足りません");
      mode = "pooled";
    }
    // In a complete language inventory, duration and articulation share the native key.
    const phones = run.map((e) => direct ? e.requested : proxyPhone(e.requested, A));
    run.forEach((e, i) => {
      const symbol = phones[i];
      const prev = phones[i - 1] ?? "#";
      const post = phones[i + 1] ?? "#";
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
      let scale = (e.durScale ?? 1) * (CAT_DUR_SCALE[e.requested] ?? 1);
      if (isVowelSym(e.requested)) {
        // A stressed Balearic schwa does not take the duration cut of an unstressed one.
        if (e.acc && e.requested === "@") scale /= CAT_DUR_SCALE["@"];
        if (e.acc) scale *= 1.20;
        else if (e.requested !== "@") scale *= 0.88;
        if (i >= run.length - 2) scale *= 1.15;
      }
      if (e.requested === "rr") scale *= (run[i + 1]?.acc ? 1.45 : 1.22);
      if (e.requested === "ll" && i > 0 && run[i - 1].wordEnd && run[i - 1].requested === "n" && run[i + 1]?.requested === "@") scale *= 1.25;
      if (e.requested === "@" && i > 1 && run[i - 1].requested === "ll" && run[i - 2].wordEnd && run[i - 2].requested === "n") scale *= 1.25;
      if (run[i-1]?.requested === "rr" && e.requested === "@") scale *= 0.78;
      if (e.requested === "w") {
        const nextIsSameWordV = !e.wordEnd && i + 1 < run.length && isVowelSym(run[i + 1].requested);
        if (i > 0 && isVowelSym(run[i - 1].requested) && !nextIsSameWordV) scale *= (e.wordEnd ? 1.45 : (i === run.length - 1 ? 0.80 : 0.65));
        else if (i + 1 < run.length && isVowelSym(run[i + 1].requested) && run[i + 1].acc) scale *= 0.58;
      }
      if (totalPh <= 22 && e.requested !== "f" && e.requested !== "z" && e.requested !== "w") scale *= 1.25;
      if (e.isCoda && run[i+1]?.requested === "m" && e.requested === "m") scale *= 1.30;
      const hops = baseT * scale;
      let finalHops = Math.max(2, even(hops / speed));
      if ((e.requested === "o" || e.requested === "O") && i === run.length - 1 && finalHops > 18) finalHops = 18;
      append(
        { ...e, spelling: e.requested, symbol, prev, post, group, mode, bound, keys, isPostVocalic: i > 0 && isVowelSym(run[i - 1].requested) && !(!e.wordEnd && i + 1 < run.length && isVowelSym(run[i + 1].requested)) },
        finalHops,
      );
    });
    if (group < parts.length - 1) {
      const end = "。.!?".includes(bound);
      const gap = options.includes("U") ? U[end ? "long" : "short"] : end ? 55 : 20;
      pause(Math.max(1, even((gap * (end ? 0.85 : 0.70)) / speed)));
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
    const begin = e0.lo;
    const size = events[end - 1].hi - begin;
    const groupEvents = events.slice(start, end);
    const bound = e0.bound ?? "";

    const part = parts[e0.group];
    const polar = bound === "?" && part.polar && direction === "auto" && options.includes("P")
      ? polarContour(part.dialect, groupEvents) : null;
    const stressCenters = [];
    for (const ev of groupEvents) {
      if (ev.acc && isVowelSym(ev.requested)) stressCenters.push(0.5 * (ev.lo + ev.hi));
    }
    const lastStress = stressCenters.length ? stressCenters[stressCenters.length - 1] : begin + size * 0.7;

    let previous = null;
    for (const e of groupEvents) {
      const s = e.symbol;
      const kind = phoneFamily(s);
      const n = e.hi - e.lo;
      const law = direct ? A.targets[s].map((row) => row.slice()) : buildCatalanLaw(e.requested, s, A, Boolean(e.isCoda), Boolean(e.isPostVocalic));

      if (options.includes("A")) {
        if (previous) {
          const prevKind = phoneFamily(e.prev);
          const prevEv = groupEvents[groupEvents.indexOf(e) - 1];
          const nextEv = groupEvents[groupEvents.indexOf(e) + 1];
          const rAfterB = e.requested === "r" && e.prev === "b";
          const wOffEnd = e.requested === "w" && e.wordEnd && e.isPostVocalic;
          const llAtN = e.requested === "ll" && prevEv?.wordEnd && prevEv.requested === "n" && nextEv?.requested === "@";
          const memScale = (rAfterB || llAtN) ? 0.25 : (wOffEnd ? 0.45 : (kind === "vow" && (prevKind === "fric" || prevKind === "stop") ? 0.45 : 1.0));
          const k = A.memory[kind].k;
          for (let i = 0; i < 7; i++) {
            const ki = k[i] * memScale;
            for (let j = 0; j < 129; j++) law[i][j] = ki * previous[j] + (1 - ki) * law[i][j];
          }
        }
        const isCluster = !isVowelSym(e.requested) && !isVowelSym(e.post) && e.post !== "#";
        const effWeight = e.requested === s && !isCluster ? 1.0 : 0.55;
        for (const key of e.keys.slice(1)) {
          if (!A.effects[key]) continue;
          const { delta } = A.effects[key];
          for (let i = 0; i < 7; i++)
            for (let j = 0; j < 141; j++) law[i][j] += effWeight * delta[i][j];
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

      // Apply speaker's measured stop release (skip on lenited B/D/G approximants).
      if (options.includes("A") && usesStop(A, e)) {
        const base = A.stops[s];
        const loc = A.stops[s + "|" + e.post];
        const w = loc ? loc.mass / (loc.mass + 4) : 0;
        const stop = loc ? base.law.map((v, i) => v.map((a, j) => (1 - w) * a + w * loc.law[i][j])) : base.law;
        const r = Math.max(1, n - base.to);
        const u = Math.max(r + 4, n - 1);
        const knots = [r - 2, r - 1, r, r + 1, r + 2, 0.5 * (r + 2 + u), u];
        for (let j = 0; j < n; j++) {
          if (j < r - 2) rows[j][140] = Math.min(rows[j][140], stop[0][140]);
          else rows[j] = sampleGrid(stop, knots, j);
        }
      }

      // Affricate closure dip on speaker's own ch/jj/ts/dz targets.
      if ((e.requested === "ch" || e.requested === "jj" || e.requested === "ts" || e.requested === "dz") && n >= 5) {
        rows[0][140] -= 16;
        rows[1][140] -= 10;
      }

      // Single alveolar tap [ɾ] amplitude dip on speaker's own r target (distinguishes tap /r/ from lateral /l/).
      if (e.requested === "r" && (n >= 3 || (clarity && n === 2))) {
        // In 20 ms, leave the second hop for the release into the vowel.
        const mid = n === 2 ? 0 : Math.floor(n / 2);
        const postCons = e.prev !== "#" && !isVowelSym(e.prev);
        rows[mid][140] -= postCons ? 7.5 : 4.0;
      }

      // Rolled trill /r/ modulation on speaker's own r target.
      if (e.requested === "rr" && n >= 6) {
        const taps = n >= 9 ? 3 : 2;
        for (let j = 0; j < n; j++) {
          const ph = ((j + 0.5) / n) * taps;
          const frac = ph - Math.floor(ph);
          if (frac > 0.25 && frac < 0.62) rows[j][140] -= 13;
        }
      }

      previous = law.at(-1);

      const st = [];
      rows.forEach((row, i) => {
        const x = (i + 0.5) / rows.length;
        const pos = e.lo + i + 0.5;
        const u = (pos - begin) / size;
        const [modePitch, modeDb] = sampleGrid(P.modes[e.mode].knots, CURVE_GRID, u);

        let pitch = P.base[0] + 0.12 * (modePitch - P.base[0]);
        if (options.includes("P")) {
          pitch += 0.25 - 1.7 * u;
          for (const sc of stressCenters) {
            const d = (pos - sc) / 9.5;
            pitch += 2.0 * Math.exp(-0.5 * d * d);
          }
          if (bound === "?") {
            if (polar) pitch += polar(pos);
            else if (pos > lastStress) pitch += 3.6 * clamp((pos - lastStress) / Math.max(8, begin + size - lastStress), 0, 1);
          } else if (bound === "," || bound === ";") {
            if (u > 0.78) pitch += 1.5 * ((u - 0.78) / 0.22);
          } else if (bound === "!") {
            pitch += 0.15 * (1 - u);
          } else if (u > 0.80) {
            pitch -= 1.4 * ((u - 0.80) / 0.20);
          }
          const z = P.inflections[phoneFamily(e.prev)];
          if (isVowelSym(e.requested) && z) pitch += sampleGrid(z.st, PHASE_GRID, x);
        }
        st.push(contrast * pitch + (1 - contrast) * P.base[0] + offset);
        const stressDb = e.acc && isVowelSym(e.requested) ? 1.3 : 0;
        if (e.acc && e.requested === "@") row[140] += 2.6; // Undo schwa reduction in either inventory.
        row[140] += modeDb * 0.5 * contrast + (1 - contrast) * P.base[1] + stressDb + gain;
      });

      if (useLink && P.link?.by_phone[e.symbol]) {
        const m = P.link;
        const info = m.by_phone[e.symbol];
        const x = [median(st), median(rows.map((q) => q[140]))].map((v, i) =>
          clamp(v - info.centre[i], m.limits[0][i], m.limits[1][i]),
        );
        for (const row of rows) {
          for (let j = 0; j < 134; j++) {
            row[j] += x[0] * m.beta[0][j] + x[1] * m.beta[1][j];
            if (j >= 129) row[j] = clamp(row[j], 0, 1);
          }
        }
      }
      if (sAnchor && e.requested === "s") {
        for (const row of rows) focusSibilant(row, sAnchor);
      }
      rows.forEach((row, i) => frames.push({ row, hz: 220 * 2 ** (st[i] / 12) }));
    }
    {
      const gi = [];
      for (let j = frames.length - 1; j >= 0 && frames[j] !== null; j--) gi.push(j);
      const hv = gi.map((j) => frames[j].hz).sort((a, b) => a - b);
      if (hv.length > 2) {
        const hm = hv[Math.floor(hv.length / 2)];
        for (const j of gi) frames[j].hz = hm * Math.pow(frames[j].hz / hm, 2.3);
      }
    }
    start = end;
  }
  return { events, frames };
}

/**
 * Synthesize Catalan text with a loaded Genesis voice model ({ model }) into 48 kHz mono PCM16 WAV.
 */
export function synthesizeCatalan(text, voice, { dialect, format = "fs01", clarity = false, speed = 0.80, options = "UAP", direction = "auto", gain = 0 } = {}) {
  const model = voice?.model ?? voice;
  if (!model || model.version !== 1) throw Error("Expected a Genesis v1 voice.laws.json model");
  const parts = catalanToParts(text, { dialect });
  if (clarity && format !== "fs01") throw Error("Clarity requires FS01");
  const score = planCatalanParts(parts, model, { options, speed, direction, gain, clarity });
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
  let peakVal = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peakVal) peakVal = a;
  }
  const { bytes: wavBytes, clipped } = wav(pcm);
  return {
    pcm,
    wavBytes,
    clipped,
    durationSec: pcm.length / 48000,
    peakDbfs: peakVal > 0 ? 20 * Math.log10(peakVal) : -Infinity,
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
  const opts = { format: "fs01", speed: 0.90, printPhones: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pair") opts.pair = argv[++i];
    else if (a === "--rules") opts.rules = argv[++i];
    else if (a === "--text") opts.text = argv[++i];
    else if (a === "--out") opts.out = argv[++i];
    else if (a === "--format") opts.format = argv[++i];
    else if (a === "--speed") opts.speed = Number(argv[++i]);
    else if (a === "--dialect") {
      if (!argv[i + 1]) throw Error("Expected --dialect " + CATALAN_DIALECTS.join("|"));
      opts.dialect = resolveCatalanDialect(argv[++i]);
    }
    else if (a === "--clarity") opts.clarity = true;
    else if (a === "--print-phones") opts.printPhones = true;
    else throw Error("Unknown argument: " + a);
  }
  return opts;
}

// Report the existing plan. Never include fitted coefficients in the trace.
function phoneReport(parts, model, opts) {
  const report = parts.map(p => ({
    bound: p.bound,
    ...(opts.dialect && { dialect: opts.dialect, segments: p.run.map(e => ({ phone: e.requested, stress: e.acc })) }),
    phones: p.run.map(e => e.acc ? e.requested.toUpperCase() : e.requested),
  }));
  if (!model) return report;
  const { A, U } = model;
  const { events } = planCatalanParts(parts, model, opts);
  for (const e of events) {
    if (e.group < 0) continue;
    const pair = e.symbol + "|" + e.post;
    const contact = e.keys.slice(3);
    const stop = usesStop(A, e)
      ? (A.stops[pair] ? [e.symbol, pair] : [e.symbol]) : [];
    const rules = report[e.group].rules ??= [];
    rules.push({
      phone: e.requested, target: e.symbol, hops: e.hi - e.lo,
      next: parts[e.group].run[rules.length + 1]?.requested ?? "#",
      lookup: pair,
      basePairObserved: A.pairs?.[pair] > 0,
      timing: contact.filter(k => U.effects[k]),
      articulation: contact.filter(k => A.effects[k]),
      stop,
    });
  }
  return report;
}

function main(argv) {
  const opts = parseCli(argv);
  if (!opts.text) {
    throw Error('Usage: node concepts/genesis/kokoro/catalan.mjs --pair DIR --text "Bon dia!" --out /path/outside/git/out.wav');
  }
  const rulesPath = opts.rules ?? (opts.pair ? join(opts.pair, "voice.laws.json") : null);
  const model = rulesPath ? JSON.parse(readFileSync(rulesPath, "utf8")) : null;
  if (opts.printPhones) {
    const parts = catalanToParts(opts.text, opts);
    console.log(JSON.stringify(phoneReport(parts, model, opts)));
    if (!rulesPath || !opts.out) return;
  }
  if (!rulesPath) throw Error("Specify --pair DIR or --rules voice.laws.json");
  if (!opts.out) throw Error("Specify --out /path/outside/git/out.wav");
  const outPath = checkOutsideGit(opts.out);
  const res = synthesizeCatalan(opts.text, model, { format: opts.format, speed: opts.speed, clarity: opts.clarity, dialect: opts.dialect });
  writeFileSync(outPath, res.wavBytes, { mode: 0o600 });
  console.log(
    JSON.stringify({
      out: outPath,
      dialect: opts.dialect,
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
