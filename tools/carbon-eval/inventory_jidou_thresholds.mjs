#!/usr/bin/env node
/**
 * Dump every numeric literal in the Jidou path with file:line.
 * Classification (cited vs tuned) is written separately in THRESHOLD_INVENTORY.md.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FILES = ["src/mimi_jidou.mjs"];

const NUM_RE = /(?<![A-Za-z0-9_$.])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?![A-Za-z0-9_])/g;

function classifyHint(line) {
  const cited = /(Fant|Fujimura|Klatt|Rothenberg|Stevens|Sundberg|Delattre|Sussman|ERB|Nyquist)/i.test(line);
  return cited ? "line-mentions-source" : "unspecified";
}

const rows = [];
for (const rel of FILES) {
  const lines = fs.readFileSync(path.join(ROOT, rel), "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    NUM_RE.lastIndex = 0;
    let m;
    while ((m = NUM_RE.exec(line))) {
      const value = m[1];
      if (value === "0" || value === "1" || value === "2") continue;
      rows.push({
        file: rel,
        line: idx + 1,
        value,
        hint: classifyHint(line),
        text: trimmed.slice(0, 160),
      });
    }
  });
}

const outIdx = process.argv.indexOf("--out");
const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;
const payload = { n: rows.length, rows };
if (outPath) fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n");
else console.log(JSON.stringify(payload, null, 2));
console.error(`inventory: ${rows.length} numeric literals (excluding 0/1/2)`);
