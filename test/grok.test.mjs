import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decodeWav } from "../src/wav.mjs";
import {
  GROK_ENGINES,
  resolveGrokEngine,
  synthGrok,
} from "../src/grok.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PHRASE = "あした、すきなけしきをみにいこう。";

function peakOf(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    assert.ok(Number.isFinite(samples[i]), `Non-finite sample at ${i}`);
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  return peak;
}

test("grok lists Haruko-family voices and Astra Solo 02", () => {
  const ids = GROK_ENGINES.map((engine) => engine.id);
  for (const id of ["haruko", "koharu", "sayo", "tsuya_neon", "tsuya_deep", "tsuya_fresh", "solo02"]) {
    assert.ok(ids.includes(id), `missing ${id}`);
  }
  assert.equal(resolveGrokEngine("haruko").family, "haruko");
  assert.equal(resolveGrokEngine("solo02").family, "solo02");
  assert.equal(resolveGrokEngine("astra"), null);
  assert.equal(resolveGrokEngine("astra", { aliases: true }).id, "solo02");
  assert.equal(resolveGrokEngine("astra-solo02", { aliases: true }).id, "solo02");
});

test("grok speaks the same kana on Haruko (48 kHz) and Solo 02 (24 kHz KOE1)", () => {
  const harukoA = synthGrok(PHRASE, { engine: "haruko", seed: 2026 });
  const harukoB = synthGrok(PHRASE, { engine: "haruko", seed: 2026 });
  const solo = synthGrok(PHRASE, { engine: "solo02" });
  const viaAlias = synthGrok(PHRASE, { engine: "astra" });

  assert.equal(harukoA.sr, 48000);
  assert.equal(harukoA.samples.length, harukoB.samples.length);
  assert.equal(harukoA.samples[1000], harukoB.samples[1000]);
  assert.ok(harukoA.samples.length > 48000 * 0.8);
  const harukoPeak = peakOf(harukoA.samples);
  assert.ok(harukoPeak > 0.2 && harukoPeak <= 0.98, `haruko peak ${harukoPeak}`);
  const harukoWav = decodeWav(harukoA.wav);
  assert.equal(harukoWav.sampleRate, 48000);
  assert.equal(harukoWav.samples.length, harukoA.samples.length);

  assert.equal(solo.sr, 24000);
  assert.equal(solo.engine, "solo02");
  assert.equal(solo.reading, PHRASE);
  assert.ok(solo.samples.length > 24000 * 0.8);
  assert.equal(solo.samples.length % 240, 0);
  const soloPeak = peakOf(solo.samples);
  assert.ok(soloPeak > 0.05 && soloPeak <= 0.905, `solo02 peak ${soloPeak}`);
  const dv = new DataView(solo.koe.buffer, solo.koe.byteOffset, solo.koe.byteLength);
  assert.equal(String.fromCharCode(solo.koe[0], solo.koe[1], solo.koe[2], solo.koe[3]), "KOE1");
  assert.equal(dv.getUint16(4, true), 1);
  assert.equal(dv.getUint32(6, true), 24000);
  assert.equal(dv.getUint32(10, true), solo.samples.length);
  const soloWav = decodeWav(solo.wav);
  assert.equal(soloWav.sampleRate, 24000);
  assert.equal(soloWav.samples.length, solo.samples.length);

  assert.equal(viaAlias.sr, 24000);
  assert.equal(viaAlias.samples.length, solo.samples.length);
  assert.equal(viaAlias.samples[400], solo.samples[400]);
});

test("grok Solo 02 uses Haruko's lexicon and rejects a reading it cannot speak", () => {
  const spoken = synthGrok("明日、空。", { engine: "solo02" });
  assert.equal(spoken.reading, "あした、そら。");
  assert.ok(spoken.samples.length > 24000 * 0.4);
  assert.throws(() => synthGrok("漢字だけ", { engine: "solo02" }), /Solo 02:/);
  assert.throws(() => synthGrok(PHRASE, { engine: "no-such-voice" }), /Unknown engine/);
});

test("grok Solo 02 rate changes duration", () => {
  const fast = synthGrok("やわらかい、こえ。", { engine: "solo02", rate: 1.5 });
  const slow = synthGrok("やわらかい、こえ。", { engine: "solo02", rate: 0.7 });
  assert.ok(slow.samples.length > fast.samples.length * 1.3);
});

test("grok command writes a WAV for haruko and solo02", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grok-tts-"));
  const cases = [
    ["haruko", 48000],
    ["solo02", 24000],
  ];
  for (const [engine, sr] of cases) {
    const out = path.join(dir, `${engine}.wav`);
    const run = spawnSync(
      process.execPath,
      ["grok.mjs", "-e", engine, PHRASE, "-o", out],
      { cwd: ROOT, encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr || run.stdout);
    assert.match(run.stdout, new RegExp(`engine=${engine}`));
    const wav = decodeWav(fs.readFileSync(out));
    assert.equal(wav.sampleRate, sr);
    assert.ok(wav.samples.length > sr * 0.8);
    assert.ok(peakOf(wav.samples) > 0.05);
  }
});
