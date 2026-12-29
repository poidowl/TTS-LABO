import test from "node:test";
import assert from "node:assert/strict";
import {
  MANZAI_NOEME_IDS,
  MANZAI_ACT_IDS,
  READABLE_MANZAI_CODES,
  buildManzaiDuoVessels,
  normalizeManzaiKana,
  generateKeihanFrames,
  compareFs01VsDm02OnSeat,
  applyManzaiNoemeOperators,
  synthesizeManzaiTurn,
  observeManzaiTurnPairBlind,
  classifyLegacyKeywordAct,
  inferManzaiNoemesFromDiscourse,
  encodeFs01ZeroRleBase64,
  decodeFs01ZeroRleBase64,
  runManzaiDuoGenesisStudy,
  buildManzaiAuditionBundle,
  auditRepositoryWithDyckNoemes,
} from "../concepts/genesis/cognition/index.mjs";
import { loadDefaultVoiceLaws } from "../concepts/genesis/quickstart/engine.mjs";

// Run the full study once for assertions to keep test suite fast and deterministic.
let _cachedReport = null;
function getStudyReport() {
  if (!_cachedReport) _cachedReport = runManzaiDuoGenesisStudy({ seed: 20261229 });
  return _cachedReport;
}

test("Mac and PC VesselOp vocal tracts pass privacy audit and yield distinct FS01 voices", () => {
  const vessels = buildManzaiDuoVessels();
  assert.equal(vessels.audits.Mac.ok, true);
  assert.equal(vessels.audits.PC.ok, true);
  assert.ok(vessels.audits.Mac.byteLength < 1024);
  assert.ok(vessels.audits.PC.byteLength < 1024);
  assert.ok(vessels.pairDistance > 2.0, `Expected distinct Lie distance, got ${vessels.pairDistance}`);

  const r = getStudyReport();
  const tv = r.throatAudit.vessels;
  assert.ok(tv.Mac.medianHz >= 215 && tv.Mac.medianHz <= 285, `Mac medianHz=${tv.Mac.medianHz}`);
  assert.ok(tv.PC.medianHz >= 135 && tv.PC.medianHz <= 190, `PC medianHz=${tv.PC.medianHz}`);
  assert.equal(tv.Mac.mimiSolo, 0);
  assert.equal(tv.PC.mimiSolo, 0);
  assert.ok(
    tv.genesisTimbreSeparationDb > tv.flatTimbreSeparationDb,
    `Expected Genesis timbre separation (${tv.genesisTimbreSeparationDb}) > D0 flat (${tv.flatTimbreSeparationDb})`,
  );
});

test("FS01 (132B) preserves PC baritone register while DM02 (8B) clamps above 215 Hz", () => {
  const cmp = compareFs01VsDm02OnSeat("PC", "なんでって、れいぞうこのほうが、くつしたもすずしいやろ。");
  assert.equal(cmp.fs01.clampedToFloor, false);
  assert.equal(cmp.fs01.bytesPerRow, 132);
  assert.ok(cmp.fs01.medianHz < 190, `FS01 PC medianHz should be <190, got ${cmp.fs01.medianHz}`);
  assert.ok(cmp.dm02.medianHz >= 215, `DM02 PC medianHz should clamp >=215, got ${cmp.dm02.medianHz}`);
  assert.ok(cmp.dm02.clampedFrames > 0);
});

test("Keihan voicing preserves high-vowel nuclei relative to Tokyo devoicing variants", () => {
  const vl = loadDefaultVoiceLaws();
  const reading = normalizeManzaiKana("きっぷとうそつけ、ちがうがな、ふつうやで。");
  const kOn = generateKeihanFrames(reading, vl, { speed: 1.15, keihanVoicing: true });
  const kOff = generateKeihanFrames(reading, vl, { speed: 1.15, keihanVoicing: false });
  assert.ok(kOn.voicedNucleusRatio >= kOff.voicedNucleusRatio);
  assert.equal(kOn.devoicedCount, 0);
});

test("Strict blind observer rejects non-PCM input and parameter operator rejects un-derived params", () => {
  assert.throws(() => observeManzaiTurnPairBlind("not pcm", new Float32Array(8192), 100), TypeError);
  assert.throws(() => observeManzaiTurnPairBlind(new Float32Array(8192), "not pcm", 100), TypeError);
  assert.throws(() => observeManzaiTurnPairBlind(new Float32Array(8192), new Float32Array(8192), NaN), TypeError);
  assert.throws(
    () => applyManzaiNoemeOperators([], [], READABLE_MANZAI_CODES.furi_setup, { params: { derivedFromBlindAudio: false } }),
    TypeError,
  );
});

