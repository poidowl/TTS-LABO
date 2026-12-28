import { parseArgs } from "node:util";
import { tellShinwa, joinsEvidence } from "./shinwa.mjs";
import { mineTtsLaboCorpus } from "./corpus_miner.mjs";
import { discoverThoughtLaws } from "./law_inducer.mjs";
import { createCodingChallenges } from "./coding_arena.mjs";
import { GenesisCodingAgent } from "./coding_agent.mjs";

export async function showShinwa(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    model: { type: "string" }, endpoint: { type: "string" }, reply: { type: "string" },
    carry: { type: "string" }, prompt: { type: "boolean" }, json: { type: "boolean" },
    head: { type: "boolean" }, sign: { type: "boolean" },
  } });
  if (values.carry !== undefined && (positionals.length || ["reply", "model", "endpoint", "prompt"]
    .some(k => values[k] !== undefined))) throw new Error("--carry には札だけを渡してください");
  if (values.reply !== undefined) values.reply = JSON.parse(values.reply);
  const story = values.carry === undefined ? await tellShinwa(positionals.length ? positionals : undefined, values)
    : { reader: "carry", readings: [], carry: values.carry };
  if (values.prompt) return console.log(JSON.stringify(story, null, 2));
  if (values.sign) {
    if (story.carry) console.log(story.carry);
    else console.error("保留　読めない場面があります");
    return;
  }

  const corpus = mineTtsLaboCorpus({ untilRevision: values.head ? "HEAD" : null });
  const agent = new GenesisCodingAgent({ mode: "symbolic_law", lawBook: discoverThoughtLaws(corpus) });
  const rows = createCodingChallenges().map(task => ({
    before: agent.solveChallenge(task),
    during: agent.solveChallenge(task, { carry: story.carry }),
    after: agent.solveChallenge(task),
  }));
  const report = { story, active: joinsEvidence(story.carry), history: values.head ? "HEAD" : "--all",
    commits: corpus.commitsAnalyzed, rows };
  if (values.json) return console.log(JSON.stringify(report, null, 2));
  for (const r of story.readings) console.log(r.scene, "→", r.kana ?? "保留");
  console.log("札", story.carry ?? "無記入", report.active ? "" : "　結ばず");
  console.log("履歴", report.history, report.commits, "件　思考規則のみ　既存の六問を再演");
  const show = r => r.noemeSequence.join("") + (r.sealedPassed ? " ○" : " ×");
  for (const { before, during, after } of rows) {
    console.log(before.jaTitle, show(before), "→", show(during), "→", show(after));
    const link = during.shinwa?.link;
    if (!link?.checks) continue;
    console.log("　タラン　開発点", link.score, "で同点", link.actions.join("・"));
    for (const { axis, outcomes } of link.checks) {
      console.log("　アマル　使わずにいた検査", axis, "を再実行",
        outcomes.map((n, i) => link.actions[i] + (n ? " 失敗" : " 通過")).join(" ／ "));
    }
    console.log("　ムスブ", link.action ? link.proposed + " → " + link.action : "保留");
  }
  const count = key => rows.filter(r => r[key].sealedPassed).length;
  console.log("札なし", count("before"), "→ 札あり", count("during"), "→ ホドケタ後", count("after"));
}
