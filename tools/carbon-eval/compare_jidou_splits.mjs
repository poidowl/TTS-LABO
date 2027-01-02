#!/usr/bin/env node
/**
 * Paired bootstrap comparison of two Jidou split-eval JSON reports.
 * Reads only the already-measured hypothesis JSON; invents nothing.
 *
 * Usage:
 *   node tools/carbon-eval/compare_jidou_splits.mjs \
 *     --base /tmp/v14.json --cand /tmp/v15.json --split heldout --out /tmp/pair.json
 */

import fs from "node:fs";
import path from "node:path";
import {
  pairedBootstrapDelta,
  scoredRecordsFromSplit,
  summarizeBySpeaker,
} from "./jidou_metrics.mjs";

function parseArgs(argv) {
  const opts = { base: null, cand: null, split: "heldout", out: null, nBoot: 2000, seed: 20270104 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") opts.base = path.resolve(argv[++i]);
    else if (a === "--cand") opts.cand = path.resolve(argv[++i]);
    else if (a === "--split") opts.split = argv[++i];
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--n-boot") opts.nBoot = Number(argv[++i]);
    else if (a === "--seed") opts.seed = Number(argv[++i]);
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!opts.base || !opts.cand || !opts.out) throw new Error("Need --base --cand --out");
  return opts;
}

function align(baseSplit, candSplit) {
  const key = (u) => `${u.speaker}::${u.id}`;
  const candMap = new Map(candSplit.utterances.map((u) => [key(u), u]));
  const base = [];
  const cand = [];
  for (const u of baseSplit.utterances) {
    const other = candMap.get(key(u));
    if (!other) throw new Error(`missing candidate utterance ${key(u)}`);
    if (u.refKana !== other.refKana) throw new Error(`ref mismatch ${key(u)}`);
    base.push(u);
    cand.push(other);
  }
  if (cand.length !== candSplit.utterances.length) {
    throw new Error("candidate has extra utterances");
  }
  return {
    base: scoredRecordsFromSplit({ utterances: base }),
    cand: scoredRecordsFromSplit({ utterances: cand }),
  };
}

const opts = parseArgs(process.argv.slice(2));
const baseReport = JSON.parse(fs.readFileSync(opts.base, "utf8"));
const candReport = JSON.parse(fs.readFileSync(opts.cand, "utf8"));
const baseSplit = baseReport.splits[opts.split];
const candSplit = candReport.splits[opts.split];
if (!baseSplit || !candSplit) throw new Error(`missing split ${opts.split}`);

const { base, cand } = align(baseSplit, candSplit);
const seed = opts.split === "heldout" ? 20270103 : 20270102;
const report = {
  split: opts.split,
  n: base.length,
  base: {
    kanaCer: baseSplit.kanaCer,
    phonePer: baseSplit.phonePer,
    bySpeaker: summarizeBySpeaker(baseSplit, { nBoot: opts.nBoot, seed }),
  },
  cand: {
    kanaCer: candSplit.kanaCer,
    phonePer: candSplit.phonePer,
    bySpeaker: summarizeBySpeaker(candSplit, { nBoot: opts.nBoot, seed }),
  },
  paired: {
    kanaCer: pairedBootstrapDelta(base, cand, "kana", { nBoot: opts.nBoot, seed: opts.seed }),
    phonePer: pairedBootstrapDelta(base, cand, "phones", { nBoot: opts.nBoot, seed: opts.seed + 1 }),
  },
};

fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n");
const cer = report.paired.kanaCer;
const per = report.paired.phonePer;
console.log(
  `${opts.split}: n=${report.n} ΔCER=${cer.deltaPct} [${cer.ci95[0]}, ${cer.ci95[1]}] ` +
    `W/T/L=${cer.wins}/${cer.ties}/${cer.losses} ` +
    `ΔPER=${per.deltaPct} [${per.ci95[0]}, ${per.ci95[1]}] W/T/L=${per.wins}/${per.ties}/${per.losses}`
);
