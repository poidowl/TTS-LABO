// Spanish (Latin American seseo) grapheme-to-phoneme front end & CLI for Genesis.
// Maps Spanish orthography (syllabification, stress, diphthongs/hiatus, c/z/qu/gu/ll/ñ/j/h/rr/y)
// onto the existing Genesis rule-table phoneme inventory and U/A/P synthesizer.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wav } from "../../akina/neon/audio.mjs";
import { decodeDm02 } from "../../akina/neon/codec.mjs";
import { DEFAULT_SEED, encode8 } from "../../akina/neon/score.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import render from "../on_air/render-connected.cjs";

const STRONG_VOWELS = new Set(["a", "e", "o", "á", "é", "ó", "í", "ú"]);
const WEAK_VOWELS = new Set(["i", "u", "ü"]);
const ALL_VOWELS = new Set([...STRONG_VOWELS, ...WEAK_VOWELS]);
const ACCENTED_VOWELS = new Set(["á", "é", "í", "ó", "ú"]);
const BASE_VOWEL = { a: "a", e: "e", i: "i", o: "o", u: "u", á: "a", é: "e", í: "i", ó: "o", ú: "u", ü: "u" };

const VALID_ONSET_CLUSTERS = new Set([
  "pr", "br", "fr", "tr", "dr", "kr", "gr",
  "pl", "bl", "fl", "kl", "gl",
]);

// Unstressed Spanish monosyllabic function words (clitics).
const UNSTRESSED_MONOSYLLABLES = new Set([
  "el", "la", "los", "las", "un", "de", "del", "en", "a", "al",
  "y", "e", "o", "u", "que", "se", "me", "te", "le", "lo", "nos", "os", "les",
  "mi", "tu", "su", "mis", "tus", "sus", "por", "con", "sin", "ni", "si", "mas", "tan",
]);

const isVowelTok = (tok) => tok.type === "V";

// Tokenize a lowercased Spanish word into orthographic units (preserving digraphs and vowels).
function tokenizeWord(rawWord) {
  const w = rawWord.normalize("NFC").toLowerCase();
  const tokens = [];
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    const next = w[i + 1] ?? "";
    const next2 = w[i + 2] ?? "";

    // Digraphs
    if (ch === "c" && next === "h") {
      tokens.push({ type: "C", raw: "ch", val: "ch" });
      i++;
      continue;
    }
    if (ch === "l" && next === "l") {
      tokens.push({ type: "C", raw: "ll", val: "ll" });
      i++;
      continue;
    }
    if (ch === "r" && next === "r") {
      tokens.push({ type: "C", raw: "rr", val: "rr" });
      i++;
      continue;
    }
    if (ch === "q" && next === "u" && "eéií".includes(next2)) {
      tokens.push({ type: "C", raw: "qu", val: "k" });
      i++;
      continue;
    }
    if (ch === "g" && next === "u" && "eéií".includes(next2)) {
      tokens.push({ type: "C", raw: "gu", val: "g" });
      i++;
      continue;
    }
    // Silent h (transparent to Spanish syllabification)
    if (ch === "h") continue;

    // Vowels
    if (ALL_VOWELS.has(ch)) {
      tokens.push({
        type: "V",
        raw: ch,
        val: BASE_VOWEL[ch],
        strong: STRONG_VOWELS.has(ch),
        accented: ACCENTED_VOWELS.has(ch),
      });
      continue;
    }

    // 'y': vowel when standalone or word-final / before consonant; consonant before vowel
    if (ch === "y") {
      const prev = tokens.at(-1);
      const nextIsVowel = ALL_VOWELS.has(next);
      if (!nextIsVowel && (w.length === 1 || prev?.type === "V" || !next)) {
        tokens.push({ type: "V", raw: "y", val: "i", strong: false, accented: false, isY: true });
      } else {
        tokens.push({ type: "C", raw: "y", val: "y" });
      }
      continue;
    }

    // Context-sensitive consonants (Latin American seseo)
    if (ch === "c") {
      tokens.push({ type: "C", raw: "c", val: "eéií".includes(next) ? "s" : "k" });
      continue;
    }
    if (ch === "g") {
      tokens.push({ type: "C", raw: "g", val: "eéií".includes(next) ? "x" : "g" });
      continue;
    }
    if (ch === "z") {
      tokens.push({ type: "C", raw: "z", val: "s" });
      continue;
    }
    if (ch === "v") {
      tokens.push({ type: "C", raw: "v", val: "b" });
      continue;
    }
    if (ch === "j") {
      tokens.push({ type: "C", raw: "j", val: "x" });
      continue;
    }
    if (ch === "ñ") {
      tokens.push({ type: "C", raw: "ñ", val: "ny" });
      continue;
    }
    if (ch === "x") {
      if (i === 0) {
        tokens.push({ type: "C", raw: "x", val: "s" });
      } else {
        tokens.push({ type: "C", raw: "x", val: "k" });
        tokens.push({ type: "C", raw: "x", val: "s" });
      }
      continue;
    }
    if (/[a-z]/.test(ch)) {
      tokens.push({ type: "C", raw: ch, val: ch });
    }
  }
  return tokens;
}

