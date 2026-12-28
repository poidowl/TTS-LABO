/** Bundle the same five ESM sources used in Node as a standalone, offline HTML lab. */
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
if (!file || !file.endsWith(".html")) throw new Error("出力先の .html ファイルを指定してください");
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
const imports = {};
for (const mod of ["noemes", "epistemic_algebra", "distinguish", "yamato", "yamato_cases"]) {
  const source = read(mod + ".mjs").replaceAll('from "./', 'from "lab/');
  imports["lab/" + mod + ".mjs"] = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
}
const page = read("yamato_lab.html")
  .replace("<main>", process.argv.includes("--utagau") ? '<body data-start="utagau"><main>' : "<main>")
  .replace('<!-- importmap -->',
  '<script type="importmap">' + JSON.stringify({ imports }) + '</script>')
  .replaceAll('from "./', 'from "lab/');
writeFileSync(file, page, { flag: "wx" });
