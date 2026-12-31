// Derived from poidowl/genesis@755f30a (MIT, Copyright 2026 poidowl).
import { shape } from "./settings.mjs";

/**
 * Optional Japanese gesture compiler. Shares AKINA's planner, then reschedules it.
 * A score slot is not an acoustic sample. An onset may borrow time, and the
 * nasal aperture can open while the previous vowel is still moving.
 * Time is expressed in 10 ms hops. Coordinates use Hz, dB and unit intervals.
 */
const clip = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (x, y, a) => x + (y - x) * a;
const ease = (x) => {
  x = clip(x);
  return x * x * (3 - 2 * x);
};
const round = (x) => Math.round(x * 1000) / 1000;
const range = {
  clear: [0, 0, 1],
  delivery: [0, 0, 1],
  overlap: [1.25, 0, 2],
  hold: [1, 0, 2],
  nasal: [1, 0, 1.4],
  projection: [1, 0, 1.4],
  pitch: [0, -9, 6],
  air: [0.72, 0, 1],
  tempo: [0.82, 0.62, 1.55],
  flow: [1, 0, 1],
  jet: [1, -12, 10],
  tilt: [-5, -15, 2],
  motion: [1, 0, 2],
  scale: [1.04, 0.76, 1.16],
  detail: [1.29, 0.5, 1.6],
};
export function gestureOptions(v = {}) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw TypeError("Invalid gesture controls");
  for (const key of Object.keys(v))
    if (
      key !== "tract" &&
      key !== "release" &&
      key !== "smoothing" &&
      key !== "focus" &&
      key !== "useRoles" &&
      !Object.hasOwn(range, key)
    )
      throw Error("Unknown gesture control " + key);
  const o = {};
  o.tract = v.tract ?? true;
  if (typeof o.tract !== "boolean") throw TypeError("tract must be boolean");
  o.release = v.release ?? "all";
  if (!["all", "none", "except-p", "only-p"].includes(o.release))
    throw RangeError("Unknown release spectrum selection");
  o.useRoles = v.useRoles ?? false;
  if (typeof o.useRoles !== "boolean") throw TypeError("useRoles must be boolean");
  o.focus = v.focus ?? "";
  if (typeof o.focus !== "string" || !/^(?:[1-9][0-9]{0,2}(?:,[1-9][0-9]{0,2})*)?$/.test(o.focus))
    throw Error("強調する拍を 2,4,10 のように指定してください。");
  o.smoothing = Object.hasOwn(v, "smoothing") ? v.smoothing : "all";
  if (!["all", "common", "symmetric", "formantsOnly", "exceptFormants", "exceptPitch"].includes(o.smoothing))
    throw Error("Unknown smoothing profile.");
  for (const [key, [initial, lo, hi]] of Object.entries(range)) {
    const value = Object.hasOwn(v, key) ? v[key] : initial;
    if (!Number.isFinite(value) || value < lo || value > hi)
      throw RangeError(key + " must be in " + lo + ".." + hi);
    o[key] = value;
  }
  return o;
}
function type(s) {
  if (s === "cl") return "hold";
  if (s === "N") return "nose";
  if (/^[aiueo]$/.test(s)) return "vowel";
  if (/^[IU]$/.test(s)) return "devoiced";
  if (/^(k|t|p|kw|ky|ty|py|ts|ch)$/.test(s)) return "stop";
  if (/^(b|g|d|v|by|gy|gw)$/.test(s)) return "voicedStop";
  if (/^(s|sh|f|h|hy|fy|z|j)$/.test(s)) return "friction";
  if (/^(m|n|my|ny)$/.test(s)) return "nasal";
  if (/^r/.test(s)) return "tap";
  return "glide";
}

