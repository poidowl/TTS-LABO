import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeClearVoiceKoe,
  applyClearVoiceKoeShader,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  resolveMetaKoe,
  renderMetaKoeToWav,
  renderKoeToWav,
} from "../src/neon_clear_koe.mjs";
import { evaluateMimi01, measureVowelSobriety, measureCrossBandLink1D } from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("neon/clear_voice.koe and neon/tsuya_voice.koe resolve as self-describing meta-spectral .koe and render clean audio", () => {
  for (const [file, ontology] of [
    ["clear_voice.koe", "neon-clear-voice"],
    ["tsuya_voice.koe", "neon-tsuya-voice"],
  ]) {
    const metaPath = path.join(ROOT, "neon", file);
    const text = fs.readFileSync(metaPath, "utf8");
    const resolved = resolveMetaKoe(text);
    assert.equal(resolved.mode, "meta-spectral");
    assert.equal(resolved.schema.ontology, ontology);
    assert.ok(resolved.koeBytes.length > 16);

    const rendered = renderMetaKoeToWav(text);
    assert.ok(rendered.pcm.length > rendered.sr * 1.5);
    let finite = true;
    for (let i = 0; i < rendered.pcm.length; i++) {
      if (!Number.isFinite(rendered.pcm[i])) { finite = false; break; }
    }
    assert.ok(finite, `Rendered PCM from ${file} must be finite`);
  }
});

test("Karui clear & tsuya voices encode to KOE1, clear lab meters, and gain gloss under .koe->.koe shaders", () => {
  const phrase = "あした、すきなけしきをみにいこう。";
  const clearKoe = encodeKaruiToKoe(phrase, { preset: "karui", seed: 2026 });
  const tsuyaKoe = encodeKaruiToKoe(phrase, { preset: "tsuya", seed: 2026 });

  assert.equal(clearKoe.analysis.isClearVoice, true);
  assert.ok(clearKoe.analysis.clearMarginDb >= 20);
  assert.ok(clearKoe.analysis.voicedSlopeDb <= -20);
  assert.ok(clearKoe.analysis.airSyncCosine >= 0.5);
  assert.ok(clearKoe.analysis.sampleRate > 0 && clearKoe.analysis.hopSamples > 0);

  // Tsuya synth elevates 3.35 kHz Speaker's Ring gloss while staying MIMI/Link/Sobriety clean
  assert.ok(
    tsuyaKoe.analysis.ringGlossDb > clearKoe.analysis.ringGlossDb,
    `tsuya ringGlossDb (${tsuyaKoe.analysis.ringGlossDb}) should exceed clear (${clearKoe.analysis.ringGlossDb})`
  );
  assert.equal(evaluateMimi01(tsuyaKoe.samples, tsuyaKoe.sr).rules.SOLO.status, "PASS");
  assert.equal(measureCrossBandLink1D(tsuyaKoe.samples, tsuyaKoe.sr).status, "COHERENT");
  assert.equal(measureVowelSobriety(tsuyaKoe.samples, tsuyaKoe.sr).status, "SOBER_CRISP");

  // Saved binary specimens match KOE1 header
  for (const fn of ["karui_clear_voice.koe", "karui_tsuya_voice.koe"]) {
    const saved = fs.readFileSync(path.join(ROOT, "neon", fn));
    assert.equal(saved.subarray(0, 4).toString("ascii"), "KOE1");
    assert.equal(analyzeClearVoiceKoe(saved).isClearVoice, true);
  }

  // .koe -> .koe Clear-Voice shader boosts clearMarginDb and silkDomeDb
  const shadedClear = applyClearVoiceKoeShader(clearKoe.koeBytes);
  const shadedClearA = analyzeClearVoiceKoe(shadedClear);
  assert.ok(shadedClearA.clearMarginDb > clearKoe.analysis.clearMarginDb);
  assert.ok(shadedClearA.silkDomeDb > clearKoe.analysis.silkDomeDb);

  // .koe -> .koe Tsuya shader boosts ringGlossDb, phaseCoherence, and achieves isTsuyaVoice
  const shadedTsuya = applyTsuyaVoiceKoeShader(clearKoe.koeBytes);
  const shadedTsuyaA = analyzeClearVoiceKoe(shadedTsuya);
  assert.equal(shadedTsuyaA.isTsuyaVoice, true);
  assert.ok(shadedTsuyaA.ringGlossDb > clearKoe.analysis.ringGlossDb + 3.0);
  assert.ok(shadedTsuyaA.phaseCoherence > clearKoe.analysis.phaseCoherence + 0.2);

  // Render Tsuya-shaded KOE1 back to WAV and verify MIMI 0.1 clean
  const wavOut = renderKoeToWav(shadedTsuya);
  const mimi = evaluateMimi01(wavOut.pcm, wavOut.sr);
  assert.equal(mimi.rules.SOLO.status, "PASS", `MIMI failed after Tsuya .koe shader: count=${mimi.rules.SOLO.count}`);
});
