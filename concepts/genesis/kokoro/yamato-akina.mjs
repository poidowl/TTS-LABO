// Compile an observed reading into AKINA events, never execute a speaker's kana.
// Only this fixed program is code. カ in a reading is data, not YAMATO's M.
import { runYamato } from "../cognition/yamato.mjs";
import { fresh, step } from "../../akina/neon/mind.mjs";
import { direct, timebase } from "../../akina/neon/direction.mjs";

const program = "イワレテ ミレ ミレ バ「シ「カク」」「シ「ミオクル」」";
// Observable contrasts: licensed stem, ka, object particle. The last column
// is an authored performance choice, not an estimate of the speaker's mind.
const forms = [
  { id: "トウ",   bits: [1, 1, 0], end: 1 },
  { id: "ツナグ", bits: [1, 1, 1], end: 0.5 },
  { id: "オク",   bits: [1, 0, 0], end: -0.5 },
];
const candidates = forms.map(({ id, bits }) => ({ id, fn: ([i]) => [bits[i]] }));

// Keep the first experiment small. No blanket rule for final カ or デス.
// Limit カオ to a known embedded construction, not e.g. カオ 'face'.
const settled = /(?:デキタ|デキマシタ|キマリマシタ|カンセ[イー]デス)$/u;
const prompt = /(?:ド[ウー](?:デス|デシタ|ナル)|イケル|デキル|デショ[ウー]|ド[ウー]ナルンヤロ[ウー]?)$/u;
const topic = /(?:ナニ|ナン)ガデキタラカンセ[イー]$/u;

export function readContrast(kana, boundary) {
  const object = /カ[ヲオ]$/u.test(kana);
  const ka = object || kana.endsWith("カ");
  const stem = kana.slice(0, kana.length - (object ? 2 : ka ? 1 : 0));
  const terminal = boundary === "" || /^[。.]$/u.test(boundary.trim());
  const allowed = object
    ? /^[、,，]$/u.test(boundary.trim()) && (topic.test(stem) || /^ド[ウー]ナル$/u.test(stem))
    : terminal && (settled.test(stem) || (ka && prompt.test(stem)));
  return [Number(allowed), Number(ka), Number(object)];
}

// A missing cue stays unknown. Never choose the first surviving form on a tie.
export function resolveContrast(bits) {
  const { result, decided, output, observations } = runYamato(program, {
    candidates, given: [{ x: [0], y: [bits[0]] }], pool: [[1], [2]],
    answer: ([i]) => bits[i] == null ? null : [bits[i]],
  });
  const form = decided && output[0] === "カク" && forms.find(f =>
    f.id === result.remaining[0] && f.bits.every((v, i) => bits[i] == null || bits[i] === v));
  return { id: form?.id ?? null, observed: observations.map(({ x }) => x[0]) };
}

// The same verified mora boundaries drive both the accent groups and subtitles.
export function writeAkina(text, marks, unit, notes) {
  const bytes = Buffer.from(text);
  const decisions = [];
  for (let start = 0; start < marks.length;) {
    const { group } = marks[start];
    let stop = start + 1;
    while (marks[stop]?.group === group) stop++;
    const kana = marks.slice(start, stop).map(m => m.name).join("");
    const boundary = bytes.toString("utf8", marks[stop - 1].to, marks[stop]?.from ?? bytes.length);
    const first = start;
    start = stop;
    const bits = readContrast(kana, boundary);
    if (!bits[0]) continue;
    const { id, observed } = resolveContrast(bits);
    if (!id || !unit.slope) continue;
    // AKINA contour(t) = height + slope * (1.2t - .6) when bow is zero.
    // Start at zero and cap the endpoint at half of questionTail's 4 st.
    const end = forms.find(f => f.id === id).end * Math.min(unit.slope / 2, 2);
    // applyPitch interpolates between these knots in semitones. Keep the
    // original score if the entire ramp would not fit AKINA's 70..850 Hz.
    const safe = notes.slice(first, stop).every(n => n.p.every(p =>
      220 * 2 ** ((p + Math.min(0, end)) / 12) > 70 &&
      220 * 2 ** ((p + Math.max(0, end)) / 12) < 850));
    if (!safe) continue;
    const movement = { height: end / 2, slope: end / 1.2, level: 0, bow: 0 };
    decisions.push({ id, bits, observed, event: { type: "intonation", group, movement } });
  }
  return decisions;
}

// Same AKINA begin/direct as planUtterance. No try, feedback or second speaker.
export function directAkina(text, { model, unit }, decisions) {
  const clock = timebase(unit);
  let state = step(fresh(), { type: "begin", want: 0, text }, clock).state;
  for (const { event } of decisions) state = step(state, event, clock).state;
  const score = direct(state, model, unit, "UP", false, { station: true });
  score.info.yamato = { program, decisions };
  return { score, state };
}

// The station owns the wording and supplies the prediction made before
// observing the outcome. No keyword lookup or state shared between lines.
export function directMyna(text, { model, unit }, { guess, actual, count, seen }) {
  const won = guess === actual, expected = count / seen;
  const { state } = step(fresh(), {
    type: "result", text, expected, won, want: 0, value: won ? 1 : -1,
  }, timebase(unit));
  const score = direct(state, model, unit, "P", false, { station: true });
  const reaction = { won, expected, scoopSt: 0 };
  score.info.myna = reaction;
  // Borrow only the N_SCOOP curve from 2058232. Keep the station's clock
  // and the existing questionTail. No second rise or shift on a consonant.
  const last = score.events.findLast(e => e.group >= 0);
  if (!won && !/[?？]/u.test(text) && last && ["a", "i", "u", "e", "o"].includes(last.symbol)) {
    const budget = Math.min(unit.slope / 2, 2) * state.arousal;
    const tail = score.frames.slice(last.lo, last.hi);
    const shifts = tail.map((_, i) => {
      const u = (i + 0.5) / tail.length;
      return budget * Math.max(0, (u - 0.12) / 0.88) ** 2.2;
    });
    if (tail.every((frame, i) => frame.hz * 2 ** (shifts[i] / 12) <= 850)) {
      reaction.scoopSt = budget;
      tail.forEach((frame, i) => {
        frame.shift += shifts[i];
        frame.hz *= 2 ** (shifts[i] / 12);
      });
    }
  }
  return { score, state };
}
