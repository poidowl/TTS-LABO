// One author-directed response. The scene describes why the speaker answers.
// Nothing here infers the listener's feelings or a pitch from a recording.
import { fresh, appraise, drives } from "../../akina/neon/mind.mjs";
import { generate } from "../../akina/neon/algebra.mjs";
import { contour } from "../../akina/neon/direction.mjs";
import { articulate } from "../english/instrument.mjs";
import { useEnglishLaws } from "../english/laws.mjs";
import { planEnglish } from "../english/prosody.mjs";
import { japaneseModel } from "./japanese.mjs";
import { balance } from "../fluency/balance.mjs";
import { encode132 } from "../algebra/fs01.mjs";
import sparkless from "../on_air/sparkless.cjs";

export const scenes = Object.freeze({
  daily:     Object.freeze({ expected: 0.94, value: 0.55, doubt: 0, load: 0 }),
  reunion:   Object.freeze({ expected: 0.03, value: 1, doubt: 0, load: 0 }),
  suspicion: Object.freeze({ expected: 0.72, value: -0.45, doubt: 1, load: 0 }),
  sleepy:    Object.freeze({ expected: 0.92, value: 0.32, doubt: 0, load: 1 }),
});

function unit(x, name, lo = 0) {
  if (!Number.isFinite(x) || x < lo || x > 1) throw RangeError(name + " out of range");
  return x;
}

// Interpolate the circumstances before appraising the event. Render one voice.
export function blendScenes(from, to, amount) {
  unit(amount, "amount");
  if (![from, to].every(id => Object.hasOwn(scenes, id))) throw Error("Unknown scene");
  if (amount === 0 || amount === 1) return { ...scenes[amount ? to : from] };
  return Object.fromEntries(Object.keys(scenes[from]).map(key =>
    [key, mix(scenes[from][key], scenes[to][key], amount)]));
}

function direction(text, scene, overrides, reply) {
  if (!Object.hasOwn(scenes, scene)) throw Error("Unknown scene " + scene);
  if (!overrides || Array.isArray(overrides) || typeof overrides !== "object") throw Error("Invalid state");
  const args = { ...scenes[scene] };
  for (const [key, x] of Object.entries(overrides)) {
    if (!Object.hasOwn(args, key)) throw Error("Unknown direction " + key);
    args[key] = unit(x, key, key === "value" ? -1 : 0);
  }
  // A known interlocutor is already in reach. The arrival is observed.
  const { expected, value, doubt, load } = args;
  const outcome = appraise({ type: "result", text, expected, won: true, value });
  const speaker = { ...fresh(), ...outcome, contact: 1, doubt, load };
  if (reply) {
    if (reply.text !== text) throw Error("Reply text differs from the current intent");
    speaker.lang = reply.lang;
    speaker.last = reply.last;
    for (const key of ["echo", "contact", "repair", "due", "want"]) speaker[key] = unit(reply[key], key);
  }
  const d = drives(speaker);
  return { ...args, drives: d };
}

let publicModel;
function plan(text, lang, english) {
  if (lang === "ja") {
    const { frames, events } = generate(text, publicModel ??= japaneseModel());
    return { frames, guessed: [], phones: events.map(e => ({
      lo: e.lo, hi: e.hi, phone: e.spelling ?? e.symbol, kana: e.kana,
      silent: e.group < 0, vowel: ["a","i","u","e","o"].includes(e.spelling),
    })) };
  }
  if (lang !== "en") throw Error("Language must be ja or en");
  const { events, words } = planEnglish(text, english);
  const frames = articulate(events, english);
  if (english.laws !== undefined) useEnglishLaws(events, frames, english.laws);
  return {
    frames,
    guessed: words.filter(w => w.source === "guess").map(w => w.word),
    phones: events.map(e => ({
      lo: e.lo, hi: e.hi, phone: e.phone, word: words[e.wordIndex]?.word,
      silent: e.phone === "SIL", vowel: Number.isInteger(e.stress),
    })),
  };
}

const clip = (x, a, b) => Math.max(a, Math.min(x, b));
function ease(t) {
  const x = clip(t, 0, 1);
  return x * x * (3 - 2 * x);
}
const mix = (a, b, u) => a + (b - a) * u;

// Warp only a vowel's own rows, preserving both boundaries. Even the
// shortest stop, closure, consonant release or rest is copied in full.
function resample(frames, phone, i, count) {
  const n = phone.hi - phone.lo;
  if (n === count) return frames[phone.lo + i];
  const t = i * (n - 1) / (count - 1);
  const k = Math.floor(t), a = frames[phone.lo + k], u = t - k;
  if (!u) return a;
  const b = frames[phone.lo + k + 1];
  return {
    hz: a.hz * (b.hz / a.hz) ** u,
    row: a.row.map((v, j) => mix(v, b.row[j], u)),
  };
}

