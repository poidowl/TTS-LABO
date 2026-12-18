import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  textToExpectedPhoneticTokens,
  decodeBlindPhoneticTokens,
  falsifiedBlindAsrVariants,
  computeLevenshteinPhoneticScore,
  evaluateBlindPhoneticAsr,
  auditBlindPhoneticIntelligibility,
  evaluateCoreBlindspots,
  createSameMaeDecoyPair,
  synthBioReference,
  synthSolo02,
  applyTsuyaVoiceKoeShader,
  encodeKaruiToKoe,
  applyColloquialPhonologyKoe,
  renderHanabi,
  synthesizeDemonFs01,
} from "../src/index.mjs";
import {
  runStage10BlindAsr,
  buildNeutralSchwaTubeDecoy,
} from "../concepts/cinderella/experiments/run_stage10_blind_asr.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

test("textToExpectedPhoneticTokens extracts clean Japanese vowel + geminate sokuon stream and separates particles", () => {
  const r1 = textToExpectedPhoneticTokens("ちょっときいて、あさひがしずかにうみをてらす。");
  assert.equal(r1.allTokens.join(""), "oQoieaaiaiuaiuioeau");
  assert.ok(r1.contentTokens.includes("Q"));
  // Particles が, に, を are excluded from contentTokens while lexical moras remain
  assert.ok(r1.contentTokens.length < r1.allTokens.length);

  const r2 = textToExpectedPhoneticTokens("きゃきゅきょ、とうきょう！");
  // きゃ(a) きゅ(u) きょ(o) | と(o)+う(long glide skipped) きょ(o)+う(long glide skipped)
  assert.equal(r2.allTokens.join(""), "auooo");
});

test("H23-v1 Blind Cochlear-CMN Phoneme ASR operates strictly on (samples, sr) and cures Carbon H23-v0a/b/c Goodhart traps across 124 Hz to 292 Hz", () => {
  assert.equal(decodeBlindPhoneticTokens.length, 1, "decodeBlindPhoneticTokens(samples, sr=48000) must never require text or metadata");

  const phrase = "ちょっときいて、あさひがしずかにうみをてらす。";
  const exp = textToExpectedPhoneticTokens(phrase).allTokens;

  // 1. Wide-register pitch & VTL invariance: 124 Hz baritone male AND 286 Hz female BioRef
  const male = synthBioReference(phrase, { preset: "male_chest", sr: 48000 });
  const female = synthBioReference(phrase, { preset: "female_ideal", sr: 48000 });
  const rMaleV1 = evaluateBlindPhoneticAsr(male.samples, male.sr, phrase);
  const rFemV1 = evaluateBlindPhoneticAsr(female.samples, female.sr, phrase);
  const rMaleV0 = computeLevenshteinPhoneticScore(exp, falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(male.samples, male.sr).tokens);
  const rFemV0 = computeLevenshteinPhoneticScore(exp, falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(female.samples, female.sr).tokens);

  assert.equal(rMaleV1.pass, true);
  assert.equal(rFemV1.pass, true);
  assert.equal(rMaleV1.decodedSokuonCount, 1);
  assert.equal(rFemV1.decodedSokuonCount, 1);
  assert.ok(rMaleV1.accuracyPct >= 70.0 && rMaleV1.accuracyPct > rMaleV0.accuracyPct + 20.0);
  assert.ok(rFemV1.accuracyPct >= 70.0 && rFemV1.accuracyPct > rFemV0.accuracyPct + 25.0);

  // 2. Cures Carbon's -46.5 dB digital-zero sokuon bluff on both Hanabi GT2 (open-sky decay -> v0 missed Q=0)
  //    and Neon FS01 Girl 292 Hz (clean singleton stops -> v0 hallucinated Q=4 & 0% accuracy)
  const hanabi = renderHanabi(
    applyColloquialPhonologyKoe(applyTsuyaVoiceKoeShader(encodeKaruiToKoe(phrase).koeBytes)),
    "hitotsubu"
  );
  const v0Hanabi = falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(hanabi.samples, hanabi.sr);
  const v1Hanabi = evaluateBlindPhoneticAsr(hanabi.samples, hanabi.sr, phrase);
  assert.equal(v0Hanabi.tokens.filter((t) => t === "Q").length, 0, "Raw Carbon v0 misses Hanabi GT2 sokuon due to -46.5 dB digital-zero bias");
  assert.equal(v1Hanabi.decodedSokuonCount, 1, "H23-v1 detects exact Q=1 on Hanabi GT2");
  assert.ok(v1Hanabi.accuracyPct >= 73.0);

  const fs01Girl = synthesizeDemonFs01(phrase, { voice: "girl" });
  const v0Fs01 = falsifiedBlindAsrVariants.H23_v0a_rawCarbonLpc(fs01Girl.pcm, fs01Girl.sr);
  const v0Fs01Score = computeLevenshteinPhoneticScore(exp, v0Fs01.tokens);
  const v1Fs01 = evaluateBlindPhoneticAsr(fs01Girl.pcm, fs01Girl.sr, phrase);
  assert.ok(v0Fs01.tokens.filter((t) => t === "Q").length >= 3, "Raw Carbon v0 hallucinates >=3 false Qs on FS01 singleton stops");
  assert.equal(v1Fs01.decodedSokuonCount, 1, "Hirata geminate/singleton ratio self-calibration recovers exact Q=1 on FS01 Girl");
  assert.ok(v1Fs01.accuracyPct > v0Fs01Score.accuracyPct + 35.0);

  // 3. 24 kHz Rust-Wasm Solo02 cross-rate invariance
  const solo = synthSolo02(phrase);
  const v1Solo = evaluateBlindPhoneticAsr(solo.samples, solo.sr, phrase);
  assert.equal(v1Solo.pass, true);
  assert.ok(v1Solo.accuracyPct >= 80.0);
});