// Analytic input for AKINA.
// Only the five vowel centres need a spectral coordinate per nucleus.
// The defaults are rounded midpoints of the synthetic orphan voice.
// Onsets share a place and manner model, including glides and palatals.
const nuclei = {
  a: [950, 1710, 3200, -13],
  i: [475, 3060, 3680, -21],
  u: [485, 2050, 3080, -21],
  e: [720, 2790, 3420, -19],
  o: [650, 1180, 2780, -18.5],
};
function duration(s, final) {
  const k = type(s);
  if (k === "vowel") return final ? 12 : 9;
  if (k === "nose" || /^(s|sh|ch|ts)$/.test(s)) return 10;
  if (k === "hold" || /^[zj]$/.test(s)) return 9;
  if (k === "devoiced") return 5;
  if (k === "tap") return 3;
  if (k === "glide") return 4;
  if (s === "t" || k === "nasal" || k === "voicedStop") return 6;
  return 7;
}
function primitiveRow(s) {
  const k = type(s),
    q = s.toLowerCase(),
    core = nuclei[q];
  const lip = /^[pmvbwf]/.test(s),
    back = /^[gk]/.test(s),
    sibilant = /^(s|sh|z|j|ts|ch)$/.test(s);
  const stop = k === "stop" || k === "voicedStop",
    gl = k === "glide",
    nas = k === "nasal";
  const quiet = k === "stop" || (k === "friction" && !/^[jz]/.test(s)) || k === "devoiced";
  let [f1, f2, f3, db] = core ?? [
    lip ? 340 : 420,
    lip ? 1180 : back ? 2050 : 2240,
    lip ? 2880 : back ? 3150 : 3310,
    nas ? -27 : gl ? -24 : -34,
  ];
  let place = core?.[1] ? (f2 - 900) / 2500 : lip ? 0.12 : back ? 0.4 : sibilant ? 0.9 : 0.7;
  if (!core) {
    if (nas) {
      f1 = lip ? 305 : 455;
      f2 = lip ? 1180 : 1920;
    }
    if (k === "tap") f2 = 2450;
    if (s === "w") {
      f1 = 440;
      f2 = 1120;
    }
    if (s === "y" || s.endsWith("y") || /^(sh|j|ch)$/.test(s)) {
      f2 = s === "y" ? 2860 : lip ? 2200 : 2680;
      f3 = lip ? 3150 : 3470;
      f1 = lip ? 330 : 365;
      place = lip ? 0.25 : 0.8;
    }
    if (s === "h") {
      place = 0.2;
      f2 = 1960;
    }
  }
  const pressure = core || gl ? 0 : stop ? 1 : nas ? 0.25 : k === "tap" ? 0.55 : 0.6;
  const ap = quiet ? [1, 1, 1, 1, 1] : nas ? [0.02, 0.12, 0.62, 0.99, 0.99] : [0.02, 0.02, 0.11, 0.93, 0.93];
  return [
    ...new Array(129).fill(-70),
    ...ap,
    f1,
    f2,
    f3,
    nas ? (lip ? 0.95 : 0.55) : 0,
    pressure,
    clip(place),
    db,
  ];
}
export const analyticBasis = Object.freeze({ duration, row: primitiveRow });

function at(source, e, u) {
  let x = e.lo + clip(u) * (e.hi - e.lo - 1),
    i = Math.floor(x);
  let a = source[i],
    b = source[Math.min(e.hi - 1, i + 1)];
  return { hz: mix(a.hz, b.hz, x - i), row: a.row.map((v, k) => mix(v, b.row[k], x - i)) };
}
// Move timing into the render clock. Cumulative rounding bounds sentence drift.
function schedule(source, trace, o) {
  let n = 0,
    j = 0;
  const events = [];
  for (let i = 0; i < source.length; i++) {
    const e = source[i],
      edge = e.group < 0 && (i === 0 || i === source.length - 1);
    const r = edge ? null : trace[j++];
    if (!edge && (!r || (e.group < 0 ? r.kind !== "pause" : r.symbol !== e.spelling || r.group !== e.group)))
      throw Error("Gesture plan does not match the reading at " + i);
    const role = e.group < 0 ? "pause" : type(e.requested);
    const lo = Math.round(n);
    const h = edge ? e.hi - e.lo : (r.hops * (role === "hold" ? o.hold : 1)) / o.tempo;
    n += h;
    const hi = Math.round(n);
    if (r) {
      r.plannedHops = r.hops;
      r.hops = hi - lo;
      r.start = lo;
      r.end = hi;
      r.action = role;
    }
    events.push({ ...e, lo, hi, role, carry: r?.dCoartic ?? 0 });
  }
  if (j !== trace.length || n > 3000.49) throw Error("Check the reading or shorten speech to 30 seconds");
  return events;
}
function baseSlot(fr, kind, meta, entry) {
  const r = fr.row;
  const pos = r[139],
    nose = r[137];
  return {
    ...meta,
    entry,
    kind,
    base: r,
    hz: fr.hz,
    f1: clip(r[134], 240, 1400),
    f2: clip(r[135], 700, 3700),
    f3: clip(r[136], 2000, 4700),
    aperture: clip(nose),
    constriction: clip(r[138]),
    place: clip(pos),
    db: r[140],
    noise: clip(r[129]),
    vowel: kind === "vowel" ? 1 : 0,
  };
}

