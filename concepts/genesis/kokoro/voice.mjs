// The score is rebuilt from kana. No waveform mixing, waveform pitch
// detection, lexical emotion lookup or training at synthesis time.
import { generate, encode132, encode8, instrument } from "../algebra/desk-engine.mjs";
import sparkless from "../on_air/sparkless.cjs";
import { clock, drives, run } from "./mind.mjs";

const nucleus = (e) => ["a", "i", "u", "e", "o", "N"].includes(e.spelling);
const sat = (x, a, b) => Math.max(a, Math.min(x, b));
const mix = (a, b, t) => a + (b - a) * t;

// On 13 equally spaced knots, mean, last-three minus first-three and
// middle-three minus the mean of the two edges are dual to this basis.
export function contour(t, centre, slope, bow) {
  const x = 12 * t - 6;
  return centre + (slope * x) / 10 + (bow * (14 - x * x)) / 25;
}

export function timebase(u) {
  for (const k of ["height", "logLength", "slope", "bow", "level"])
    if (!Number.isFinite(u[k]) || u[k] < 0) throw Error("無効な変動幅  " + k);
  return clock(u.shortMs, u.longMs, u.phraseMs);
}

function mark(events) {
  const names = [];
  let pending = [];
  for (const e of events) {
    if (e.group < 0) continue;
    pending.push(e);
    if (!nucleus(e) && e.spelling !== "cl") continue;
    for (const p of pending) p.focusIndex = names.length;
    names.push(e.kana + "ー".repeat(e.long));
    pending = [];
  }
  if (pending.length) throw Error("音のまとまりを最後まで読めません");
  return names;
}

// Default focus for a demonstration. A small tsu has no vowel to stress.
export function middle(names) {
  const valid = names.map((n, i) => (n === "っ" ? null : i)).filter((i) => i !== null);
  if (!valid.length) throw Error("まとまりに母音か「ん」が必要です");
  const centre = Math.floor(names.length / 2);
  return valid.reduce((a, b) => (Math.abs(a - centre) <= Math.abs(b - centre) ? a : b));
}
function sample(a, b, f, t) {
  const x = sat(t * (b - a) - 0.5, 0, b - a - 1);
  const i = Math.floor(x),
    u = x - i,
    p = f[a + i];
  if (!u) return p;
  const q = f[a + i + 1];
  return {
    hz: Math.exp(mix(Math.log(p.hz), Math.log(q.hz), u)),
    row: p.row.map((v, k) => mix(v, q.row[k], u)),
  };
}

function control(c, e) {
  const local = c.focus === null || e.focusIndex === c.focus;
  const clear = local ? c.repair : 0;
  const focus = local && c.focus !== null;
  return { clear, focus, strength: mix(c.length, 1, clear) };
}

