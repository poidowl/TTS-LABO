// Canonical keys are also the names used in reports. Regional examples and
// their geographic limits are documented in CATALAN-DIALECTS.md.
const aliases = new Map([
  ["central", ["barcelona", "barceloni"]],
  ["nord-occidental", ["nordoccidental", "northwestern", "north-western", "lleida", "lleidata"]],
  ["valencia", ["valencian"]],
  ["septentrional", ["northern", "rossellones", "rossello", "roussillon"]],
  ["balear", ["balearic", "mallorqui", "mallorca"]],
  ["algueres", ["algherese", "alghero", "alguer", "l'alguer"]],
]);

export const CATALAN_DIALECTS = Object.freeze([...aliases.keys()]);

export function resolveCatalanDialect(name = "central") {
  if (typeof name !== "string") throw new TypeError("Catalan dialect must be a string");
  const key = name.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/’/g, "'").replace(/[\s_‐‑]+/g, "-").replace(/^catala-/, "");
  for (const [dialect, names] of aliases) {
    if (key === dialect || names.includes(key)) return dialect;
  }
  throw new RangeError(`Unknown Catalan dialect "${name}". Choose ${CATALAN_DIALECTS.join(", ")}`);
}

// A word alone can't distinguish every noun and verb ending. Limit the
// Lleida -a realization to a small DCVB-based list, leaving clitics alone.
const LLEIDA_A = new Set([
  "casa", "festa", "terra", "porta", "llengua", "cera", "mestra", "cadena",
  "xarxa", "caixa", "vaca", "dona", "moneda", "roda", "escola", "escala",
  "roba", "rosa", "pena", "setmana", "pera", "vida",
]);
const MALLORCA_SCHWA = new Set([
  "pera", "peres", "cadena", "cadenes", "ceba", "cebes", "cera", "ceres",
  "moneda", "monedes", "vela", "veles", "veure", "voler", "soler",
]);
// Historical closed o has a different lexical distribution from Central o.
// Remaining Northern mid vowels use the available e and o as approximations.
const ROSSELLO_U = new Set([
  "tot", "tots", "gos", "gossos", "mosca", "mosques", "cançó", "cançons",
  "flor", "flors", "sol", "sols", "pont", "ponts", "boca", "boques", "llop", "llops",
]);

function stressedVowel(t, word, dialect) {
  if (dialect === "septentrional") {
    return t.vowel === "o" && ROSSELLO_U.has(word) ? "u" : t.vowel;
  }
  if (t.vowel === "e") {
    if (dialect === "balear" && MALLORCA_SCHWA.has(word)) return "@";
    if (dialect === "balear" && /^(mestra|mestres)$/.test(word)) return "E";
    if (/^(ferros?|terra|terres)$/.test(word)) return "E";
    if (/^(gent|metges?|(fest|caden|cer|mestr)(a|es))$/.test(word)) return "e";
  }
  if (t.vowel === "o") {
    if (/^(ponts?|flors?|roba|robes)$/.test(word)) return "O";
    if (/^cotxes?$/.test(word)) return "o";
  }
  // Preserve the tokenizer's open/closed decision for other stressed vowels.
  return undefined;
}

// Run after syllabification and final-stop handling, before voicing and
// lenition. Keep the underlying vowel and syllable index for those passes.
export function applyDialect(tokens, cleanWord, dialect = "central") {
  if (!aliases.has(dialect)) dialect = resolveCatalanDialect(dialect);
  if (dialect === "central") return;
  const western = dialect === "nord-occidental" || dialect === "valencia";
  const mallorca = dialect === "balear";
  const alguer = dialect === "algueres";
  const highStress = mallorca && tokens.find(t => t.stressed && (t.vowel === "i" || t.vowel === "u"));

  // Locally attested -ia reduction, restricted to these proparoxytones.
  if ((mallorca || dialect === "septentrional") && (cleanWord === "gàbia" || cleanWord === "bèstia") &&
      tokens.at(-1)?.vowel === "a") tokens.pop();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], prev = tokens[i - 1], next = tokens[i + 1];
    if (t.vowel) {
      if (t.stressed) {
        const symbol = stressedVowel(t, cleanWord, dialect);
        if (symbol) t.regional = symbol;
      } else if (western) {
        const openA = dialect === "nord-occidental" && !next && t.vowel === "a" && LLEIDA_A.has(cleanWord);
        t.regional = openA ? "E" : t.vowel;
      } else if (alguer && (t.vowel === "a" || t.vowel === "e")) {
        t.regional = "a";
      } else if (mallorca && cleanWord === "cotxe" && !next) {
        t.regional = "o";
      } else if (mallorca && t.vowel === "o" && !(highStress && highStress.syl === t.syl + 1)) {
        t.regional = "o";
      }
      continue;
    }
    if (!t.c) continue;
    if (t.raw === "v" && (dialect === "valencia" || mallorca || alguer)) {
      t.c = "v";
    } else if (t.c === "r" && /^flors?$/.test(cleanWord) && dialect !== "valencia" && !alguer) {
      tokens.splice(i--, 1);
    } else if (western) {
      // Non-apitxat Valencian. Keep intervocalic fricatives and the
      // tokenizer's tx, ig and ks sequences distinct from onset x.
      if (t.c === "zh" && !prev) t.c = "jj";
      if (t.c === "sh" && t.raw === "x" && (!prev || prev.c)) t.c = "ch";
      if (t.raw === "ix" && prev?.vowel) {
        tokens.splice(i++, 0, { glide: "y", raw: "i", syl: prev.syl });
        t.raw = "x";
      }
    } else if (dialect === "septentrional" && t.raw === "ix" && cleanWord === "peix") {
      tokens[i] = { glide: "y", raw: "ix", syl: t.syl };
    } else if (alguer) {
      // Separate environments prevent r → l → r cascades. Intervocalic
      // l varies by word (volar vs escala), so keep a narrow lexical set.
      if (t.c === "r" && t.coda && next?.c && !next.coda) t.c = "l";
      else if (t.c === "d" && prev?.vowel && next?.vowel) t.c = "r";
      else if (t.raw === "l" && /^(volar|violeta|violetes|blaus?)$/.test(cleanWord)) t.c = "r";
    }
  }
}