// Group adjacent vowels into nuclei (diphthongs/triphthongs vs hiatus).
function groupNuclei(tokens) {
  const units = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isVowelTok(tokens[i])) {
      units.push({ type: "C", tok: tokens[i] });
      i++;
      continue;
    }
    // Collect maximal vowel sequence, then split at hiatus boundaries.
    const seq = [];
    while (i < tokens.length && isVowelTok(tokens[i])) seq.push(tokens[i++]);
    let cur = [seq[0]];
    for (let j = 1; j < seq.length; j++) {
      const prev = cur.at(-1);
      const next = seq[j];
      // Two strong vowels (including accented í/ú) or identical vowels split into hiatus.
      const hiatus = (prev.strong && next.strong) || prev.val === next.val;
      if (hiatus) {
        units.push({ type: "N", vowels: cur });
        cur = [next];
      } else {
        cur.push(next);
      }
    }
    units.push({ type: "N", vowels: cur });
  }
  return units;
}

/**
 * Syllabify a Spanish word and determine its stressed syllable index (-1 if unstressed clitic).
 */
export function syllabifySpanishWord(rawWord) {
  const clean = rawWord.normalize("NFC").toLowerCase();
  const tokens = tokenizeWord(clean);
  if (!tokens.length) return { syllables: [], stressIndex: -1 };

  const units = groupNuclei(tokens);
  const nucIndices = [];
  units.forEach((u, idx) => {
    if (u.type === "N") nucIndices.push(idx);
  });
  if (!nucIndices.length) {
    return {
      syllables: [{ onset: tokens, nucleus: [], coda: [] }],
      stressIndex: -1,
    };
  }

  // Split consonant spans between consecutive nuclei using Spanish Maximal Onset.
  const syllables = nucIndices.map((ni) => ({ onset: [], nucleus: units[ni].vowels, coda: [] }));
  // Leading consonants before first nucleus
  for (let k = 0; k < nucIndices[0]; k++) syllables[0].onset.push(units[k].tok);

  for (let s = 0; s < nucIndices.length - 1; s++) {
    const cons = [];
    for (let k = nucIndices[s] + 1; k < nucIndices[s + 1]; k++) cons.push(units[k].tok);
    let splitAt = 0; // number of consonants assigned to coda of syllable s
    if (cons.length === 1) {
      splitAt = 0;
    } else if (cons.length === 2) {
      const pair = cons[0].val + cons[1].val;
      splitAt = VALID_ONSET_CLUSTERS.has(pair) ? 0 : 1;
    } else if (cons.length === 3) {
      const lastTwo = cons[1].val + cons[2].val;
      splitAt = VALID_ONSET_CLUSTERS.has(lastTwo) ? 1 : 2;
    } else if (cons.length >= 4) {
      const lastTwo = cons.at(-2).val + cons.at(-1).val;
      splitAt = VALID_ONSET_CLUSTERS.has(lastTwo) ? cons.length - 2 : cons.length - 1;
    }
    syllables[s].coda.push(...cons.slice(0, splitAt));
    syllables[s + 1].onset.push(...cons.slice(splitAt));
  }

  // Trailing consonants after last nucleus
  for (let k = nucIndices.at(-1) + 1; k < units.length; k++) syllables.at(-1).coda.push(units[k].tok);

  // Stress assignment
  let stressIndex = syllables.findIndex((syl) => syl.nucleus.some((v) => v.accented));
  if (stressIndex === -1) {
    if (syllables.length === 1) {
      stressIndex = UNSTRESSED_MONOSYLLABLES.has(clean) ? -1 : 0;
    } else {
      const lastChar = clean.at(-1);
      const endsInVowelNS = ALL_VOWELS.has(lastChar) || lastChar === "n" || lastChar === "s";
      stressIndex = endsInVowelNS ? syllables.length - 2 : syllables.length - 1;
    }
  }

  return { syllables, stressIndex };
}

