import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { reviewTameshi } from "./tameshi_review.mjs";

export async function showTameshi(args) {
  const { values } = parseArgs({ args, options: { json: { type: "boolean" }, html: { type: "string" } } });
  const result = await reviewTameshi();
  if (values.html !== undefined) {
    if (!values.html.endsWith(".html")) throw new Error("出力先は .html です");
    const template = readFileSync(new URL("tameshi_lab.html", import.meta.url), "utf8");
    const page = template.replace("__TAMESHI__", () => JSON.stringify(result).replaceAll("<", "\\u003c"));
    writeFileSync(values.html, page, { flag: "wx" });
  }
  if (values.json) return console.log(JSON.stringify(result, null, 2));
  const { original, excluded, reviewed, differences } = result;
  console.log(original.tasks, "問　初案", original.starts, "通り　手元の検査", original.checks, "件　最終試験", original.holdouts, "件");
  const rate = n => (100 * n).toFixed(2) + "%";
  console.log("各問を等しく数えた初案の正解率", rate(original.myth.meanBefore));
  for (const [name, r] of [["初回", original], ["不一致を外す", excluded], ["読み直す", reviewed]]) {
    for (const [label, m] of [["札", r.myth], ["全検査", r.exhaustive]]) {
      console.log(name, label, "改善", m.gained, "悪化", m.lost, "正答維持", m.kept, "誤答のまま", m.missed,
        "追加検査", m.extra, "各問等重み", rate(m.meanAfter));
    }
  }
  for (const [key, label] of [["original","初回の検査"],["excluded","不一致を外す"],["reviewed","読み直す"]]) {
    const { completed, short } = result.followups[key];
    for (const [name, run] of [["札の後に通過項目を確認",completed],["順に試して失敗で打ち切る",short]]) {
      console.log("追加実験",label,name,"追加検査",run.extra,"全検査と異なる選択",run.disagreements);
    }
  }
  for (const d of differences) {
    console.log("検査の不一致", d.name, JSON.stringify(d.original), "→", JSON.stringify(d.reviewed));
  }
  if (original.flags.length) console.error("重複入力または正解案なし", original.flags);
}
