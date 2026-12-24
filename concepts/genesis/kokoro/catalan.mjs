// Catalan (Central Catalan, Barcelona standard) G2P & speaker-adapted articulatory synthesizer for Genesis.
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
  "li", "me", "te", "se", "ne", "lo", "los",
  "he", "has", "ha", "hem", "heu", "han",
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
  "metge", "peu", "deu", "veu", "treu", "seva", "meva", "teva", "guerra", "festa",
  "projecte", "objecte", "correcte", "perfecte", "directe", "exemple", "sempre", "febre",
]);
const OPEN_O_WORDS = new Set([
  "sol", "cor", "or", "por", "fort", "forta", "forts", "mort", "morta", "port", "nord", "sort", "hort",
  "foc", "joc", "jocs", "lloc", "llocs", "groc", "groga", "nou", "nova", "nous", "noves", "ou", "ous", "bou", "pou",
  "bon", "bona", "bons", "bones", "dona", "dones", "home", "homes", "poble", "pobles", "escola", "roda", "rosa", "cosa", "coses",
  "nota", "porta", "hora", "hores", "fora", "aleshores", "volta", "molta", "ploure", "moure", "coure", "còrrer",
  "cotxe", "cotxes", "roig", "roja", "boig", "boja", "noi", "noia", "nois", "noies", "oli", "ull", "ulls", "full", "fulls",
  "sofà", "fosc", "fosca", "bosc", "boscos", "costa", "nostra", "vostra", "pot", "pots", "vol", "vols", "dorm", "dorms",
  "troba", "prova", "jove", "joves", "pobre", "pobra", "doble", "noble", "sobte", "dotze", "onze",
]);