function planGroup(events, source, frames, left, right, o, commands) {
  const line = [];
  for (let i = left; i < right; i++) {
    const e = events[i],
      s = source[i],
      n = e.hi - e.lo,
      k = e.role;
    const next = events[i + 1];
    const context = { idx: i, carry: e.carry, syllable: e.kana, sym: e.requested };
    if (k === "hold") {
      // Delay release. The following onset owns all of these samples.
      const f = source[i + 1],
        kind = next.role;
      const stop = kind === "stop" || kind === "voicedStop";
      commands.push({
        mode: "hold",
        from: e.lo,
        to: e.hi,
        target: i + 1,
        symbol: next.spelling,
        operation: stop ? "sustain closure" : kind === "friction" ? "sustain friction" : "delay onset",
      });
      for (let j = 0; j < n; j++) {
        const u = (j + 0.5) / Math.max(1, n);
        const ref =
          kind === "nose"
            ? { row: [...new Array(134).fill(0), 410, 1350, 2700, 0, 1, 0.5, -85], hz: 220 }
            : at(frames, f, kind === "friction" ? 0.3 * u : 0);
        const a = baseSlot(
          ref,
          kind,
          { ...context, idx: i + 1, sym: next.requested, syllable: next.kana },
          0,
        );
        a.hold = 1;
        if (kind !== "friction") {
          a.db = -93;
          a.noise = 1;
          a.constriction = 1;
          a.closed = true;
        }
        a.hz = at(frames, s, u).hz;
        line.push(a);
      }
      continue;
    }
    if (k === "nose") {
      // The oral destination belongs to the next onset. The preceding vowel
      // supplies voicing. No N lookup or dedicated recorded segment.
      const A = line.at(-1);
      let j = i + 1;
      while (j < right && ["hold", "nose"].includes(events[j].role)) j++;
      const B =
        j < right
          ? baseSlot(
              at(frames, source[j], 0),
              events[j].role,
              { ...context, idx: j, sym: events[j].requested },
              0,
            )
          : null;
      const ref = A && !A.closed ? A : B;
      const place = B?.place ?? ref?.place ?? 0.42;
      commands.push({
        mode: "nose",
        from: e.lo,
        to: e.hi,
        target: j < right ? j : null,
        place: round(place),
        operation: "open nasal branch while closing mouth",
      });
      for (let t = 0; t < n; t++) {
        const u = (t + 0.5) / n;
        const fr = at(frames, s, u);
        const row = ref ? ref.base.slice() : [...new Array(134).fill(0), 475, 1500, 3050, 0, 0, 0.42, -18];
        const z = baseSlot({ row, hz: fr.hz }, "nose", context, u);
        const v = ease(0.1 + u);
        z.f1 = mix(ref?.f1 ?? 500, 310, 0.8 + 0.2 * v);
        z.f2 = mix(ref?.f2 ?? 1500, B?.f2 ?? 1350, 0.28 + 0.55 * v);
        z.f3 = mix(ref?.f3 ?? 3000, B?.f3 ?? 2900, v);
        z.place = place;
        z.aperture = 1;
        z.constriction = 0.84;
        z.noise = 0.05;
        z.atPlace = B?.sym;
        z.owner = B && u > 0.4 ? j : (A?.owner ?? A?.idx ?? (B ? j : -1));
        z.db = -23 - 4 * u + fr.row[140];
        line.push(z);
      }
      continue;
    }
    for (let j = 0; j < n; j++) {
      let u = (j + 0.5) / n;
      if (k === "stop" && s.release) {
        // Keep the release at its learned distance to the vowel, stretching
        // the closed part instead of stretching the whole burst.
        const ticks = s.hi - s.lo;
        const span = Math.min(n - 1, ticks - s.release.offset);
        const before = n - span;
        u =
          j < before
            ? (((j + 0.5) / before) * s.release.offset) / ticks
            : (ticks - span + j - before + 0.5) / ticks;
      }
      const t = clip((u * (s.hi - s.lo) - 0.5) / Math.max(1, s.hi - s.lo - 1));
      const fr = at(frames, s, t);
      line.push(baseSlot(fr, k, context, (j + 0.5) / n));
    }
  }
  return line;
}

// Give each movement its own rise and release. Both passes end at a phrase boundary.
function smooth(xs, key, before, after, o) {
  // Diagnostic controls change only the smoothing of the 12 movement tracks.
  // Common keeps the mean widths across the calls in contact() and prepare().
  const formant = key === "f1" || key === "f2" || key === "f3";
  const ahead = 1.3216666666666668,
    behind = 1.0241666666666667;
  switch (o.smoothing) {
    case "common":
      before = ahead;
      after = behind;
      break;
    case "symmetric":
      before = after = (ahead + behind) / 2;
      break;
    case "formantsOnly":
      if (!formant) return;
      break;
    case "exceptFormants":
      if (formant) return;
      break;
    case "exceptPitch":
      if (key === "hz") return;
      break;
  }
  const n = xs.length,
    left = new Float64Array(n),
    right = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const a = xs[j];
    const k = o.overlap * Math.exp(clip(a.carry, -2, 2) * 0.53);
    a.width = k;
    const w = k > 0 && after > 0 ? Math.exp(-1 / (after * k)) : 0;
    left[j] = mix(a[key], j ? left[j - 1] : a[key], w);
  }
  for (let j = n - 1; j >= 0; j--) {
    const a = xs[j];
    const w = a.width > 0 && before > 0 ? Math.exp(-1 / (before * a.width)) : 0;
    right[j] = mix(left[j], j < n - 1 ? right[j + 1] : left[j], w);
  }
  for (let j = 0; j < n; j++) xs[j][key] = right[j];
}

