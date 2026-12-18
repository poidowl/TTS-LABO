import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  BUILTIN_AUTOPILOT_PROPOSALS,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  evaluateAutopilotProposals,
  evaluateFullEarGate,
  falsifiedCoreRendererVariants,
  renderKoeFullEar48k,
} from "../src/index.mjs";

const NODE_BIN = fs.existsSync("/usr/local/bin/node") ? "/usr/local/bin/node" : process.execPath;
const FLAGSHIP_TEXT = "ちょっときいて、あさひがしずかにうみをてらす。";

test("Unrigged 10-Gate Full-Ear Judge exposes Core legacy 88-tap noise-ring shortcut (REJECT 6/10) and passes Full-Ear H25-v1 (10/10)", () => {
  const rawKoe = applyTsuyaVoiceKoeShader(encodeKaruiToKoe(FLAGSHIP_TEXT).koeBytes);
  assert.equal((rawKoe.byteLength - 16) % 52, 0);

  // 1. Core's old self-crowned 88-tap frozen-noise-ring shortcut MUST fail unrigged 10-gate inspection
  const legacy = falsifiedCoreRendererVariants.H25_v0_rigged3GateNoiseRing88Tap(rawKoe, { speedScale: 1.0 });
  const legacyGate = evaluateFullEarGate(legacy.pcm, legacy.sr, FLAGSHIP_TEXT);
  assert.equal(legacyGate.totalChecks, 10);
  assert.equal(legacyGate.passed, false);
  assert.equal(legacyGate.verdict, "REJECT");
  assert.ok(legacyGate.failedIds.includes("VOWEL_SOBRIETY"));
  assert.ok(legacyGate.failedIds.includes("YATA_EAR_F79_F93"));
  assert.ok(legacyGate.failedIds.includes("AXES_10_PHYSIOLOGY"));
  assert.ok(legacyGate.failedIds.includes("BLIND_PHONEME_ASR"));

  // 2. Preserved intermediate self-falsifications H24-v0b and H24-v0c remain executable and falsifiable
  const v0b = falsifiedCoreRendererVariants.H24_v0b_whitenedNoiseRing88Tap(rawKoe);
  const v0bGate = evaluateFullEarGate(v0b.pcm, v0b.sr, FLAGSHIP_TEXT);
  assert.equal(v0bGate.passed, false);
  assert.ok(v0bGate.failedIds.includes("BLIND_PHONEME_ASR"));

  const v0c = falsifiedCoreRendererVariants.H24_v0c_preEmphasisChisel88Tap(rawKoe);
  const v0cGate = evaluateFullEarGate(v0c.pcm, v0c.sr, FLAGSHIP_TEXT);
  assert.equal(v0cGate.passed, false);

  // 3. New H25-v1 Full-Ear GT2 + Closed-Loop Titze Subglottal + 3.58 kHz Silk renderer clears all 10/10 gates!
  const fullEar = renderKoeFullEar48k(rawKoe, { speedScale: 1.0 });
  assert.equal((fullEar.koeBytes.byteLength - 16) % 52, 0);
  const fullGate = evaluateFullEarGate(fullEar.pcm, fullEar.sr, FLAGSHIP_TEXT);
  assert.equal(fullGate.totalChecks, 10);
  assert.equal(
    fullGate.passed,
    true,
    `Expected 10/10 PASS_ALL_GATES, failed: ${fullGate.failedIds.join(", ")}`
  );
  assert.equal(fullGate.passedCount, 10);
  assert.ok(fullGate.observations.blindAsr.accuracyPct >= 80.0);
  assert.equal(fullGate.observations.blindAsr.decodedSokuonCount, 1);

  // 4. At 1.55x fast speech, waveform-level geminate sokuon `っ` (`ちょっと`) survives FDN reverb (`Q = 1/1`)
  const fastEar = renderKoeFullEar48k(rawKoe, { speedScale: 1.55 });
  const fastGate = evaluateFullEarGate(fastEar.pcm, fastEar.sr, FLAGSHIP_TEXT);
  assert.equal(fastGate.observations.blindAsr.pass, true);
  assert.equal(fastGate.observations.blindAsr.decodedSokuonCount, 1);
  assert.ok(!fastGate.failedIds.includes("MIMI_01"));
});

test("cli.mjs --gate enforces all 10 Full-Ear gates (tsuya_synergy exits 0 with 10/10, dethroned tsuya_noisering_v0 exits 1)", () => {
  const cliPath = path.resolve(process.cwd(), "cli.mjs");

  const passRun = spawnSync(
    NODE_BIN,
    [cliPath, "--gate", "-e", "tsuya_synergy", FLAGSHIP_TEXT, "--json"],
    { encoding: "utf8" }
  );
  assert.equal(passRun.status, 0, `Expected exit 0, stderr=${passRun.stderr}\nstdout=${passRun.stdout}`);
  const passJson = JSON.parse(passRun.stdout);
  assert.equal(passJson.totalChecks, 10);
  assert.equal(passJson.passedCount, 10);
  assert.equal(passJson.verdict, "PASS_ALL_GATES");

  const failRun = spawnSync(
    NODE_BIN,
    [cliPath, "--gate", "-e", "tsuya_noisering_v0", FLAGSHIP_TEXT, "--json"],
    { encoding: "utf8" }
  );
  assert.equal(failRun.status, 1, "Expected dethroned 88-tap noise-ring shortcut to exit 1 under 10-gate CLI");
  const failJson = JSON.parse(failRun.stdout);
  assert.equal(failJson.totalChecks, 10);
  assert.equal(failJson.verdict, "REJECT");
  assert.ok(failJson.failedIds.includes("BLIND_PHONEME_ASR"));
});

test("Autopilot v3 dethrones AUTO-H25-v0 (0/12 on 10 gates) and promotes AUTO-H25-v1 (12/12 Blind ASR & MIMI, >=9.2/10 mean gates)", () => {
  const cycle3 = BUILTIN_AUTOPILOT_PROPOSALS.filter((p) =>
    ["AUTO-H25-v0", "AUTO-H25-v1"].includes(p.id)
  );
  const report = evaluateAutopilotProposals(cycle3);
  const byId = Object.fromEntries(report.decisions.map((d) => [d.id, d]));

  assert.equal(byId["AUTO-H25-v0"].status, "AUTO_FALSIFIED");
  assert.equal(byId["AUTO-H25-v0"].metrics.candClean10Runs, "0/12");
  assert.ok(byId["AUTO-H25-v0"].metrics.candMeanGatesOf10 < 6.0);

  assert.equal(byId["AUTO-H25-v1"].status, "AUTO_PROMOTED_PARETO_WIN");
  assert.equal(byId["AUTO-H25-v1"].metrics.candBlindAsrPassRuns, "12/12");
  assert.equal(byId["AUTO-H25-v1"].metrics.candMimiPassRuns, "12/12");
  assert.equal(byId["AUTO-H25-v1"].metrics.candMirrorCorePassRuns, "12/12");
  assert.ok(byId["AUTO-H25-v1"].metrics.candMeanGatesOf10 >= 9.2);
});
