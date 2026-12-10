import test from "node:test";
import assert from "node:assert/strict";
import {
  synthBioReference,
  DEFAULT_PROTOCOL,
  YATA_EAR_AXES_F79_F93,
  evaluateYataEarFalsifiers,
  exportYataEarPrecedentsJson,
} from "../src/index.mjs";

test("yata_ear_bridge relabels the 15 tts-lab mirror axes T11..T25 as proposed F79..F93 (diagnostic_only)", () => {
  assert.equal(YATA_EAR_AXES_F79_F93.length, 15);
  const s = synthBioReference(DEFAULT_PROTOCOL.L1, { preset: "female_ideal", sr: 48000 });
  const r = evaluateYataEarFalsifiers(s.samples, s.sr);
  assert.equal(r.falsifiers.length, 15);
  r.falsifiers.forEach((f, i) => {
    assert.match(f.id, new RegExp(`^F${79 + i}_`));
    assert.match(f.ttsLabId, new RegExp(`^T${11 + i}_`));
    assert.equal(f.tier, "diagnostic_only");
  });
  const p = exportYataEarPrecedentsJson();
  assert.equal(p.precedents.length, 15);
  assert.match(p.version, /proposal/);
});
