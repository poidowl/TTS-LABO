// Japanese-only reference for the Genesis v1 U/A/P planners. Adapted from
// poidowl/TTS-LABO db6df8b6, concepts/genesis/expression/japanese.mjs (MIT).
// The local instrument supplies analytic consonant spectra. No recordings,
// fitted parameters or foreign-language phones are part of the model.
// The planner samples seven articulation targets per phone at 10 ms hops.
import { articulate } from "../english/instrument.mjs";

const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const blend = (a, b, t) => a.map((v, i) => v + t * (b[i] - v));
const vowels = {
  a: [835, 1470, 2950], i: [320, 2740, 3340], u: [390, 1540, 2680],
  e: [555, 2230, 2930], o: [555, 1000, 2640],
};
const consonants = {
  k: "K", g: "G", t: "T", d: "D", p: "P", b: "B",
  s: "S", sh: "SH", z: "Z", j: "JH", ch: "CH", ts: "CH",
  m: "M", n: "N", N: "NG", h: "HH", f: "F", v: "V", y: "Y", w: "W",
  ky: "K", gy: "G", ny: "N", hy: "HH", my: "M", by: "B", py: "P",
};
const following = { a: "AA", i: "IY", u: "UH", e: "EH", o: "AO" };

// Smooth resonances in power, sampled on the same 24 kHz / 256 grid
// as the consonants. Japanese /o/ has no intrinsic moving offglide.
function pole(hz, centre, width) {
  const x = 2 * (hz - centre) / width;
  return 1 / (1 + x * x * (1 + 0.03 * x * x));
}
export function mouth(f, db, contact = 0, nose = 0) {
  const row = array(129, j => {
    const hz = j * 93.75;
    const low = 0.23 / (1 + (hz / 295) ** 4);
    const mids = pole(hz, f[0], 128) + (f[1] > 2400 ? 0.22 : 0.15) * pole(hz, f[1], 163)
      + 0.046 * pole(hz, f[2], 212);
    const highs = 0.005 * pole(hz, 4030, 310) + 0.0018 * pole(hz, 4980, 410)
      + 0.00038 * pole(hz, 6350, 890) + 0.00006 * pole(hz, 8200, 1400);
    const power = low + (mids + highs) * (1 - nose) + nose * pole(hz, 270, 125);
    return 10 * Math.log10(power);
  });
  return [...row, 0.035, 0.16, 0.64, 0.93, 1, ...f, nose, contact, Math.min(1, f[1] / 2750), db];
}

// No rhotic lowering of F3. A brief voiced closure between open flanks
// produces one contact even at ordinary three-hop tap duration.
function tap(palatal) {
  return [0.1, 0.35, 0.85, 1, 0.6, 0.21, 0.08].map((c, i) => {
    const f = blend([430, 1750, 2810], [240, 1840, 2820], c);
    return mouth(palatal && i > 3 ? blend(f, vowels.i, (i - 3) / 4) : f, -25 - 16 * c, c);
  });
}

// Surround the consonant so that the English instrument doesn't attach
// an utterance boundary. Keep only its internal rows, never the padding.
function onset(key, next) {
  const phone = consonants[key];
  const event = (phone, lo, n) => ({ phone, lo, hi: lo + n, hz: Array(n).fill(220) });
  const rows = articulate([{ ...event("AH", 0, 2), padding: true }, event(phone, 2, 7), event(next, 9, 2)])
    .slice(2, 9).map(x => x.row);
  // Carry low-band voicing through the closure and resume it immediately
  // after the mixed burst, without the instrument's trailing hop of air.
  if (["G", "D", "B"].includes(phone)) {
    for (let i = 0; i < 5; i++) rows[i][140] += 4;
    rows[6] = mouth(rows[6].slice(134, 137), -32, 0.5);
  }
  if (key === "ts") {
    const hiss = onset("s", next);
    for (let i = 2; i < 7; i++) rows[i] = hiss[i];
  }
  // A fricative tail need not sustain the release peak into the vowel.
  if (["ch", "ts", "j"].includes(key)) {
    for (let i = 3; i < 7; i++) rows[i][140] -= 1 + (i - 3) * 1.2;
  }
  return rows;
}

// The seven stop landmarks are relative to the release. AKINA places the
// release once, retaining its width even when duration is changed.
function stopLaw(rows, release) {
  const law = array(7, i => rows[Math.min(6, release + i - 2)].slice());
  return { law, to: 7 - release, n: 0 };
}
const releases = { k: 3, t: 3, p: 3, ky: 3, py: 3, g: 5, d: 5, b: 5, gy: 5, by: 5, ch: 2, ts: 2, j: 2 };
const contour = pitch => ({
  knots: pitch.map((p, i) => [p, [-3, -1, 0, 0.3, 0.5, 0.2, 0, 0, -0.2, -0.5, -1, -2, -5][i]]),
});

