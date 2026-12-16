// Compiler from Neon scores to standalone KOE1 v1. All style choices end here.
import { read, minimumPhase, wrap, at, clamp, C, group } from "./play.mjs";
import {
  VOICED_HZ_GRID as V,
  AIR_HZ_GRID as A,
  HEADER_BYTES,
  FRAME_BYTES,
} from "../../koe/src/koe_codec.mjs";

const gain = (x) => (x <= -95 ? 0 : 10 ** (x / 20));
const broadGain = (f) =>
  (2.8 / 2.2) * Math.sqrt(1 / (1 + 4.4 / Math.sin((2 * Math.PI * Math.max(80, f)) / 48000)) / 3);
const q = (x) => clamp(Math.round(2 * (95 + x)), 0, 255);
const encode = (x) => (x <= 0 ? 0 : q(20 * Math.log10(x)));
const TAU = Math.PI * 2;
const quantizePhase = (x) => Math.round((wrap(x) / TAU + 0.5) * 256) & 255;

function voicedRuns(frames) {
  const on = new Array(frames.length),
    off = on.slice();
  for (let i = 0; i < on.length; i++) on[i] = frames[i].f0 > 60 ? (on[i - 1] ?? -1) + 1 : -1;
  for (let i = on.length - 1; i >= 0; i--) off[i] = on[i] >= 0 ? (off[i + 1] ?? -1) + 1 : -1;
  return { on, off };
}

// Source is either a Summit bake with the current Crystal settings or the
// V11 Natural bake. Preserve *decoded* source levels, including its old scale.
export function compileScore(bytes, style, opts) {
  if (!["bright", "velvet"].includes(style)) throw Error("Unknown score style");
  const { frames, sr } = read(bytes);
  const dest = Uint8Array.from(
    new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength),
  );
  const isLow = style === "velvet";
  const { on, off } = voicedRuns(frames);
  const voiced = frames
    .map((f) => f.f0)
    .filter((x) => x > 60)
    .sort((a, b) => a - b);
  let prev = voiced[voiced.length >> 1] ?? 202;
  const intimacy = frames.map((f) => {
    if (f.f0 > 60) prev = f.f0;
    return clamp((245 - prev) / 88, 0, 1);
  });
  for (let i = 0; i < frames.length; i++) {
    const row = frames[i],
      k = HEADER_BYTES + i * FRAME_BYTES;
    const v = row.voicedDb,
      a = row.airBinDb;
    if (on[i] < 0) {
      for (let j = 0; j < A.length; j++)
        dest[k + 40 + j] = encode(
          gain(a[j]) * (isLow ? (1.45 * opts.airBusScale) / 2.25 : broadGain(A[j])),
        );
      continue;
    }
    if (!isLow) {
      for (let j = 0; j < A.length; j++) dest[k + 40 + j] = encode(gain(a[j]) * broadGain(A[j]));
      dest[k + 3] = 0;
    } else {
      const slice = intimacy.slice(Math.max(0, i - 3), i + 4);
      const intr = slice.reduce((s, x) => s + x, 0) / slice.length;
      const edge = Math.max(0, 0.72 * (1 - on[i] / 5), 1 - off[i] / 9);
      const u = Math.min(1, (on[i] + 0.5) / 5);
      const core =
        (0.44 + 0.56 * u * u * (3 - 2 * u)) * (0.48 + 0.52 * Math.sqrt(Math.min(1, (off[i] + 0.5) / 9)));
      const warm = opts.chestWarmthDb * (0.45 + 0.55 * intr);
      const tract = v.map((db, j) => (db <= -94.5 ? -95 : db + opts.tractEq28[j] * (1 - 0.12 * edge)));
      for (let j = 0; j < V.length; j++) {
        const h1 = clamp(2 - 2.3 * Math.abs(Math.log2(V[j] / row.f0)), 0, 1) * warm;
        dest[k + 4 + j] =
          tract[j] <= -95
            ? 0
            : q(
                tract[j] +
                  20 * Math.log10(core) +
                  h1 -
                  at(
                    [420, 910, 1300, 2000, 3000, 4300, 5600, 9000],
                    [0, 0.35, 0.45, 0.85, 0.9, 1.25, 1.35, 0],
                    V[j],
                  ),
              );
      }
      const breath =
        opts.chinkBreathCore * (0.5 + 0.75 * intr) + opts.chinkBreathEdge * edge * (0.65 + 0.55 * intr);
      const energy = new Float64Array(A.length);
      for (let j = 0; j < C.length; j++) {
        const db = at(V, tract, C[j]);
        if (db > -92) energy[group[j]] += ((gain(db) * breath * 3.4) / 2.25) ** 2;
      }
      for (let j = 0; j < A.length; j++) {
        const mask = A[j] < 2800 ? 0 : A[j] < 4200 ? (A[j] - 2800) / 1400 : 0.55;
        const exposed = (gain(a[j]) * mask * 1.45 * opts.airBusScale) / 2.25;
        dest[k + 40 + j] = encode(Math.sqrt(energy[j] + exposed * exposed * (j >= 8 ? 1.45 : 1)));
      }
      dest[k + 3] = Math.round(
        (255 * opts.shimmerDepth * (0.45 + 0.55 * intr + 0.65 * edge + 0.4 * row.shimmer)) / 0.25,
      );
    }
    // Keep the actual phases defined by the two source oscillators.
    // KOE1 stores residuals relative to the newly quantized envelope.
    const voicedDb = Float64Array.from(dest.subarray(k + 4, k + 32), (x) => x * 0.5 - 95);
    const mp = minimumPhase({ voicedDb, f0: row.f0 }, sr);
    for (let h = 1; h <= 8; h++) {
      const p =
        h <= (isLow ? 6 : 5)
          ? (isLow ? -0.32 : -0.35) * (h - 1)
          : h * 2.399963229728653 + h * h * (isLow ? 0.37 : 0.41887902);
      dest[k + 31 + h] = quantizePhase(p - mp[h - 1]);
    }
  }
  return dest;
}
