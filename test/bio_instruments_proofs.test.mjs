import test from "node:test";
import assert from "node:assert/strict";
import { synthesizeMindlinBirdsong } from "../src/avian_syrinx_mindlin.mjs";
import {
  synthesizePhysicalInstrumentShowcase,
  speakKanaWithPhysicalExciter,
} from "../src/physical_instruments.mjs";

test("Gabriel Mindlin Bipartite Avian Syrinx + Orthogonal Trachea + OEC Helmholtz synthesizes all 4 species passively", () => {
  for (const species of ["canary", "nightingale", "zebra_finch", "biphonic_cowbird"]) {
    const res = synthesizeMindlinBirdsong({ species, durationSec: 0.8, sr: 24000 });
    assert.equal(res.samples.length, 19200);
    assert.ok(res.samples.every((v) => Number.isFinite(v)), `Non-finite sample in ${species}`);
    let rms = 0.0;
    for (let i = 0; i < res.samples.length; i++) rms += res.samples[i] * res.samples[i];
    rms = Math.sqrt(rms / res.samples.length);
    assert.ok(rms > 0.05, `Expected active self-oscillating birdsong RMS > 0.05 for ${species}, got ${rms}`);
    assert.equal(res.tracheaPassivity.passivityVerified, true, `Trachea passivity failed for ${species}`);
  }
});

test("Physical Musical Instruments (Clarinet, Shakuhachi, Brass Lip-Reed, Bowed Cello) & Singing-Instrument Talk-Box", () => {
  for (const inst of ["shakuhachi", "clarinet", "brass", "cello"]) {
    const res = synthesizePhysicalInstrumentShowcase(inst, 24000);
    assert.ok(res.samples.length > 24000);
    assert.ok(res.samples.every((v) => Number.isFinite(v)), `Non-finite sample in ${inst}`);
  }

  for (const exc of ["cello", "clarinet", "syrinx"]) {
    const talk = speakKanaWithPhysicalExciter("こんにちは、うたうがっきです。", exc, { sr: 24000 });
    assert.ok(talk.samples.length > 20000);
    assert.equal(
      talk.passivityCertificate.passivityVerified,
      true,
      `44-cell vocal-tract Lyapunov passivity failed on ${exc}`
    );
  }
});
