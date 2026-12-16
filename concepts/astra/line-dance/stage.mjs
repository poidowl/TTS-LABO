// An original 10-bar call and response at 120 BPM. Pitch changes and
// syllable onsets are written into KOE1 before either part is rendered.
import { play, read, minimumPhase, clamp, wrap, HOP } from "./play.mjs";
import { HEADER_BYTES as B, FRAME_BYTES as F } from "../../koe/src/koe_codec.mjs";

const beat = 50,
  bars = 10,
  count = beat * 4 * bars + 40;
const TAU = 2 * Math.PI;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
function writePitch(koe, i, f, row, sr) {
  const p = minimumPhase(row, sr),
    k = B + i * F;
  const dv = new DataView(koe.buffer, koe.byteOffset, koe.byteLength);
  dv.setUint16(k, Math.round(f * 32), true);
  const mp = minimumPhase({ ...row, f0: Math.round(f * 32) / 32 }, sr);
  for (let j = 0; j < 8; j++)
    koe[k + 32 + j] = Math.round((wrap(p[j] + row.lowPhase[j] - mp[j]) / TAU + 0.5) * 256) & 255;
}
export function tune(bytes, midi, amount = 0.982) {
  const out = Uint8Array.from(bytes),
    { frames, sr } = read(bytes);
  const voiced = frames
    .filter((r) => r.f0 > 60)
    .map((r) => r.f0)
    .sort((a, b) => a - b);
  const center = voiced[voiced.length >> 1] ?? hz(midi);
  for (let i = 0; i < frames.length; i++) {
    const r = frames[i];
    if (r.f0 <= 60) continue;
    const f = hz(midi) * (r.f0 / center) ** (1 - amount);
    writePitch(out, i, f, r, sr);
  }
  return out;
}
function restorePhase(dst, src) {
  const before = read(src),
    after = read(dst);
  after.frames.forEach((r, i) => {
    if (!r.f0) return;
    const p = before.frames[i],
      u = minimumPhase(p, before.sr),
      v = minimumPhase(r, after.sr);
    for (let j = 0; j < 8; j++)
      dst[B + i * F + 32 + j] = Math.round((wrap(p.lowPhase[j] + u[j] - v[j]) / TAU + 0.5) * 256) & 255;
  });
}
export function gainRows(bytes, db) {
  const out = Uint8Array.from(bytes);
  for (let k = B; k < out.length; k += F)
    for (let j = 4; j < F; j++) {
      if (j >= 32 && j < 40) continue;
      if (out[k + j]) out[k + j] = clamp(out[k + j] + Math.round(2 * db), 0, 255);
    }
  return out;
}
function track(src, countFrames = count) {
  const out = new Uint8Array(B + F * countFrames);
  out.set(src.subarray(0, B));
  const h = new DataView(out.buffer);
  h.setUint32(10, countFrames * h.getUint16(14, true), true);
  for (let i = B; i < out.length; i += F) {
    out[i + 2] = 128;
    out.fill(128, i + 32, i + 40);
  }
  return out;
}
function level(samples) {
  // Lightweight presence weighting for stage balance, only used for scoring.
  let sq = 0,
    peak = 0,
    z = 0;
  for (const v of samples) {
    const x = v + 6 * (v - z);
    z = v;
    sq += x * x;
    peak = Math.max(peak, Math.abs(v));
  }
  return [Math.sqrt(sq / samples.length), peak];
}
export function stage(resolve) {
  const base = resolve("ら", "bright");
  const tracks = [track(base), track(base)],
    cursor = [0, 0];
  const log = [];
  const memo = new Map();
  function say(part, at, text, label, rate = 1.07, note = null, trim = 0) {
    const k = JSON.stringify([part, text, rate, note, trim]);
    if (!memo.has(k)) {
      const z = resolve(text, part ? "velvet" : "bright", rate);
      const y = note == null ? z : tune(z, note);
      const { frames } = read(y);
      const active = (r) => r.f0 > 60 || r.airBinDb.some((v) => v > -95);
      const lo = frames.findIndex(active),
        hi = frames.findLastIndex(active) + 1;
      if (lo < 0) throw Error("Empty cue " + text);
      // Compute the *unnormalized* level to align different lines in a track.
      const r = play(y),
        a = r.samples.slice(lo * HOP, hi * HOP);
      const [rms, pk] = level(a);
      const g = Math.min(0.105 / rms, 0.66 / pk) * r.gain;
      const adjusted = gainRows(y, 20 * Math.log10(g) + trim);
      // Recompute residuals if the gain change clips a band at the floor.
      restorePhase(adjusted, y);
      memo.set(k, { data: adjusted.subarray(B + lo * F, B + hi * F), len: hi - lo });
    }
    const { data, len } = memo.get(k);
    const start = Math.round(at * beat);
    if (start < cursor[part] || start + len >= count)
      throw Error("Cue overlap: " + [part, text, at, start, cursor[part], len]);
    const dst = tracks[part];
    dst.set(data, B + start * F);
    cursor[part] = start + len;
    log.push({ part, start, len, text, label, note });
  }
  say(0, 0.5, "いくよ", "いくよ！");
  say(1, 2, "せーの", "せーの。", 0.91);
  say(0, 4, "みぎ、ひだり", "右、左", 1);
  say(1, 6.5, "みぎ、ひだり", "右、左", 1);
  say(0, 9, "くるっと", "くるっと");
  say(1, 10.5, "まわって", "回って。");
  say(0, 12, "いち", "いち");
  say(1, 13, "に", "に");
  say(0, 14, "さん", "さん");
  say(1, 15, "し", "し！");
  // Parallel thirds. Both lines start on the same row.
  const notes = [
    [16, 64, 60],
    [16.5, 67, 64],
    [17, 69, 65],
    [18, 67, 64],
    [18.5, 64, 60],
    [19, 62, 59],
    [20, 64, 60],
    [20.5, 67, 64],
    [21, 71, 67],
    [21.5, 69, 65],
    [22, 67, 64],
    [23, 64, 60],
  ];
  for (const [t, h, l] of notes) {
    const long = t === 17 || t === 19 || t === 22 || t === 23;
    for (const p of [0, 1])
      say(p, t, long ? "らー" : "ら", long ? "ラー" : "ラ", long ? 0.82 : 1.02, p ? l : h, -1);
  }
  say(0, 24, "こえわ、ふたつ", "声はふたつ。", 1.04);
  say(1, 27, "のどわ、ひとつ", "喉はひとつ。", 1.02);
  say(1, 30, "あしわ、よんほん", "足は四本。", 0.97);
  say(0, 33, "もういっかい", "もう一回！", 1.02);
  say(0, 36, "らいんだんす", "ラインダンス！", 0.92);
  say(1, 36, "らいんだんす", "ラインダンス！", 0.92);
  return { tracks, log, beat };
}
export function mix(left, right) {
  if (left.length !== right.length) throw Error("Unequal tracks");
  const out = new Float32Array(left.length * 2);
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    const l = 0.9 * left[i] + 0.31 * 0.73 * right[i],
      r = 0.31 * left[i] + 0.9 * 0.73 * right[i];
    out[2 * i] = l;
    out[2 * i + 1] = r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  const g = Math.min(1, 0.88 / Math.max(1e-9, peak));
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

// A single mono file with exactly the same F0 bytes on every voiced row.
// Match source levels *before* concatenating. Playback starts only once and
// gets no positions or cue labels. The gaps are ordinary silent KOE1 frames.
export function relay(resolve) {
  const roles = ["bright", "velvet"];
  const lines = roles.map((style) => tune(resolve("らーー", style, 0.8), 62, 1));
  const active = lines.map((b) => {
    const { frames } = read(b);
    const i = frames.findIndex((r) => r.f0 > 60),
      j = frames.findLastIndex((r) => r.f0 > 60) + 1;
    if (i < 0) throw Error("No voiced syllable");
    const { samples, gain } = play(b);
    const x = samples.slice(i * HOP, j * HOP);
    const rms = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    const y = gainRows(b, 20 * Math.log10((0.09 * gain) / rms));
    restorePhase(y, b);
    return y.subarray(B + i * F, B + j * F);
  });
  const n = active[0].length / F;
  if (n !== active[1].length / F) throw Error("Unequal note durations");
  const order = [0, 1, 0, 1],
    gap = 18;
  const out = track(lines[0], (gap + n) * order.length + gap);
  const log = order.map((part, i) => {
    const start = gap + i * (gap + n);
    out.set(active[part], B + start * F);
    return { part, start, len: n, text: "らーー", label: "ラー", note: 62 };
  });
  return { bytes: out, log };
}
