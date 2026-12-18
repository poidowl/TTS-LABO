import test from "node:test";
import assert from "node:assert/strict";
import {
  DEMON_FS01_DEFAULTS,
  resolveDemonFs01,
  renderDemonFs01,
  synthesizeDemonFs01,
} from "../neon/demon/demon_fs01_resolver.mjs";
import {
  FS01_SR,
  FS01_HEADER_BYTES,
  FS01_ROW_BYTES,
  parseFs01Bytes,
  decodeFs01,
} from "../neon/fs01/fs01_codec.mjs";
import { measureAirCaress1D } from "../src/air_caress.mjs";

test("resolveDemonFs01 produces deterministic, valid standard 52 B/10ms FS01 binary decodable by canonical decodeFs01", () => {
  const a = resolveDemonFs01("めがくりくりのこ");
  const b = resolveDemonFs01("めがくりくりのこ");
  assert.deepEqual(a.fs01, b.fs01, "FS01 output must be deterministic");
  assert.equal(a.sampleRate, FS01_SR);
  assert.equal(a.fs01.length, FS01_HEADER_BYTES + a.rows * FS01_ROW_BYTES);

  const parsed = parseFs01Bytes(a.fs01);
  assert.equal(parsed.sr, FS01_SR);
  assert.equal(parsed.rows.length, a.rows);
  let activeAtoms = 0;
  let nonZeroPhase = 0;
  for (const r of parsed.rows) {
    for (const at of r.atoms) {
      if (at.magQ > 0) {
        activeAtoms++;
        if (at.phaseQ !== 0) nonZeroPhase++;
      }
    }
  }
  assert.ok(activeAtoms > 200 && nonZeroPhase / activeAtoms > 0.9, "FS01 atom phases must be continuous (phaseRad)");

  const dec = decodeFs01(a.fs01);
  const samples = dec.samples || dec.pcm || dec;
  assert.ok(samples.length > FS01_SR * 0.8);
});

test("synthesizeDemonFs01 produces finite 48 kHz PCM with valid dynamics and zero digital electric clicks", () => {
  const line = "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？";
  const { pcm, sr, wav } = synthesizeDemonFs01(line, { ...DEMON_FS01_DEFAULTS });
  assert.equal(sr, 48000);
  assert.ok(wav instanceof Buffer && wav.length > 44);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    assert.ok(Number.isFinite(v), "non-finite sample");
    if (Math.abs(v) > peak) peak = Math.abs(v);
    sumSq += v * v;
  }
  const rmsDb = 20 * Math.log10(Math.sqrt(sumSq / pcm.length) + 1e-12);
  assert.ok(peak > 0.05 && peak <= 0.99, `unexpected peak: ${peak}`);
  assert.ok(rmsDb > -45 && rmsDb < -10, `unexpected RMS dBFS: ${rmsDb.toFixed(1)}`);

  const caress = measureAirCaress1D(pcm, sr);
  assert.ok(!caress.electricClickFlag, "Air-Caress detected electric click");
});

test("style: burikko produces deterministic, click-free 48 kHz PCM distinct from natural", () => {
  const nat = resolveDemonFs01("めがくりくりのこ", { style: "natural" });
  const bur1 = resolveDemonFs01("めがくりくりのこ", { style: "burikko" });
  const bur2 = resolveDemonFs01("めがくりくりのこ", { style: "burikko" });
  assert.deepEqual(bur1.fs01, bur2.fs01, "burikko FS01 output must be deterministic");
  assert.notDeepEqual(nat.fs01, bur1.fs01, "burikko must differ from natural");
  assert.equal(bur1.fs01.length, FS01_HEADER_BYTES + bur1.rows * FS01_ROW_BYTES);

  const line = "えへへ、なんだかてれちゃうな。もう、そんなにみつめないでよぉ。";
  const { pcm, sr } = synthesizeDemonFs01(line, { style: "burikko" });
  assert.equal(sr, 48000);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    assert.ok(Number.isFinite(pcm[i]), "non-finite sample");
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  assert.ok(peak > 0.05 && peak <= 0.99, `unexpected peak: ${peak}`);
  const caress = measureAirCaress1D(pcm, sr);
  assert.ok(!caress.electricClickFlag, "Air-Caress detected electric click in burikko");
});

