import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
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

export function showSocrates(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: { json: { type: "boolean" }, html: { type: "string" } },
  });
  if (positionals.length !== 1) throw new Error("socrates greek-core-list.csv [--json] [--html lab.html]");
  const lab = readDcc(readFileSync(positionals[0]));
  if (values.html !== undefined) {
    if (!values.html.endsWith(".html")) throw new Error("出力先には .html を指定してください");
    const template = readFileSync(new URL("socrates_lab.html", import.meta.url), "utf8");
    const html = template.replace("__LAB_JSON__", () => JSON.stringify(lab).replaceAll("<", "\\u003c"));
    writeFileSync(values.html, html, { flag: "wx" });
  }
  if (values.json) return console.log(JSON.stringify(lab, null, 2));
  const { question: q, letters, verbs, compared, pairs, p } = lab;
  const rho = letters.find(x => x.letter === "ρ");
  console.log("イレテ ウタガウ ミ　最初の問い", q.word);
  for (const { ids, y } of q.predictions) console.log(ids.join("・"), "→", y[0] ? "Movement" : "そのほか");
  console.log("語彙表を開く　" + q.group + "　" + q.gloss);
  console.log(verbs, "語中", compared, "語で", pairs.length, "組。動きの分類は", lab.movements, "語");
  console.log("ρ　勝ち", rho.wins, "負け", rho.losses, "保留", rho.ties, "　条件付き片側 p =", p);
  console.log("探索用　字ごとの勝ち数 − 負け数");
  console.log(letters.map(x => x.letter + " " + (x.wins-x.losses)).join("　"));
}
