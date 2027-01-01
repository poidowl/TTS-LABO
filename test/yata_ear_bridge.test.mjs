import test from "node:test";
import assert from "node:assert/strict";
import {
  synthBioReference,
  DEFAULT_PROTOCOL,
  YATA_EAR_AXES_F79_F93,
  YATA_EAR_AXES_F79_F94,
  evaluateYataEarFalsifiers,
  exportYataEarPrecedentsJson,
} from "../src/index.mjs";

test("yata_ear_bridge relabels the 16 tts-lab mirror axes T11..T26 as F79..F94 (diagnostic_only) while preserving YATA_EAR_AXES_F79_F93", () => {
  assert.equal(YATA_EAR_AXES_F79_F93.length, 15);
  assert.equal(YATA_EAR_AXES_F79_F94.length, 16);
  const s = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "female_ideal", sr: 48000 });
  const r = evaluateYataEarFalsifiers(s.samples, s.sr);
  assert.equal(r.falsifiers.length, 16);
  r.falsifiers.forEach((f, i) => {
    assert.match(f.id, new RegExp(`^F${79 + i}_`));
    assert.match(f.ttsLabId, new RegExp(`^T${11 + i}_`));
    assert.equal(f.tier, "diagnostic_only");
  });
  const f94 = r.falsifiers.find((f) => f.id === "F94_BANDPASS_HISS_SHELF");
  assert.ok(f94 && f94.ttsLabId === "T26_BANDPASS_HISS_SHELF");
  assert.equal(f94.triggered, false, f94.evidence);
  const p = exportYataEarPrecedentsJson();
  assert.equal(p.precedents.length, 16);
  assert.match(p.version, /proposal/);
});

