import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compareGreek } from "./socrates.mjs";

const digest = "be87743e1cbf2d29e2c6c3a39de88ee45d4c27fa6af12a10a53d0779657c041f";

// Only accept the DCC snapshot used in the protocol. CSV fields may contain
// commas, doubled quotes and line breaks. Do not include the data in the repo.
export function readDcc(bytes) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== digest) throw new Error("DCC CSV が固定した版と異なります。SHA-256 " + sha256);
  const csv = bytes.toString("utf8").trimEnd() + "\n";
  const fields = /(?:"((?:[^"]|"")*)"|([^,"\n]*))([,\n])/y;
  const rows = [];
  let row = [];
  while (fields.lastIndex < csv.length) {
    const field = fields.exec(csv);
    if (!field) throw new Error("Invalid CSV");
    row.push(field[1]?.replaceAll('""', '"') ?? field[2]);
    if (field[3] === "\n") {
      if (row.length !== 5) throw new Error("Expected 5 columns");
      rows.push(row);
      row = [];
    }
  }
  return { sha256, ...compareGreek(rows.slice(1)) };
}
