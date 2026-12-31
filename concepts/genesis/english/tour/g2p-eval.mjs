// From the lab root: node concepts/genesis/english/tour/g2p-eval.mjs [current.mjs] [baseline.mjs] [cmudict.dict]
// Score first readings only. The reference file is never supplied to either reader.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const reader = "concepts/genesis/english/words.mjs";
const [current = reader, baseline = "../baseline/" + reader, dictionary = "../cmudict.dict"] = process.argv.slice(2);
const load = path => import(pathToFileURL(resolve(path)).href);
const [now, old] = await Promise.all([load(current), load(baseline)]);
const sha256 = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const sha = { current: sha256(current), baseline: sha256(baseline), dictionary: sha256(dictionary) };
const reference = old.parseCMU(readFileSync(dictionary, "utf8"));

// Compare every primary-stress position, requiring the same syllable count.
// Secondary vs unstressed is ignored for this metric alone. Keep compounds
// with multiple main stresses and entries without a primary in the sample.
function labels(phones) {
  return {
    exact: phones.join(" "),
    phonesOnly: phones.join(" ").replace(/[012]/g, ""),
    primary: phones.filter(p => /[012]$/.test(p)).map(p => p.endsWith("1") ? "1" : "0").join(""),
  };
}
const counts = () => ({ baseline: 0, current: 0, gains: 0, regressions: 0 });
const group = () => ({ n: 0, exact: counts(), phonesOnly: counts(), primary: counts() });
const all = group(), threePlus = group(), shorter = group();
let alphabetic = 0;
for (const [word, phones] of reference) {
  if (!/^[a-z]+$/.test(word)) continue;
  alphabetic++;
  const [a] = old.readEnglish(word), [b] = now.readEnglish(word);
  if (a.source !== "guess" || b.source !== "guess") continue;
  const ref = labels(phones), before = labels(a.phones), after = labels(b.phones);
  for (const bucket of [all, ref.primary.length >= 3 ? threePlus : shorter]) {
    bucket.n++;
    for (const key of Object.keys(ref)) {
      const was = before[key] === ref[key], is = after[key] === ref[key];
      bucket[key].baseline += Number(was);
      bucket[key].current += Number(is);
      bucket[key].gains += Number(!was && is);
      bucket[key].regressions += Number(was && !is);
    }
  }
}
console.log(JSON.stringify({ sha256: sha, alphabetic, excludedKnown: alphabetic - all.n,
  all, threePlus, shorter }, null, 2));
