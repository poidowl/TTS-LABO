import assert from "node:assert/strict";
import test from "node:test";
import {
  KAWAII_DISTILL_PRESETS,
  compileKawaiiDistillFs01,
  synthKawaiiDistill,
  parseJapanese,
} from "../neon/glassbox/kawaii_distill_core.mjs";
import { parseFs01Bytes, FS01_SR } from "../neon/fs01/fs01_codec.mjs";
import { evaluateUnifiedGate } from "../src/unified_gate.mjs";

test("parseJapanese handles kana, palatalization, geminates, and accent drops", () => {
  const tokens = parseJapanese("きょ'うも いちにち'、おつかれさま。");
  const moras = tokens.filter((t) => t.kind === "mora");
  assert.ok(moras.length >= 12);
  assert.equal(moras[0].c, "k");
  assert.equal(moras[0].v, "o");
  assert.equal(moras[0].pal, true);
  assert.equal(moras[0].accentDrop, true);
});

test("compileKawaiiDistillFs01 produces deterministic standard 52B FS01 scores", () => {
  const a = compileKawaiiDistillFs01("おはよ'う、きょうも いい て'んきだね。", { preset: "akina_silk" });
  const b = compileKawaiiDistillFs01("おはよ'う、きょうも いい て'んきだね。", { preset: "akina_silk" });
  assert.deepEqual(a.fs01, b.fs01);
  assert.equal(String.fromCharCode(...a.fs01.subarray(0, 4)), "FS01");
  const parsed = parseFs01Bytes(a.fs01);
  assert.equal(parsed.rows.length, a.rows);
  assert.ok(parsed.rows.length > 100);
});

test("HARI v5.8 passes all 8 TTS-LABO Unified Gates (PASS_ALL_GATES 8/8, 0/15 YATA, 0 mirror defects) on both presets", () => {
  for (const preset of Object.keys(KAWAII_DISTILL_PRESETS)) {
    const res = synthKawaiiDistill("きょ'うも いちにち'、おつかれさま。", { preset });
    assert.equal(res.sr, FS01_SR);
    assert.ok(res.samples.length > FS01_SR);
    const gate = evaluateUnifiedGate(res.samples, res.sr);
    assert.equal(
      gate.verdict,
      "PASS_ALL_GATES",
      `${preset} failed Unified Gate (${gate.passedCount}/${gate.totalChecks}): ${gate.failedIds.join(", ")}`,
    );
    assert.equal(gate.raw.mirror.coreVetoCount, 0);
    assert.equal(gate.raw.mirror.diagDefectCount, 0);
  }
});

test("otome_bright has higher median voiced F0 than akina_silk", () => {
  const getMedF0 = (preset) => {
    const { fs01 } = compileKawaiiDistillFs01("おはよ'う、きょうも いい て'んきだね。", { preset });
    const { rows } = parseFs01Bytes(fs01);
    const f0s = [];
    for (const r of rows) {
      const h1 = r.atoms.filter((a) => a.mag > 0.01 && a.freqHz >= 130 && a.freqHz <= 380).sort((x, y) => y.mag - x.mag)[0];
      if (h1) f0s.push(h1.freqHz);
    }
    f0s.sort((a, b) => a - b);
    return f0s[Math.floor(f0s.length / 2)];
  };
  const f0Akina = getMedF0("akina_silk");
  const f0Otome = getMedF0("otome_bright");
  assert.ok(f0Akina >= 220 && f0Akina <= 275, `akina_silk F0 out of range: ${f0Akina}`);
  assert.ok(f0Otome >= 250 && f0Otome <= 310, `otome_bright F0 out of range: ${f0Otome}`);
  assert.ok(f0Otome > f0Akina + 10, `Expected otome_bright (${f0Otome}) > akina_silk (${f0Akina}) + 10 Hz`);
});
