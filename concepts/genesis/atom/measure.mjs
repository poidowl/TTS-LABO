// Audit the exact PCM16 buffer before associating it with a past ASR result.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { checkWav, stimulus } from "./experiment.mjs";

export const load = (name) =>
  JSON.parse(readFileSync(new URL("./results/" + name + ".json", import.meta.url), "utf8"));
const reference = load("cases");
export const flags = (extra = {}) => parseArgs({ options: { asr: { type: "string" }, ...extra } }).values;

function recognize(bytes, directory) {
  const helper = fileURLToPath(new URL("./eval/score.py", import.meta.url));
  const run = spawnSync(process.env.PYTHON || "python3", [helper, directory], {
    input: bytes,
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw Error(run.stderr || "ASR failed");
  return JSON.parse(run.stdout);
}

export function checkCase(id, data, options) {
  const ref = reference.find((item) => item.id === id);
  assert.ok(ref, "Missing reference for " + id);
  const report = checkWav(data.bytes);
  const measured = { sha256: report.sha256, gate: report.gate.passedCount, warnings: report.warnings };
  for (const [key, value] of Object.entries(measured)) assert.deepEqual(value, ref[key], id + " " + key);
  const live = options.asr !== undefined;
  let scores = ref.asr;
  if (live) {
    if (!options.asr) throw Error("--asr requires a model directory");
    const scored = recognize(data.bytes, options.asr);
    assert.equal(scored.sha256, report.sha256);
    scores = scored.asr;
    // Compare the decoded kana distances after recognition only. Preserve
    // raw text because kanji, punctuation or choice of spelling may vary.
    assert.deepEqual(
      scores.map((r) => r.edits),
      ref.asr.map((r) => r.edits),
      id + " live ASR kana edits: " + JSON.stringify(scores),
    );
  }
  return { id, ...measured, strict: report.writeAllowed, asrSource: live ? "live" : "archived", asr: scores };
}

export function display(results) {
  console.log(stimulus + "  |  ASR " + results[0].asrSource + "  |  ReazonSpeech K2 / Whisper base");
  for (const row of results) {
    console.log(
      row.id.padEnd(17),
      row.gate + "/8",
      row.asr.map((a) => a.transcript).join(" / "),
      row.warnings.join(","),
    );
  }
}
