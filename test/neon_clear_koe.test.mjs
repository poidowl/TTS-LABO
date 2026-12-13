import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeClearVoiceKoe,
  applyClearVoiceKoeShader,
  encodeKaruiToKoe,
  resolveMetaKoe,
  renderMetaKoeToWav,
  renderKoeToWav,
} from "../src/neon_clear_koe.mjs";
import { evaluateMimi01 } from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("neon/clear_voice.koe resolves as self-describing meta-spectral .koe and renders clean audio", () => {
  const metaPath = path.join(ROOT, "neon", "clear_voice.koe");
  const text = fs.readFileSync(metaPath, "utf8");
  const resolved = resolveMetaKoe(text);
  assert.equal(resolved.mode, "meta-spectral");
  assert.equal(resolved.schema.ontology, "neon-clear-voice");
  assert.ok(resolved.koeBytes.length > 16);

  const rendered = renderMetaKoeToWav(text);
  assert.ok(rendered.pcm.length > rendered.sr * 1.5);
  let finite = true;
  for (let i = 0; i < rendered.pcm.length; i++) {
    if (!Number.isFinite(rendered.pcm[i])) { finite = false; break; }
  }
  assert.ok(finite, "Rendered PCM from clear_voice.koe must be finite");
});

test("Karui clear voice encodes to KOE1, passes Clear-Voice 4-axis criteria, and improves under .koe->.koe shader", () => {
  const { koeBytes, analysis } = encodeKaruiToKoe("あした、すきなけしきをみにいこう。", {
    preset: "karui",
    seed: 2026,
  });
  assert.equal(analysis.isClearVoice, true);
  assert.ok(analysis.clearMarginDb >= 20, `clearMarginDb too low: ${analysis.clearMarginDb}`);
  assert.ok(analysis.voicedSlopeDb <= -20, `voicedSlopeDb too flat: ${analysis.voicedSlopeDb}`);
  assert.ok(analysis.airSyncCosine >= 0.5, `airSyncCosine too low: ${analysis.airSyncCosine}`);
  assert.ok(analysis.sampleRate > 0 && analysis.hopSamples > 0);

  // Saved binary specimen matches KOE1 header & clear-voice properties
  const saved = fs.readFileSync(path.join(ROOT, "neon", "karui_clear_voice.koe"));
  assert.equal(saved.subarray(0, 4).toString("ascii"), "KOE1");
  const savedAnalysis = analyzeClearVoiceKoe(saved);
  assert.equal(savedAnalysis.isClearVoice, true);

  // .koe -> .koe Clear-Voice shader boosts clearMarginDb, silkDomeDb, and airSyncCosine without PCM roundtrip
  const shaded = applyClearVoiceKoeShader(koeBytes);
  const shadedAnalysis = analyzeClearVoiceKoe(shaded);
  assert.ok(shadedAnalysis.clearMarginDb > analysis.clearMarginDb);
  assert.ok(shadedAnalysis.silkDomeDb > analysis.silkDomeDb);
  assert.ok(shadedAnalysis.airSyncCosine >= analysis.airSyncCosine);

  // Render shaded KOE1 back to WAV and verify MIMI 0.1 clean
  const wavOut = renderKoeToWav(shaded);
  const mimi = evaluateMimi01(wavOut.pcm, wavOut.sr);
  assert.equal(mimi.rules.SOLO.status, "PASS", `MIMI failed after .koe shader: count=${mimi.rules.SOLO.count}`);
});