test("Blind 6-domain discovery passes AE gradient check, couples domains, and generalizes on holdout", () => {
  const r = getStudyReport();
  const d = r.discovery;
  assert.equal(d.gradCheck.ok, true, `AE grad check failed: ${d.gradCheck.maxRelDiff}`);
  assert.ok(d.gradCheck.maxRelDiff < 1e-5);
  assert.ok(d.coupling.kappaCouple > 0.15, `Expected positive coupling contraction, got ${d.coupling.kappaCouple}`);
  assert.ok(d.coupling.rvMatrix.D_REL, "Expected D_REL in 6x6 RV matrix");
  assert.ok(d.unsupervisedPurity >= 0.8, `Unsupervised purity=${d.unsupervisedPurity}`);
  assert.ok(d.holdoutAccuracy >= 0.8, `Holdout accuracy=${d.holdoutAccuracy}`);
});

test("D3 outperforms D0/D1 in closed-loop blind recovery and beats D2 on unseen keyword-free lines", () => {
  const r = getStudyReport();
  const b = r.baselines;
  assert.ok(
    b.D3_GENESIS_MANZAI_NOEMES.hits > b.D1_GENESIS_THROAT_ONLY.hits,
    `Expected D3 (${b.D3_GENESIS_MANZAI_NOEMES.hits}) > D1 (${b.D1_GENESIS_THROAT_ONLY.hits})`,
  );
  assert.ok(
    b.D3_GENESIS_MANZAI_NOEMES.hits >= b.D0_LEGACY_FLAT_THROAT.hits,
    `Expected D3 >= D0`,
  );
  assert.ok(
    b.D3_GENESIS_MANZAI_NOEMES.hits >= 5,
    `Expected D3 >= 5/6 closed-loop blind recovery, got ${b.D3_GENESIS_MANZAI_NOEMES.hits}/6`,
  );
  assert.ok(
    b.D3_GENESIS_MANZAI_NOEMES.unseenKeywordFreeHits > b.D2_KEYWORD_HEURISTIC_UNSEEN.hits,
    `Expected D3 discourse (${b.D3_GENESIS_MANZAI_NOEMES.unseenKeywordFreeHits}) > legacy keyword (${b.D2_KEYWORD_HEURISTIC_UNSEEN.hits})`,
  );
  assert.ok(
    b.D3_GENESIS_MANZAI_NOEMES.unseenAcousticHits >= 5,
    `Expected unseen D3 acoustic recovery >= 5/6, got ${b.D3_GENESIS_MANZAI_NOEMES.unseenAcousticHits}/6`,
  );
  // Spot-check legacy keyword collapse vs non-tautological discourse planner (no actId/roleHint)
  assert.equal(classifyLegacyKeywordAct("さっきから、ずれてんぞ、もどせや！", "PC"), "tatamikake_boke");
  assert.equal(classifyLegacyKeywordAct("それじゃ、ぜんぶまざってしまうやろ！", "PC"), "furi_setup");
  const dPlan = inferManzaiNoemesFromDiscourse({
    seatRole: "tsukkomi",
    turnIndex: 1,
    totalTurns: 4,
    textKana: "それじゃ、ぜんぶまざってしまうやろ！",
  });
  assert.equal(dPlan.actId, "kuigimi_tsukkomi");
  const dNori = inferManzaiNoemesFromDiscourse({
    seatRole: "tsukkomi",
    turnIndex: 2,
    totalTurns: 4,
    textKana: "ふむ、そらまでとびそうなきがするわ、おちろや！",
  });
  assert.equal(dNori.actId, "nori_tsukkomi");
});

test("All 3 multi-turn 48 kHz skits preserve clocks, 4-mouth isolation, overlap timing, and zero MIMI SOLO", () => {
  const r = getStudyReport();
  assert.equal(r.skits.length, 3);
  let totalOverlaps = 0;
  for (const skit of r.skits) {
    assert.equal(skit.turns.length, 4);
    assert.equal(skit.allClocksValid, true, `${skit.id} had invalid KKR1 clock`);
    assert.equal(skit.mimiSoloTotal, 0, `${skit.id} had MIMI SOLO=${skit.mimiSoloTotal}`);
    totalOverlaps += skit.overlapCount;
    for (const t of skit.turns) {
      assert.equal(t.mouths.maru3, t.seat === "Mac");
      assert.equal(t.mouths.robo, t.seat === "PC");
      assert.equal(t.mouths.guest, false);
      assert.equal(t.mouths.mc, false);
    }
  }
  assert.ok(totalOverlaps >= 2, `Expected physical kuigimi overlaps across skits, got ${totalOverlaps}`);
});

