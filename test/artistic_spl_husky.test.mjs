import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measureAirCaress1D } from "../src/air_caress.mjs";
import { evaluateMirror16 } from "../src/mirror_audit.mjs";
import { measureHuskyAirAndTailExhale } from "../src/akina_husky_audit.mjs";
import { encodeWavToKoe } from "../concepts/koe/src/koe_codec.mjs";
import {
  ARTISTIC_SPL_PRESETS,
  renderArtisticSplHusky48k,
  measureDynRangeDb,
} from "../neon/solo02_kawaii/artistic_spl_husky.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_PATH = path.join(ROOT, "concepts/astra/talk-mc/solo02/solo02.wasm");

/** Pure-JS two-phrase voiced+pause fixture for branches without solo02.wasm (e.g. Carbon). */
function makeSyntheticTwoPhraseKoe() {
  const sr = 16000;
  const durSec = 2.4;
  const n = Math.round(sr * durSec);
  const pcm = new Float32Array(n);
  let ph = 0;
  let rng = 0x13579bdf >>> 0;
  const nextNoise = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng / 4294967296.0) * 2.0 - 1.0;
  };
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const in1 = t >= 0.08 && t < 1.02;
    const in2 = t >= 1.20 && t < 2.24;
    if (!in1 && !in2) continue;
    const u = in1 ? (t - 0.08) / 0.94 : (t - 1.20) / 1.04;
    const env = Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 0.35 * (in1 ? 0.85 : 0.72);
    const f0 = in1
      ? 265 + 48 * Math.exp(-Math.pow((u - 0.30) / 0.22, 2)) - 22 * u
      : 245 + 34 * Math.exp(-Math.pow((u - 0.25) / 0.20, 2)) - 34 * u;
    ph += (2 * Math.PI * f0) / sr;
    let s = 0;
    const f1 = in1 ? 740 : 520;
    const f2 = in1 ? 1280 : 1850;
    const f3 = 2750;
    for (let h = 1; h <= 20; h++) {
      const fh = h * f0;
      const g1 = Math.exp(-0.5 * Math.pow((fh - f1) / 120, 2));
      const g2 = 0.65 * Math.exp(-0.5 * Math.pow((fh - f2) / 180, 2));
      const g3 = 0.30 * Math.exp(-0.5 * Math.pow((fh - f3) / 260, 2));
      const amp = (0.12 + g1 + g2 + g3) / Math.pow(h, 0.85);
      s += amp * Math.sin(h * ph);
    }
    pcm[i] = Math.max(-0.95, Math.min(0.95, (s * 0.22 + nextNoise() * 0.008) * env));
  }
  return encodeWavToKoe(pcm, sr).koeBytes ?? encodeWavToKoe(pcm, sr);
}

let cachedFallbackKoe = null;

async function loadKoeProvider() {
  if (fs.existsSync(WASM_PATH)) {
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
      const koe = new Uint8Array(w.memory.buffer, w.koe_ptr(), w.koe_len()).slice();
      return { koe };
    };
  }
  if (!cachedFallbackKoe) cachedFallbackKoe = makeSyntheticTwoPhraseKoe();
  return () => ({ koe: cachedFallbackKoe });
}

test("artistic_spl_husky: spl_1_nanpasen renders clean 48 kHz audio with living SPL dynamics", async () => {
  const getKoe = await loadKoeProvider();
  const s02 = getKoe("あしたの、ちゃいろい、そら。", ARTISTIC_SPL_PRESETS.spl_1_nanpasen.rate);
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
  const getKoe = await loadKoeProvider();
  const s02 = getKoe("まだ、かえらへんよ。", ARTISTIC_SPL_PRESETS.spl_2_intimate_arc.rate);
  const r1 = renderArtisticSplHusky48k(s02.koe, { preset: "spl_1_nanpasen" });
  const r2 = renderArtisticSplHusky48k(s02.koe, { preset: "spl_2_intimate_arc" });
  assert.ok(r2.samples.length > r1.samples.length + 4800, "expected hesitation pause to lengthen output");

  const caress = measureAirCaress1D(r2.samples, r2.sr);
  assert.equal(caress.electricClickFlag, false);
  assert.ok(caress.caressScorePct >= 75, `expected AirCaress >= 75%, got ${caress.caressScorePct}%`);
});

for (const preset of ["akina_1_nanpasen_deep", "akina_2_slow_motion_velvet", "akina_3_midnight_whisper", "akina_4_cool_talk_175hz"]) {
  test(`artistic_spl_husky: ${preset} passes Akina glottal adduction swing, 4-10 kHz open air, sighing tail, & AirCaress`, async () => {
    const getKoe = await loadKoeProvider();
    const s02 = getKoe("こいなんて、もう、しらないわ。", ARTISTIC_SPL_PRESETS[preset].rate);
    const ren = renderArtisticSplHusky48k(s02.koe, { preset });
    assert.equal(ren.sr, 48000);
    assert.ok(ren.samples.length > 48000);

    const caress = measureAirCaress1D(ren.samples, ren.sr);
    assert.equal(caress.electricClickFlag, false, `${preset}: must not trigger electricClickFlag`);
    assert.ok(caress.caressScorePct >= 78, `${preset}: expected AirCaress >= 78%, got ${caress.caressScorePct}%`);

    const mirror = evaluateMirror16(ren.samples, ren.sr);
    assert.ok(
      mirror.invariants.adductionSwingDb >= 3.8,
      `${preset}: expected positive glottal adductionSwingDb >= 3.8 dB, got ${mirror.invariants.adductionSwingDb} dB`
    );

    const airTail = measureHuskyAirAndTailExhale(ren.samples, ren.sr);
    assert.ok(
      airTail.highBand4k10kPct >= 0.30,
      `${preset}: expected 4.2-10.5 kHz open air >= 0.30% (Anti-KOMORU), got ${airTail.highBand4k10kPct}%`
    );
    assert.ok(
      airTail.tailExhaleLiftDb >= 1.8,
      `${preset}: expected sighing tailExhaleLiftDb >= +1.8 dB, got ${airTail.tailExhaleLiftDb} dB`
    );

    const dyn = measureDynRangeDb(ren.samples, ren.sr);
    assert.ok(dyn >= 12.0, `${preset}: expected living dynamic range >= 12 dB, got ${dyn} dB`);
  });
}