// "Catch" at the start of the reply, then release. A question turns
// up only at the last nucleus. Units here are authored semitones and dB.
function gesture(t, turn, d, load) {
  const lift = ease((t - 0.025) / 0.27) * (1 - ease((t - 0.32) / 0.6));
  const welcome = d.push * Math.max(0, d.bow);
  const answer = ease((t - turn) / (1 - turn));
  const st = contour(t, 1.8 * d.height - 3.4 * d.seek, -2.3 * load, 1.7 * d.bow)
    + 5.6 * welcome * lift + 11 * d.slope * answer - 1.3 * load * t;
  const db = 1.2 * d.level + welcome * (1.8 * lift - 2.6 * t)
    - load * (1 + 4 * t) + d.seek * (2.4 * answer - 0.9);
  // A familiar repetition contracts. An explicit repair can
  // reverse that tendency without regenerating consonant attacks.
  const familiar = d.repeat * (1 - d.repair);
  return {
    st: st + (3.1 * d.repair - 1.7 * familiar) * lift,
    db: db + 2.4 * d.repair - 1.9 * familiar,
  };
}

export function score(text, options = {}) {
  const { lang = "ja", scene = "daily", intensity = 1, state = {}, english = {} } = options;
  unit(intensity, "intensity");
  if (options.fluent !== undefined && typeof options.fluent !== "boolean") throw Error("Expected boolean fluent");
  if (typeof text !== "string" || !text.trim() || text.length > 180)
    throw Error("台詞を180文字以内で入力してください");
  const context = direction(text, scene, state, options.reply);
  const { drives: d, load } = context;
  const base = plan(text, lang, english);
  const speech = base.phones.filter(p => !p.silent);
  if (!speech.length) throw Error("台詞を入力してください");
  const first = speech.find(p => p.vowel), last = speech.findLast(p => p.vowel);
  const welcome = d.push * Math.max(0, d.bow);
  const emphasis = d.repair + (1 - d.repair) * Math.max(0, d.length);
  const duration = 0.55 * load + 0.48 * d.repair - 0.19 * d.repeat * (1 - d.repair);
  const delay = Math.round(intensity * (14 * welcome + 26 * d.seek + 13 * load));
  const frames = Array(delay).fill(null);
  const events = [];
  for (const p of base.phones) {
    const n = p.hi - p.lo, lo = frames.length;
    const stretch = duration + (p === first ? 0.43 * welcome : -0.17 * welcome)
      + (p === last ? 0.8 * welcome + 0.6 * emphasis + 0.24 * load : 0);
    const count = p.vowel && intensity > 0 ? Math.max(2, Math.round(n * (1 + intensity * stretch))) : n;
    for (let j = 0; j < count; j++) frames.push(resample(base.frames, p, j, count));
    events.push({ ...p, lo, hi: frames.length, originalHops: n });
  }
  const start = events.find(e => !e.silent).lo;
  const end = events.findLast(e => !e.silent).hi;
  const nucleus = events.findLast(e => e.vowel);
  // Finish the lift during the last vowel, even before an unvoiced coda.
  const span = Math.max(1, (nucleus?.hi ?? end) - start - 1);
  const turn = clip(((nucleus?.lo ?? start) - start) / span - 0.08, 0.53, 0.81);
  const limited = [];
  for (let i = start; i < end && intensity > 0; i++) {
    const f = frames[i];
    if (!f) continue;
    const { st, db } = gesture(Math.min(1, (i - start) / span), turn, d, load);
    const raw = f.hz * 2 ** (intensity * st / 12);
    const hz = clip(raw, 70, 850), row = f.row.slice();
    if (raw !== hz) limited.push(i);
    row[140] += intensity * db;
    frames[i] = { hz, row };
  }
  const trace = {
    text, lang, scene, intensity, context, events, guessed: base.guessed, limited,
    hopMs: 10, delayMs: 10 * delay, onsetMs: 10 * start, speechMs: 10 * (end - start),
    pitchHz: frames.map(f => f?.hz ?? null),
    levelDb: frames.map(f => f?.row[140] ?? null),
  };
  if (options.fluent) {
    const adjusted = balance(frames, events);
    trace.fluency = adjusted.joins;
    return { trace, frames: adjusted.frames };
  }
  return { trace, frames };
}

export function renderScore({ frames, trace }) {
  const fs01 = encode132(frames);
  const audio = sparkless(fs01, { glottalDepth: 0, plosiveGuard: false, residualScale: 1 });
  let peak = 0;
  for (const x of audio) peak = Math.max(peak, Math.abs(x));
  if (!(peak > 0 && peak < 1)) throw Error("Invalid output level " + peak);
  return { audio, fs01, trace: { ...trace, peak, sampleRate: 48000, samples: audio.length } };
}

export function perform(text, options) {
  return renderScore(score(text, options));
}
