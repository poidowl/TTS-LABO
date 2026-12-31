/**
 * neon/dm/format12.mjs — DM10 Speaker-Neutral 12 B / 10 ms (9.6 kbps) Vessel & .akina Score
 *
 * Pure physiological intermediate representation (IR / Sieve) at canonical vocal tract (lambda = 1.0):
 *   Header (16 B LE): "DM10" + u16 version(1) + u32 sr(48000) + u16 hop(480) + u32 rowCount
 *   Row    (12 B LE):
 *     [0..1] dPitchStQ16   : int16  (1/256 st relative to VesselOp.pitchMeanSt; -32768 = unvoiced)
 *     [2]    subglottalU8  : uint8  (0..255 -> [0, 1] subglottal lung pressure P_sub)
 *     [3]    glottalOqU8   : uint8  (0..255 -> [0.25, 0.95] glottal open quotient O_q)
 *     [4]    f1JawU8       : uint8  (log-ERB [240, 1050] Hz)
 *     [5]    f2FrontU8     : uint8  (log-ERB [750, 3100] Hz)
 *     [6]    f3RhoticU8    : uint8  (log-ERB [1450, 3700] Hz)
 *     [7]    lipRoundU8    : uint8  (0..255 -> [0, 1] lip protrusion / rounding)
 *     [8]    velumNasalU8  : uint8  (0..255 -> [0, 1] velopharyngeal nasal coupling)
 *     [9]    constrDegU8   : uint8  (0..255 -> [0, 1] oral constriction degree c)
 *     [10]   constrPlaceU8 : uint8  (0..255 -> [0, 1] constriction place: bilabial..velar/glottal)
 *     [11]   supraglottalP8: uint8  (0..255 -> [0, 1] supraglottal oral pressure P_oral)
 *
 * Zero neural weights. Zero audio recordings. Zero speaker lock.
 */

export const DM12_MAGIC = "DM10";
export const DM12_VERSION = 1;
export const DM12_HEADER_BYTES = 16;
export const DM12_ROW_BYTES = 12;
export const DM12_SR = 48000;
export const DM12_HOP = 480;

export const DM12_UNVOICED_I16 = -32768;
export const DM12_PITCH_SCALE = 256;
export const DM12_PITCH_MAX_ST = 48;

export const DM12_OQ_MIN = 0.25;
export const DM12_OQ_MAX = 0.95;

export const DM12_F1_MIN = 240;
export const DM12_F1_MAX = 1050;
export const DM12_F2_MIN = 750;
export const DM12_F2_MAX = 3100;
export const DM12_F3_MIN = 1450;
export const DM12_F3_MAX = 3700;

const ERB_C1 = 21.4;
const ERB_C2 = 0.00437;

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export function hzToErbRate(hz) {
  return ERB_C1 * Math.log10(1 + ERB_C2 * Math.max(0, hz));
}

export function erbRateToHz(erb) {
  return (10 ** (erb / ERB_C1) - 1) / ERB_C2;
}

const F1_ERB_MIN = hzToErbRate(DM12_F1_MIN);
const F1_ERB_MAX = hzToErbRate(DM12_F1_MAX);
const F2_ERB_MIN = hzToErbRate(DM12_F2_MIN);
const F2_ERB_MAX = hzToErbRate(DM12_F2_MAX);
const F3_ERB_MIN = hzToErbRate(DM12_F3_MIN);
const F3_ERB_MAX = hzToErbRate(DM12_F3_MAX);

function qU8(v, lo = 0, hi = 1) {
  const u = clamp((Number(v) - lo) / (hi - lo), 0, 1);
  return Math.round(u * 255);
}

function uqU8(q, lo = 0, hi = 1) {
  return lo + (clamp(q, 0, 255) / 255) * (hi - lo);
}

// Perceptual square-root pressure quantization: 6x finer resolution below -30 dB
function qSqrtU8(v) {
  return Math.round(Math.sqrt(clamp(Number(v), 0, 1)) * 255);
}

function uqSqrtU8(q) {
  const u = clamp(q, 0, 255) / 255;
  return u * u;
}

function qErbU8(hz, erbLo, erbHi) {
  return qU8(hzToErbRate(hz), erbLo, erbHi);
}

function uqErbU8(q, erbLo, erbHi) {
  return erbRateToHz(uqU8(q, erbLo, erbHi));
}

export function packPitchSt(dPitchSt) {
  if (dPitchSt === null || dPitchSt === undefined || !Number.isFinite(dPitchSt)) {
    return DM12_UNVOICED_I16;
  }
  const st = clamp(dPitchSt, -DM12_PITCH_MAX_ST, DM12_PITCH_MAX_ST);
  return Math.round(st * DM12_PITCH_SCALE);
}

export function unpackPitchSt(q) {
  return q === DM12_UNVOICED_I16 ? null : q / DM12_PITCH_SCALE;
}

/**
 * Encode an array of physiological rows into a 12 B / 10 ms DM binary packet.
 */