// The oral closure and the velum are solved on separate clocks. For N the
// next place can already be active with voicing and an open nasal path.
function contact(xs, o) {
  for (const a of xs) {
    const s = a.atPlace ?? a.sym;
    const pressure = a.kind === "nose" ? 1 : clip(a.constriction);
    a.lip = /^[pbmvf]/.test(s) ? pressure : 0;
    a.tip = /^(t|d|n|s|z|r|ch|j)/.test(s) ? pressure : 0;
    a.back = /^[kg]/.test(s) ? pressure : 0;
    a.round = s === "o" ? 1 : s === "u" || s === "U" ? 0.4 : s === "w" ? 0.9 : 0;
    if (a.kind === "nasal") {
      if (a.lip) a.lip = 1;
      if (a.tip) a.tip = 1;
    }
  }
  smooth(xs, "lip", 1.17, 0.94, o);
  smooth(xs, "tip", 0.78, 0.65, o);
  smooth(xs, "back", 1.12, 0.96, o);
  smooth(xs, "round", 2.2, 1.28, o);
  for (const a of xs) {
    const d = o.tract ? o.motion : 0;
    const lip = clip(a.lip * d),
      back = clip(a.back * d);
    const tongue = clip(a.tip * d);
    const locus = a.round * 0.35;
    a.f1 = mix(a.f1, 290, 0.45 * lip);
    a.f2 = mix(a.f2, 1060 - 210 * locus, 0.72 * lip);
    a.f3 = mix(a.f3, 2530 - 260 * locus, 0.6 * lip);
    a.f2 = mix(a.f2, a.f2 < 2050 ? 1960 : 2430, 0.42 * back);
    a.f3 = mix(a.f3, a.f2 + 540, 0.69 * back);
    if (a.kind === "vowel") {
      a.f2 = mix(a.f2, 2070, 0.36 * tongue);
      a.f2 -= d * 100 * locus;
    }
  }
}
function prepare(xs, o) {
  contact(xs, o);
  smooth(xs, "f1", 1.1, 1.05, o);
  smooth(xs, "f2", 1.45, 1.28, o);
  smooth(xs, "f3", 1.25, 1.15, o);
  smooth(xs, "place", 1.5, 1.1, o);
  smooth(xs, "aperture", 2.15, 0.86, o);
  smooth(xs, "constriction", 0.64, 0.52, o);
  smooth(xs, "hz", 1.6, 1.6, o);
  smooth(xs, "vowel", 0.9, 0.9, o);
}

// Do not tie the start of turbulence to the start of the tongue motion.
// The glottis can open while pressure is still behind a constriction. The
// short jet at release and the following vowel have different spectra.
function airflow(xs, o) {
  for (let i = 0; i < xs.length; ) {
    const start = i,
      a = xs[i];
    while (i < xs.length && xs[i].idx === a.idx) i++;
    const last = xs[i - 1];
    const end = i,
      next = xs[i];
    const target = next ?? last;
    const k = a.kind,
      s = a.sym,
      pal = s.endsWith("y");
    const place = last.place;
    const aff = s === "ts" || s === "ch";
    const hiss = /^(s|sh|ts|ch|z|j)$/.test(s);
    const puff = /^(h|hy|f|fy)$/.test(s);
    const isBack = /^[kg]/.test(s);
    const isLip = /^[pbfv]/.test(s);
    const voiced = k === "voicedStop";
    const flow = k === "friction" || k === "stop" || voiced;
    const hold = xs.slice(start, end).filter((z) => z.hold).length;
    const duration = end - start - hold;
    const lag = Math.min(duration - 0.5, aff ? 5.55 : voiced ? 1.55 : isBack ? 3.1 : isLip ? 1.25 : 1.8);
    const release = end - lag;
    for (let j = start; j < end; j++) {
      const z = xs[j],
        time = j + 0.5,
        rel = time - release,
        u = (time - start) / (end - start);
      const fraction = clip((time - end + 4) / 4);
      if (k === "vowel" || k === "devoiced") {
        const opening = ease((time - start) / 2.9),
          closing = ease((end - time) / 3.4);
        const L = xs[start - 1],
          R = xs[end];
        const on = L?.kind === "vowel" ? 0.44 : 1,
          off = R?.kind === "vowel" ? 0.38 : 1;
        z.shape = -(1 - opening) * on * 6 - (1 - closing) * off * 8;
        if (k === "devoiced") {
          z.shape = 0;
          z.fr = 0;
          z.voiced = 0.33;
          z.vol = -32;
        }
      } else if (k === "nasal" || k === "nose" || k === "glide") {
        if (k === "nasal") z.aperture = Math.max(0.62, z.aperture);
      } else if (k === "tap") {
        // Brief coronal contact with an audible, voiced release toward the
        // following vowel. It shares the F2 movement of the neighbouring nuclei.
        const joint = Math.exp(-0.5 * ((u - 0.39) / 0.19) ** 2);
        const rel = ease((u - 0.53) / 0.37);
        z.vol = -21 - shape.tapDepth * joint + 2.1 * rel;
        // A tap releases pressure through a small gap while sound is still voiced.
        // A tongue contact interrupts the flow in the oral channel for
        // part of a glottal cycle, but does not turn off vocal fold motion.
        z.contact = joint;
        z.voiced = 0.98 - 0.22 * joint;
        z.noise = mix(z.noise, 0.39, 0.42 * joint);
        z.constriction = 0.14 + 0.81 * joint;
        z.f2 = mix(z.f2, 2050, 0.6);
        z.f1 = mix(z.f1, 295, joint);
        z.f3 = mix(z.f3, 2690, 0.78);
        z.f1 = mix(z.f1, target.f1, 0.34 * rel);
        z.f2 = mix(z.f2, target.f2, 0.37 * rel);
      }
      if (!flow) continue;
      const t = k === "friction" ? 0 : rel;
      const f = k === "friction" ? 1 : ease((t + 0.6) / 1.25);
      const contact = k === "friction" ? 0 : 1 - f;
      z.closed = false;
      if (k === "friction" || aff) {
        const bound = k === "friction" ? time - start : rel + 0.5;
        const env = ease(bound / 1.8) * ease((end - time) / 1.8);
        z.vol = (puff ? -30 : s === "j" || s === "z" ? -25 : -24) - 6.5 * (1 - env);
        if (aff && rel < -0.25) z.vol = -83;
        z.fr = 1;
        z.voiced = /^[zj]$/.test(s) ? 0.43 : 0;
        z.hiss = hiss;
        z.puff = puff;
      } else {
        const pulse = Math.exp(-0.5 * ((t - 0.03) / 0.55) ** 2);
        const stopLevel = voiced ? -35 : -91;
        z.vol = t < -0.48 ? stopLevel : (voiced ? -27 : -31) + pulse * (isLip ? 6.8 : 9.5) - 3 * ease(t / 3);
        z.voiced = voiced ? 1 - 0.45 * pulse : 0;
        z.fr = t < -0.48 ? 0 : pulse;
        z.bar = voiced ? contact : 0;
        z.closed = !voiced && t < -0.48;
      }
      if (!voiced && !aff && k === "stop") z.constriction = contact;
      const ahead = ease(fraction) * 0.8;
      z.jet = clip(place);
      z.jetF = isBack ? mix(1700, target.f2, 0.8) : isLip ? 1200 : 3800 + 1800 * place;
      z.jetW = isBack ? 590 : isLip ? 1100 : 1390;
      if (hiss) {
        z.jetF = 3500 + shape.hiss * (s === "sh" || s === "ch" || s === "j" ? 0.18 : 0.72);
        z.jetW = 1550;
      }
      if (pal) z.jetF += 220;
      if (puff) {
        z.jetF = isLip ? 2450 : target.f2;
        z.jetW = isLip ? 1750 : 760;
      }
      if (!z.hiss) {
        const w = ahead * (puff ? 0.98 : 0.58);
        z.f1 = mix(z.f1, target.f1, w);
        z.f2 = mix(z.f2, target.f2, w);
        z.f3 = mix(z.f3, target.f3, w);
      }
    }
  }
  for (const z of xs) if (z.voiced != null) z.noise = mix(z.noise, 1 - z.voiced, o.flow);
}

