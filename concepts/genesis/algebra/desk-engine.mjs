// Standalone replay of the fitted U/A/P operators. Python owns model fitting.
// The two compilers take the same, freshly planned phone gestures.
import { kanaToMoras } from "../../akina/neon/resolver.mjs";
import { buildDm02Bytes } from "../../akina/neon/codec.mjs";
import { compile, extract, render } from "../../akina/neon/score.mjs";
import sparkless from "../on_air/sparkless.cjs";

const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
const even = (x) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const array = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const median = (x) => {
  const a = x.slice().sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const isp = (s, v) => v.split(" ").includes(s);
const vowel = (s) => isp(s, "a i u e o");
const family = (s) =>
  vowel(s)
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
const phase = array(7, (i) => 0.05 + 0.15 * i);
const curve = array(13, (i) => i / 12);
const lerp = (a, b, t) => a + t * (b - a);
function sample(x, grid, t) {
  let i = 0;
  while (i < grid.length - 2 && grid[i + 1] < t) i++;
  const u = clamp((t - grid[i]) / (grid[i + 1] - grid[i]), 0, 1);
  return typeof x[i] === "number" ? lerp(x[i], x[i + 1], u) : x[i].map((v, j) => lerp(v, x[i + 1][j], u));
}
function linear(x, i) {
  const t = clamp(i, 0, x.length - 1),
    a = Math.min(x.length - 2, Math.floor(t));
  return lerp(x[a], x[a + 1], t - a);
}
const alias = {
  z: "j",
  j: "z",
  f: "h",
  v: "b",
  ts: "ch",
  ch: "sh",
  b: "d",
  p: "t",
  g: "d",
  d: "g",
  w: "u",
  y: "i",
  N: "n",
  r: "d",
  h: "s",
  m: "n",
  n: "m",
  cl: "k",
  I: "i",
  U: "u",
  kw: "k",
  gw: "g",
};
function proxy(s, A) {
  let q = s.length > 1 && s.endsWith("y") ? s.slice(0, -1) : s;
  for (const key of [s, q, alias[q]]) if (A.targets[key]) return key;
  throw Error("実例も代用先もない音です  " + s);
}
function split(text, stationTargets) {
  const str = text
    .normalize("NFKC")
    .trim()
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/\s/gu, " ");
  if (!str || str.length > 360) throw Error("読みをかなで360文字まで入力してください");
  const moras = kanaToMoras(str),
    parts = [];
  let run = [];
  for (let i = 0; i < str.length; i++) {
    const c = str[i],
      last = run.at(-1);
    if ("ー'’".includes(c)) {
      if (!last || !(vowel(last.requested) || last.requested === "N"))
        throw Error("長音やアクセント記号の位置を確認してください");
      if (c === "ー") last.long++;
      else last.acc = true;
      continue;
    }
    const m = moras.shift();
    if (!m) throw Error("読めない文字があります  " + c + "　かなで入力してください");
    if (" ,、.。!?・".includes(c)) {
      if (!["bound", "pause"].includes(m.type)) throw Error("区切り記号を確認してください");
      if (!stationTargets && last?.requested === "cl") throw Error("っ の次にかなが必要です");
      if (last) {
        parts.push({ run, bound: c });
        run = [];
      } else if (parts.length && "!?。.".includes(c) && !"!?".includes(parts.at(-1).bound))
        parts.at(-1).bound = c;
      continue;
    }
    let syms;
    if (c === "っ") {
      if (m.type !== "sokuon" || (!stationTargets && (!last || last.requested === "cl"))) throw Error("っ の位置を確認してください");
      syms = ["cl"];
    } else {
      if (m.k?.[0] !== c) throw Error("読めない文字があります  " + c + "　かなで入力してください");
      i += m.k.length - 1;
      syms = m.syms;
      if (syms.length === 3 && syms[1] === "y") {
        // With an explicit station reading, a missing palatal must not
        // silently fall back to its plain consonant. Retain a measured
        // consonant and glide in the same onset if no joint target exists.
        const joint = syms[0] + "y";
        if (!stationTargets || stationTargets[joint]) syms = [joint, syms[2]];
      }
    }
    syms.forEach((requested) => run.push({ requested, kana: m.k || c, long: 0, acc: false }));
  }
  if (!stationTargets && run.at(-1)?.requested === "cl") throw Error("っ の次にかなが必要です");
  if (run.length) parts.push({ run, bound: "" });
  if (!parts.length || moras.length) throw Error("かなを入力してください");
  return parts;
}
function plan(text, { U, A, P }, options, speed, direction, variants, fixed, station) {
  if (!(speed >= 0.5 && speed <= 2) || !["auto", "level", "pooled", "rise", "fall"].includes(direction))
    throw Error("速度か抑揚指定が範囲外です");
  if (!/^(U?A?P?)$/.test(options)) throw Error("操作は U A P の順で指定してください");
  const parts = split(text, station ? A.targets : null),
    timeline = [];
  let now = 0;
  function append(q, hops) {
    timeline.push({ ...q, lo: now, hi: now + hops });
    now += hops;
  }
  const pause = (hops) => append({ symbol: "_", group: -1 }, hops);
  pause(8);
  parts.forEach(({ run, bound }, group) => {
    let mode = direction === "auto" ? (bound === "?" ? "rise" : "pooled") : direction;
    if (!options.includes("P")) mode = "level";
    if (!P.modes[mode]) {
      if (direction !== "auto") throw Error("この抑揚の実例が足りません");
      mode = "pooled";
    }
    if (variants && !options.includes("A")) throw Error("無声化には発音の規則が必要です");
    const literal = run.map((e) => e.requested),
      quiet = new Set(["stop", "fric"]);
    run.forEach((e, i) => {
      const l = literal[i - 1],
        r = literal[i + 1];
      e.spelling = e.requested;
      if (!l || !r || !quiet.has(family(l)) || !quiet.has(family(r)) || !["i", "u"].includes(e.requested))
        return;
      const key = [l, e.requested, r].join("|");
      if (!A.variants?.[key]) return;
      e.variant = key;
      if (variants && !e.acc && !e.long && A.variants[key].enabled) e.requested = e.requested.toUpperCase();
    });
    const phones = run.map((e) => proxy(e.requested, A));
    run.forEach((e, i) => {
      const symbol = phones[i],
        prev = phones[i - 1] ?? "#",
        post = phones[i + 1] ?? "#";
      const zone = phones.length === 1 ? "solo" : !i ? "start" : i === phones.length - 1 ? "end" : "middle";
      const keys = [
        "zone|" + family(symbol) + "|" + zone,
        "left|" + family(symbol) + "|" + family(prev),
        "right|" + family(symbol) + "|" + family(post),
        "after|" + symbol + "|" + prev,
        "before|" + symbol + "|" + post,
      ];
      const duration_keys = options.includes("U") ? keys.filter((k) => U.effects[k]) : [];
      const centre = U.centres[symbol];
      const t =
        clamp(centre * Math.exp(duration_keys.reduce((v, k) => v + U.effects[k].offset, 0)), 2, 40) +
        e.long * centre;
      const src = run[i - 1]?.requested ?? "#";
      const dst = run[i + 1]?.requested ?? "#";
      append(
        {
          ...e,
          symbol,
          prev,
          post,
          group,
          mode,
          keys,
          duration_keys,
          pair: A.pairs[src + "|" + e.requested] || 0,
          nextPair: A.pairs[e.requested + "|" + dst] || 0,
          support: A.counts[symbol],
        },
        fixed || Math.max(2, even(t / speed)),
      );
    });
    if (group < parts.length - 1) {
      let end = "。.!?".includes(bound);
      const gap = options.includes("U") ? U[end ? "long" : "short"] : end ? 55 : 20;
      pause(Math.max(1, even(gap / speed)));
    }
  });
  pause(12);
  if (now > 3000) throw Error("30秒以内に収まるように読みを短くしてください");
  return timeline;
}
function articulation(e, A, previous, useA) {
  const s = e.symbol,
    kind = family(s),
    n = e.hi - e.lo;
  const law = A.targets[s].map((row) => row.slice());
  e.contact_keys = [];
  if (useA) {
    if (previous) {
      const k = A.memory[kind].k;
      e.retention = k;
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 129; j++) law[i][j] = k[i] * previous[j] + (1 - k[i]) * law[i][j];
    }
    for (const key of e.keys.slice(1)) {
      if (!A.effects[key]) continue;
      e.contact_keys.push(key);
      const { delta } = A.effects[key];
      for (let i = 0; i < 7; i++) for (let j = 0; j < 141; j++) law[i][j] += delta[i][j];
    }
    const mid = law[3][140];
    for (const [pr, t] of [
      [kind, 12],
      [s, 5],
    ]) {
      const v = A.edges[pr + "|" + family(e.post)];
      if (!v) continue;
      const w = v.mass / (v.mass + t);
      for (let i = 0; i < 7; i++) law[i][140] = (1 - w) * law[i][140] + w * (mid + v.shape[i]);
    }
  }
  const rows = array(n, (i) => sample(law, phase, (i + 0.5) / n));
  if (useA && A.stops[s]) {
    const base = A.stops[s],
      loc = A.stops[s + "|" + e.post];
    const w = loc ? loc.mass / (loc.mass + 4) : 0;
    const stop = loc ? base.law.map((v, i) => v.map((a, j) => (1 - w) * a + w * loc.law[i][j])) : base.law;
    const r = Math.max(1, n - base.to),
      u = Math.max(r + 4, n - 1);
    const knots = [r - 2, r - 1, r, r + 1, r + 2, 0.5 * (r + 2 + u), u];
    for (let j = 0; j < n; j++) {
      if (j < r - 2) rows[j][140] = Math.min(rows[j][140], stop[0][140]);
      else rows[j] = sample(stop, knots, j);
    }
    e.release = { offset: r, n: base.n, pair: loc?.n ?? 0 };
  }
  return { rows, tail: law.at(-1) };
}
function couple(P, e, rows, st) {
  const m = P.link,
    info = m.by_phone[e.symbol];
  if (!info) return;
  const x = [median(st), median(rows.map((q) => q[140]))].map((v, i) =>
    clamp(v - info.centre[i], m.limits[0][i], m.limits[1][i]),
  );
  for (const row of rows)
    for (let j = 0; j < 134; j++) {
      row[j] += x[0] * m.beta[0][j] + x[1] * m.beta[1][j];
      if (j >= 129) row[j] = clamp(row[j], 0, 1);
    }
  e.linked = true;
}
export function generate(
  text,
  model,
  {
    options = "UAP",
    speed = 1,
    direction = "auto",
    offset = 0,
    contrast = 1,
    gain = 0,
    link = false,
    variants = false,
    fixed = null,
    station = false,
  } = {},
) {
  if (model.version !== 1 || model.hop_ms !== 10) throw Error("Expected v1 and 10 ms per hop");
  const { A, P } = model;
  if (!(offset >= -12 && offset <= 12 && gain >= -30 && gain <= 6 && contrast >= 0 && contrast <= 2))
    throw Error("音高・音量・抑揚の指定範囲外");
  if (link && (!options.includes("AP") || !P.link)) throw Error("連動は発音と韻律を有効にしてください");
  if (link) gain += P.link.slope * offset;
  if (fixed != null && (!Number.isInteger(fixed) || fixed < 2 || fixed > 40))
    throw Error("Invalid fixed duration");
  const events = plan(text, model, options, speed, direction, variants, fixed, station);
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
    const begin = e0.lo,
      size = events[end - 1].hi - begin;
    let previous = null;
    for (const e of events.slice(start, end)) {
      const { rows, tail } = articulation(e, A, previous, options.includes("A"));
      previous = tail;
      const st = [];
      rows.forEach((row, i) => {
        const x = (i + 0.5) / rows.length;
        let [pitch, db] = sample(P.modes[e.mode].knots, curve, (e.lo + i + 0.5 - begin) / size);
        if (options.includes("P")) {
          const z = P.inflections[family(e.prev)];
          if (vowel(e.symbol) && z) pitch += sample(z.st, phase, x);
          if (e.acc) pitch += 2 * Math.sin(Math.PI * x);
        }
        st.push(contrast * pitch + (1 - contrast) * P.base[0] + offset);
        row[140] += db * contrast + (1 - contrast) * P.base[1] + gain;
      });
      if (link) couple(P, e, rows, st);
      rows.forEach((row, i) => frames.push({ row, hz: 220 * 2 ** (st[i] / 12) }));
    }
    start = end;
  }
  return { events, frames };
}

