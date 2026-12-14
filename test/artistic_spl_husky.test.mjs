import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import {
  ARTISTIC_SPL_PRESETS,
  renderArtisticSplHusky48k,
  measureDynRangeDb,
} from "../neon/solo02_kawaii/artistic_spl_husky.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(ROOT, "concepts/astra/talk-mc/solo02/solo02.wasm");

async function loadSolo02() {
  const bytes = fs.readFileSync(WASM_PATH);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const w = instance.exports;
  return (text, rate = 1.0) => {
    const u8 = new TextEncoder().encode(text);
    const ptr = w.alloc(u8.length);
    new Uint8Array(w.memory.buffer, ptr, u8.length).set(u8);
    const rc = w.synth(ptr, u8.length, rate);
    w.dealloc(ptr, u8.length);
    if (rc !== 0) {
      const err = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
      throw new Error(`solo02.wasm synth failed: ${err}`);
    }
    const pcm = new Float32Array(w.memory.buffer, w.pcm_ptr(), w.pcm_len()).slice();
    const koe = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
    return { pcm, koe };
  };
}

test("artistic_spl_husky: spl_1_nanpasen renders clean 48 kHz audio with living SPL dynamics", async () => {
  const synthSolo02 = await loadSolo02();
  const s02 = synthSolo02("あしたの、ちゃいろい、そら。", ARTISTIC_SPL_PRESETS.spl_1_nanpasen.rate);
  const ren = renderArtisticSplHusky48k(s02.koe, { preset: "spl_1_nanpasen" });
  assert.equal(ren.sr, 48000);
  assert.ok(ren.samples.length > 48000);

  const caress = measureAirCaress1D(ren.samples, ren.sr);
  assert.equal(caress.electricClickFlag, false, "must not trigger electricClickFlag");
  assert.ok(caress.caressScorePct >= 75, `expected AirCaress >= 75%, got ${caress.caressScorePct}%`);

  const dyn = measureDynRangeDb(ren.samples, ren.sr);
  assert.ok(dyn >= 10.0, `expected living dynamic range >= 10 dB, got ${dyn} dB`);
});

test("artistic_spl_husky: spl_2_intimate_arc inserts hesitation pause and preserves clean caress", async () => {
  const synthSolo02 = await loadSolo02();
  const s02 = synthSolo02("まだ、かえらへんよ。", ARTISTIC_SPL_PRESETS.spl_2_intimate_arc.rate);
  const r1 = renderArtisticSplHusky48k(s02.koe, { preset: "spl_1_nanpasen" });
  const r2 = renderArtisticSplHusky48k(s02.koe, { preset: "spl_2_intimate_arc" });
  assert.ok(r2.samples.length > r1.samples.length + 4800, "expected hesitation pause to lengthen output");

  const caress = measureAirCaress1D(r2.samples, r2.sr);
  assert.equal(caress.electricClickFlag, false);
  assert.ok(caress.caressScorePct >= 75, `expected AirCaress >= 75%, got ${caress.caressScorePct}%`);
});