function level(a, o) {
  if (a.closed) return -93;
  const v = a.db;
  let db = v;
  switch (a.kind) {
    case "vowel":
      db = -17 + (v + 18) * 0.52;
      break;
    case "stop":
      db = v + clip(-v * 0.72 - 11, 13, 26) * ease((v + 88) / 22);
      break;
    case "friction":
      db = v + clip((-v - 26) * 0.85, 1, 31);
      break;
    case "voicedStop":
      db = v + 6;
      break;
    case "devoiced":
      db = v + 29;
      break;
    case "glide":
      db = v + 3;
      break;
    case "tap":
      db = v + 3;
      break;
    case "nasal":
      db = v + 2;
      break;
  }
  const fade = a.kind === "vowel" ? 4 * (1 - a.vowel) : 0;
  if (a.kind === "nose") db += shape.noseGain;
  const projected = mix(v, db - fade, o.projection);
  const shaped = a.vol != null ? a.vol + (a.jet != null ? o.jet : 0) : projected + (a.shape ?? 0);
  return clip(mix(projected, shaped, o.flow), -114, -7);
}
// Three formant resonances and a nasal pole/zero. In analytic mode
// the jets and voice spectrum come entirely from the equations below.
function resonance(a, o, r, nas) {
  const f1 = a.f1 * o.scale,
    f2 = a.f2 * o.scale,
    f3 = a.f3 * o.scale;
  const throat = a.kind === "devoiced";
  const b1 = 95 + f1 * 0.055 + 65 * a.constriction,
    b2 = 123 + f2 * 0.041 + 90 * a.constriction,
    b3 = 180 + f3 * 0.046;
  const dip = 1150 + 450 * a.place;
  const width = shape.width;
  let high = -Infinity,
    original = -Infinity;
  for (let i = 0; i < 129; i++) {
    const f = i * 93.75;
    const f12 = (f - f1) / (width * b1),
      f22 = (f - f2) / (width * b2),
      f32 = (f - f3) / (width * b3);
    const p1 = 1 / (1 + f12 * f12);
    const p2 = 1 / (1 + f22 * f22);
    const p3 = 1 / (1 + f32 * f32);
    const fl = (f - 280) / 130,
      nh = (f - dip) / 190;
    const s =
      0.09 / (1 + (f / 410) ** 2) +
      p1 * p1 +
      0.4 * p2 * p2 +
      0.155 * p3 * p3 +
      0.016 / (1 + ((f - 4050) / 240) ** 2) +
      0.002 / (1 + ((f - 4950) / 250) ** 2);
    const nasal =
      (1 - nas * 0.73) * s +
      (nas * 0.98) / (1 + fl * fl) ** 2 +
      (0.033 * nas) / (1 + ((f - 2180) / 390) ** 2) ** 2;
    let db =
      10 * Math.log10(nasal + 1e-9) -
      (8 * nas) / (1 + nh * nh) +
      o.tilt * Math.log2((f + 490) / 1000) -
      5.5 * ease((f - 4450) / 1700) -
      9 * ease((f - 5700) / 3800);
    if (a.jet != null) {
      const base = a.puff ? 0.25 : a.hiss ? 0.96 : 0.87;
      const ps = 1 / (1 + ((f - a.jetF) / a.jetW) ** 2);
      let hiss =
        10 * Math.log10(ps * ps * ps + 0.0003) - 32 * ease((660 - f) / 570) - 10 * ease((f - 7700) / 3400);
      if (!a.puff && !a.hiss) {
        // Place-specific release spectra share one equation for the whole set.
        const lip = -4.0 * Math.log2((f + 500) / 1000) - 11 * ease((540 - f) / 520);
        const tip = 3.8 * Math.log2((f + 900) / 5700) - 6 * ease((1500 - f) / 1300);
        const dorsum = 10 * Math.log10(ps * ps + 0.0025) - 9 * ease((1250 - f) / 1150);
        const t = /^[pbv]/.test(a.sym) ? lip : /^[kg]/.test(a.sym) ? dorsum : tip;
        // Keep the burst and its envelope. Only vary the blend into
        // the place-specific spectral shape, independently of contact().
        const specific =
          o.release === "all" ||
          (o.release === "except-p" && a.sym !== "p") ||
          (o.release === "only-p" && a.sym === "p");
        hiss = mix(hiss, t, specific ? clip(o.motion) : 0);
      }
      const breath = db + 7 * Math.log2((f + 700) / 1900) - 8 * ease((900 - f) / 600);
      const noise = mix(breath, hiss, base * (a.fr ?? 0));
      const buzz = mix(db, -8 * Math.log2((f + 350) / 760) - 8 * ease((f - 550) / 450), a.bar ?? 0);
      db = mix(buzz, noise, 1 - (a.voiced ?? 0));
    }
    // The spectrum of a jet depends on the tract in front of the release.
    // Damping of the radiated jet is separate from the fold spectrum.
    const radiation = ease((f - 3900) / 4300);
    const hp = ease((f - 1910) / 1820);
    const tVoice = 1 - clip(a.noise);
    const sonority = a.jet == null ? (throat ? 0.18 : 1) : tVoice;
    const damper = -shape.rim * radiation - 8 * ease((f - 7700) / 3100);
    const press = ease((a.db + 24) / 11);
    const roll =
      -shape.roll * hp +
      (shape.ring + shape.pushRing * press) * Math.exp(-0.5 * ((f - 1840) / 610) ** 2) -
      shape.slope * ease((f - 960) / 1400) -
      shape.waist * Math.exp(-0.5 * ((f - 990) / 320) ** 2) +
      (1 - press) * shape.bloom * Math.exp(-0.5 * ((f - 1760) / 540) ** 2) +
      nas * shape.vent * Math.exp(-0.5 * ((f - 1910) / 730) ** 2);
    db += mix(damper, roll, sonority);
    original = Math.max(original, r[i]);
    high = Math.max(high, db);
    r[i] = db;
  }
  // Preserve the floating-point order of the frozen analytic voice.
  const offset = mix(original, high, 1);
  for (let i = 0; i < 129; i++) r[i] = clip((r[i] - offset) * o.detail, -91, 6) - 40;
}
// The delivery layer works on the clock of the existing gestures.
// It never modifies event boundaries, the articulator channels, or F1..F3.
// Noise weighting, voiced processing and pitch are independently controllable.
// This release always uses the analytic voice and its frozen settings.
function deliver(frames, events, o) {
  if (!o.clear && !o.delivery && !o.useRoles && !o.focus) return;
  const bell = (t, w) => Math.exp(-0.5 * (t / w) ** 2);
  const targets = new Set((o.focus || "").split(",").filter(Boolean).map(Number));
  let mora = 0;
  for (let i = 0; i < events.length; ) {
    if (events[i].group < 0) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < events.length && events[j].group === events[i].group) j++;
    const lo = events[i].lo,
      hi = events[j - 1].hi;
    const vowels = [];
    for (let k = i; k < j; k++) {
      const e = events[k];
      if (!["vowel", "devoiced", "nose", "hold"].includes(e.role)) continue;
      mora++;
      if (e.role === "vowel")
        vowels.push({
          at: e.lo + 0.43 * (e.hi - e.lo),
          mark: e.acc || targets.has(mora),
          last: e.hi,
        });
      mora += e.long || 0;
    }
    const explicit = vowels.filter((v) => v.mark);
    // Phrase pulse locations are chosen on the vowel timeline. Short,
    // devoiced morae contribute time but need no pitch of their own.
    let marked = explicit;
    if (!marked.length && vowels.length) {
      const pick = [];
      const slots = Math.max(1, Math.round((hi - lo) / 56));
      for (let j = 0; j < slots; j++) {
        const target = lo + ((j + 0.4) * (hi - lo)) / slots;
        let best = null;
        for (const v of vowels) {
          if (pick.length && v.at - pick.at(-1).at < 34) continue;
          const ff = frames[Math.floor(v.at)];
          const s =
            -0.024 * Math.abs(v.at - target) +
            0.062 * (ff.row[140] + 22) +
            0.46 * Math.log2(ff.hz / 300) -
            (v === vowels.at(-1) && vowels.length > 1 ? 0.7 : 0);
          if (!best || s > best.s) best = { s, v };
        }
        if (best) pick.push(best.v);
      }
      marked = pick;
    }
    const ask = events[i].mode === "rise";
    for (let k = i; k < j; k++) {
      const e = events[k];
      const voiced = ["vowel", "nose", "nasal", "glide", "tap"].includes(e.role);
      for (let t = e.lo; t < e.hi; t++) {
        const f = frames[t],
          r = f.row;
        const x = t + 0.5;
        const head = 1 - ease((x - lo) / 15),
          end = 1 - ease((hi - x) / Math.min(22, 0.38 * (hi - lo)));
        const u = (x - lo) / (hi - lo);
        const arc = Math.sin(Math.PI * u);
        // Falls after a marked mora and eases into the next one.
        let stress = 0,
          fall = 0;
        for (const v of marked) {
          stress = Math.max(stress, bell(x - v.at, x < v.at ? 6.9 : 5.3));
          fall = Math.max(fall, bell(x - v.last - 4.8, 6.3));
        }
        const lilting =
          0.68 * arc + 2.08 * stress - 1.16 * fall * (1 - stress) - 1.12 * head + (ask ? 1.1 : -1.78) * end;
        if (o.delivery) {
          const relax = (ask ? 0 : shape.release) * end;
          const lift = shape.wing * Math.sin(Math.PI * u * 2.0);
          f.hz = clip(
            f.hz * 2 ** ((o.delivery * (-3.17 + shape.range * lilting + relax + lift)) / 12),
            70,
            785,
          );
          if (voiced) r[140] += o.delivery * (1.32 * stress - 0.71 * fall - 1.1 * head - 2.75 * end);
          // Relax subglottal pressure and soften the transition into silence.
          if (voiced) r[140] -= shape.decay * end * end;
          if (!voiced && r[140] > -75) {
            const noisy = e.role === "friction" || e.spelling === "ts" || e.spelling === "ch";
            r[140] -= shape.consonant * (noisy ? 1.2 : e.role === "devoiced" ? 0.66 : 0.82);
          }
          // The pressure peak lags the pitch gesture. Soften note boundaries.
          if (voiced) {
            const z = x - e.lo,
              rev = e.hi - x;
            const warm = shape.attack * Math.exp(-0.5 * ((z - 1.5) / 1.32) ** 2);
            const lean = shape.push * Math.sin(2 * Math.PI * (z / (e.hi - e.lo) - 0.21));
            if (e.role === "vowel") {
              // Fold closure and acoustic effort can vary even within a single vowel.
              // As the folds press together the source brightens. Pressure lags pitch.
              const lift = clip(stress - 0.25 * fall);
              const jaw = ease((r[134] - 470) / 465);
              const effort = clip(0.99 * lift + 0.12 * jaw - 0.2 * end);
              const bias = effort - 0.39;
              const drive = shape.drive * bias;
              const mass = shape.mass * bias;
              f.effort = bias;
              const space = 1 - jaw;
              // When the mouth barely opens, the fundamental otherwise
              // swallows the tongue movement. Couple the change in spectral
              // tilt to the pressure, independently of the resonance centres.
              f.shut = space;
              const focus = space * (0.35 + 0.65 * effort);
              for (let j = 0; j < 129; j++) {
                const hz = 93.75 * j;
                const body = ease((hz - 920) / 780) * (1 - ease((hz - 3000) / 1300));
                const lift = shape.pressure * focus;
                r[j] += drive * body + lift * ease((hz - 620) / 920) * (1 - ease((hz - 2620) / 1200));
              }
              r[140] += lean - warm + mass + shape.balance * (0.58 - jaw);
            }
            if (e.role === "tap") r[140] += shape.tapGain;
            const dt = shape.edge * (Math.exp(-z / 2) - Math.exp(-rev / 2));
            f.hz *= 2 ** (dt / 12);
          }
        }
        // No inference from the amount of aspiration for known voiced gestures.
        // A truly devoiced /i/ or /u/, a closure and a fricative are untouched.
        if (o.useRoles && voiced) f.voicedGesture = true;
        if (!o.clear || !voiced) continue;
        // Keep the edges airy. Transfer power in a limited band, without
        // modifying the two noise parameters used by the legacy voicing test.
        const t0 = (t - e.lo + 0.5) / (e.hi - e.lo);
        const edge = 1 - Math.sin(Math.PI * t0);
        const breathGain = clip(0.385 + 0.08 * edge + 0.06 * head + 0.24 * end - 0.052 * stress, 0.27, 0.78);
        f.lowNoiseLoss = 1 - mix(1, breathGain, o.clear) ** 3;
      }
    }
    i = j;
  }
  if (Array.from(targets).some((t) => t > mora)) throw Error("強調する拍の番号が文の長さを超えています。");
}

