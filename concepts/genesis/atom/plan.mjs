// Derived from poidowl/genesis@755f30a (MIT, Copyright 2026 poidowl).
import { generate } from "../../akina/neon/algebra.mjs";
import { kanaToMoras } from "../../akina/neon/resolver.mjs";
import { analyticBasis } from "./gestures.mjs";

// Synthetic orphan contour in AKINA P coordinates. Pitch is in semitones
// relative to 220 Hz. No A targets, U dictionary or frame bank is loaded.
const P = {
  base: [7.476, 0],
  modes: {
    pooled: {
      knots: [
        [7.476, 0],
        [7.785, 0],
        [7.88, 0],
        [7.724, 0],
        [7.52, 0],
        [7.456, 0],
        [7.376, 0],
        [7.244, 0],
        [6.892, 0],
        [6.631, 0],
        [6.373, -0.125],
        [6.073, -1.531],
        [5.742, -4.5],
      ],
    },
    rise: {
      knots: [
        [7.357, 0],
        [7.743, 0],
        [7.822, 0],
        [7.557, 0],
        [7.328, 0],
        [7.345, 0],
        [7.37, 0],
        [7.278, 0],
        [6.91, 0],
        [6.67, 0],
        [6.861, -0.125],
        [7.444, -1.531],
        [8.14, -4.5],
      ],
    },
  },
  inflections: {
    edge: { n: 58, st: [-3.202, -1.774, -0.752, 0, 0.517, 0.89, 1.12] },
    fric: { n: 365, st: [-0.761, -0.314, -0.098, 0, 0.095, 0.087, 0.119] },
    other: { n: 366, st: [0.106, 0.096, 0.046, 0, -0.056, -0.09, -0.111] },
    nasal: { n: 558, st: [0, -0.005, -0.002, 0, 0.001, 0, 0] },
    glide: { n: 288, st: [0.123, 0.098, 0.052, 0, -0.066, -0.095, -0.154] },
    vow: { n: 395, st: [0.065, 0.053, 0.058, 0, -0.05, -0.07, -0.127] },
    stop: { n: 635, st: [-0.728, -0.34, -0.112, 0, 0.104, 0.113, 0.122] },
  },
};

// Give the unmodified AKINA clock flat, analytic targets. Its seven
// interpolation points are identical. Each onset comes from a place and
// manner rule. N and cl own time but contribute no target spectrum.
function analyticModel(reading) {
  const phones = kanaToMoras(reading).flatMap(({ type, syms }) => {
    if (type === "sokuon") return ["cl"];
    if (!syms) return ["#"];
    return syms.length === 3 && syms[1] === "y" ? [syms[0] + "y", syms[2]] : syms;
  });
  const U = { centres: {}, effects: {}, long: 30, short: 19 };
  const A = {
    targets: {},
    memory: {},
    variants: {},
    pairs: {},
    counts: {},
    edges: {},
    effects: {},
    stops: {},
  };
  for (const sym of new Set([...phones, "I", "U"])) {
    if (sym === "#") continue;
    U.centres[sym] = analyticBasis.duration(sym, false);
    const row = sym === "N" || sym === "cl" ? Array(141).fill(0) : analyticBasis.row(sym);
    A.targets[sym] = Array(7).fill(row);
  }
  const offset = Math.log(analyticBasis.duration("a", true) / analyticBasis.duration("a", false));
  for (const zone of ["end", "solo"]) U.effects["zone|vow|" + zone] = { offset };
  for (const family of ["vow", "nasal", "stop", "fric", "silent", "glide", "other"])
    A.memory[family] = { k: Array(7).fill(0) };
  // Permit the planner's own devoicing candidates. These entries switch
  // a spelling flag only. They carry no acoustic parameters.
  for (let i = 1; i < phones.length - 1; i++) {
    if (phones[i] === "i" || phones[i] === "u")
      A.variants[phones.slice(i - 1, i + 2).join("|")] = { enabled: true };
  }
  return { version: 1, hop_ms: 10, U, A, P };
}

// Keep one nucleus voiced in successive high-vowel devoicing contexts.
// As in the source experiment, restore only that event from the voiced pass.
function phonology(reading) {
  const model = analyticModel(reading);
  const scored = generate(reading, model, { variants: true });
  const sibilant = new Set(["s", "sh", "ts", "ch"]);
  const restore = new Set();
  let previous;
  for (const e of scored.events) {
    if (e.group < 0) {
      previous = null;
      continue;
    }
    if (!/^(?:[aiueoN]|cl)$/.test(e.spelling)) continue;
    if (e.symbol !== "U" && e.symbol !== "I") {
      previous = null;
      continue;
    }
    if (previous) {
      if (sibilant.has(previous.prev) && sibilant.has(e.prev) && !sibilant.has(e.post)) {
        restore.add(previous);
      } else {
        restore.add(e);
        previous = null;
        continue;
      }
    }
    previous = e;
  }
  if (!restore.size) return scored;
  const voiced = generate(reading, model);
  const events = [],
    frames = [];
  for (const [i, event] of scored.events.entries()) {
    const source = restore.has(event) ? voiced : scored;
    const e = source.events[i];
    const lo = frames.length;
    frames.push(...source.frames.slice(e.lo, e.hi));
    events.push({ ...e, lo, hi: frames.length });
  }
  return { events, frames };
}

// Fold the active default score rules into a trace: short obstruents,
// phrase-final lengthening, longer sentence breaks and nuclear carry.
const obstruents = new Set("k t p ky py ty kw g d b gy by dy gw ch ts s sh f h hy fy z j v cl".split(" "));
export function plan(reading) {
  if (typeof reading !== "string" || !reading.trim()) throw Error("かなを入力してください");
  const { events, frames } = phonology(reading.normalize("NFKC"));
  const trace = events.slice(1, -1).map((e, i) => {
    if (e.group < 0)
      return { kind: "pause", symbol: "_", hops: e.hi - e.lo === 30 ? Math.round(31 * Math.exp(0.24)) : 19 };
    const symbol = e.spelling;
    const nucleus = /^[aiueoN]$/.test(symbol);
    const final = nucleus && events[i + 2].group < 0;
    const offset = (obstruents.has(symbol) ? -0.12 : 0) + (final ? 0.16 : 0);
    const hops = Math.round(Math.min(40, Math.max(2, (e.hi - e.lo) * Math.exp(offset))));
    return { kind: "seg", symbol, group: e.group, hops, dCoartic: nucleus ? 0.42 : 0 };
  });
  return { events, frames, trace };
}
