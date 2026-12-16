import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
const dir = mkdtempSync(join(tmpdir(), "aim-"));
const src = readFileSync(new URL("turn.akina", import.meta.url), "utf8");
let count = 0;
function compile(text) {
  const p = join(dir, String(count++));
  writeFileSync(p, text);
  execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("akina.mjs", import.meta.url)),
      "compile",
      p,
      p + ".koe",
    ],
    { stdio: "pipe" },
  );
  return readFileSync(p + ".koe");
}
try {
  const a = compile(src),
    b = compile(src.replace(/^AIM .*$/gm, ""));
  assert.deepEqual(b, compile(src.replaceAll("0.85", "0")));
  assert.deepEqual(a, compile(src));
  assert.equal(a.length, 16 + 145 * 52);
  const row = (x, i) => x.subarray(16 + i * 52, 16 + (i + 1) * 52);
  for (let i = 0; i < 145; i++) {
    const changed = !row(a, i).equals(row(b, i));
    assert.equal(changed, i % 55 >= 9 && i % 55 < 18);
  }
  const c = compile(src.replace("PLAY 12 23", "PLAY 23 34"));
  assert.notDeepEqual(row(a, 17), row(c, 17));
  assert.deepEqual(row(a, 8), row(c, 8));
  for (const bad of [
    "AIM 19 1 0",
    "AIM 9 2 0",
    "AIM 9 1 3",
    "AIM 9 1 0\nREST 1",
  ])
    assert.throws(() => compile(src.replace("AIM 9 0.85 0", bad)));
  assert.throws(() => compile(src + "\nAIM 2 1 0"));
  console.log("AIM tests passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