function makeFrame(a, o) {
  const r = a.base.slice(),
    nas = clip(a.aperture * o.nasal);
  // A tight centre and a less periodic transition are produced by
  // different articulators. A complete closure stays silent.
  const baseAir = clip(o.air);
  const core = a.kind === "vowel";
  const tap = a.kind === "tap";
  const nose = a.kind === "nose" || a.kind === "nasal";
  const border = core ? 1 - ease(Math.min(a.entry, 1 - a.entry) * 3.25) : 0;
  const open = tap
    ? shape.tapAir * (0.46 + 0.54 * a.contact)
    : nose
      ? shape.noseAir
      : core
        ? shape.edgeAir * border
        : 0;
  const an = core ? clip(nas * 1.6) : 0;
  const air = clip(mix(baseAir, 1, clip(open + an * shape.coAir)));
  const db = level(a, o);
  resonance(a, o, r, nas);
  for (let k = 0; k < 5; k++) {
    const u = clip(k / 3);
    const breath = mix(air, 1, u * u);
    let ap = a.kind === "nose" ? 0.045 + 0.87 * u * u : clip(r[129 + k]);
    if (a.voiced != null) ap = mix(ap, clip(1 - a.voiced + u * u), o.flow);
    r[129 + k] = a.closed ? 1 : Math.sqrt(ap * ap + (1 - ap * ap) * breath * breath);
  }
  r[134] = a.f1 * o.scale;
  r[135] = a.f2 * o.scale;
  r[136] = a.f3 * o.scale;
  r[137] = nas;
  r[138] = a.constriction;
  r[139] = a.place;
  r[140] = db;
  const hz = clip(a.hz * 2 ** (o.pitch / 12), 70, 785);
  const vocal = a.kind === "vowel" || a.kind === "tap" || a.kind === "glide";
  const coreWeight = core ? 1 - 0.46 * border : tap ? 0 : vocal ? 0.45 : nose ? 0.14 : 0;
  return { row: r, hz, coreWeight };
}
export function renderGestures(source, base, trace, o) {
  const events = schedule(source, trace, o);
  const frames = [],
    commands = [],
    tracks = [];
  for (let i = 0; i < events.length; ) {
    if (events[i].group < 0) {
      for (let k = events[i].lo; k < events[i].hi; k++) {
        frames.push(null);
        tracks.push(null);
      }
      i++;
      continue;
    }
    let end = i + 1;
    while (end < events.length && events[end].group === events[i].group) end++;
    const xs = planGroup(events, source, base, i, end, o, commands);
    if (o.flow > 0) airflow(xs, o);
    prepare(xs, o);
    for (const a of xs) {
      const fr = makeFrame(a, o);
      frames.push(fr);
      tracks.push([
        a.owner ?? a.idx,
        ...fr.row.slice(134, 141).map(round),
        round(fr.hz),
        round(fr.row[129]),
        round(a.lip),
        round(a.tip),
        round(a.back),
        round(a.round),
      ]);
    }
    i = end;
  }
  if (frames.length !== events.at(-1).hi) throw Error("Inconsistent gesture clock");
  deliver(frames, events, o);
  // Punctuation is a phrase break. Model a small inhale, using the same
  // aperiodic residual path as speech. Do not breathe inside a stop.
  for (const e of events) {
    if (e.group >= 0 || e.lo === 0 || e.hi === frames.length || e.hi - e.lo < 10) continue;
    for (let k = e.lo; k < e.hi; k++) {
      const u = (k + 0.5 - e.lo) / (e.hi - e.lo);
      const w = Math.sin(Math.PI * u) ** 2;
      const row = new Float64Array(141);
      for (let j = 0; j < 129; j++) {
        const f = 93.75 * j;
        const oral = 0.34 / (1 + ((f - 900) / 400) ** 2) + 0.58 / (1 + ((f - 1990 - 320 * u) / 670) ** 2);
        row[j] =
          -42 + 10 * Math.log10(oral + 1e-6) - 18 * ease((480 - f) / 350) - 7 * ease((f - 3200) / 3900);
      }
      row.fill(1, 129, 134);
      row[134] = 580;
      row[135] = 1990 + 320 * u;
      row[136] = 3150;
      row[140] = -56 + 20 * Math.log10(w + 0.01);
      frames[k] = { row, hz: 240, coreWeight: 0 };
      tracks[k] = [-1, ...row.slice(134, 141).map(round), 240, 1, 0, 0, 0, 0];
    }
  }
  // Export the final FS01 input level, pitch and noise at the precision
  // used by the original study. Rounding is confined to the report.
  const round5 = (x) => Number(x.toFixed(5));
  frames.forEach((f, k) => {
    if (!f) return;
    tracks[k][7] = round5(f.row[140]);
    tracks[k][8] = round5(f.hz);
    tracks[k][9] = round5(f.row[129]);
    tracks[k].push(round(f.effort ?? 0));
  });
  return {
    events,
    frames,
    articulation: {
      controls: { ...o },
      ...(o.clear || o.useRoles
        ? {
            excitation: {
              kneeHz: 660,
              voicedGesture: frames.map((f) => !!f?.voicedGesture),
              lowNoiseLoss: frames.map((f) => f?.lowNoiseLoss ?? 0),
            },
          }
        : {}),
      commands,
      hopMs: 10,
      fields: [
        "owner",
        "F1",
        "F2",
        "F3",
        "nasal",
        "constriction",
        "place",
        "levelDb",
        "pitchHz",
        "air",
        "lips",
        "tongueTip",
        "tongueBack",
        "rounding",
        "effort",
      ],
      tracks,
    },
  };
}