const ONSET_CLUSTERS = new Set([
  "pr", "br", "tr", "dr", "kr", "gr", "fr",
  "pl", "bl", "kl", "gl", "fl",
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
    if (ch === "g") { C("eèéií".includes(nx || "_") ? "zh" : "g", "g"); continue; }
    if (ch === "j") { C("zh", "j"); continue; }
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
      const weakEnIn = last === "n" && "ei".includes(BASE[letters.at(-2)] ?? "");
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
const VOICED = new Set(["b", "d", "g", "z", "zh", "jj", "dz", "m", "n", "ny", "l", "ll", "r", "rr", "y", "w"]);
const PLOSIVES = new Set(["p", "t", "k", "b", "d", "g"]);
const FRICATIVES = new Set(["s", "sh", "f", "z", "zh"]);
const DEVOICE = { b: "p", d: "t", g: "k", z: "s", zh: "sh", jj: "ch", dz: "ts" };
const VOICE = { p: "b", t: "d", k: "g", s: "z", sh: "zh", ch: "jj", ts: "dz" };

function wordToCatalanPhones(word, nextSound, prevSound = null) {
  const { syllables, stressIndex, extraStress, word: clean } = syllabifyCatalanWord(word);
  const out = [];

  if (clean === "amb") {
    const phones = [{ vowel: "a", raw: "a", stressed: false, open: false, syl: 0 }, { c: "m", raw: "m", coda: true, syl: 0 }];
    if (nextSound === "V") phones.push({ c: "b", raw: "b", coda: true, syl: 0 });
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
  if (syllables.length > 1 && !KEEP_FINAL_R.has(clean)) {
    const last = exp.at(-1);
    const prev = exp.at(-2);
    if (last?.c === "r") last.drop = true;
    else if (last?.c === "s" && prev?.c === "r" && clean.endsWith("rs")) prev.drop = true;
  }

  // Final nasal/lateral + stop cluster simplification: pont [pɔn], molt [moɫ], moment [muˈmen], fort [fɔr].
  if (exp.length >= 2 && nextSound !== "V") {
    const last = exp.at(-1);
    const prev = exp.at(-2);
    if (last?.c && (last.c === "t" || last.c === "d") && prev?.c && (prev.c === "n" || prev.c === "l")) {
      last.drop = true;
    } else if (clean === "fort" && last?.c === "t" && prev?.c === "r") {
      last.drop = true;
    }
  }

  const kept = exp.filter((t) => !t.drop);

  for (let i = 0; i < kept.length; i++) {
    const t = kept[i];
    if (!t.c) continue;
    const next = kept[i + 1];
    const prev = kept[i - 1];
    const wordFinal = i === kept.length - 1;
    const nextC = next?.c ?? (wordFinal ? nextSound : null);
    const nextIsVowelOrGlide = next ? Boolean(next.vowel || next.glide) : nextSound === "V";

    if (t.c === "s" && prev && (prev.vowel || prev.glide) && next && (next.vowel || next.glide) && t.raw !== "ss" && t.raw !== "c" && t.raw !== "ç") {
      t.c = "z";
    }

    if (t.coda || wordFinal) {
      if (wordFinal && nextSound === "V") {
        // Fricatives voice before a vowel; plosives stay voiceless before a vowel (Carbonell & Llisterri 1992).
        if (FRICATIVES.has(t.c) && VOICE[t.c]) t.c = VOICE[t.c];
        else if (PLOSIVES.has(t.c) && DEVOICE[t.c]) t.c = DEVOICE[t.c];
      } else if (nextC && nextC !== "V" && VOICED.has(nextC) && VOICE[t.c]) {
        t.c = VOICE[t.c];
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
      pushPhone(out, "ny", raw, isCoda ? 1.0 : 0.85, { isCoda });
      if (ctx.nextVowel) pushPhone(out, "y", raw, 0.52, { isCoda: false });
      return;
    case "ll":
      pushPhone(out, "ll", raw, isCoda ? 1.0 : 0.88, { isCoda });
      if (ctx.nextVowel && "auoO@".includes(ctx.nextVowel)) pushPhone(out, "y", raw, 0.45, { isCoda: false });
      return;
    case "l":  pushPhone(out, isCoda ? "lc" : "l", raw, 1.0, { isCoda }); return;
    case "r":  pushPhone(out, "r", raw, 1.0, { isCoda }); return;
    case "rr": pushPhone(out, "rr", raw, 1.0, { isCoda }); return;
    case "sh": pushPhone(out, "sh", raw, 1.0, { isCoda }); return;
    case "zh": pushPhone(out, "zh", raw, 1.0, { isCoda }); return;
    case "jj": pushPhone(out, "jj", raw, 1.0, { isCoda }); return;
    case "dz": pushPhone(out, "dz", raw, 1.0, { isCoda }); return;
    case "ts": pushPhone(out, "ts", raw, 1.0, { isCoda }); return;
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
  pushPhone(out, sym, t.raw, 1.0, { acc: t.stressed, isCoda: false });
}

function firstSoundOf(wd) {
  if (typeof wd !== "string") return wd.bare;
  const { phones } = wordToCatalanPhones(wd, null);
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
export function catalanToParts(text) {
  if (typeof text !== "string" || !text.trim()) throw Error("Catalan text is required");
  const normalized = text.normalize("NFC").replace(/[’‘]/g, "'").replace(/ŀ/g, "l·").trim();
  const parts = [];
  let words = [];
  const flush = (bound) => {
    if (!words.length) return;
    const run = [];
    let prevSound = null;
    words.forEach((wd, k) => {
      if (typeof wd !== "string") {
        pushPhone(run, wd.bare === "l" ? "l" : wd.bare, wd.bare, 0.9, { isCoda: false });
        prevSound = wd.bare;
        return;
      }
      const next = k + 1 < words.length ? firstSoundOf(words[k + 1]) : null;
      const { phones } = wordToCatalanPhones(wd, next, prevSound);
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
      const following = (pieces[pi + 1] ?? "").replace(/^h+/, "");
      for (const sub of piece.split(/-/)) {
        const letters = sub.replace(/[^a-zàèéíòóúïüç·]/g, "");
        if (!letters) continue;
        if (![...letters].some(isV)) {
          if (letters === "l" || letters === "n" || (pi + 1 < pieces.length && isV(following[0] ?? ""))) {
            words.push({ bare: letters });
          } else {
            words.push(letters + "e");
          }
          continue;
        }
        if (words.length >= 7 && (letters === "i" || letters === "però")) flush(",");
        words.push(letters);
      }
    });
  }
  flush("");
  if (!parts.length) throw Error("No Catalan words found in input");
  return parts;
}

// ---------------------------------------------------------------------------
// Speaker-adapted Central Catalan articulatory vocal-tract synthesizer.
// Computes continuous formant trajectories [F1, F2, F3] and turbulence spectra
// in FS01's 129-bin log-power space, calibrated to the loaded Genesis voice:
//   - F0 anchor from model.P.base[0]
//   - Vocal-tract scale (tract) inferred from speaker's /i, e/ F2 peaks
//   - Speaker spectral tilt & breathiness profile extracted from model.A.targets
// ---------------------------------------------------------------------------
const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const mix = (a, b, w) => a + w * (b - a);
const ease = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const blend3 = (a, b, w) => [mix(a[0], b[0], w), mix(a[1], b[1], w), mix(a[2], b[2], w)];

// Nominal (tract = 1.0) Central Catalan vowel formants [F1, F2, F3] in Hz.
const CAT_VOWELS = {
  i:   [280, 2440, 3080],
  e:   [430, 2060, 2750],
  E:   [590, 1830, 2650], // open-mid /ɛ/
  a:   [780, 1330, 2580],
  O:   [600, 1020, 2510], // open-mid /ɔ/
  o:   [455,  880, 2460],
  u:   [315,  760, 2380], // rounded back /u/
  "@": [525, 1490, 2600], // Central Catalan schwa /ə/
};

// Nominal consonant formant loci [F1, F2, F3] in Hz.
const LABIAL = [280, 900, 2420];
const DENTAL = [310, 1620, 2700];
const ALVEOLAR = [320, 1780, 2750];
const POSTALV = [330, 1980, 2600];
const PALATAL = [275, 2360, 3020];
const VELAR = [310, 1820, 2380];

const CAT_CONSONANTS = {
  p: LABIAL, b: LABIAL, B: [330, 980, 2450], f: LABIAL, m: [265, 1020, 2380],
  t: DENTAL, d: DENTAL, D: [340, 1640, 2680],
  s: ALVEOLAR, z: ALVEOLAR, ts: ALVEOLAR, dz: ALVEOLAR, n: [270, 1700, 2720],
  sh: POSTALV, zh: POSTALV, ch: POSTALV, jj: POSTALV,
  k: VELAR, g: VELAR, G: [340, 1750, 2380], N: [280, 1920, 2360],
  r: [360, 1650, 2450], rr: [350, 1620, 2420],
  l:  [360, 1220, 2820], // onset darkish /l/
  lc: [390,  940, 2780], // coda dark velarized [ɫ]
  ll: [310, 2320, 3020], // palatal lateral /ʎ/
  ny: PALATAL,           // palatal nasal /ɲ/
  y:  [260, 2480, 3100],
  w:  [275,  720, 2300],
  h:  [500, 1520, 2650],
};

const IS_VOWEL = (p) => Object.hasOwn(CAT_VOWELS, p);
const NASALS = new Set(["m", "n", "ny", "N"]);
const APPROX = new Set(["l", "lc", "ll", "r", "rr", "y", "w", "B", "D", "G"]);
const LATERALS = new Set(["l", "lc"]);
const STOPS = new Set(["p", "b", "t", "d", "k", "g", "ch", "jj", "ts", "dz"]);
const VOICED_OBS = new Set(["b", "d", "g", "z", "zh", "jj", "dz"]);

// Base durations in 10 ms hops (Central Catalan rhythm).
const BASE_DUR = {
  i: 8, e: 8, E: 9, a: 9, O: 9, o: 8, u: 8, "@": 6,
  p: 6, b: 5, t: 6, d: 5, k: 6, g: 5,
  B: 5, D: 4, G: 5,
  f: 7, s: 8, z: 7, sh: 8, zh: 7, ch: 8, jj: 7, ts: 8, dz: 7, h: 6,
  m: 6, n: 6, ny: 7, N: 6,
  l: 6, lc: 7, ll: 7, r: 3, rr: 9, y: 5, w: 5,
};

// Turbulence parameters [centerHz, widthHz, secondHz, levelDb].
const FRICTION = {
  s:  [6500, 2700, 4400, -31],
  z:  [5800, 2700, 4200, -30],
  sh: [2950, 1450, 4700, -30],
  zh: [2850, 1450, 4450, -30],
  f:  [5600, 5600, 1650, -37],
  p:  [1150, 1850, 3400, -32],
  b:  [ 950, 1500, 2800, -34],
  t:  [4800, 3000, 7200, -30],
  d:  [4200, 2700, 6500, -32],
  k:  [2000, 1100, 3800, -29],
  g:  [1800, 1050, 3500, -31],
  ch: [3400, 2000, 5600, -29],
  jj: [3050, 1900, 5000, -26.5],
  ts: [5800, 2500, 4200, -29],
  dz: [5400, 2500, 4000, -29],
};

function peak(f, center, width) {
  const d = (2 * (f - center)) / width;
  return 1 / (1 + d * d * (1 + 0.028 * d * d));
}

function oralPower(f, [f1, f2, f3], air, nose, lateral) {
  const width = air ? 1.6 : 1;
  const source = 0.24 / (1 + (f / 285) ** 4);
  const first = peak(f, f1, width * (90 + 0.04 * f1));
  const second = peak(f, f2, width * 155) * (f2 > 2200 ? 0.24 : 0.15);
  const third = peak(f, f3, width * 205) * (f3 < 2100 ? 0.10 : 0.042);
  const upper =
    0.005 * peak(f, 3850, 290) +
    0.0018 * peak(f, 4780, 430) +
    0.00032 * peak(f, 5920, 740) +
    0.00008 * peak(f, 7380, 1200);
  const cavity = (second + third + upper) * (lateral ? 0.45 : 1);
  const mouth = first + cavity + source;
  if (air) return mouth * (f / 1550) ** 1.6;
  if (!nose) return mouth;
  const hum = peak(f, 265, 125) + 0.44 * source + 0.18 * cavity + 0.048 * peak(f, 1040, 180);
  return mix(mouth, hum, nose) * (1 - 0.92 * nose * peak(f, f2 * 0.63, 410));
}

function turbulencePower(f, p, voice, f2) {
  let [center, width, second] = FRICTION[p];
  if (p === "k" || p === "g") center = clamp(center + (f2 - 1750) * 0.75, 1500, 3200);
  const hiss = peak(f, center, width) + 0.30 * peak(f, second, width * 0.72);
  const pressure = p === "b" || p === "p" ? 310 : 1400;
  const noise = (hiss * f * f) / (f * f + pressure * pressure);
  if (!voice) return noise;
  const buzz = STOPS.has(p) ? 2.0 : 7.0;
  return noise + buzz * (peak(f, 250, 170) + 0.055 * peak(f, 960, 230));
}

// Calibrate vocal-tract scale, spectral tilt, and breathiness from the loaded Genesis voice table.
function calibrateSpeaker(model) {
  const basePitch = Number.isFinite(model.P?.base?.[0]) ? model.P.base[0] : 0;
  // Infer vocal-tract scale from F0 (female/high voices have shorter tracts) & /i/ F2 if present.
  const baseHz = 220 * 2 ** (basePitch / 12);
  let tract = clamp(0.96 + 0.00055 * (baseHz - 140), 0.92, 1.18);
  const iTarget = model.A?.targets?.i?.[3];
  if (iTarget) {
    let bestBin = 24, bestVal = -1e9;
    for (let k = 22; k <= 38; k++) {
      if (iTarget[k] > bestVal) { bestVal = iTarget[k]; bestBin = k; }
    }
    const iF2 = bestBin * 93.75;
    if (iF2 >= 2100 && iF2 <= 3400) {
      tract = clamp(0.5 * tract + 0.5 * (iF2 / 2500), 0.94, 1.18);
    }
  }

  // Extract speaker's average vowel aperiodicity (breathiness) from model.A.targets.
  const periodic = [0.03, 0.22, 0.58, 0.78, 1.0];
  const vowelKeys = ["a", "e", "i", "o"].filter((k) => model.A?.targets?.[k]?.[3]);
  if (vowelKeys.length) {
    for (let b = 0; b < 5; b++) {
      const avg = vowelKeys.reduce((acc, k) => acc + clamp(model.A.targets[k][3][129 + b], 0, 1), 0) / vowelKeys.length;
      // Blend toward speaker's breathiness while keeping low-band harmonic clarity.
      periodic[b] = b === 0 ? clamp(avg * 0.5, 0.01, 0.08) : clamp(0.45 * periodic[b] + 0.55 * avg, 0.05, 1.0);
    }
  }

  // Extract smooth spectral tilt (speaker average vowel minus nominal average vowel, strongly smoothed
  // over 18 bins so formants stay razor-sharp while timbre/brightness matches the speaker).
  const tilt = new Float64Array(129);
  if (vowelKeys.length) {
    const rawDiff = new Float64Array(129);
    for (let k = 0; k < 129; k++) {
      const f = (k * 93.75) / tract;
      let spk = 0, nom = 0;
      for (const vk of vowelKeys) {
        spk += model.A.targets[vk][3][k];
        nom += 10 * Math.log10(Math.max(1e-12, oralPower(f, CAT_VOWELS[vk], false, 0, false)));
      }
      rawDiff[k] = (spk - nom) / vowelKeys.length;
    }
    const meanDiff = rawDiff.reduce((a, b) => a + b, 0) / 129;
    for (let k = 0; k < 129; k++) {
      let sum = 0, cnt = 0;
      for (let d = -10; d <= 10; d++) {
        const j = clamp(k + d, 0, 128);
        sum += rawDiff[j] - meanDiff;
        cnt++;
      }
      // Apply gentle 0.35x speaker coloration so Tsumugi's bright timbre shines without distorting Catalan formants.
      tilt[k] = clamp((sum / cnt) * 0.35, -6, 6);
    }
  }

  return { basePitch, tract, periodic, tilt };
}

function locusOf(ev, vowelF) {
  const p = ev.phone;
  if (p === "h") return vowelF;
  if (p === "k" || p === "g" || p === "G" || p === "N") {
    const front = ease((vowelF[1] - 900) / 1450);
    return [310, 1080 + 1180 * front, 2240 + 280 * front];
  }
  return CAT_CONSONANTS[p] ?? vowelF;
}

function targetFormants(ev) {
  return IS_VOWEL(ev.phone) ? CAT_VOWELS[ev.phone] : (CAT_CONSONANTS[ev.phone] ?? CAT_VOWELS["@"]);
}

function trajectory(ev, prev, next, age, left) {
  const p = ev.phone;
  let f = targetFormants(ev);
  if (p === "h" && next && next.phone !== "_") return targetFormants(next);
  for (const [nb, dist] of [[prev, age], [next, left]]) {
    if (!nb || nb.phone === "_") continue;
    const q = nb.phone;
    const span = Math.min((age + left) * 0.54, APPROX.has(q) ? 5.5 : 3.8);
    const w = ease(1 - dist / Math.max(1, span));
    if (IS_VOWEL(p)) {
      const pull = IS_VOWEL(q) ? 0.45 : APPROX.has(q) ? 0.72 : 0.50;
      f = blend3(f, locusOf(nb, f), w * pull);
    } else if (IS_VOWEL(q)) {
      const v = targetFormants(nb);
      f = blend3(locusOf(ev, v), v, w * (APPROX.has(p) ? 0.24 : 0.12));
    } else if (APPROX.has(p) && (APPROX.has(q) || NASALS.has(q))) {
      f = blend3(f, targetFormants(nb), w * 0.38);
    }
  }
  return f;
}

const MIXED_AP = [0.08, 0.96, 1, 1, 1];
const UNVOICED_AP = [1, 1, 1, 1, 1];

function stopExcitation(p, n, i, ev, next, f, periodic) {
  const affricate = p === "ch" || p === "jj" || p === "ts" || p === "dz";
  const voice = VOICED_OBS.has(p);
  // Catalan voiceless plosives /p t k/ are UNASPIRATED (Carbonell & Llisterri 1992 p. 55): release at final hop.
  const tail = affricate ? Math.max(2, Math.round((voice ? 0.56 : 0.60) * n)) : 0;
  const release = Math.max(0, n - 1 - tail);
  if (i < release) {
    const level = voice ? -36 - (6 * i) / Math.max(1, release) : -74;
    return { level, ap: voice ? periodic : UNVOICED_AP, power: (x) => peak(x, 180, 130) ** 2 };
  }
  if (i === release) {
    const level = FRICTION[p][3] - (ev.isCoda ? 1.5 : 0);
    return { level, ap: voice ? MIXED_AP : UNVOICED_AP, power: (x) => turbulencePower(x, p, voice, f[1]) };
  }
  const fric = p === "ts" ? "s" : p === "dz" ? "z" : p === "jj" ? "zh" : "sh";
  return {
    level: FRICTION[fric][3] + (voice ? 1.5 : -0.5),
    ap: voice ? [0.28, 0.98, 1, 1, 1] : UNVOICED_AP,
    power: (x) => turbulencePower(x, fric, voice, f[1]),
  };
}

function phoneExcitation(ev, prev, next, i, n, f, periodic) {
  const p = ev.phone;
  const t = (i + 0.5) / n;
  if (STOPS.has(p)) return stopExcitation(p, n, i, ev, next, f, periodic);
  if (p === "h") return { level: -38 + 4 * t, ap: UNVOICED_AP, power: (x) => oralPower(x, f, true, 0, false) };
  if (Object.hasOwn(FRICTION, p)) {
    const voice = VOICED_OBS.has(p);
    const level = FRICTION[p][3] - 3.5 * (2 * t - 1) ** 2;
    return { level, ap: voice ? MIXED_AP : UNVOICED_AP, power: (x) => turbulencePower(x, p, voice, f[1]) };
  }
  // Alveolar tap /ɾ/ and multi-tap trill /r/: rapid ballistic amplitude dips.
  if (p === "r") {
    const dip = -14 * Math.sin(Math.PI * t) ** 2;
    return { level: -24 + dip, ap: periodic, nose: 0, power: (x) => oralPower(x, f, false, 0, false) };
  }
  if (p === "rr") {
    const dip = -20 * Math.sin(3 * Math.PI * t) ** 2;
    return { level: -23.5 + dip, ap: periodic, nose: 0, power: (x) => oralPower(x, f, false, 0, false) };
  }
  // Lenited voiced approximants [β ð ɣ]: continuous voiced constriction (-6 dB dip).
  if (p === "B" || p === "D" || p === "G") {
    const dip = -10.5 * Math.sin(Math.PI * t) ** 2;
    return { level: -24 + dip, ap: periodic, nose: 0, power: (x) => oralPower(x, f, false, 0, false) };
  }
  let nose = p === "ny" ? 0.82 : NASALS.has(p) ? 1 : 0;
  let level = nose ? -28.5 : APPROX.has(p) ? -25.5 : -21.5;
  if (IS_VOWEL(p)) {
    if (next && NASALS.has(next.phone)) nose += 0.38 * ease(1 - (n - i - 0.5) / 4.5);
    if (prev && NASALS.has(prev.phone)) nose += 0.24 * ease(1 - (i + 0.5) / 3);
    level -= 2.2 * ease(1 - (i + 0.5) / 2.8) + 1.8 * t * t;
    if (next && STOPS.has(next.phone)) level -= 3.5 * ease(1 - (n - i - 0.5) / 2.8);
  }
  return { level, ap: periodic, nose, power: (x) => oralPower(x, f, false, nose, LATERALS.has(p)) };
}

function catalanPhrasePitch(basePitch, bound, u) {
  if (bound === "?") {
    // Gentle fall then clear question rise over final 25%.
    return basePitch + (u < 0.72 ? mix(0.8, -0.6, u / 0.72) : mix(-0.6, 3.6, ease((u - 0.72) / 0.28)));
  }
  if (bound === ",") {
    // Continuation: slight dip then gentle rise.
    return basePitch + (u < 0.75 ? mix(0.8, -0.4, u / 0.75) : mix(-0.4, 1.3, ease((u - 0.75) / 0.25)));
  }
  // Declarative: natural Catalan declination.
  return basePitch + mix(0.7, -1.9, u);
}

function generateParts(parts, model, { options = "UAP", speed = 1, direction = "auto", offset = 0, contrast = 1, gain = 0 } = {}) {
  if (model?.version !== 1 || model.hop_ms !== 10 || !model.U || !model.A || !model.P)
    throw Error("Expected v1 and 10 ms per hop");
  if (!(speed >= 0.5 && speed <= 2) || !["auto", "level", "pooled", "rise", "fall"].includes(direction))
    throw Error("速度か抑揚指定が範囲外です");
  if (!/^(U?A?P?)$/.test(options)) throw Error("操作は U A P の順で指定してください");
  if (!(offset >= -12 && offset <= 12 && gain >= -30 && gain <= 6 && contrast >= 0 && contrast <= 2))
    throw Error("音高・音量・抑揚の指定範囲外");

  const spk = calibrateSpeaker(model);
  const events = [];
  let now = 0;
  const append = (q, hops) => {
    events.push({ ...q, lo: now, hi: now + hops });
    now += hops;
  };
  const pause = (hops) => append({ phone: "_", group: -1 }, hops);
  pause(8);

  parts.forEach(({ run, bound = "" }, group) => {
    const nRun = run.length;
    run.forEach((e, i) => {
      const p = e.requested;
      let dur = BASE_DUR[p] ?? 6;
      if (IS_VOWEL(p)) {
        if (e.acc) dur *= 1.28;
        else if (i === 0) dur *= 1.10;
        else if (p === "@") dur *= 0.80;
        else dur *= 0.90;
        if (i >= nRun - 2) dur *= 1.18; // phrase-final lengthening
      } else if (e.isCoda) {
        dur *= p === "lc" ? 1.05 : 0.9;
      }
      dur *= e.durScale ?? 1;
      const hops = Math.max(2, Math.round(dur / speed));
      append({ ...e, phone: p, group, bound }, hops);
    });
    if (group < parts.length - 1) {
      const end = "。.!?".includes(bound);
      pause(Math.max(4, Math.round((end ? 36 : 16) / speed)));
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
    const bound = direction === "rise" ? "?" : direction === "level" ? "" : e0.bound;

    for (let idx = start; idx < end; idx++) {
      const ev = events[idx];
      const prev = idx > start ? events[idx - 1] : null;
      const next = idx + 1 < end ? events[idx + 1] : null;
      const n = ev.hi - ev.lo;
      for (let i = 0; i < n; i++) {
        const age = i + 0.5, left = n - age;
        const f = trajectory(ev, prev, next, age, left);
        const { level, ap, power, nose = 0 } = phoneExcitation(ev, prev, next, i, n, f, spk.periodic);
        const attack = !prev ? (IS_VOWEL(ev.phone) ? 6 * ease(1 - age / 1.0) : 20 * ease(1 - age / 1.8)) : 0;
        const fade = STOPS.has(ev.phone) ? 1.5 : 3.0;
        const decay = !next ? 30 * ease(1 - left / fade) : 0;

        const u = (ev.lo + age - begin) / size;
        let pitch = options.includes("P") ? catalanPhrasePitch(spk.basePitch, bound, u) : spk.basePitch;
        const x = age / n;
        let dbMod = 0;
        if (options.includes("P")) {
          if (ev.acc) {
            pitch += 1.85 * Math.sin(Math.PI * x);
            dbMod += 1.6;
          } else if (ev.phone === "@" && prev) {
            dbMod -= 1.6;
          }
        }
        const st = contrast * pitch + (1 - contrast) * spk.basePitch + offset;
        const hz = clamp(220 * 2 ** (st / 12), 75, 800);

        const row = new Array(141);
        for (let k = 0; k < 129; k++) {
          row[k] = 10 * Math.log10(Math.max(1e-12, power((k * 93.75) / spk.tract))) + spk.tilt[k];
        }
        for (let b = 0; b < 5; b++) row[129 + b] = ap[b];
        row[134] = f[0] * spk.tract;
        row[135] = f[1] * spk.tract;
        row[136] = f[2] * spk.tract;
        row[137] = nose;
        row[138] = STOPS.has(ev.phone) ? 1 : IS_VOWEL(ev.phone) ? 0 : APPROX.has(ev.phone) ? 0.4 : 0.8;
        row[139] = Math.min(1, f[1] / 2750);
        row[140] = level + dbMod + gain - attack - decay;
        frames.push({ row, hz });
      }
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