export function encodeDm12(rows) {
  if (!Array.isArray(rows)) throw new TypeError("encodeDm12 expects an array of rows");
  const n = rows.length;
  const buf = new Uint8Array(DM12_HEADER_BYTES + n * DM12_ROW_BYTES);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < 4; i++) buf[i] = DM12_MAGIC.charCodeAt(i);
  view.setUint16(4, DM12_VERSION, true);
  view.setUint32(6, DM12_SR, true);
  view.setUint16(10, DM12_HOP, true);
  view.setUint32(12, n, true);

  for (let i = 0; i < n; i++) {
    const r = rows[i] ?? {};
    const off = DM12_HEADER_BYTES + i * DM12_ROW_BYTES;
    view.setInt16(off, packPitchSt(r.dPitchSt), true);
    buf[off + 2] = qSqrtU8(r.subglottal ?? 0);
    buf[off + 3] = qU8(r.glottalOq ?? DM12_OQ_MAX, DM12_OQ_MIN, DM12_OQ_MAX);
    buf[off + 4] = qErbU8(r.f1 ?? 500, F1_ERB_MIN, F1_ERB_MAX);
    buf[off + 5] = qErbU8(r.f2 ?? 1500, F2_ERB_MIN, F2_ERB_MAX);
    buf[off + 6] = qErbU8(r.f3 ?? 2500, F3_ERB_MIN, F3_ERB_MAX);
    buf[off + 7] = qU8(r.lipRound ?? 0);
    buf[off + 8] = qU8(r.velumNasal ?? 0);
    buf[off + 9] = qU8(r.constrDeg ?? 0);
    buf[off + 10] = qU8(r.constrPlace ?? 0.5);
    buf[off + 11] = qSqrtU8(r.supraglottalP ?? 0);
  }
  return buf;
}

/**
 * Decode a 12 B / 10 ms DM binary packet into speaker-neutral physiological rows.
 */
export function decodeDm12(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.byteLength < DM12_HEADER_BYTES) {
    throw new RangeError("Truncated DM12 header");
  }
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== DM12_MAGIC) {
    throw new RangeError(`Invalid DM12 magic: ${JSON.stringify(magic)}`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const version = view.getUint16(4, true);
  const sr = view.getUint32(6, true);
  const hop = view.getUint16(10, true);
  const rowCount = view.getUint32(12, true);
  if (version !== DM12_VERSION || sr !== DM12_SR || hop !== DM12_HOP) {
    throw new RangeError(`Unsupported DM12 header (v=${version}, sr=${sr}, hop=${hop})`);
  }
  const expected = DM12_HEADER_BYTES + rowCount * DM12_ROW_BYTES;
  if (buf.byteLength !== expected) {
    throw new RangeError(`DM12 payload size mismatch: expected ${expected}, got ${buf.byteLength}`);
  }

  const rows = new Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    const off = DM12_HEADER_BYTES + i * DM12_ROW_BYTES;
    rows[i] = {
      dPitchSt: unpackPitchSt(view.getInt16(off, true)),
      subglottal: uqSqrtU8(buf[off + 2]),
      glottalOq: uqU8(buf[off + 3], DM12_OQ_MIN, DM12_OQ_MAX),
      f1: uqErbU8(buf[off + 4], F1_ERB_MIN, F1_ERB_MAX),
      f2: uqErbU8(buf[off + 5], F2_ERB_MIN, F2_ERB_MAX),
      f3: uqErbU8(buf[off + 6], F3_ERB_MIN, F3_ERB_MAX),
      lipRound: uqU8(buf[off + 7]),
      velumNasal: uqU8(buf[off + 8]),
      constrDeg: uqU8(buf[off + 9]),
      constrPlace: uqU8(buf[off + 10]),
      supraglottalP: uqSqrtU8(buf[off + 11]),
    };
  }
  return { magic, version, sr, hop, rowCount, rows };
}

/**
 * Format a 12 B DM binary packet (or row list) into a reversible 1-to-1 .akina text score.
 * Round-trip guarantee: encodeDm12(parseAkina12(formatAkina12(buf))) === buf (bit-exact).
 */
export function formatAkina12(bufOrRows) {
  const buf = bufOrRows instanceof Uint8Array ? bufOrRows : encodeDm12(bufOrRows);
  const { rows, sr, hop } = decodeDm12(buf);
  const lines = [
    `# AKINA-DM12 v${DM12_VERSION} sr=${sr} hop=${hop} rows=${rows.length}`,
    "# ROW dPitchSt subglottal glottalOq f1 f2 f3 lipRound velumNasal constrDeg constrPlace supraglottalP",
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const pitchTok = r.dPitchSt === null ? "-" : r.dPitchSt.toFixed(4);
    lines.push(
      `ROW ${pitchTok} ${r.subglottal.toFixed(6)} ${r.glottalOq.toFixed(4)} ` +
      `${r.f1.toFixed(2)} ${r.f2.toFixed(2)} ${r.f3.toFixed(2)} ` +
      `${r.lipRound.toFixed(4)} ${r.velumNasal.toFixed(4)} ${r.constrDeg.toFixed(4)} ` +
      `${r.constrPlace.toFixed(4)} ${r.supraglottalP.toFixed(6)}`,
    );
  }
  return lines.join("\n") + "\n";
}

/**
 * Parse a reversible .akina DM12 text score back into a bit-exact 12 B binary packet.
 */
export function parseAkina12(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const rows = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts[0] !== "ROW" || parts.length !== 12) {
      throw new SyntaxError(`Invalid AKINA-DM12 row: ${JSON.stringify(line)}`);
    }
    rows.push({
      dPitchSt: parts[1] === "-" ? null : Number(parts[1]),
      subglottal: Number(parts[2]),
      glottalOq: Number(parts[3]),
      f1: Number(parts[4]),
      f2: Number(parts[5]),
      f3: Number(parts[6]),
      lipRound: Number(parts[7]),
      velumNasal: Number(parts[8]),
      constrDeg: Number(parts[9]),
      constrPlace: Number(parts[10]),
      supraglottalP: Number(parts[11]),
    });
  }
  return encodeDm12(rows);
}