test("1.00x..1.55x hayakuchi sweep keeps finite PCM, sokuon closures, and PC/Mac F0 separation", () => {
  const r = getStudyReport();
  assert.equal(r.hayakuchiSweep.length, 8);
  for (const spd of [1.0, 1.15, 1.35, 1.55]) {
    const pc = r.hayakuchiSweep.find((x) => x.speed === spd && x.seat === "PC");
    const mac = r.hayakuchiSweep.find((x) => x.speed === spd && x.seat === "Mac");
    assert.ok(pc && mac);
    assert.equal(pc.allFinite, true);
    assert.equal(mac.allFinite, true);
    assert.equal(pc.mimiSolo, 0);
    assert.equal(mac.mimiSolo, 0);
    assert.ok(pc.peak < 0.99 && mac.peak < 0.99);
    assert.equal(pc.clockValid, true);
    assert.equal(mac.clockValid, true);
    assert.ok(pc.sokuonCount >= 4 && mac.sokuonCount >= 4, `Expected preserved sokuon closures at ${spd}x`);
    assert.ok(
      pc.medianHz < 190 && mac.medianHz > 215,
      `F0 separation violated at ${spd}x: PC=${pc.medianHz}, Mac=${mac.medianHz}`,
    );
  }
});

test("Surgical 5-noeme ablation is causally load-bearing and RESTORED_ALL matches bit-exact", () => {
  const r = getStudyReport();
  assert.equal(r.ablations.leaveOneOut.length, MANZAI_NOEME_IDS.length);
  for (const ab of r.ablations.leaveOneOut) {
    assert.ok(ab.maxPcmDelta !== 0 || ab.maxGapDeltaMs > 0, `${ab.label} had zero PCM and gap impact!`);
    assert.ok(ab.hits < r.ablations.full.hits, `${ab.label} did not degrade below full (${ab.hits} vs ${r.ablations.full.hits})`);
  }
  assert.ok(r.ablations.dropAll.hits < r.ablations.full.hits);
  assert.equal(r.ablations.restoredAll.hits, r.ablations.full.hits);
  assert.equal(r.ablations.restoredAll.maxAbsPcmDiff, 0);
});

test("Zero-RLE FS01 Base64 codec round-trips byte-exact including >255 zero runs", () => {
  const t = synthesizeManzaiTurn({ seat: "Mac", text: "ちょっときいてや。", seed: 108 });
  const encoded = encodeFs01ZeroRleBase64(t.fs01Bytes);
  const decoded = decodeFs01ZeroRleBase64(encoded);
  assert.equal(Buffer.compare(Buffer.from(t.fs01Bytes), Buffer.from(decoded)), 0);

  const zeros = new Uint8Array(600);
  zeros[0] = 70;
  zeros[599] = 99;
  const decZ = decodeFs01ZeroRleBase64(encodeFs01ZeroRleBase64(zeros));
  assert.equal(Buffer.compare(Buffer.from(zeros), Buffer.from(decZ)), 0);
});

test("Audition bundle and cognition self-audit remain clean", () => {
  const r = getStudyReport();
  const bundle = buildManzaiAuditionBundle(r);
  assert.equal(bundle.skits.length, 3);
  assert.ok(bundle.skits[0].legacyTurns && bundle.skits[0].legacyTurns.length === 4);
  assert.ok(bundle.mixerSeeds.Mac.line_fridge.fs01Z64.length > 0);
  assert.ok(bundle.mixerSeeds.PC.line_nori.fs01Z64.length > 0);
  assert.equal(MANZAI_ACT_IDS.length, 6);

  const dyckAudit = auditRepositoryWithDyckNoemes({
    targetDir: new URL("../concepts/genesis/cognition", import.meta.url).pathname,
  });
  assert.equal(dyckAudit.findingCount, 0, JSON.stringify(dyckAudit.findings));
  assert.equal(dyckAudit.hygieneViolations, 0);
});
