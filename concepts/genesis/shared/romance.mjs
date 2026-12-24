// Hand-designed language references, before any speaker transform. Centres
// are 10 ms hops, prior to the existing planners' stress and timing factors.
// They are synthesis hypotheses, not measurements or linguistic universals.
import { articulate } from "../english/instrument.mjs";
import { catalanToParts, planCatalanParts } from "../kokoro/catalan.mjs";
import { spanishToParts, planSpanishParts } from "../kokoro/spanish.mjs";
import { mouth } from "./demo-model.mjs";

const vowels = {
  es: {
    a: [800, 1480, 2890], e: [520, 2140, 2880], i: [300, 2710, 3310],
    o: [520, 990, 2610], u: [338, 840, 2510],
  },
  ca: {
    a: [835, 1490, 2880], e: [475, 2220, 2890], E: [635, 1980, 2850],
    i: [305, 2690, 3290], o: [470, 965, 2610], O: [630, 1090, 2680],
    u: [330, 825, 2480], "@": [485, 1540, 2650],
  },
};

const centres = {
  es: {
    a: 10, e: 9, i: 8, o: 9, u: 8, p: 7, t: 6, k: 7, b: 6, d: 5, g: 6,
    f: 8, s: 9, ch: 9, m: 6, n: 6, N: 6, ny: 8, w: 5, y: 5, h: 6, x: 9,
    l: 6, r: 5,
  },
  ca: {
    a: 10, e: 9, E: 10, i: 8, o: 9, O: 10, u: 7, "@": 8,
    p: 7, t: 6, k: 7, b: 6, d: 5, g: 6, B: 6, D: 6, G: 6,
    f: 8, v: 7, s: 9, sh: 9, ch: 8, z: 7, zh: 7, jj: 8, dz: 8, ts: 8,
    m: 6, n: 6, N: 6, ny: 8, w: 5, y: 5, h: 6, l: 6, lc: 6, ll: 7, r: 4, rr: 3,
  },
};

export function romanceVowel(lang, symbol) {
  if (!Object.hasOwn(vowels, lang) || !Object.hasOwn(vowels[lang], symbol))
    throw Error("Unknown vowel for " + lang + ": " + symbol);
  return [-24, -22.6, -22, -21.8, -22, -22.5, -23.6].map(db =>
    mouth(vowels[lang][symbol], db - (symbol === "@" ? 2.6 : 0)));
}

// Share only the analytic instrument. Bracket a consonant to avoid the
// English utterance fade, and suppress aspiration of voiceless stops.
function consonant(phone, isCoda = false) {
  const event = (p, lo, n) => ({ phone: p, lo, hi: lo + n, hz: Array(n).fill(220) });
  const left = ["P", "T", "K"].includes(phone) ? "S" : "AH";
  return articulate([event(left, 0, 2), { ...event(phone, 2, 7), isCoda }, event("AH", 9, 2)])
    .slice(2, 9).map(x => x.row);
}

function consonants() {
  const names = {
    p: "P", t: "T", k: "K", b: "B", d: "D", g: "G", s: "S", z: "Z",
    m: "M", n: "N", N: "NG", w: "W", y: "Y", l: "L", f: "F", v: "V", h: "HH",
    sh: "SH", zh: "ZH", jj: "JH", ch: "CH",
  };
  const c = Object.fromEntries(Object.entries(names).map(([k, name]) => [k, consonant(name)]));
  c.lc = consonant("L", true);
  c.ts = [...c.ch.slice(0, 2), ...c.s.slice(2)];
  c.dz = [...c.jj.slice(0, 2), ...c.z.slice(2)];
  const steady = (f, db, nose = 0) => Array.from({ length: 7 }, () => mouth(f, db, 0.5, nose));
  c.ll = steady([310, 2110, 3090], -27);
  c.ny = steady([275, 2200, 2920], -29, 0.70);
  // Lenited stops have no burst. The Catalan planner inserts the trill's
  // multiple contacts. Spanish already emits each tap as a separate event.
  c.B = steady([325, 1000, 2480], -29);
  c.D = steady([345, 1670, 2780], -29);
  c.G = steady([355, 1520, 2360], -29);
  c.rr = steady([395, 1620, 2850], -26);
  c.r = [0, 0.2, 0.6, 1, 0.6, 0.2, 0].map(q =>
    mouth([420 - 170 * q, 1680, 2840], -26 - q * 15, q));
  // Velar frication sustained at the place of the /k/ release.
  c.x = c.k.map((_, i) => {
    const row = c.k[5].slice();
    row[140] = -33 - 0.35 * (i - 3) ** 2;
    return row;
  });
  return c;
}

function inventory(lang) {
  const bank = consonants();
  const targets = {};
  for (const key of Object.keys(centres[lang]))
    targets[key] = Object.hasOwn(vowels[lang], key) ? romanceVowel(lang, key) : bank[key];
  // Short, asymmetric carry-over into the following sonorant. Do not copy
  // excitation, pitch or stop releases from the preceding event.
  const memory = {};
  for (const k of ["vow", "nasal", "glide", "other", "stop", "fric", "silent"])
    memory[k] = { k: ["vow", "nasal", "glide"].includes(k)
      ? [0.32, 0.15, 0.05, 0, 0, 0, 0] : Array(7).fill(0) };
  const contour = end => ({
    knots: [-1, 0, 1, 1.1, 1, 0.6, 0.3, 0, -0.3, -0.8, -1, end / 2, end]
      .map((pitch, i) => [pitch, i === 0 ? -2 : i >= 10 ? -(i - 9) : 0]),
  });
  return {
    version: 1, hop_ms: 10,
    U: { centres: centres[lang], short: 15, long: 31, effects: {} },
    A: { targets, memory, effects: {}, edges: {}, stops: {} },
    P: { base: [0, 0], modes: { pooled: contour(-3), rise: contour(4) }, inflections: {} },
  };
}

const references = { es: inventory("es"), ca: inventory("ca") };
export function romancePlan(lang, text, { dialect } = {}) {
  if (dialect !== undefined && lang !== "ca") throw Error("A dialect requires Catalan (ca)");
  const line = text.normalize("NFC");
  if ((lang === "es" && /[^a-záéíóúüñ\s,.;:!?¿¡—–-]/iu.test(line)) ||
      (lang === "ca" && /[^a-zàèéíòóúïüçŀ·'’‘\s,.;:!?…()«»"—–-]/iu.test(line)))
    throw Error("Unsupported character. Write numbers out and use one language per line.");
  if (lang === "es")
    return planSpanishParts(spanishToParts(text, { native: true }), references.es, { direct: true });
  if (lang === "ca") {
    const parts = catalanToParts(text, { dialect });
    const score = planCatalanParts(parts, references.ca, { direct: true });
    if (parts[0]?.dialect) score.dialect = parts[0].dialect;
    return score;
  }
  throw Error("Expected es or ca");
}
