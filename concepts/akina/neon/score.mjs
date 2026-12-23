// A writable AKINA front end for Neon's existing 8-byte gestures.
// The player needs no recording. A PLAY slice selects rows before synthesis,
// so the decoder's attack, phrase statistics and noise restart on the new score.
import {
  buildDm02Bytes, parseDm02Bytes, separateDm02, softClipC1, DM02_HOP,
  DM02_SR, DM02_HEADER_BYTES, DM02_ROW_BYTES, DM02_F0_MIN, DM02_F0_MAX,
  DM02_DRIVE_MIN, DM02_DRIVE_MAX, DM02_F1_MIN, DM02_F1_MAX,
  DM02_F2_MIN, DM02_F2_MAX, DM02_F3_MIN, DM02_F3_MAX,
} from "./codec.mjs";
import { resolveDemonDm02 } from "./resolver.mjs";
import { generate } from "./algebra.mjs";
import { fresh, step } from "./mind.mjs";
import { direct, timebase } from "./direction.mjs";

export const STEMS = Object.freeze([
  "vt_per", "vt_breath", "cloud_per", "cloud_noi", "air_noi", "vfric_rel", "unv_ola",
]);
export const HEADER = "AKINA NEON 1";
export const DEFAULT_SEED = 20260419;
const fields = ["f0", "driveDb", "f1", "f2", "f3", "nasal", "constr", "place"];
const bounds = [[DM02_F0_MIN, DM02_F0_MAX], [DM02_DRIVE_MIN, DM02_DRIVE_MAX],
  [DM02_F1_MIN, DM02_F1_MAX], [DM02_F2_MIN, DM02_F2_MAX], [DM02_F3_MIN, DM02_F3_MAX],
  [0, 1], [0, 1], [0, 1]];
const maxRows = 60000;

export function inspectScore(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > DM02_HEADER_BYTES + maxRows * DM02_ROW_BYTES)
    throw Error("Expected DM02 bytes, at most 600 seconds");
  const { rows, hop, sr } = parseDm02Bytes(bytes);
  if (!rows.length || hop !== DM02_HOP || sr !== DM02_SR ||
      bytes.length !== DM02_HEADER_BYTES + DM02_ROW_BYTES * rows.length)
    throw Error("Expected complete 48 kHz, 10 ms DM02");
  return rows;
}

export function extract(bytes) {
  const rows = inspectScore(bytes);
  if (!bytes.equals(buildDm02Bytes(rows))) throw Error("Non-canonical DM02 rows");
  return [HEADER, "# ROW " + fields.join(" ") + "  # index",
    ...rows.map((r, i) => r.driveDb === -96 ? "REST 1" :
      "ROW " + fields.map(k => r[k]).join(" ") + " # " + i),
    "PLAY 0 " + rows.length, ""].join("\n");
}

// Lower the *same* phone plan used by the editor and the station. There is
// no waveform analysis or second pitch decision here. Clamp before packing
// (the stock packer can otherwise fold an out-of-range pitch by an octave).
function lower(frames) {
  if (!frames.length || frames.length > maxRows) throw Error("Invalid plan length");
  const audit = { bounded: [], unvoiced: [], quiet: [] };
  const clamp = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x));
  const rows = frames.map((item, i) => {
    if (item === null) return { f0: 0, driveDb: -96 };
    const { row, hz } = item;
    if (!Number.isFinite(hz) || hz <= 0 || row.length !== 141 || !row.every(Number.isFinite))
      throw Error("Invalid acoustic state at frame " + i);
    if (row[140] <= DM02_DRIVE_MIN + 0.5) {
      audit.quiet.push(i);
      return { f0: 0, driveDb: -96 };
    }
    const f0 = row[129] < 0.5 ? clamp(hz, bounds[0]) : 0;
    const driveDb = Math.max(DM02_DRIVE_MIN + 1, clamp(row[140], bounds[1]));
    if (!f0) audit.unvoiced.push(i);
    const body = row.slice(134, 140).map((v, j) => clamp(v, bounds[j + 2]));
    if ((f0 && f0 !== hz) || driveDb !== row[140] || body.some((v, j) => v !== row[134 + j]))
      audit.bounded.push(i);
    const [f1, f2, f3, nasal, constr, place] = body;
    return { f0, driveDb, f1, f2, f3, nasal, constr, place };
  });
  return { rows, audit };
}

// Callers with an already directed phrase must not plan it a second time.
export function encode8(frames) {
  const { rows, audit } = lower(frames);
  const bytes = buildDm02Bytes(rows);
  // The offline lab records bounded gestures *before* 8-byte quantization.
  // Re-reading the packed score would lose the original clamp decision.
  return { bytes, score: extract(bytes), audit, rows };
}

export function instrument(dm, options) {
  return render(dm.bytes, DEFAULT_SEED, undefined, options);
}

// With no acting instruction a phrase uses only U/A/P. An explicit MIND
// describes one fresh turn. Multi-turn callers keep their own event history.
export function planUtterance(text, { model, unit }, params = {}, mind) {
  if (mind === undefined) return { score: generate(text, model, params) };
  if (!unit) throw Error("MIND requires matching units");
  const begin = { want: 0, ...mind, type: "begin", text };
  const state = step(fresh(), begin, timebase(unit)).state;
  return { score: direct(state, model, unit, "UP", false, params), state };
}

