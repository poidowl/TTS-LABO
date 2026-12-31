#!/usr/bin/env node
/**
 * bunshin/bench_hayakuchi_asr.mjs — CLI runner for `.koe -> ARIS` Ultra-Hayakuchi acoustic gates
 * plus optional real external `Parakeet-Inc/kanaria` (`Kanaria v1.0`) ONNX ASR evaluation (`--kanaria`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  HAYAKUCHI_BENCH_CORPUS,
  speakKanaViaAstraAris,
  encodeWav16Bit,
  runHayakuchiAsrBenchmark,
  formatHayakuchiAsrScorecardMarkdown,
} from "../../src/carbon_v070_index.mjs";

const args = process.argv.slice(2);
const report = runHayakuchiAsrBenchmark({ tempos: [1.32, 1.60, 1.85, 2.00] });
console.log(formatHayakuchiAsrScorecardMarkdown(report));

if (args.includes("--kanaria")) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ttslabo-kanaria-"));
  const manifest = [];
  for (const tempo of [1.0, 1.32, 1.60, 1.85]) {
    for (const item of HAYAKUCHI_BENCH_CORPUS) {
      const r = speakKanaViaAstraAris(item.text, { cast: item.cast, tempo });
      const wav = path.join(tmpDir, `${item.id}_${tempo.toFixed(2)}.wav`);
      fs.writeFileSync(wav, encodeWav16Bit(r.samples, r.sr));
      manifest.push({ id: item.id, cast: item.cast, tempo, text: item.text, wav });
    }
  }
  const mfPath = path.join(tmpDir, "manifest.json");
  fs.writeFileSync(mfPath, JSON.stringify(manifest, null, 2));
  const kanariaPy = fileURLToPath(new URL("./kanaria_asr_eval.py", import.meta.url));
  const pyOut = execFileSync("python3", ["-B", kanariaPy, "--manifest", mfPath], {
    encoding: "utf-8",
  });
  console.log("\n## External ASR: Parakeet-Inc/kanaria (Kanaria v1.0, width-4 beam)\n" + pyOut);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
