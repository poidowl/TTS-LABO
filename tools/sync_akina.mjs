// Refresh the single AKINA source snapshot in Genesis. No network, runtime
// checkout or second copy under concepts/genesis. Require an explicit revision
// and refuse to overwrite a hand edit, even if it was already staged.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const lock = resolve(root, "tools/akina.lock.json");
const git = (...args) => execFileSync("git", args, { cwd: root });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const read = file => {
  const path = resolve(root, file);
  if (!lstatSync(path).isFile()) throw Error("Not a regular file: " + file);
  return readFileSync(path);
};
const files = [
  ...["algebra", "audio", "codec", "direction", "lab", "layers", "mind", "partials", "resolver",
      "run", "score", "voice"].map(name => "concepts/akina/neon/" + name + ".mjs"),
  "concepts/akina/neon/UAP.md", "test/akina_uap.test.mjs", "test/kokoro-fixture.mjs",
];

export function verify() {
  const { commit, sha256 } = JSON.parse(readFileSync(lock));
  if (!/^[0-9a-f]{40}$/.test(commit) || Object.keys(sha256).length !== files.length)
    throw Error("Invalid AKINA lock");
  for (const file of files) {
    if (digest(read(file)) !== sha256[file]) throw Error("AKINA source changed in Genesis: " + file);
  }
  return commit;
}

function update(commit) {
  if (!/^[0-9a-f]{40}$/.test(commit) || git("cat-file", "-t", commit).toString().trim() !== "commit")
    throw Error("Supply the full AKINA commit SHA");
  if (existsSync(lock)) verify();
  const data = files.map(file => {
    if (!git("ls-tree", commit, "--", file).toString().startsWith("100644 blob "))
      throw Error("Missing regular source: " + file);
    return [file, git("show", commit + ":" + file)];
  });
  for (const [file, bytes] of data) {
    if (!read(file).equals(bytes)) writeFileSync(resolve(root, file), bytes);
  }
  const sha256 = Object.fromEntries(data.map(([file, bytes]) => [file, digest(bytes)]));
  writeFileSync(lock, JSON.stringify({ commit, sha256 }, null, 2) + "\n");
}

export function mainEntry(metaUrl, argv1) {
  if (!argv1) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(argv1);
  } catch {
    return false;
  }
}

if (mainEntry(import.meta.url, process.argv[1])) {
  if (process.argv.length > 3) throw Error("node tools/sync_akina.mjs [AKINA_COMMIT]");
  if (process.argv[2]) update(process.argv[2]);
  console.log("AKINA", verify());
}
