// One exchange, one interlocutor. No audio, text interpretation or network.
// A transition consumes an observable event or an author's explicit direction.
// These coordinates are hypotheses for a voice score, not inferred mental states.
export const axes = Object.freeze([
  "want",
  "doubt",
  "arousal",
  "valence",
  "contact",
  "repair",
  "due",
  "echo",
  "load",
]);
const bounded = (x, lo = 0, hi = 1) => {
  if (!Number.isFinite(x) || x < lo || x > hi) throw Error("値が指定範囲を外れています  " + x);
  return x;
};
const integer = (x, lo = 0, hi = Number.MAX_SAFE_INTEGER) => {
  if (!Number.isSafeInteger(x)) throw Error("整数を指定してください");
  return bounded(x, lo, hi);
};
function fields(x, allowed) {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw Error("出来事を一つずつ指定してください");
  for (const k of Object.keys(x)) if (!allowed.includes(k)) throw Error("不明な入力  " + k);
}
const toward = (x, y, w) => x + (y - x) * w;
const join = (x, y) => toward(x, 1, y);
const keep = (t, half) => 2 ** (-t / half);
// Keep spaces between English words. Capitalization can just be a focus cue.
const wording = (s, lang) => lang === "en"
  ? "en:" + s.normalize("NFKC").toLowerCase().replaceAll("’", "'")
    .replace(/[^a-z0-9']+/gu, " ").trim()
  : s
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/[\s,、。.!?・'’]/gu, "");
export function fresh() {
  return {
    want: 0,
    doubt: 0,
    arousal: 0,
    valence: 0,
    contact: 0,
    repair: 0,
    due: 0,
    echo: 0,
    load: 0,
    text: "",
    last: "",
    focus: null,
    endings: {},
    delivery: {},
    intonation: {},
    stage: "idle",
    busy: false,
    tries: 0,
    turn: 0,
  };
}

// A directed event for an outcome the speaker already observed. A caller
// can supply "begin" directly when an expectation would be invented.
export function appraise(e) {
  fields(e, ["type", "text", "expected", "won", "value", "want", "focus"]);
  if (e.type !== "result" || typeof e.won !== "boolean") throw Error("結果を真偽で指定してください");
  const surprise = Number(e.won) - bounded(e.expected);
  return {
    type: "begin",
    text: e.text,
    want: e.want ?? 1,
    focus: e.focus ?? null,
    arousal: Math.abs(surprise),
    // A pleasant outcome can be entirely expected. Preserve the signed
    // prediction error only as a fallback for older scripts.
    valence: Object.hasOwn(e, "value") ? bounded(e.value, -1) : surprise,
  };
}

// Ground the time UNIT in the measured gaps and phrase lengths. Setting a
// half-life equal to such a unit is an explicit design choice, not a fit.
export function clock(shortMs, longMs, phraseMs) {
  const a = bounded(shortMs, 1, 60000),
    b = bounded(longMs, a, 60000),
    p = bounded(phraseMs, 1, 60000);
  return Object.freeze({
    response: b,
    arousal: p,
    valence: p + b,
    contact: p + b,
    echo: p + b,
    effort: p,
    recovery: a,
  });
}
function elapse(s, ms, c, sounding, waiting) {
  if (ms === 0) return s;
  const q = { ...s };
  for (const k of ["arousal", "valence", "contact", "echo"]) q[k] *= keep(ms, c[k]);
  q.load = sounding ? toward(q.load, 1, 1 - keep(ms, c.effort)) : q.load * keep(ms, c.recovery);
  if (waiting && !s.busy && s.stage === "await") q.due = toward(q.due, 1, 1 - keep(ms, c.response));
  return q;
}
function active(s) {
  if (!["await", "ready"].includes(s.stage)) throw Error("返事を待っている用件がありません");
}
function change(s, e, c) {
  switch (e.type) {
    case "result":
      return change(s, appraise(e), c);
    case "wait":
      fields(e, ["type", "ms"]);
      return elapse(s, bounded(e.ms, 0, 86_400_000), c, false, true);
    case "begin": {
      fields(e, ["type", "text", "want", "doubt", "arousal", "valence", "focus", "lang"]);
      const lang = e.lang ?? "ja";
      if (lang !== "ja" && lang !== "en") throw Error("Unknown language");
      if (lang === "en") {
        if (typeof e.text !== "string" || e.text.length > 360 || !/[a-z0-9]/i.test(e.text))
          throw Error("Expected English text");
      } else if (
        typeof e.text !== "string" ||
        e.text.length > 360 ||
        !/^[ぁ-ゖァ-ヶー\s、。,!?・.'’]+$/u.test(e.text.normalize("NFKC")) ||
        !/[ぁ-ゖ]/u.test(wording(e.text))
      )
        throw Error("台詞をかなで指定してください");
      return {
        ...s,
        stage: "ready",
        endings: {},
        delivery: {},
        intonation: {},
        text: e.text,
        lang,
        want: bounded(e.want ?? 1),
        doubt: bounded(e.doubt ?? 0),
        arousal: bounded(e.arousal ?? 0),
        valence: bounded(e.valence ?? 0, -1),
        focus: e.focus == null ? null : integer(e.focus),
        due: 0,
        repair: 0,
        tries: 0,
      };
    }
    case "intonation": {
      // A one-shot direction in physical units. It is score data, not an
      // additional mental state. Reject conflicting instructions, in either order.
      fields(e, ["type", "group", "movement"]);
      if (!s.text) throw Error("台詞を先に指定してください");
      const group = integer(e.group, 0, 359);
      const intonation = { ...s.intonation };
      if (e.movement === null) delete intonation[group];
      else {
        if (Object.hasOwn(s.endings, group) || s.delivery[group])
          throw Error("同じ節の語尾と高さ・強さの指定を先に解除してください");
        const keys = ["height", "level", "slope", "bow"];
        fields(e.movement, keys);
        const row = {};
        for (const k of keys) {
          const b = k === "level" ? 63 : 12 * Math.log2(850 / 70);
          row[k] = bounded(e.movement[k], -b, b);
        }
        intonation[group] = row;
      }
      return { ...s, intonation };
    }
    // A falling ending need not mean agreement or a negative outcome.
    case "ending": {
      fields(e, ["type", "group", "slope"]);
      if (!s.text || !Object.hasOwn(e, "slope")) throw Error("台詞と語尾の指定が必要です");
      const group = integer(e.group, 0, 359);
      const endings = { ...s.endings };
      if (e.slope === null) delete endings[group];
      else {
        if (s.intonation?.[group]) throw Error("同じ節の四つの動きを先に解除してください");
        endings[group] = bounded(e.slope, -1, 1);
      }
      return { ...s, endings };
    }
    // A phrase can be lower yet louder, independently of the reason for
    // speaking. Directions survive a preview and expire with a delivery.
    case "delivery": {
      fields(e, ["type", "group", "height", "level"]);
      const dims = ["height", "level"].filter((k) => Object.hasOwn(e, k));
      if (!s.text || !dims.length) throw Error("台詞と高さか強さの指定が必要です");
      const group = integer(e.group, 0, 359);
      const delivery = { ...s.delivery },
        here = { ...delivery[group] };
      for (const k of dims) {
        if (e[k] === null) delete here[k];
        else {
          if (s.intonation?.[group]) throw Error("同じ節の四つの動きを先に解除してください");
          here[k] = bounded(e[k], -1, 1);
        }
      }
      if (Object.keys(here).length) delivery[group] = here;
      else delete delivery[group];
      return { ...s, delivery };
    }
    case "feel": {
      fields(e, ["type", "arousal", "valence", "doubt"]);
      if (Object.keys(e).length < 2) throw Error("変える値を指定してください");
      const q = { ...s };
      for (const k of ["arousal", "valence", "doubt"])
        if (Object.hasOwn(e, k)) q[k] = bounded(e[k], k === "valence" ? -1 : 0);
      return q;
    }
    case "busy":
    case "free":
      fields(e, ["type"]);
      return { ...s, busy: e.type === "busy" };
    case "orient":
      fields(e, ["type", "strength", "turn"]);
      return { ...s, contact: join(s.contact, bounded(e.strength ?? 1)) };
    case "ask":
    case "notice": {
      fields(e, ["type", "strength", "focus", "turn"]);
      active(s);
      if (!s.tries && !s.repair) throw Error("先に一声出してください");
      const r = bounded(e.strength ?? 1);
      if (!r) return s;
      return {
        ...s,
        stage: "ready",
        tries: 0,
        repair: join(s.repair, r),
        due: 0,
        focus: e.focus == null ? null : integer(e.focus),
        contact: e.type === "ask" ? 1 : s.contact,
      };
    }
    case "ack":
    case "cancel": {
      fields(e, ["type", "turn"]);
      active(s);
      if (e.type === "ack" && !s.tries && !s.repair) throw Error("受領する発話がありません");
      return {
        ...s,
        stage: e.type === "ack" ? "settled" : "cancelled",
        endings: {},
        delivery: {},
        intonation: {},
        want: 0,
        doubt: 0,
        due: 0,
        repair: 0,
        contact: e.type === "ack" ? 1 : s.contact,
        focus: null,
      };
    }
    default:
      throw Error("不明な出来事  " + e.type);
  }
}

export function decision(s) {
  if (s.stage === "idle" || s.stage === "settled" || s.stage === "cancelled") return s.stage;
  if (s.busy) return "yield";
  if (s.stage === "await") {
    // Silence is not evidence of an error. Permit only one unsolicited retry.
    if (!s.want || s.tries >= 2) return "hold";
    if (s.due < 0.5 - 1e-12) return "wait";
  }
  return s.load > 0.5 + 1e-12 ? "rest" : "speak";
}

// Earliest integer millisecond at which a try could speak, if no new
// event intervenes. Waiting for the floor, or for a new reason to speak,
// has no clock deadline. The two timers run simultaneously.
export function horizon(s, c) {
  const action = decision(s);
  if (action === "speak") return { action, ms: 0, responseMs: 0, recoveryMs: 0 };
  if (action !== "rest" && action !== "wait") return { action, ms: null, responseMs: null, recoveryMs: null };
  const responseMs = s.stage === "await" && s.due < 0.5 ? c.response * Math.log2(2 * (1 - s.due)) : 0;
  const recoveryMs = s.load > 0.5 ? c.recovery * Math.log2(2 * s.load) : 0;
  // Retain the threshold tolerance in decision even at integer boundaries.
  const t = Math.floor(Math.max(responseMs, recoveryMs));
  const ms = decision(elapse(s, t, c, false, true)) === "speak" ? t : t + 1;
  return { action, ms, responseMs, recoveryMs };
}

// Signed lengths: a positive number of ms for an articulated span, negative
// for a pause. A read or preview must not count as a delivered utterance.
function commit(s, spans, c) {
  if (!Array.isArray(spans) || !spans.length || !spans.some((x) => x > 0)) throw Error("発声時間が必要です");
  let q = s;
  for (const ms of spans) {
    if (!Number.isFinite(ms) || ms === 0 || Math.abs(ms) > 60000) throw Error("区間の長さが不正です");
    q = elapse(q, Math.abs(ms), c, ms > 0, false);
  }
  return {
    ...q,
    last: wording(s.text, s.lang),
    echo: 1,
    stage: "await",
    endings: {},
    delivery: {},
    intonation: {},
    tries: s.tries + 1,
    turn: s.turn + 1,
    repair: 0,
    due: 0,
    focus: null,
  };
}

// A monoid action with output. The supplied planner must be pure. A real
// player may use a two-phase approach: probe, then try on confirmed delivery.
export function step(s, e, c, plan) {
  if (!e || typeof e.type !== "string") throw Error("出来事に type が必要です");
  if (Object.hasOwn(e, "turn") && integer(e.turn) !== s.turn) throw Error("以前の発話への返事です");
  if (e.type !== "try" && e.type !== "probe") {
    const next = change(s, e, c);
    return { state: next, action: e.type };
  }
  fields(e, ["type"]);
  const d = decision(s);
  const preview = e.type === "probe";
  if (!s.text || (!preview && d !== "speak")) return { state: s, action: d };
  const output = plan(s);
  return { state: preview ? s : commit(s, output.spans, c), action: preview ? "probe" : "say", output };
}
export function run(events, c, plan, initial = fresh()) {
  if (!Array.isArray(events)) throw Error("出来事の配列が必要です");
  let state = initial;
  const log = [];
  for (const event of events) {
    const result = step(state, event, c, plan);
    log.push({ event, before: state, ...result });
    state = result.state;
  }
  return { state, log };
}

// Unitless commands. Strengths in semitones, dB and log-duration come
// separately. The two reductions (familiarity and effort) need not coincide.
export function drives(s) {
  const repeat = wording(s.text, s.lang) === s.last ? s.echo : 0;
  const reach = s.want * (1 - s.contact);
  const seek = s.want * join(s.doubt, s.due);
  const push = join(s.arousal, reach);
  return {
    repeat,
    reach,
    seek,
    push,
    height: push - s.load,
    level: push - join(s.load, repeat),
    length: seek - repeat * (1 - seek),
    slope: seek,
    bow: s.valence,
    repair: s.repair,
    focus: s.focus,
  };
}
