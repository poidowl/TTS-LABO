// The station, not the dialogue simulator, owns the text, channel and floor.
// Every mark comes from the same directed phone run as the sound.
import { expressVowels, vesselDb } from "./vowel-expression.mjs";
import { applyVocalTract } from "./vocal-tract.mjs";
import { writeAkina, directAkina, directMyna } from "./yamato-akina.mjs";
import { readNotes } from "./reading.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import { planUtterance, encode8 } from "../../akina/neon/score.mjs";

const separator = /^[、。，,.!?！？・… 　\t\r\n]$/u;
const kana = /^[ぁ-ゖァ-ヶー]$/u;
const kata = (s) => s.replace(/[ぁ-ゖ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
const isCore = (e) => ["a", "i", "u", "e", "o", "N", "cl"].includes(e.spelling);

function check(ok) {
  if (!ok) throw Error("Station reading or timing mismatch");
}

function fields(value, keys) {
  check(value && typeof value === "object" && !Array.isArray(value));
  check(Object.keys(value).every((k) => keys.includes(k)));
}

// Check boundaries against the actual source string as well as the station's
// independent mora array. Preserve UTF-8 byte offsets before folding punctuation.
export function source(text, moras) {
  check(typeof text === "string" && text.length > 0 && text.length <= 360);
  check(Array.isArray(moras) && moras.length > 0 && moras.length <= text.length);
  let pos = 0,
    byte = 0,
    group = 0,
    part = -1;
  const marks = [];
  while (pos < text.length) {
    const ch = text[pos];
    if (separator.test(ch)) {
      group = marks.length ? marks.at(-1).group + 1 : 0;
      byte += Buffer.byteLength(ch);
      pos++;
      continue;
    }
    const name = moras[marks.length];
    check(typeof name === "string" && name.length >= 1 && name.length <= 2);
    const slice = text.slice(pos, pos + name.length);
    check([...slice].every((x) => kana.test(x)) && kata(slice) === name);
    if (name === "ー") {
      const prev = marks.at(-1);
      check(prev && prev.group === group && !["ッ", "ン"].includes(prev.name));
    } else part++;
    const from = byte;
    byte += Buffer.byteLength(slice);
    pos += slice.length;
    marks.push({ name, from, to: byte, part, group });
  }
  check(marks.length === moras.length);
  return marks;
}

// In generate(), each hold appends U.centres[symbol] ticks to the
// context-dependent nucleus *before* rounding its total. direct() then
// stretches this single run. Project cumulative boundaries, never resample
// the sound or independently round and accumulate individual durations.
function nucleusCuts(e, U) {
  const n = e.hi - e.lo,
    before = e.baseHi - e.baseLo;
  check(Number.isInteger(e.long) && e.long >= 0 && n >= 2 * (e.long + 1));
  const centre = U.centres[e.symbol];
  check(Number.isInteger(centre) && centre >= 2);
  const first = before - e.long * centre;
  check(first >= 2);
  const cuts = [e.lo];
  for (let i = 0; i < e.long; i++) {
    const at = e.lo + Math.round(((first + i * centre) * n) / before);
    check(at >= cuts.at(-1) + 2);
    cuts.push(at);
  }
  check(e.hi >= cuts.at(-1) + 2);
  cuts.push(e.hi);
  return cuts;
}

function align(expected, score, U) {
  const marks = [],
    gaps = [];
  let cursor = 0,
    lead = null,
    part = 0;
  for (const e of score.events) {
    check(e.lo === cursor && Number.isInteger(e.hi) && e.hi > e.lo);
    cursor = e.hi;
    if (e.group < 0) {
      check(!lead && e.hi - e.lo === e.baseHi - e.baseLo);
      gaps.push([e.lo, e.hi]);
      continue;
    }
    const m = expected[marks.length];
    check(m && part === e.focusIndex && m.part === part && m.group === e.group && m.name === kata(e.kana));
    // A substitute can keep the same number of marks while losing a
    // consonant distinction. Reject the whole line before making a packet.
    if (e.symbol !== e.requested) throw Error("Missing exact phone in station voice");
    if (!isCore(e)) {
      check(e.hi - e.lo === e.baseHi - e.baseLo);
      if (lead) {
        const labial = e.spelling === "w" && ["k", "g"].includes(lead.spelling) && /^[クグ][ァィェォ]$/u.test(m.name);
        check((e.spelling === "y" || labial) && lead.hi === e.lo && lead.group === e.group);
        lead = { lo: lead.lo, hi: e.hi, group: lead.group };
      } else lead = e;
      continue;
    }
    if (e.spelling === "cl" || e.spelling === "N") {
      check(!lead && !e.long && m.name === (e.spelling === "cl" ? "ッ" : "ン"));
      if (e.spelling === "cl") check(e.hi - e.lo === e.baseHi - e.baseLo);
    }
    if (lead) check(lead.hi === e.lo && lead.group === e.group);
    const cuts = nucleusCuts(e, U);
    for (let j = 0; j <= e.long; j++) {
      const mark = expected[marks.length];
      check(mark && mark.part === part && mark.group === e.group && (j === 0 || mark.name === "ー"));
      const cEnd = cuts[j],
        end = cuts[j + 1];
      const start = j === 0 && lead ? lead.lo : cEnd;
      const centre = cEnd + Math.floor((end - cEnd) / 2);
      check(start <= cEnd && cEnd < centre && centre < end);
      if (marks.length) {
        const prev = marks.at(-1);
        check(prev.group === mark.group ? prev.end === start : prev.end < start);
      }
      marks.push({ ...mark, start, cEnd, centre, end });
    }
    part++;
    lead = null;
  }
  check(!lead && marks.length === expected.length && cursor === score.frames.length);
  check(part === score.names.length && gaps.length === marks.at(-1).group + 2);
  return { marks, gaps };
}

// The pooled phone includes voicing carried in from a preceding vowel. At a
// known silent boundary use the same phone's friction, on the same clock.
// The 7 samples of A.targets run from 5% to 95% in 15-point steps.
function friction(score, A) {
  const fricativeFrames = new Set();
  for (const e of score.events) {
    const { symbol, prev, lo, hi } = e;
    const initialSh = prev === "#" && symbol === "sh";
    if (!initialSh && !(prev === "#" && symbol === "s") && !(prev === "cl" && symbol === "sh")) continue;
    if (symbol !== e.requested || !(A.pairs?.[prev + "|" + symbol] > 0)) continue;
    const target = A.targets[symbol];
    // Require an aperiodic centre in this voice. Never borrow another phone.
    if (!target[3].slice(129, 134).every((x) => x >= 0.9999)) continue;
    for (let i = lo; i < hi; i++) {
      const p = (i - lo + 0.5) / (hi - lo);
      // The onset fit is exploratory. Initial sh starts
      // at full friction. The other two contexts keep a rising edge. Rejoin
      // the ordinary phone trajectory at its midpoint without a time cut.
      const phase = p >= 0.5 ? p : initialSh ? 0.5 : Math.min(p + 0.2, 0.5);
      const x = Math.min(6, Math.max(0, (phase - 0.05) / 0.15));
      const j = Math.min(5, Math.floor(x));
      const frame = score.frames[i], row = frame.row.slice();
      for (let k = 0; k < 129; k++) {
        const a = target[j][k];
        row[k] = a + (target[j + 1][k] - a) * (x - j);
      }
      // Reallocate the existing power budget to the residual before encoding.
      // Preserve height, level and the phase advance into the vowel.
      row.fill(1, 129, 134);
      score.frames[i] = { ...frame, row };
      fricativeFrames.add(i);
    }
  }
  return fricativeFrames;
}

export function planLine(request, { model, unit }, format = "fs01", continues = false) {
  fields(request, ["text", "moras", "direction", "myna"]);
  const { text, moras, direction = {} } = request;
  const expected = source(text, moras);
  fields(direction, ["want", "doubt", "arousal", "valence", "focus"]);
  for (const x of Object.values(direction)) check(Number.isFinite(x));
  let focus = null;
  if (Object.hasOwn(direction, "focus")) {
    const m = expected[direction.focus];
    check(Number.isInteger(direction.focus) && m && !["ッ", "ー"].includes(m.name));
    focus = m.part;
  }
  // An explicit profile is bound to the approved private laws. Never
  // mutate the loaded model or accept notes via a station request.
  const annotated = Object.hasOwn(model, "moraPlan");
  const reaction = Object.hasOwn(request, "myna");
  if (reaction) {
    check(annotated && format === "fs01" && !Object.hasOwn(request, "direction"));
    const keys = ["guess", "actual", "count", "seen"];
    fields(request.myna, keys);
    check(keys.every(k => Object.hasOwn(request.myna, k) && Number.isSafeInteger(request.myna[k])));
    const { guess, actual, count, seen } = request.myna;
    check(guess >= 1 && guess <= 12 && actual >= 1 && actual <= 12 && count >= 2 && count <= seen);
  }
  let vessel;
  if (Object.hasOwn(model, "vesselResidual")) {
    check(annotated && format === "fs01");
    vessel = vesselDb(model.vesselResidual);
  }
  if (annotated) {
    check(format === "fs01");
    model = { ...model, moraNotes: readNotes(text, moras, model.moraPlan) };
  }
  const reading = text.replaceAll("…", "。");
  const voice = { model, unit };
  const decisions = annotated && !reaction && !Object.hasOwn(request, "direction")
    ? writeAkina(text, expected, unit, model.moraNotes, continues) : [];
  const { score, state } = reaction
    ? directMyna(reading, voice, request.myna)
    : decisions.length
      ? directAkina(reading, voice, decisions)
      : planUtterance(reading, voice, { station: true }, { ...direction, focus });
  if (!score.events.some((e) => isCore(e) && e.spelling !== "cl")) throw Error("No vocal nucleus");
  let fricativeFrames = format === "fs01" && !annotated ? friction(score, model.A) : undefined;
  if (annotated && format === "fs01") {
    expressVowels(score, state, unit, vessel);
    fricativeFrames = applyVocalTract(score, model.A);
  }
  return { expected, score, state, fricativeFrames };
}

export function compileLine(request, voice, format = "fs01", continues = false) {
  const { expected, score, state, fricativeFrames } = planLine(request, voice, format, continues);
  const { marks, gaps } = align(expected, score, voice.model.U);
  if (format === "dm02") {
    const { bytes: dm02, audit } = encode8(score.frames);
    return { dm02, audit, marks, gaps, score, state };
  }
  if (format !== "fs01") throw Error("Unknown station format");
  const fs01 = Buffer.from(encode132(score.frames));
  return { fs01, marks, gaps, score, state, fricativeFrames };
}
