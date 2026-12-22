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

export function compile(text) {
  const lines = text.split(/\r?\n/).map(s => s.split("#")[0].trim()).filter(Boolean);
  if (lines.shift() !== HEADER) throw Error("Expected " + HEADER);
  const rows = [], played = [];
  for (const line of lines) {
    const [cmd, ...args] = line.split(/\s+/);
    const n = args.map(Number);
    const bad = () => { throw Error("Invalid instruction: " + line.slice(0, 100)); };
    if (cmd === "PLAY") {
      if (n.length !== 2 || !n.every(Number.isInteger) || n[0] < 0 ||
          n[1] <= n[0] || n[1] > rows.length || played.length + n[1] - n[0] > maxRows) bad();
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
      const kana = args.join("");
      if (!/^[ぁ-ゖァ-ヶーっ・、。，！？?!'’]+$/u.test(kana) || kana.length > 1000) bad();
      for (const row of inspectScore(resolveDemonDm02(kana))) rows.push(row);
    } else bad();
    if (rows.length > maxRows) bad();
  }
  if (!rows.length) throw Error("Empty score");
  return buildDm02Bytes(played.length ? played : rows);
}

export function render(bytes, seed = DEFAULT_SEED, length) {
  const rows = inspectScore(bytes);
  const n = length ?? rows.length * DM02_HOP;
  if (!Number.isInteger(n) || Math.ceil(n / DM02_HOP) !== rows.length ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error("Length or seed");
  const { out, stems, clipSamples, preClipPeak } = separateDm02(bytes, { seed });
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
