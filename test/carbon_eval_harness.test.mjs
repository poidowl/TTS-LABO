import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("carbon-eval harness emits valid WAVs, MIMI manifest/guides, and accurate CER JSON", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-carbon-eval-test-"));
  const workDir = path.join(tmpDir, "work");
  const outJson = path.join(tmpDir, "report.json");
  try {
    execFileSync(
      process.execPath,
      [
        "tools/carbon-eval/run_asr_cer.mjs",
        "--engines", "aris,haruko",
        "--backend", "mock",
        "--work-dir", workDir,
        "--out", outJson,
      ],
      { stdio: "pipe" }
    );

    const report = JSON.parse(fs.readFileSync(outJson, "utf8"));
    assert.equal(report.backend, "mock");
    assert.equal(report.summary["carbon-aris"].utterances, 12);
    assert.equal(report.summary["carbon-haruko"].utterances, 12);
    assert.equal(report.summary["carbon-aris"].kanaMicroCerPct, 0);
    assert.equal(report.summary["carbon-haruko"].bestExact, 12);

    const manifestLines = fs
      .readFileSync(path.join(workDir, "mimi_manifest.jsonl"), "utf8")
      .trim()
      .split(/\r?\n/)
      .map((l) => JSON.parse(l));
    assert.equal(manifestLines.length, 24);
    assert.equal(manifestLines[0].label_source, "transcript_only");
    assert.ok(fs.existsSync(manifestLines[0].wav_path));

    const guidePath = path.join(workDir, "mimi_guides", `${manifestLines[0].recording_id}.json`);
    const guide = JSON.parse(fs.readFileSync(guidePath, "utf8"));
    assert.equal(guide.phones[0], "sil");
    assert.equal(guide.phones[guide.phones.length - 1], "sil");
    assert.ok(guide.phones.length > 4);

    // Direct math check for non-zero Levenshtein CER breakdown (sub / ins / del)
    const pyCheck = execFileSync(
      "python3",
      [
        "-B",
        "-c",
        [
          "import json, sys",
          "sys.path.insert(0, 'tools/carbon-eval')",
          "from asr_cer_runner import levenshtein_breakdown",
          "print(json.dumps({",
          "  'sub': levenshtein_breakdown('あいうえお', 'あいおかお'),",
          "  'del': levenshtein_breakdown('あいうえお', 'あいうお'),",
          "  'ins': levenshtein_breakdown('あいう', 'あいうえ'),",
          "}))",
        ].join("\n"),
      ],
      { encoding: "utf8" }
    );
    const br = JSON.parse(pyCheck);
    assert.equal(br.sub.edits, 2);
    assert.equal(br.sub.cerPct, 40);
    assert.equal(br.del.deletions, 1);
    assert.equal(br.del.cerPct, 20);
    assert.equal(br.ins.insertions, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
