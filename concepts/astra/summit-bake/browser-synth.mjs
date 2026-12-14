import { BAKE_PROFILES, bake, play } from "./bake.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import { splitReading } from "./reading.mjs";
import { FRAME_BYTES, HEADER_BYTES } from "../../koe/src/koe_codec.mjs";
export { kanaReading } from "./reading.mjs";

export const wasmUrl = new URL("../talk-mc/solo02/solo02.wasm", import.meta.url);

function scoreKana(w, reading, rate = 1) {
  const data = new TextEncoder().encode(reading);
  const ptr = w.alloc(data.length);
  if (!ptr) throw new Error("合成器が入力を確保できませんでした。");
  let rc;
  try {
    new Uint8Array(w.memory.buffer, ptr, data.length).set(data);
    rc = w.synth(ptr, data.length, rate);
  } finally {
    w.dealloc(ptr, data.length);
  }
  if (rc !== 0) {
    const message = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
    throw new Error(message || "かなを声に変換できませんでした。");
  }
  return new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
}

// Stitch already baked frame payloads, retaining a single KOE1 header.
function joinBaked(parts) {
  if (parts.length === 1) return parts[0];
  const size = parts.reduce((n, part) => n + part.length - HEADER_BYTES, HEADER_BYTES);
  const out = new Uint8Array(size);
  out.set(parts[0].subarray(0, HEADER_BYTES));
  const header = new DataView(out.buffer);
  header.setUint32(10, ((size - HEADER_BYTES) / FRAME_BYTES) * header.getUint16(14, true), true);
  let offset = HEADER_BYTES;
  for (const part of parts) {
    const payload = part.subarray(HEADER_BYTES);
    out.set(payload, offset);
    offset += payload.length;
  }
  return out;
}

export function synthBake(w, input, voice = "mirai") {
  const rate = BAKE_PROFILES[voice]?.rate ?? 1;
  const koe = joinBaked(splitReading(input).map(reading => bake(scoreKana(w, reading, rate), voice)));
  const { samples, sr } = play(koe);
  if (!samples.length) throw new Error("音声を生成できませんでした。");
  return { koe, samples, sr, wav: encodeWav(samples, sr) };
}
