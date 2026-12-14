import { bake, play } from "./bake.mjs";
import { encodeWav } from "../../../src/wav.mjs";
import { kanaReading } from "./reading.mjs";
export { kanaReading } from "./reading.mjs";

export const wasmUrl = new URL("../talk-mc/solo02/solo02.wasm", import.meta.url);

export function synthBake(w, input) {
  const data = new TextEncoder().encode(kanaReading(input));
  const ptr = w.alloc(data.length);
  if (!ptr) throw new Error("合成器が入力を確保できませんでした。");
  let rc;
  try {
    new Uint8Array(w.memory.buffer, ptr, data.length).set(data);
    rc = w.synth(ptr, data.length, 1);
  } finally {
    w.dealloc(ptr, data.length);
  }
  if (rc !== 0) {
    const message = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
    throw new Error(message || "かなを声に変換できませんでした。");
  }
  const source = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
  const koe = bake(source);
  const { samples, sr } = play(koe);
  if (!samples.length) throw new Error("音声を生成できませんでした。");
  return { koe, samples, sr, wav: encodeWav(samples, sr) };
}
