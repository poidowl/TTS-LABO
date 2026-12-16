import { read } from "./play.mjs";
import { HEADER_BYTES as B, FRAME_BYTES as F } from "../../koe/src/koe_codec.mjs";
// Fold the inter-phrase rests of the upstream V11 speech player into KOE1.
// Decide breaks on the original baked rows, before moving the air gains.
// Error diffusion keeps cumulative rounding at half a row or less.
export function pauses(source) {
  const { frames } = read(source);
  const cuts = [];
  let last = -1;
  for (let i = 0; i < frames.length; i++) {
    const row = frames[i];
    if (row.f0 <= 60 && row.airBinDb.every((g) => g <= -58)) continue;
    if (last >= 0 && i - last - 1 >= 14) cuts.push(Math.floor((i + last) / 2) + 1);
    last = i;
  }
  return cuts;
}
export function addRests(bytes, cuts, step = 8.5) {
  const p = read(bytes);
  if (!cuts.length) return bytes;
  const n = p.nFrames + Math.round(cuts.length * step);
  const out = new Uint8Array(B + F * n);
  out.set(bytes.subarray(0, B));
  new DataView(out.buffer).setUint32(10, n * p.hop, true);
  let src = 0,
    dst = B;
  for (let k = 0; k < cuts.length; k++) {
    const i = cuts[k];
    if (!(Number.isInteger(i) && i > src && i < p.nFrames)) throw Error("Invalid pause index");
    out.set(bytes.subarray(B + F * src, B + F * i), dst);
    dst += F * (i - src);
    src = i;
    const skip = Math.round((k + 1) * step) - Math.round(k * step);
    for (let j = 0; j < skip; j++) {
      out[dst + 2] = 128;
      out.fill(128, dst + 32, dst + 40);
      dst += F;
    }
  }
  out.set(bytes.subarray(B + F * src), dst);
  return out;
}
