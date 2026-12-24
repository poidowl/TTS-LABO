// One caller and one interlocutor per immutable session. All time is explicit.
// Only a definite acknowledgement to a first attempt is a latency observation.
import { clock, fresh, horizon, step } from "../../akina/neon/mind.mjs";
import { perform, scenes } from "../expression/perform.mjs";
import { readEnglish } from "../english/words.mjs";

const baseClock = clock(250, 800, 1800);
const between = (value, lo, hi) => {
  if (!Number.isFinite(value) || value < lo || value > hi) throw RangeError("Out of range");
  return value;
};
const bound = ms => Math.min(4000, Math.max(150, ms));

export function learnTempo(previousMs, observedMs, rate = 0.5) {
  between(previousMs, 150, 4000);
  between(observedMs, 0, Number.MAX_SAFE_INTEGER);
  between(rate, 0, 1);
  const sample = bound(observedMs);
  if (!rate || previousMs === sample) return previousMs;
  if (rate === 1) return sample;
  return bound(2 ** ((1 - rate) * Math.log2(previousMs) + rate * Math.log2(sample)));
}

export function session({ history = [], rate = 0.5, backoff = true, fluent = false } = {}) {
  between(rate, 0, 1);
  if (typeof fluent !== "boolean") throw Error("Expected boolean fluent");
  if (typeof backoff !== "boolean") throw Error("Expected boolean backoff");
  if (!Array.isArray(history) || history.length > 10000) throw Error("Invalid history");
  const responseMs = history.reduce((last, ms) => learnTempo(last, ms, rate), 800);
  return {
    mind: { ...fresh(), contact: 1 },
    scene: "daily", sleep: 0, rate, responseMs, observations: history.length,
    backoff, fluent, floorMs: 0, timeMs: 0, quietMs: 0, interrupted: false, retry: false, calledAgain: false,
  };
}

// Only the response clock adapts. E.g. arousal decay cannot leak the
// order of previous replies into the very first syllable of a fresh call.
export const deadline = x => Math.max(x.floorMs, x.responseMs);
const timers = x => ({ ...baseClock, response: deadline(x) });
export const next = x => horizon(x.mind, timers(x));

function spans(trace) {
  const parts = [];
  const put = ms => {
    if (!ms) return;
    if (Math.sign(parts.at(-1)) === Math.sign(ms) && Math.abs(parts.at(-1) + ms) <= 60000)
      parts[parts.length - 1] += ms;
    else parts.push(ms);
  };
  put(-trace.delayMs);
  for (const e of trace.events) put((e.silent ? -1 : 1) * (e.hi - e.lo) * trace.hopMs);
  return parts;
}

function voice(x, s) {
  const state = {
    expected: 1 - s.arousal,
    value: s.valence,
    doubt: s.doubt,
    // Authored sleepiness does not prevent speaking. Accumulated physical
    // effort can independently require a rest in mind.decision().
    load: x.sleep + (1 - x.sleep) * s.load,
  };
  const take = perform(s.text, { lang:s.lang, scene:x.scene, state, reply:s, fluent:x.fluent });
  const parts = spans(take.trace);
  return { ...take, spans:parts };
}

const keys = {
  begin: ["text", "scene", "lang", "want"],
  wait: ["ms"], ack: ["turn"], ask: ["turn"], cancel: ["turn"],
  try: [], probe: [], busy: [], free: [],
};
function validate(x, e) {
  if (!e || typeof e.type !== "string" || !Object.hasOwn(keys, e.type) ||
      Object.keys(e).some(k => k !== "type" && !keys[e.type].includes(k)))
    throw Error("Unknown event or field");
  if (keys[e.type].includes("turn") && (e.turn !== x.mind.turn || x.mind.stage !== "await"))
    throw Error("Reply needs the current outstanding turn");
  if (e.type === "wait" && !Number.isSafeInteger(e.ms)) throw Error("Use integer milliseconds");
}

// Use "probe" for a preview, "try" at delivery. A wait never initiates a
// second call itself: a host is free to continue listening past the horizon.
export function advance(x, event) {
  validate(x, event);
  const s = x.mind, y = { ...x };
  let command = event;
  if (event.type === "begin") {
    if (s.stage === "ready" || s.stage === "await") throw Error("Resolve the previous intent first");
    if (typeof event.text !== "string" || !event.text.trim() || event.text.length > 180)
      throw Error("Use a line of up to 180 characters");
    const { lang = "ja", scene, text, want = 1 } = event;
    if (lang !== "ja" && lang !== "en") throw Error("Unknown language");
    if (lang === "en") readEnglish(text);
    if (scene !== undefined && (typeof scene !== "string" || !Object.hasOwn(scenes,scene)))
      throw Error("Unknown scene");
    const cue = scenes[scene];
    // An unmarked new line inherits the last response's remaining affect.
    // A new direction resets that affect without erasing effort or familiarity.
    if (cue) {
      y.scene = scene;
      y.sleep = cue.load;
    }
    command = {
      type:"begin", text, lang, want, doubt:cue?.doubt ?? 0,
      arousal:cue ? 1 - cue.expected : s.arousal, valence:cue?.value ?? s.valence,
    };
    y.interrupted = false;
    y.retry = false;
    y.calledAgain = false;
  }
  const result = step(s, command, timers(x), m => voice(y,m));
  y.mind = result.state;
  let observation = null;
  if (event.type === "wait") {
    y.timeMs += event.ms;
    if (s.stage === "await" && !s.busy) y.quietMs += event.ms;
  }
  if (event.type === "busy" && s.stage === "await") y.interrupted = true;
  if (result.action === "say") {
    y.timeMs += result.output.spans.reduce((n, ms) => n + Math.abs(ms), 0);
    y.quietMs = 0;
    if (s.stage === "await") y.calledAgain = true;
    y.retry = x.retry || s.tries > 0 || s.repair > 0;
  }
  if (event.type === "ack" && !x.interrupted && !x.retry) {
    observation = x.quietMs;
    y.responseMs = learnTempo(x.responseMs, observation, x.rate);
    y.observations++;
  }
  // A reply following a retry cannot safely be matched to the original
  // request. Do not train on it. Give the next reply more room instead.
  // A clean sample can remove this grace period, including after a speedup.
  if (x.backoff && event.type === "ack" && !x.interrupted) {
    if (x.calledAgain) y.floorMs = bound(2 * deadline(x));
    else if (observation !== null && x.floorMs) {
      const observed = bound(observation);
      y.floorMs = observed > y.responseMs ? observed : 0;
    }
  }
  if (event.type === "ask") y.retry = true;
  if (event.type === "ack" || event.type === "cancel" || event.type === "ask") y.quietMs = 0;
  const state = event.type === "probe" ? x : y;
  return { state, action:result.action, take:result.output, observation, next:next(state) };
}

export function replay(events, initial = session()) {
  let state = initial;
  const log = [];
  for (const event of events) {
    const result = advance(state,event);
    log.push({ event, ...result });
    state = result.state;
  }
  return { state, log };
}