test("Anti-Goodhart Proof: H23-v1 and Core Blindspot 14 reject Neutral-Schwa Tube, Unbounded Geminate Voicing (chodo), and Wrong-Text decoys", () => {
  const rep = runStage10BlindAsr();
  assert.equal(rep.suite10B.cleanReference.pass, true);

  assert.equal(rep.suite10B.decoyUnboundedGeminateChodo.pass, false);
  assert.equal(rep.suite10B.decoyNeutralSchwaTube.pass, false);
  assert.ok(
    rep.suite10B.decoyNeutralSchwaTube.reasons.includes("vowel_space_centralization_schwa_slur"),
    `Expected neutral-schwa decoy to trigger vowel_space_centralization_schwa_slur, got ${rep.suite10B.decoyNeutralSchwaTube.reasons}`
  );
  assert.equal(rep.suite10B.decoyWrongTextMismatch.pass, false);
  assert.ok(rep.suite10B.decoyWrongTextMismatch.reasons.includes("blind_waveform_phoneme_intelligibility_collapse"));

  // Verify Blindspot 14 integration inside evaluateCoreBlindspots
  const pair = createSameMaeDecoyPair();
  const phrase = "ちょっときいて、あさひがしずかにうみをてらす。";
  const bio = synthBioReference(phrase, { preset: "female_ideal", sr: 48000 });
  const schwa = buildNeutralSchwaTubeDecoy(bio.samples, bio.sr, 286.0);

  const cleanAudit = evaluateCoreBlindspots({
    ...pair.human,
    sr: pair.sr,
    f0Hz: pair.f0Hz,
    blindAsrInput: { pcm: bio.samples, sr: bio.sr, expectedText: phrase },
  });
  assert.equal(cleanAudit.pass, true);
  assert.equal(cleanAudit.blindPhoneticAsr.pass, true);

  const schwaAudit = auditBlindPhoneticIntelligibility({
    pcm: schwa,
    sr: bio.sr,
    expectedText: phrase,
  });
  assert.equal(schwaAudit.pass, false);
  assert.ok(schwaAudit.reasons.includes("vowel_space_centralization_schwa_slur"));
});

test("cli.mjs --blind-asr runs clean-room waveform phoneme audit and outputs machine-readable JSON", () => {
  const out = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, "cli.mjs"), "--blind-asr", "-e", "hanabi", "--json", "ちょっときいて、あさひがしずかにうみをてらす。"],
    { cwd: REPO_ROOT, encoding: "utf8" }
  );
  const parsed = JSON.parse(out);
  assert.equal(parsed.pass, true);
  assert.equal(parsed.decodedSokuonCount, 1);
  assert.ok(parsed.accuracyPct > parsed.falsifiedCarbonV0AccuracyPct + 15.0);
});