// Minimum-phase spectrum. Log magnitude is even, so a real cepstrum suffices.
const TAU = 2 * Math.PI;
const SIN = array(256, (k) => Math.sin((TAU * k) / 256)),
  COS = array(256, (k) => Math.cos((TAU * k) / 256));
function phaseResponse(row) {
  let c = new Float64Array(128);
  for (let n = 1; n < 128; n++) {
    let a = row[0] + (n % 2 ? -1 : 1) * row[128];
    for (let k = 1; k < 128; k++) a += 2 * row[k] * COS[(k * n) & 255];
    c[n] = (a * Math.log(10)) / (20 * 128);
  }
  return array(129, (k) => {
    let x = 0;
    for (let n = 1; n < 128; n++) x -= c[n] * SIN[(n * k) & 255];
    return x;
  });
}
const qLevel = (x) => clamp(even(210 + 40 * Math.log10(Math.max(x, 1e-12))), 0, 255);
const edges = array(37, (i) => Math.ceil((400 * 30 ** (i / 36) - 200) / 50));
export function encode132(frames) {
  const code = new Uint8Array(16 + 132 * frames.length);
  const view = new DataView(code.buffer);
  code.set([70, 83, 48, 49]);
  for (const [i, x] of [48000, 480 * frames.length, frames.length].entries())
    view.setUint32(4 + 4 * i, x, true);
  let angle = 0,
    prev = 0;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (!frame) {
      angle = prev = 0;
      continue;
    }
    const { row, hz } = frame;
    if (row.length !== 141 || !row.every(Number.isFinite)) throw Error("Invalid acoustic state");
    if (!(hz >= 70 && hz <= 850)) throw Error("音高が範囲外です");
    if (prev) angle = (angle + 0.005 * (prev + hz)) % 1;
    prev = hz;
    const off = 16 + i * 132,
      phi = phaseResponse(row);
    const envelope = row.slice(0, 129),
      density = (f) => 10 ** (0.1 * linear(envelope, f / 93.75));
    const aper = row.slice(129, 134).map((q) => clamp(q, 0, 1));
    const share = (f) => linear(aper, f / 3000) ** 2;
    const h = array(24, (k) => {
      const freq = (k + 1) * hz;
      return freq >= 12000 ? 0 : density(freq) * hz * (1 - share(freq));
    });
    const noise = array(36, (b) => {
      let power = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) {
        const f = k * 50;
        power += 50 * density(f) * (f <= 24.5 * hz ? share(f) : 1);
      }
      return power;
    });
    const budget =
      10 ** (0.1 * row[140]) /
      Math.max(
        1e-16,
        h.concat(noise).reduce((a, b) => a + b, 0),
      );
    h.forEach((w, k) => {
      const level = qLevel(Math.sqrt(2 * w * budget));
      if (!level) return;
      const freq = hz * (k + 1),
        idx = off + 4 * k;
      view.setUint16(idx, even(freq * 4), true);
      code[idx + 2] = level;
      code[idx + 3] = even(256 * (angle * (k + 1) + linear(phi, freq / 93.75) / TAU)) & 255;
    });
    noise.forEach((w, b) => (code[off + 96 + b] = qLevel(Math.sqrt(w * budget))));
  }
  return code;
}
export function encode8(frames) {
  const limits = [
    [260, 1050],
    [950, 3100],
    [2500, 3800],
    [0, 1],
    [0, 1],
    [0, 1],
  ];
  const audit = { bounded: [], unvoiced: [], quiet: [] };
  const rows = frames.map((item, i) => {
    if (!item || item.row[140] <= -83.5) {
      if (item) audit.quiet.push(i);
      return { f0: 0, driveDb: -96 };
    }
    const { row, hz } = item;
    const f0 = row[129] < 0.5 ? clamp(hz, 215, 420) : 0,
      driveDb = clamp(row[140], -83, -20);
    if (!f0) audit.unvoiced.push(i);
    const body = limits.map(([lo, hi], j) => clamp(row[134 + j], lo, hi));
    if ((f0 && f0 !== hz) || driveDb !== row[140] || body.some((v, j) => v !== row[134 + j]))
      audit.bounded.push(i);
    const [f1, f2, f3, nasal, constr, place] = body;
    return { f0, driveDb, f1, f2, f3, nasal, constr, place };
  });
  const bytes = buildDm02Bytes(rows);
  const score = extract(bytes);
  if (!bytes.equals(compile(score))) throw Error("AKINA 再コンパイル不一致");
  return { bytes, score, audit };
}
export function synthesize(text, model, params = {}) {
  const { frames, events } = generate(text, model, params);
  const code = encode132(frames),
    dm = encode8(frames);
  const audio = sparkless(code, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  return { frames, events, code, dm, audio };
}
export function instrument(dm) {
  return render(dm.bytes);
}
