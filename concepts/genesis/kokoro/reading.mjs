// Optional local text analysis. The approved laws may select the v1
// interface, never a program, arguments, path or environment.
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { infer } from "./accent.mjs";

export function readNotes(text, moras, plan) {
  if (plan?.version !== 1 || !plan.weights?.u || !plan.weights?.p || !isAbsolute(homedir()))
    throw Error("Invalid mora profile");
  const dir = join(homedir(), ".local/share/nukumi-genesis/reading-v1");
  const q = spawnSync(join(dir, "parse"), [join(dir, "dict")], {
    cwd: dir, env: {}, input: text, encoding: "utf8", timeout: 250,
    killSignal: "SIGKILL", maxBuffer: 256 * 1024, stdio: ["pipe", "pipe", "ignore"],
  });
  if (q.status !== 0 || q.error) throw Error("Reading analysis unavailable");
  const notes = infer(JSON.parse(q.stdout), plan.weights);
  if (notes.length !== moras.length) throw Error("Incompatible reading");
  return notes;
}
