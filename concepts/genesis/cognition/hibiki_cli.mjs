import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { plants, prepareHibiki } from "./hibiki.mjs";
import { trainPlant } from "./hibiki_train.mjs";
import { compactBook } from "./hibiki_rules.mjs";
import { studyHibiki } from "./hibiki_study.mjs";

function formatSummary({ summary, pairs, certificates, fixed, n }) {
  const { fit, other, distinct } = summary;
  const out = [
    "ヒビキの温室　見本12問に全問一致 " + fit.size + " 株　未達 " + other.size + " 株",
    "二拍あけたときに閉じる " + fit.two[0] + " 株　開く " + (fit.size - fit.two[0]) + " 株",
    "8拍までの開閉は " + distinct + " 通り。9〜16拍の別入力を各株 " + n + " 通り照合。",
  ];
  for (const [method, label] of [["book", "規則表"], ["suffix", "末尾8拍"], ["gap", "間隔"], ["open", "常に開く"]]) {
    const m = fit.methods[method];
    out.push([label, "一致", (m.n - m.falseOpen - m.falseClose) + "/" + m.n, "全件一致", m.exact.length, "株",
      "開きすぎ", m.falseOpen, "閉じすぎ", m.falseClose].join(" "));
  }
  out.push("実数の式で任意長を確認した株　" + Object.keys(certificates).join("・") + "　見本未達を含む");
  for (const { seeds, provedSame, firstSplit, witness } of pairs) {
    out.push(seeds.join(" と ") + "　" + (provedSame ? "通常の開閉は任意長で一致" :
      firstSplit ? firstSplit.x + " で割れる" : "未決着"));
    if (witness) out.push("　" + witness.x + " の " + witness.cut + " 拍目直後に置換。無・A・B・両方　" +
      witness.outcomes.map(bits => bits.join("")).join(" / "));
  }
  for (const [seed,f] of Object.entries(fixed)) if (f.latest !== null) {
    out.push("株 " + seed + "　" + f.latest + " 拍後には以後の開閉が固定。見本を守り固定を外せる二変更 " +
      f.exits.kept + "/" + f.exits.tried);
  }
  return out.join("\n");
}

function renderLab(study) {
  const read = f => readFileSync(new URL(f, import.meta.url), "utf8");
  // Embed the same functions as the CLI. No loader, server or network needed.
  const code = ["hibiki_net.mjs", "hibiki_rules.mjs"]
    .map(f => read(f).replace(/^export /gm, "")).join("\n");
  const edit = read("hibiki_edit.mjs").replace(/^import .+;$/gm, "").replace(/^export /gm, "");
  const models = plants();
  const rows = study.rows.map((r,i) => ({
    ...models[i], fit: r.fit, table: study.tables[r.seed].rows.map(row => row.edges), gap: r.gap.limit,
    miss: r.firstGapMiss, audit: r.audit.totals.book,
    verified: Boolean(study.certificates[r.seed]),
  }));
  const data = { rows, pairs: study.pairs, summary: study.summary, n: study.n, fixed: study.fixed };
  return read("hibiki_lab.html")
    .replace("/* HIBIKI_ENGINE */", () => code + "\n" + edit)
    .replace("__HIBIKI_DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c"));
}

export function showHibiki(args) {
  const { values: opts } = parseArgs({ args, options: {
    json: { type: "boolean" }, html: { type: "string" }, train: { type: "boolean" },
    table: { type: "string" },
  } });
  if (opts.table !== undefined) {
    if (opts.html !== undefined || opts.train || opts.json) throw new Error("--table は単独で使います");
    const r = prepareHibiki().rows.find(row => String(row.seed) === opts.table);
    if (!r) throw new Error("株の番号は 1001〜1032 です");
    const table = compactBook(r.book).rows.map(row => row.edges);
    return console.log(JSON.stringify(table, null, 2));
  }
  if (opts.html !== undefined && !opts.html.endsWith(".html")) throw new Error("出力先には .html を指定してください");
  if (opts.html && existsSync(opts.html)) throw new Error("EEXIST 既存ファイルは上書きしません");
  const study = studyHibiki();
  if (opts.train) {
    study.retraining = plants().map(({ seed, w }) => {
      const trained = trainPlant(seed);
      const maxChange = Math.max(...trained.w.map((v,i) => Math.abs(v - w[i])));
      return { ...trained, maxChange };
    });
  }
  if (opts.html !== undefined) writeFileSync(opts.html, renderLab(study), { flag: "wx" });
  if (opts.json) return console.log(JSON.stringify(study, null, 2));
  console.log(formatSummary(study));
  if (opts.train) console.log("再学習した32株の係数の最大絶対差", Math.max(...study.retraining.map(t => t.maxChange)));
}
