// Compile an observed reading into AKINA events, never execute a speaker's kana.
// Only this fixed program is code. カ in a reading is data, not YAMATO's M.
import { runYamato } from "../cognition/yamato.mjs";
import { fresh, step } from "../../akina/neon/mind.mjs";
import { direct, timebase } from "../../akina/neon/direction.mjs";

const program = "イワレテ ミレ ミレ バ「シ「カク」」「シ「ミオクル」」";
// 1: licensed stem, ka, object particle. 2: pause, ellipsis, continuation.
// Score directions are authored choices. No psychological inference.
const forms = [
  { id: "トウ",   bits: [1, 1, 0], end: 1 },
  { id: "ツナグ", bits: [1, 1, 1], end: 0.5 },
  { id: "オク",   bits: [1, 0, 0], end: -0.5 },
  { id: "ワタス", bits: [2, 0, 1], end: 0.5 },
  { id: "タメル", bits: [2, 1, 1], end: 0.5, arc: -1 },
  { id: "ヨイン", bits: [2, 1, 0], end: -0.5, arc: 1 },
];
const candidates = forms.map(({ id, bits }) => ({ id, fn: ([i]) => [bits[i]] }));

// Keep the first experiment small. No blanket rule for final カ or デス.
// Limit カオ to a known embedded construction, not e.g. カオ 'face'.
const settled = /(?:デキタ|デキマシタ|キマリマシタ|カンセ[イー]デス)$/u;
const prompt = /(?:ド[ウー](?:デス|デシタ|ナル)|イケル|デキル|デショ[ウー]|ド[ウー]ナルンヤロ[ウー]?)$/u;
const topic = /(?:ナニ|ナン)ガデキタラカンセ[イー]$/u;

export function readContrast(kana, boundary, follows = false) {
  const object = /カ[ヲオ]$/u.test(kana);
  const ka = object || kana.endsWith("カ");
  const stem = kana.slice(0, kana.length - (object ? 2 : ka ? 1 : 0));
  const edge = boundary.trim();
  const terminal = (boundary === "" && !follows) || /^[。.]$/u.test(edge);
  const comma = /^[、,，]$/u.test(edge);
  const allowed = object
    ? comma && (topic.test(stem) || /^ド[ウー]ナル$/u.test(stem))
    : terminal && (settled.test(stem) || (ka && prompt.test(stem)));
  if (allowed) return [1, Number(ka), Number(object)];
  // A stop closes the sentence even when another sentence follows.
  // An unresolved カ, a question or a cut-off comma is not a delivery cue.
  if (ka) return [0, 1, Number(object)];
  if (comma && follows) return [2, 0, 1];
  if (/^…+[。.]?$/u.test(edge)) return [2, 1, Number(follows && edge.endsWith("…"))];
  return [0, Number(ka), Number(object)];
}

// A missing cue stays unknown. Never choose the first surviving form on a tie.
export function resolveContrast(bits) {
  const { result, decided, output, observations } = runYamato(program, {
    candidates, given: [{ x: [0], y: [bits[0]] }], pool: [[1], [2]],
    answer: ([i]) => bits[i] == null ? null : [bits[i]],
  });
  const form = decided && output[0] === "カク" && forms.find(f =>
    f.id === result.remaining[0] && f.bits.every((v, i) => bits[i] === v));
  return { id: form?.id ?? null, observed: observations.map(({ x }) => x[0]) };
}

// The same verified mora boundaries drive both the accent groups and subtitles.
export function writeAkina(text, marks, unit, notes, continues = false) {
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
    const bits = readContrast(kana, boundary, stop < marks.length || continues);
    if (!bits[0] || (bits[0] === 2 && stop - first < 2)) continue;
    const { id, observed } = resolveContrast(bits);
    if (!id || !unit.slope) continue;
    // One AKINA contour, no change to timing or gain. A linear ramp plus
    // 4t(1-t) * arc starts at zero and lands on end. Its Bezier control
    // points bound the whole motion, including the interior of an arc.
    const form = forms.find(f => f.id === id);
    const span = Math.min(unit.slope / 2, 2);
    const end = form.end * span;
    const arc = (form.arc ?? 0) * Math.min(unit.bow, span / 2);
    const control = end / 2 + 2 * arc;
    const low = Math.min(0, control, end), high = Math.max(0, control, end);
    const safe = notes.slice(first, stop).every(n => n.p.every(p =>
      220 * 2 ** ((p + low) / 12) > 70 && 220 * 2 ** ((p + high) / 12) < 850));
    if (!safe) continue;
    // contour uses x=12t-6 and the basis (14-x²)/25.
    const movement = { height: end / 2 + arc * 22 / 36, slope: end / 1.2, level: 0, bow: arc * 25 / 36 };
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