const controls = {
  U: ["speed", "fixed"],
  A: ["variants", "link"],
  P: ["direction", "offset", "contrast", "gain"],
  MIND: ["want", "doubt", "arousal", "valence", "focus"],
};
function instruction(cmd, args, target, bad) {
  if (!args.length) bad();
  for (const arg of args) {
    const [key, value, ...extra] = arg.split("=");
    if (extra.length || !value || !controls[cmd].includes(key) || Object.hasOwn(target, key)) bad();
    if (key === "direction") target[key] = value;
    else if (cmd === "A") {
      if (value !== "on" && value !== "off") bad();
      target[key] = value === "on";
    } else {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value))) bad();
      target[key] = Number(value);
    }
  }
}

// The source timeline is in 10 ms rows, before PLAY slices or repeats it.
// The trace is optional for callers that only need the compiled bytes.
export function compileScore(text, voice) {
  const lines = text.split(/\r?\n/).map(s => s.split("#")[0].trim()).filter(Boolean);
  if (lines.shift() !== HEADER) throw Error("Expected " + HEADER);
  const fitted = lines[0] === "UAP";
  if (fitted) lines.shift();
  if (fitted && !voice?.model) throw Error("UAP requires a rule table");
  if (!fitted && voice !== undefined) throw Error("Add UAP to bind the supplied rule table");
  const rows = [], played = [], phrases = [], play = [];
  let params = {}, mind;
  const pending = () => mind !== undefined || Object.keys(params).length > 0;
  for (const line of lines) {
    const [cmd, ...args] = line.split(/\s+/);
    const n = args.map(Number);
    const bad = () => { throw Error("Invalid instruction: " + line.slice(0, 100)); };
    if (fitted && Object.hasOwn(controls, cmd)) {
      if (played.length) bad();
      instruction(cmd, args, cmd === "MIND" ? (mind ??= {}) : params, bad);
      continue;
    }
    if (pending() && cmd !== "SAY") bad();
    if (cmd === "PLAY") {
      if (n.length !== 2 || !n.every(Number.isInteger) || n[0] < 0 ||
          n[1] <= n[0] || n[1] > rows.length || played.length + n[1] - n[0] > maxRows) bad();
      play.push({ from: n[0], to: n[1], at: played.length });
      for (let i = n[0]; i < n[1]; i++) played.push(rows[i]);
      continue;
    }
    if (played.length) bad();
    if (cmd === "ROW") {
      if (n.length !== fields.length || !n.every((x, i) => Number.isFinite(x) &&
          ((i === 0 && x === 0) || (x >= bounds[i][0] && x <= bounds[i][1])))) bad();
      if (!n[0] && n[1] <= DM02_DRIVE_MIN + 0.5) bad();
      rows.push(Object.fromEntries(fields.map((k, i) => [k, n[i]])));
    } else if (cmd === "REST") {
      if (n.length !== 1 || !Number.isInteger(n[0]) || n[0] < 1 || rows.length + n[0] > maxRows) bad();
      for (let i = 0; i < n[0]; i++) rows.push({ f0: 0, driveDb: -96 });
    } else if (cmd === "SAY") {
      if (!args.length) bad();
      if (fitted) {
        const kana = args.join(" ");
        const { score } = planUtterance(kana, voice, params, mind);
        const { rows: phrase, audit } = lower(score.frames);
        const start = rows.length;
        if (start + phrase.length > maxRows) bad();
        rows.push(...phrase);
        phrases.push({ start, end: rows.length, events: score.events, info: score.info, audit });
        params = {};
        mind = undefined;
        continue;
      }
      const kana = args.join("");
      if (!/^[ぁ-ゖァ-ヶーっ・、。，！？?!'’]+$/u.test(kana) || kana.length > 1000) bad();
      for (const row of inspectScore(resolveDemonDm02(kana))) rows.push(row);
    } else bad();
    if (rows.length > maxRows) bad();
  }
  if (!rows.length) throw Error("Empty score");
  if (pending()) throw Error("Missing SAY after controls");
  if (fitted && !phrases.length) throw Error("UAP requires SAY");
  if (!play.length) play.push({ from: 0, to: rows.length, at: 0 });
  return { bytes: buildDm02Bytes(played.length ? played : rows), phrases, play };
}

export function compile(text, voice) {
  return compileScore(text, voice).bytes;
}

export function render(bytes, seed = DEFAULT_SEED, length, { announcer = false } = {}) {
  const rows = inspectScore(bytes);
  const n = length ?? rows.length * DM02_HOP;
  if (!Number.isInteger(n) || Math.ceil(n / DM02_HOP) !== rows.length ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Length or seed");
  const { out, stems, clipSamples, preClipPeak } = separateDm02(bytes, { seed, announcer });
  const tracks = Object.fromEntries(STEMS.map(k => [k, stems[k].subarray(0, n)]));
  const three = new Float64Array(n), four = new Float64Array(n);
  for (const [i, key] of STEMS.entries()) {
    const sum = i < 3 ? three : four;
    for (let j = 0; j < n; j++) sum[j] += tracks[key][j];
  }
  let maxErrorAfterLimiter = 0;
  for (let j = 0; j < n; j++) {
    const d = Math.abs(softClipC1(three[j] + four[j]) - out[j]);
    if (!Number.isFinite(d)) throw Error("Non-finite decoder output");
    maxErrorAfterLimiter = Math.max(maxErrorAfterLimiter, d);
  }
  return { rows, tracks, full: out.subarray(0, n), three, four,
    audit: { preClipPeak, clipSamples, maxErrorAfterLimiter } };
}
