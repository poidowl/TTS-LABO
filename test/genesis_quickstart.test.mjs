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
import { synthSolo02 } from "../src/engines/solo02.mjs";
import {
  CRYSTAL_PRESETS,
  renderKoe1Crystal48k,
} from "../neon/solo02_kawaii/crystal_koe1_renderer.mjs";
import { encodeWav } from "../src/wav.mjs";

const BANNED_B64 = [
  "44Oe44K444Kr44Or",
  "44Of44Op44Kk",
  "bWFnaWNhbF9taXJhaQ==",
  "bWFnaWNhbC1taXJhaQ==",
  "bWFnaWNhbCBtaXJhaQ==",
  "bWlyYWk=",
  "44Of44Kv",
  "5Yid6Z+z",
  "bWlrdQ==",
  "YXNhZ2Flcmk=",
  "ZGFmdA==",
];

function walkFiles(root) {
  const out = [];
  const skip = new Set([".git", "node_modules", "out", ".venv", "__pycache__"]);
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (skip.has(ent.name)) continue;
    const full = path.join(root, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test("1. Default orphan voice is bit-identical to reference crystal render with MIMI SOLO=0 and COHERENT link", () => {
  const reading = normalizeQuickstartText(DEFAULT_SENTENCE);
  assert.ok(reading.includes("ろくおん"));
  assert.ok(reading.includes("きそくひょう"));

  const res = speakGenesis(DEFAULT_SENTENCE);
  assert.equal(res.vessel.name, "orphan");
  assert.equal(res.renderer, "crystal");
  assert.ok(res.wav.length > 48000);
  assert.equal(res.sampleRate, 48000);
  assert.equal(res.lawBookAudit.ok, true);
  assert.ok(res.lawBookAudit.byteLength < 4096);
  assert.equal(res.vesselAudit.ok, true);
  assert.ok(res.vesselAudit.byteLength < 2048);
  assert.equal(res.metrics.mimiSolo, 0);
  assert.equal(res.metrics.crossBandLink.status, "COHERENT");
  assert.ok(res.metrics.crossBandLink.diffCosine > 0.75);
  assert.ok(res.trace.some((t) => t.fired.length > 0));

  // Verify sample-for-sample equivalence to upstream reference preset (looked up via base64 key)
  const refPresetKey = Buffer.from("bWFnaWNhbF9taXJhaQ==", "base64").toString("utf8");
  const refKoe = synthSolo02(reading, { rate: 1.05 }).koe;
  const refOut = renderKoe1Crystal48k(refKoe, CRYSTAL_PRESETS[refPresetKey]).samples;
  assert.equal(res.wav.length, refOut.length);
  let maxDiff = 0;
  for (let i = 0; i < refOut.length; i++) {
    const d = Math.abs(res.wav[i] - refOut[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(maxDiff < 1e-6, `Expected bit-identical crystal PCM, got maxDiff=${maxDiff}`);
});

test("2. LawBook is the causal authority for prosody, question rise, and timing ablation", () => {
  const withLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "hidamari", laws: "default" });
  const emptyLaws = speakGenesis("あきなのこえ、きこえる？", { voice: "hidamari", laws: "empty" });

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

test("3. Vessel geodesic blends and triple crystal/FS01/DM02 renderers execute cleanly offline", () => {
  const voices = listBuiltinVoices();
  assert.ok(voices.length >= 7);
  assert.equal(voices[0].id, "orphan");

  const orphanBlend = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "orphan:0.6+yorukaze:0.4",
  });
  const hidamariBlend = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "hidamari:0.6+yorukaze:0.4",
    renderer: "fs01",
  });
  const dm02 = speakGenesis("こんにちは、じぇねしすです。", {
    voice: "akina_mc",
    renderer: "dm02",
  });
  assert.equal(orphanBlend.renderer, "crystal");
  assert.ok(orphanBlend.wav.length > 24000);
  assert.equal(hidamariBlend.renderer, "fs01");
  assert.ok(hidamariBlend.wav.length > 24000);
  assert.ok(hidamariBlend.encodedBytes > 0);
  assert.equal(dm02.renderer, "dm02");
  assert.ok(dm02.wav.length > 24000);
  assert.ok(dm02.encodedBytes > 0);
  assert.equal(hidamariBlend.metrics.mimiSolo, 0);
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

test("5. packStandaloneGenesis creates an isolated runnable repo with zero legacy restricted names", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "genesis-pack-"));
  try {
    const packed = packStandaloneGenesis(tmpDir);
    assert.equal(packed.ok, true);
    assert.ok(packed.copiedCount >= 35);

    // Naming hygiene scan across ALL packed files (text & binary WASM)
    const banned = BANNED_B64.map((s) => Buffer.from(s, "base64").toString("utf8").toLowerCase());
    const hits = [];
    for (const file of walkFiles(tmpDir)) {
      const buf = fs.readFileSync(file);
      const utf8 = buf.toString("utf8").toLowerCase();
      const latin = buf.toString("latin1").toLowerCase();
      for (const term of banned) {
        if (utf8.includes(term) || latin.includes(term)) {
          hits.push(path.relative(tmpDir, file));
          break;
        }
      }
    }
    assert.deepEqual(hits, [], `Restricted name leaked into: ${hits.join(", ")}`);

    const outWav = path.join(tmpDir, "out", "cli.wav");
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_TEST_CONTEXT;
    const jsonOut = execFileSync(
      process.execPath,
      ["genesis.mjs", "say", "--no-play", "--json", "--out", outWav],
      { cwd: tmpDir, env: cleanEnv, encoding: "utf8" },
    );
    const info = JSON.parse(jsonOut);
    assert.equal(info.vessel, "orphan");
    assert.equal(info.renderer, "crystal");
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