export function demoModel() {
  const targets = { r: tap(false), ry: tap(true) };
  const stops = {}, effects = {};
  for (const key of Object.keys(consonants)) {
    const next = key.endsWith("y") ? "IY" : "AH";
    targets[key] = onset(key, next);
    if (Object.hasOwn(releases, key)) stops[key] = stopLaw(targets[key], releases[key]);
  }
  targets.cl = array(7, () => [...Array(129).fill(-80), 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, -90]);
  const difference = (rows, base) => ({ delta: rows.map((row, i) => row.map((v, j) => v - base[i][j])) });
  for (const [v, f] of Object.entries(vowels)) {
    const centre = [-24, -22.5, -22, -21.8, -22, -22.5, -23.5];
    const base = targets[v] = centre.map(db => mouth(f, db));
    // Align the velar release and its short aspiration with the next vowel.
    // A front vowel raises the burst and brings F2 and F3 close together.
    // Pair mass is an interpolation weight (3/4), with zero observations.
    const front = (f[1] - vowels.o[1]) / (vowels.i[1] - vowels.o[1]);
    const velar = [310, 1500 + 1250 * front, 2300 + 650 * front];
    const burstHz = 1650 + 1350 * front;
    for (const c of ["k", "g"]) {
      const release = releases[c];
      const rows = onset(c, following[v]);
      for (let i = release; i < 7; i++) {
        for (let j = 0; j < 129; j++) {
          rows[i][j] += (i === release ? 9 : 4) * pole(j * 93.75, burstHz, 950);
        }
      }
      rows[release][140] += 3;
      stops[c + "|" + v] = { ...stopLaw(rows, release), mass: 12 };
    }
    // Adjacent vowels meet halfway. A consonant moves only the nearer
    // flank, leaving the centre stable even between two constrictions.
    for (const key of [...Object.keys(vowels), ...Object.keys(consonants), "r", "ry"]) {
      const isVowel = Object.hasOwn(vowels, key);
      const nasal = ["N", "m", "n", "ny", "my"].includes(key);
      const locus = isVowel ? vowels[key] : ["k", "g", "N"].includes(key)
        ? velar : targets[key][3].slice(134, 137);
      for (const after of [true, false]) {
        const palatal = after && (key.endsWith("y") || ["sh", "ch", "j"].includes(key));
        const lengthening = !after && ((v === "o" && key === "u") || (v === "e" && key === "i"));
        const pull = lengthening ? 0.14 : isVowel ? 0.48 : palatal || key === "w" ? 0.76 : 0.52;
        const rows = base.map((row, i) => {
          const distance = after ? i : 6 - i;
          // Carry /o/ into う and /e/ into い. Keep the written mora and
          // progressively return to its target so e.g. 追う can still move.
          if (after && ((key === "o" && v === "u") || (key === "e" && v === "i"))) {
            const durationVowel = blend(f, locus, [0.86, 0.8, 0.7, 0.55, 0.35, 0.16, 0.04][i]);
            return mouth(durationVowel, centre[i]);
          }
          if (distance > 2 || key === "h") return row;
          const w = [1, 0.49, 0.11][distance];
          const at = blend(f, palatal ? vowels.i : locus, w * pull);
          const db = centre[i] - (!after && Object.hasOwn(releases, key) ? 4 * w : 0);
          return mouth(at, db, 0, nasal ? w * (after ? 0.24 : 0.42) : 0);
        });
        effects[[after ? "after" : "before", v, key].join("|")] = difference(rows, base);
      }
    }
    // /h/ takes the following vowel's resonances. The unvoiced bilabial
    // fricative in ふ and palatal frication in ひ need distinct shapes.
    const h = v === "u" ? targets.f : onset("h", following[v]);
    effects["before|h|" + v] = difference(h, targets.h);
  }
  const memory = Object.fromEntries(["vow", "nasal", "stop", "fric", "silent", "glide", "other"]
    .map(k => [k, { k: Array(7).fill(0) }]));
  return {
    version: 1, hop_ms: 10,
    U: {
      centres: {
        a: 11, i: 10, u: 10, e: 11, o: 11, r: 3, ry: 5, y: 5, w: 5, cl: 8,
        m: 6, n: 6, N: 10, ny: 7, my: 7, s: 10, sh: 10, z: 6, h: 7, hy: 8,
        f: 7, v: 6, k: 7, t: 6, p: 6, ky: 7, py: 7, g: 5, d: 5, b: 5,
        gy: 6, by: 6, ch: 8, ts: 8, j: 7,
      },
      short: 16, long: 34,
      effects: { "zone|vow|end": { offset: Math.log(1.24) }, "zone|vow|solo": { offset: Math.log(1.3) } },
    },
    A: {
      targets, effects, memory, stops, pairs: {}, variants: {}, edges: {},
      counts: Object.fromEntries(Object.keys(targets).map(k => [k, 0])),
    },
    P: {
      base: [0, 0],
      modes: {
        level: { knots: array(13, () => [0, 0]) },
        pooled: contour([-1.6, -0.9, 0.2, 1, 1.5, 1.3, 1, 0.6, 0.2, -0.5, -1.3, -2.1, -3]),
        rise: contour([-1.6, -0.9, 0.2, 1, 1.5, 1.3, 0.8, 0.2, -0.5, -0.9, -0.2, 1.6, 4]),
        fall: contour([0.2, 0.7, 1.2, 1.5, 1.5, 1.2, 0.9, 0.3, -0.4, -1.2, -2.1, -3, -4.2]),
      },
      inflections: {
        stop: { st: [0.8, 0.47, 0.22, 0, 0, 0, 0] },
        fric: { st: [0.48, 0.28, 0.13, 0, 0, 0, 0] },
      },
    },
  };
}
