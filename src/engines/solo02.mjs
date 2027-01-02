/**
 * src/engines/solo02.mjs — Node binding for the committed Astra Solo 02 wasm.
 * kana → mora → KOE1 → 24 kHz PCM. The synthesizer is solo02.wasm; this file only calls it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeWav } from "../wav.mjs";

const WASM_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../concepts/astra/talk-mc/solo02/solo02.wasm",
);

export const SOLO02_SR = 24000;

let wasmExports = null;

function loadSolo02() {
  if (wasmExports) return wasmExports;
  const bytes = fs.readFileSync(WASM_PATH);
  const module = new WebAssembly.Module(bytes);
  wasmExports = new WebAssembly.Instance(module, {}).exports;
  return wasmExports;
}

/**
 * @param {string} text kana reading (hiragana or katakana)
 * @param {{ rate?: number }} [opts] speaking speed, 0.65–1.6
 * @returns {{ samples: Float32Array, sr: number, sampleRate: number, wav: Uint8Array, koe: Uint8Array, preset: string }}
 */
export function synthSolo02(text, opts = {}) {
  const rate = opts.rate ?? 1;
  const w = loadSolo02();
  const u8 = new TextEncoder().encode(String(text ?? ""));
  const ptr = w.alloc(u8.length);
  new Uint8Array(w.memory.buffer, ptr, u8.length).set(u8);
  const rc = w.synth(ptr, u8.length, rate);
  w.dealloc(ptr, u8.length);
  if (rc !== 0) {
    const err = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
    throw new Error(err || `Solo 02 synth failed (${rc})`);
  }
  const samples = new Float32Array(w.memory.buffer, w.pcm_ptr(), w.pcm_len()).slice();
  const koe = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
  return {
    samples,
    sr: SOLO02_SR,
    sampleRate: SOLO02_SR,
    wav: encodeWav(samples, SOLO02_SR),
    koe,
    preset: "solo02",
  };
}