// Remove only dependencies on the left neighbour for the second vowel
// target. The direct memory acts on FS01 only. The fitted left-context
// terms also carry F1..F3 and the three DM02 articulator coordinates.
function withoutLeft(model, memoryOnly) {
  const src = model.A,
    memory = src.memory.vow;
  const effects = memoryOnly
    ? src.effects
    : Object.fromEntries(
        Object.entries(src.effects).filter(([k]) => !(k.startsWith("left|") || k.startsWith("after|"))),
      );
  return {
    ...model,
    A: {
      ...src,
      effects,
      memory: memory ? { ...src.memory, vow: { ...memory, k: memory.k.map(() => 0) } } : src.memory,
    },
  };
}
export function direct(s, model, units, mask = "UP", memoryOnly = false, { station = false } = {}) {
  if (typeof mask !== "string" || !/^U?A?P?$/.test(mask)) throw Error("操作は U A P の順に指定してください");
  timebase(units);
  const c = drives(s),
    base = generate(s.text, model, { station }),
    names = mark(base.events);
  if (c.focus !== null && c.focus >= names.length) throw Error("指定された場所が台詞の範囲外です");
  if (names[c.focus] === "っ") throw Error("小さい「っ」は長さを保ちます。次のかなを選んでください");
  const other =
    mask.includes("A") && c.repair ? generate(s.text, withoutLeft(model, memoryOnly), { station }) : null;
  const events = [],
    frames = [],
    spans = [],
    groups = new Map(),
    limits = [];
  const height = c.height * units.height,
    gain = c.level * units.level;
  const slope = c.slope * units.slope,
    bow = c.bow * units.bow;
  let now = 0;
  for (const orig of base.events) {
    const { lo, hi, group } = orig,
      n = hi - lo;
    const d = control(c, orig);
    // Protect consonant closures, releases, cl, silent padding and punctuation.
    let hops = n;
    if (mask.includes("U") && nucleus(orig)) {
      const wanted = n * Math.exp(units.logLength * d.strength);
      if (!Number.isFinite(wanted)) throw Error("長さの倍率が不正です");
      hops = Math.max(2, Math.round(wanted));
      if (hops === 2 && wanted < 1.5) limits.push({ phone: events.length, requested: wanted, actual: hops });
    }
    if (now + hops > 3000) throw Error("調整後の声が30秒を超えます。台詞を短くしてください");
    const e = { ...orig, lo: now, hi: now + hops, baseLo: lo, baseHi: hi };
    now = e.hi;
    if (group >= 0) {
      const range = groups.get(group) ?? { lo: e.lo };
      range.hi = e.hi;
      groups.set(group, range);
      spans.push(hops * 10);
    } else if (now > hops && orig !== base.events.at(-1)) spans.push(-hops * 10);
    events.push(e);
  }
  const endings = Object.entries(s.endings ?? {});
  for (const [g] of endings) if (!groups.has(+g)) throw Error("語尾を指定した節がありません");
  for (const g of Object.keys(s.delivery ?? {}))
    if (!groups.has(+g)) throw Error("高さか強さを指定した節がありません");
  for (const g of Object.keys(s.intonation ?? {}))
    if (!groups.has(+g)) throw Error("四つの動きを指定した節がありません");
  const shape = mask.includes("P");
  let changed = 0,
    largest = 0;
  for (const e of events) {
    const n = e.hi - e.lo,
      { baseLo: a, baseHi: b } = e;
    if (e.group < 0) {
      for (let i = 0; i < n; i++) frames.push(null);
      continue;
    }
    const d = control(c, e),
      g = groups.get(e.group);
    e.clear =
      other && d.clear && e.prev !== "#" && ["a", "i", "u", "e", "o"].includes(e.symbol) ? d.clear : 0;
    e.emphasis = shape && d.focus && nucleus(e);
    const tilt = s.endings?.[e.group];
    const motion = s.intonation?.[e.group];
    const localSlope = motion?.slope ?? (tilt === undefined ? slope : tilt * units.slope);
    const localBow = motion?.bow ?? bow;
    const local = s.delivery?.[e.group] ?? {};
    const localHeight = motion?.height ?? (local.height == null ? height : local.height * units.height);
    const localGain = motion?.level ?? (local.level == null ? gain : local.level * units.level);
    e.slope = shape ? localSlope : 0;
    e.bow = shape ? localBow : 0;
    e.height = shape ? localHeight : 0;
    e.level = shape ? localGain : 0;
    let peak = 0;
    const bodyMoves = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n,
        t = (e.lo + i + 0.5 - g.lo) / (g.hi - g.lo);
      const p = n === b - a ? base.frames[a + i] : sample(a, b, base.frames, u);
      const row = p.row.slice();
      if (e.clear) {
        const q = n === b - a ? other.frames[a + i] : sample(a, b, other.frames, u);
        for (let j = 0; j < 129; j++) {
          const v = mix(row[j], q.row[j], e.clear);
          peak = Math.max(peak, Math.abs(v - row[j]));
          row[j] = v;
        }
        for (let j = 134; j < 140; j++) {
          const v = mix(row[j], q.row[j], e.clear);
          bodyMoves[j - 134] = Math.max(bodyMoves[j - 134], Math.abs(v - row[j]));
          row[j] = v;
        }
      }
      const bump = e.emphasis && nucleus(e) ? (c.repair || 1) * Math.sin(Math.PI * u) ** 2 : 0;
      const shift = shape ? contour(t, localHeight, localSlope, localBow) + units.height * bump : 0;
      const db = shape ? localGain + units.level * bump : 0;
      const hz = p.hz * 2 ** (shift / 12);
      if (!Number.isFinite(hz) || hz < 70 || hz > 850 || !Number.isFinite(db))
        throw Error("指定した声が表現範囲を外れました");
      row[140] += db;
      frames.push({ row, hz, shift, db });
    }
    e.articulationDb = peak;
    e.bodyMoves = bodyMoves;
    if (peak > 0) changed++;
    largest = Math.max(largest, peak);
  }
  return {
    frames,
    events,
    names,
    spans,
    info: {
      mask,
      memoryOnly,
      controls: c,
      requested: { height, gain, slope, bow },
      endings: s.endings ?? {},
      delivery: s.delivery ?? {},
      intonation: s.intonation ?? {},
      limits,
      changed,
      largest,
      before: base.frames.length,
      after: frames.length,
      phoneMs: spans.filter((x) => x > 0).reduce((a, b) => a + b, 0),
      substitutes: events
        .filter((e) => e.requested && e.requested !== e.symbol)
        .map((e) => [e.requested, e.symbol]),
    },
  };
}

export function perform(events, model, unit, mask = "UP", initial) {
  return run(events, timebase(unit), (s) => direct(s, model, unit, mask), initial);
}
export function synth(score, route) {
  if (route === "fs") {
    const bytes = encode132(score.frames);
    const samples = sparkless(bytes, { glottalDepth: 0, plosiveGuard: false, residualScale: 1, seed: 108 });
    return { bytes, samples, audit: { seed: 108 } };
  }
  if (route === "dm") {
    const dm = encode8(score.frames),
      result = instrument(dm);
    return {
      bytes: dm.bytes,
      samples: result.full,
      akina: dm.score,
      audit: { ...dm.audit, ...result.audit },
    };
  }
  throw Error("再生経路を指定してください");
}
