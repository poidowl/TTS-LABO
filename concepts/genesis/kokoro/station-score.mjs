// The station, not the dialogue simulator, owns the text, channel and floor.
// Every mark comes from the same directed phone run as the sound.
import { performanceVoice } from "./performance.mjs";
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
function source(text, moras) {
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

export function planLine(request, { model, unit }) {
  fields(request, ["text", "moras", "direction"]);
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
  const { score, state } = planUtterance(
    text.replaceAll("…", "。"), { model, unit }, { station: true }, { ...direction, focus },
  );
  if (!score.events.some((e) => isCore(e) && e.spelling !== "cl")) throw Error("No vocal nucleus");
  return { expected, score, state };
}

export function compileLine(request, voice, format = "fs01") {
  if (format === "dm02") voice = performanceVoice();
  const { expected, score, state } = planLine(request, voice);
  const { marks, gaps } = align(expected, score, voice.model.U);
  if (format === "dm02") {
    const { bytes: dm02, audit } = encode8(score.frames);
    return { dm02, audit, marks, gaps, score, state };
  }
  if (format !== "fs01") throw Error("Unknown station format");
  const fs01 = Buffer.from(encode132(score.frames));
  return { fs01, marks, gaps, score, state };
}
