// Node-only side of the compiler. The score cannot name a file or load code.
// A unit file is meaningful only for the precise table it was measured on.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function loadVoice(rules, scales) {
  const data = readFileSync(rules);
  const model = JSON.parse(data);
  const modelHash = hash(data);
  if (scales === undefined) return { model, modelHash };
  const source = readFileSync(scales);
  const units = JSON.parse(source);
  if (units.model !== modelHash || !units.unit) throw Error("規則表と測定値の組み合わせが違います");
  return { model, modelHash, unit: units.unit, unitsHash: hash(source) };
}
