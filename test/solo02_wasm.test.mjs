import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(ROOT, "concepts/astra/talk-mc/solo02/solo02.wasm");

async function loadSolo02() {
  const bytes = fs.readFileSync(WASM_PATH);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const w = instance.exports;
  const synth = (text, rate = 1.0) => {
    const u8 = new TextEncoder().encode(text);
    const ptr = w.alloc(u8.length);
    new Uint8Array(w.memory.buffer, ptr, u8.length).set(u8);
    const rc = w.synth(ptr, u8.length, rate);
    w.dealloc(ptr, u8.length);
    if (rc !== 0) {
      const err = new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.err_ptr(), w.err_len()));
      return { rc, err };
    }
    const pcm = new Float32Array(w.memory.buffer, w.pcm_ptr(), w.pcm_len()).slice();
    const koe = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
    return { rc, pcm, koe };
  };
  return { synth, exports: w };
}

test("Astra Solo 02 Rust Wasm synthesizes valid 24 kHz PCM and KOE1 v1 binary with zero JS/Cargo deps", async () => {
  const { synth } = await loadSolo02();
  const res = synth("こんばんわ、ぶんしんきょくです。いま、わたしの、こえが、きこえますか？", 1.0);
  assert.equal(res.rc, 0);
  assert.ok(res.pcm.length > 24000 * 2.0);
  assert.equal(res.pcm.length % 240, 0);

  let maxAbs = 0;
  for (let i = 0; i < res.pcm.length; i++) {
    assert.ok(Number.isFinite(res.pcm[i]), "PCM must be finite");
    const a = Math.abs(res.pcm[i]);
    if (a > maxAbs) maxAbs = a;
  }
  assert.ok(maxAbs > 0.05 && maxAbs <= 0.905, `Peak out of expected range: ${maxAbs}`);

  // Verify 16-byte KOE1 v1 header (main.rs compatible)
  const dv = new DataView(res.koe.buffer, res.koe.byteOffset, res.koe.byteLength);
  assert.equal(String.fromCharCode(res.koe[0], res.koe[1], res.koe[2], res.koe[3]), "KOE1");
  assert.equal(dv.getUint16(4, true), 1);
  assert.equal(dv.getUint32(6, true), 24000);
  assert.equal(dv.getUint32(10, true), res.pcm.length);
  assert.equal(dv.getUint16(14, true), 240);
  const frames = res.pcm.length / 240;
  assert.equal(res.koe.length, 16 + frames * 52);

  // Rate parameter actually changes duration
  const fast = synth("あしたの、ちゃいろい、そら。", 1.5);
  const slow = synth("あしたの、ちゃいろい、そら。", 0.7);
  assert.equal(fast.rc, 0);
  assert.equal(slow.rc, 0);
  assert.ok(slow.pcm.length > fast.pcm.length * 1.3);
});

test("Astra Solo 02 Rust Wasm reports clear UTF-8 errors for unsupported inputs and embeds into workbench.html", async () => {
  const { synth } = await loadSolo02();
  const kanji = synth("漢字", 1.0);
  assert.equal(kanji.rc, -1);
  assert.ok(kanji.err.length > 0);

  const empty = synth("", 1.0);
  assert.equal(empty.rc, -1);
  assert.ok(empty.err.length > 0);

  const leadLong = synth("ーあ", 1.0);
  assert.equal(leadLong.rc, -1);

  const workbenchHtml = fs.readFileSync(path.join(ROOT, "workbench.html"), "utf8");
  assert.ok(workbenchHtml.includes("const SOLO02_WASM_B64 = \""), "workbench.html must embed SOLO02_WASM_B64");
  assert.ok(workbenchHtml.includes("Astra-Solo02-Wasm"), "workbench.html must register Astra-Solo02-Wasm");
});

test("the front page opens Line Dance and keeps Summit Bake and the workbench accessible", () => {
  const landing = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(landing.includes('content="0; url=./linedance/"'));
  assert.ok(landing.includes('href="./linedance/"'));
  assert.ok(!landing.includes("concepts/astra/summit-bake/browser.mjs"));
  const dance = fs.readFileSync(path.join(ROOT, "linedance/index.html"), "utf8");
  assert.ok(dance.includes('id="toggle"'));
  assert.ok(dance.includes('href="../summit-bake.html"'));
  assert.ok(dance.includes('href="../workbench.html"'));
  const summit = fs.readFileSync(path.join(ROOT, "summit-bake.html"), "utf8");
  assert.ok(summit.includes("concepts/astra/summit-bake/browser.mjs"));
  assert.ok(summit.includes('href="./workbench.html"'));
  assert.ok(!summit.includes('http-equiv="refresh"'));
});