function pushTrill(out, raw) {
  // Approximate Spanish alveolar trill /r/ as 3 rapid taps (~25-30 ms each ≈ 33 Hz).
  for (let k = 0; k < 3; k++) out.push({ requested: "r", kana: raw, long: 0, acc: false, durScale: 0.55 });
}

function emitConsonant(out, tok, { native, isCoda, isWordInitial, prevConsVal, nextConsVal }) {
  const v = tok.val;
  const raw = tok.raw;
  if (native && ["l", "ny", "x"].includes(v)) {
    out.push({ requested: v, kana: raw, long: 0, acc: false, durScale: isCoda ? 0.8 : 1 });
    return;
  }
  if (v === "rr") {
    pushTrill(out, raw);
    return;
  }
  if (v === "r") {
    // Word-initial r or r after l/n/s is trilled in Spanish.
    if (!isCoda && (isWordInitial || prevConsVal === "l" || prevConsVal === "n" || prevConsVal === "s")) {
      pushTrill(out, raw);
    } else {
      out.push({ requested: "r", kana: raw, long: 0, acc: false, durScale: isCoda ? 0.7 : 0.6 });
    }
    return;
  }
  if (v === "l") {
    // Map lateral /l/ to closest alveolar liquid 'r' with steadier duration than tap /ɾ/.
    out.push({ requested: "r", kana: raw, long: 0, acc: false, durScale: isCoda ? 0.8 : 1.0 });
    return;
  }
  if (v === "ll" || v === "y") {
    // Yeísmo: merge ll and consonantal y -> palatal 'y'.
    out.push({ requested: "y", kana: raw, long: 0, acc: false, durScale: 0.9 });
    return;
  }
  if (v === "ny") {
    // Palatal nasal /ɲ/ -> 'n' + 'y' (uses two measured targets in Genesis tables).
    out.push({ requested: "n", kana: raw, long: 0, acc: false, durScale: 0.75 });
    out.push({ requested: "y", kana: raw, long: 0, acc: false, durScale: 0.65 });
    return;
  }
  if (v === "x") {
    // Velar fricative /x/ (j, ge, gi) -> glottal fricative 'h'.
    out.push({ requested: "h", kana: raw, long: 0, acc: false, durScale: isCoda ? 0.75 : 1.0 });
    return;
  }
  if (v === "n" && isCoda) {
    // Place assimilation for coda /n/.
    let sym = native && !["k", "g", "x"].includes(nextConsVal) ? "n" : "N";
    if (nextConsVal === "p" || nextConsVal === "b" || nextConsVal === "m") sym = "m";
    else if (nextConsVal && ["t", "d", "s", "r", "l", "ch", "n"].includes(nextConsVal)) sym = "n";
    out.push({ requested: sym, kana: raw, long: 0, acc: false, durScale: 0.75 });
    return;
  }
  // Shared consonants: p, t, k, b, d, g, f, s, ch, m, n, w
  const known = new Set(["p", "t", "k", "b", "d", "g", "f", "s", "ch", "m", "n", "w"]);
  const sym = known.has(v) ? v : "h";
  const durScale = isCoda ? (sym === "s" ? 0.75 : 0.65) : 1.0;
  out.push({ requested: sym, kana: raw, long: 0, acc: false, durScale });
}

function emitNucleus(out, vowels, stressed) {
  if (!vowels.length) return;
  if (vowels.length === 1) {
    const v = vowels[0];
    out.push({
      requested: v.val,
      kana: v.raw,
      long: 0,
      acc: stressed,
      durScale: stressed ? 1.25 : 0.95,
    });
    return;
  }
  // Diphthong or triphthong: find main (strongest) vowel; weak vowels become glides y/w.
  let mainIdx = vowels.findIndex((v) => v.strong);
  if (mainIdx === -1) mainIdx = vowels.length - 1; // weak+weak (iu, ui): second vowel is nucleus
  vowels.forEach((v, idx) => {
    if (idx === mainIdx) {
      out.push({
        requested: v.val,
        kana: v.raw,
        long: 0,
        acc: stressed,
        durScale: stressed ? 1.25 : 0.95,
      });
    } else {
      const glide = v.val === "i" ? "y" : v.val === "u" ? "w" : v.val;
      out.push({
        requested: glide,
        kana: v.raw,
        long: 0,
        acc: false,
        durScale: 0.6,
      });
    }
  });
}

