/** 神話をツゲル。場面から残すのは読みだけ。教訓や試験の答えは渡さない。 */
import { runYamato } from "./yamato.mjs";

// Our retelling of 国生み. No claim about the original wording.
export const kuniumi = Object.freeze([
  "オノゴロ島で、ひとりが言った。わたしには足りないところがある。",
  "もうひとりが言った。わたしには余ったところがある。",
  "ふたりはそこを結んだ。島が生まれた。",
]);
const words = {
  タラン: [["足りない", "必要なものが欠けている"]],
  アマル: [["余る", "使われずに残っている"]],
  ムスブ: [["結ぶ", "別々のものをつなぐ"]],
  ホドク: [["ほどく", "つながりを解く"]],
  マツ: [["待つ", "動かず時を過ごす"]],
};
// A deliberately literal offline reader. Ambiguity leaves a hole in the story.
const cues = [
  ["足りない", /足りない|足らぬ|欠けている|タラン/u],
  ["余る", /余る|余った|余って|アマル/u],
  ["結ぶ", /結ぶ|結んだ|結んで|ムスブ/u],
  ["ほどく", /ほどく|ほどいた|ほどいて|ホドク/u],
  ["待つ", /待つ|待った|待って|マツ/u],
];

function literalReading(scene) {
  const hits = cues.filter(([, pattern]) => pattern.test(scene));
  return { word: hits.length === 1 ? hits[0][0] : null };
}

// Read the verses separately. Unlike a homophone chain, the readings may change.
export async function tellShinwa(verses = kuniumi, { model, endpoint, reply, prompt } = {}) {
  const { makeTsugeruTrial, tsugeru } = await import("./tsugeru.mjs");
  if ([model, reply, prompt || undefined].filter(x => x !== undefined).length > 1 ||
      (endpoint !== undefined && !model)) throw new Error("読み方は --model、--reply、--prompt の一つだけです");
  const trial = makeTsugeruTrial(verses, { words });
  if (prompt) return trial.prompts;
  const { readings } = model === undefined ? trial.read(reply === undefined ? verses.map(literalReading) : reply)
    : await tsugeru(verses, { words, model, endpoint });
  // Never close a gap by silently dropping a verse the reader did not understand.
  const carry = readings.every(r => r.kana) ? readings.map(r => r.kana).join(" ") : null;
  return { reader: model ?? (reply === undefined ? "literal" : "replay"), readings, carry };
}

// A sign lives in this call, never on the agent. Only the two open roles can
// meet. No execution of story text, model output or arbitrary Yamato programs.
export function joinsEvidence(carry) {
  if (typeof carry !== "string") return false;
  const roles = carry.trim().split(/\s+/u);
  if (roles.length > 8 || !roles.every(r => Object.hasOwn(words, r))) return false;
  const open = new Set();
  let joined = false;
  for (const role of roles) {
    if (role === "ホドク") {
      open.clear();
      joined = false;
    } else if (role === "ムスブ") {
      joined = open.has("タラン") && open.has("アマル");
    } else if (role !== "マツ") open.add(role);
  }
  return joined;
}

/**
 * タラン  A public score cannot separate the proposed action from its peers.
 * アマル  The same code already failed an earlier sandbox check.
 * ムスブ  Try that check again on the tied proposals. Ask Yamato whether
 *         exactly one can keep the public score and pass the check.
 * The candidate indexes, not patch names or the final verifier, enter Yamato.
 */
export function musubu(proposal, alternatives, findings, dev, probe) {
  const axes = [...new Set(findings.filter(f => f.code === proposal.code).map(f => f.noeme))];
  if (!axes.length) return { status: "no-witness" };
  const score = dev(proposal.code);
  const tied = [proposal];
  for (const other of alternatives) {
    if (!tied.some(p => p.code === other.code) && dev(other.code) === score) tied.push(other);
  }
  if (tied.length === 1) return { status: "no-tie" };

  // Only replay axes which still refute this proposal. A neutral check elsewhere
  // or a witness for a different proposal is not evidence against it.
  const checks = [];
  for (const axis of axes) {
    const results = tied.map(p => probe(axis, p.code));
    if (results[0].caught === true && results.every(r => typeof r.caught === "boolean")) {
      checks.push({ axis, outcomes: results.map(r => Number(r.caught)) });
    }
  }
  const audit = { score, actions: tied.map(p => p.action), checks };
  if (!checks.length) return { ...audit, status: "not-reproduced" };

  // A previously failed check must now return 0 (no violation).
  // Use every replay, not just a favourable one.
  const { result } = runYamato("イレバ", {
    tol: 0,
    given: checks.map((_, i) => ({ x: [i], y: [0] })),
    candidates: tied.map((_, j) => ({ id: String(j),
      fn: ([i]) => [checks[i].outcomes[j]] })),
  });
  const remaining = result.remaining.map(k => tied[k].action);
  return { ...audit, status: result.status, remaining,
    action: result.status === "unique" ? remaining[0] : null };
}
