import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  DEFAULT_SENTENCE,
  fitLocalVoice,
  listBuiltinVoices,
  normalizeQuickstartText,
  packStandaloneGenesis,
  speakGenesis,
} from "../concepts/genesis/quickstart/index.mjs";
import { encodeWav } from "../src/wav.mjs";

test("1. Instant zero-setup Genesis speaks cleanly with MIMI SOLO=0 and COHERENT link", () => {
  const reading = normalizeQuickstartText(DEFAULT_SENTENCE);
  assert.ok(reading.includes("ろくおん"));
  assert.ok(reading.includes("きそくひょう"));

  const res = speakGenesis(DEFAULT_SENTENCE);
  assert.ok(res.wav.length > 48000);
  assert.equal(res.sampleRate, 48000);
  assert.equal(res.lawBookAudit.ok, true);
  assert.ok(res.lawBookAudit.byteLength < 4096, `LawBook bytes=${res.lawBookAudit.byteLength}`);
  assert.equal(res.vesselAudit.ok, true);
  assert.ok(res.vesselAudit.byteLength < 2048, `Vessel bytes=${res.vesselAudit.byteLength}`);
  assert.equal(res.metrics.mimiSolo, 0);
  assert.equal(res.metrics.crossBandLink.status, "COHERENT");
  assert.ok(res.trace.some((t) => t.fired.length > 0));
});

test("2. LawBook is the causal authority for prosody, question rise, and timing ablation", () => {
  const withLaws = speakGenesis("あきなのこえ、きこえる？", { laws: "default" });
  const emptyLaws = speakGenesis("あきなのこえ、きこえる？", { laws: "empty" });

  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_01_phrase_arch")));
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_02_question_rise")));
  assert.ok(withLaws.trace.some((t) => t.fired.some((f) => f.id === "law_06_final_lengthen")));
  assert.ok(emptyLaws.trace.every((t) => t.fired.length === 0));
  assert.ok(withLaws.trace.at(-1).dSt > 2.5);
  assert.equal(emptyLaws.trace.at(-1).dSt, 0);
  assert.notDeepEqual(
    withLaws.trace.map((t) => t.hops),
    emptyLaws.trace.map((t) => t.hops),
  );
  assert.equal(withLaws.metrics.mimiSolo, 0);
});

test("3. Vessel geodesic blend and dual FS01/DM02 renderers execute cleanly offline", () => {
  const voices = listBuiltinVoices();
  assert.ok(voices.length >= 6);

  const blended = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "hidamari:0.6+yorukaze:0.4",
    renderer: "fs01",
  });
  const dm02 = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "akina_mc",
    renderer: "dm02",
  });
  assert.ok(blended.wav.length > 24000);
  assert.ok(blended.encodedBytes > 0);
  assert.ok(dm02.wav.length > 24000);
  assert.ok(dm02.encodedBytes > 0);
  assert.equal(blended.metrics.mimiSolo, 0);
});

test("4. Zero-HuBERT/Zero-PyWORLD local WAV fit produces audited VesselOp and LawBook", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-quickstart-fit-"));
  try {
    const src = speakGenesis("さくらがさく、かぜがふく。", { voice: "suzume_bright" });
    const wavPath = path.join(tmpDir, "local_voice.wav");
    fs.writeFileSync(wavPath, encodeWav(src.wav, src.sampleRate));

    const fitted = await fitLocalVoice(wavPath, {
      kana: "さくらがさく、かぜがふく。",
      name: "fitted_local",
      rounds: 2,
      maxFullEvalsPerRound: 4,
    });
    assert.equal(fitted.vesselAudit.ok, true);
    assert.ok(fitted.vesselAudit.byteLength < 2048);
    assert.equal(fitted.lawBookAudit.ok, true);
    assert.ok(fitted.lawBookAudit.byteLength < 4096);

    const replay = speakGenesis("あたらしいこえお、きいてね。", {
      vessel: fitted.vessel,
      lawBook: fitted.lawBook,
    });
    assert.ok(replay.wav.length > 24000);
    assert.equal(replay.metrics.mimiSolo, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5. packStandaloneGenesis creates an isolated runnable repo with zero parent imports", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-pack-"));
  try {
    const packed = packStandaloneGenesis(tmpDir);
    assert.equal(packed.ok, true);
    assert.ok(packed.copiedCount >= 30);

    const outWav = path.join(tmpDir, "out", "cli.wav");
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_TEST_CONTEXT;
    const jsonOut = execFileSync(
      process.execPath,
      ["genesis.mjs", "say", "--no-play", "--json", "--out", outWav],
      { cwd: tmpDir, env: cleanEnv, encoding: "utf8" },
    );
    const info = JSON.parse(jsonOut);
    assert.equal(info.mimiSolo, 0);
    assert.equal(info.crossBandLink.status, "COHERENT");
    assert.ok(fs.statSync(outWav).size > 44000);

    execFileSync(process.execPath, ["--test", "test/quickstart.test.mjs"], {
      cwd: tmpDir,
      env: cleanEnv,
      encoding: "utf8",
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