function wordToPhones(word, native) {
  const { syllables, stressIndex } = syllabifySpanishWord(word);
  const phones = [];
  let prevConsVal = null;

  for (let s = 0; s < syllables.length; s++) {
    const syl = syllables[s];
    const stressed = s === stressIndex;

    for (let i = 0; i < syl.onset.length; i++) {
      const tok = syl.onset[i];
      const nextConsVal = syl.onset[i + 1]?.val ?? null;
      emitConsonant(phones, tok, {
        native,
        isCoda: false,
        isWordInitial: s === 0 && i === 0,
        prevConsVal,
        nextConsVal,
      });
      prevConsVal = tok.val;
    }

    emitNucleus(phones, syl.nucleus, stressed);
    prevConsVal = null;

    for (let i = 0; i < syl.coda.length; i++) {
      const tok = syl.coda[i];
      const nextConsVal = syl.coda[i + 1]?.val ?? syllables[s + 1]?.onset[0]?.val ?? null;
      emitConsonant(phones, tok, {
        native,
        isCoda: true,
        isWordInitial: false,
        prevConsVal,
        nextConsVal,
      });
      prevConsVal = tok.val;
    }
  }
  return phones;
}

/**
 * Convert Spanish text into Genesis algebra parts: [{ run: [...], bound }].
 */
export function spanishToParts(text, { native = false } = {}) {
  if (typeof text !== "string" || !text.trim()) throw Error("Spanish text is required");
  const normalized = text.normalize("NFC").trim();
  // Split into word tokens and punctuation boundaries.
  const regex = /([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)|([,.;:!?¿¡—–-])/g;
  const parts = [];
  let run = [];
  let pendingQuestion = false;

  for (const m of normalized.matchAll(regex)) {
    const [, word, punct] = m;
    if (word) {
      run.push(...wordToPhones(word, native));
    } else if (punct) {
      if (punct === "¿") {
        pendingQuestion = true;
        continue;
      }
      if (punct === "¡") continue;
      const bound = punct === "?" ? "?" : punct === "!" ? "!" : ".;:".includes(punct) ? "." : ",";
      if (run.length) {
        parts.push({ run, bound: bound === "?" || pendingQuestion ? "?" : bound });
        run = [];
        pendingQuestion = false;
      } else if (parts.length && (bound === "?" || ("!.".includes(bound) && !"!?".includes(parts.at(-1).bound)))) {
        parts.at(-1).bound = bound;
      }
    }
  }
  if (run.length) parts.push({ run, bound: pendingQuestion ? "?" : "" });
  if (!parts.length) throw Error("No Spanish words found in input");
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

export function planSpanishParts(parts, model, { direct = false, options = "UAP", speed = 1, direction = "auto", offset = 0, contrast = 1, gain = 0, link = false } = {}) {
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
    // In a complete language inventory, duration and articulation share the native key.
    const phones = run.map((e) => direct ? e.requested : proxyPhone(e.requested, A));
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
 * Synthesize Spanish text with a loaded Genesis voice model ({ model }) into 48 kHz mono PCM16 WAV.
 */
export function synthesizeSpanish(text, voice, { format = "fs01", speed = 1, options = "UAP", direction = "auto", gain = 0 } = {}) {
  const model = voice?.model ?? voice;
  if (!model || model.version !== 1) throw Error("Expected a Genesis v1 voice.laws.json model");
  const parts = spanishToParts(text);
  // Do not use Japanese OpenJTalk moraNotes for Spanish.
  const score = planSpanishParts(parts, model, { options, speed, direction, gain });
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
    throw Error('Usage: node concepts/genesis/kokoro/spanish.mjs --pair DIR --text "¡Hola!" --out /path/outside/git/out.wav');
  }
  const parts = spanishToParts(opts.text);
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
  const res = synthesizeSpanish(opts.text, model, { format: opts.format, speed: opts.speed });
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
