import { renderKoe1Crystal48k, CRYSTAL_PRESETS } from "../../../neon/solo02_kawaii/crystal_koe1_renderer.mjs";
import { encodeWav } from "../../../src/wav.mjs";

export const wasmUrl = new URL("../talk-mc/solo02/solo02.wasm", import.meta.url);

export function kanaReading(value) {
  const text = String(value).normalize("NFC").trim();
  if (!/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) {
    throw new Error("ひらがなかカタカナを入力してください。");
  }
  if ([...text].length > 90 || !/^[\p{Script=Hiragana}\p{Script=Katakana}ー、。！？!?・…\s]+$/u.test(text)) {
    throw new Error("かなと句読点で、90文字まで入力してください。");
  }
  return text;
}

export function synthMirai(w, input) {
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
  const koe = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
  const { samples, sr } = renderKoe1Crystal48k(koe, CRYSTAL_PRESETS.magical_mirai);
  if (!samples.length) throw new Error("音声を生成できませんでした。");
  return { koe, samples, sr, wav: encodeWav(samples, sr) };
}
