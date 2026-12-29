/**
 * 考素（思考音素 / Thought Phonemes / Noemes）— Minimal contrastive equivalence classes
 * of epistemic state-transforming gestures across software engineering & research.
 *
 * Surface code tokens / raw diffs correspond to 48 kHz PCM waveforms.
 * A Noeme corresponds to a phoneme: a language-independent epistemic gesture
 * classified by articulatory features (manner, locus, polarity).
 *
 * Σ_noeme = Σ+ (constructive gestures) ∪ Σ- (pathological / trauma allophones).
 */

const BANNED_B64 = Object.freeze([
  "44Oe44K444Kr44Or",
  "44Of44Op44Kk",
  "bWFnaWNhbF9taXJhaQ==",
  "bWFnaWNhbC1taXJhaQ==",
  "bWFnaWNhbCBtaXJhaQ==",
  "bWlyYWk=",
  "44Of44Kv",
  "5Yid6Z+z",
  "bWlrdQ==",
  "YXNhZ2Flcmk=",
  "ZGFmdA==",
  "5pyq5p2l",
]);

let cachedBannedWords = null;

function getBannedWords() {
  if (cachedBannedWords) return cachedBannedWords;
  const decode =
    typeof Buffer !== "undefined"
      ? (s) => Buffer.from(s, "base64").toString("utf8")
      : (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
  cachedBannedWords = BANNED_B64.map(decode);
  return cachedBannedWords;
}

/**
 * Redact restricted legacy identifiers and terms from text mined out of git history
 * or archived research documents before storing inside any object or serialized output.
 */
export function scrubHygieneText(text) {
  let out = String(text ?? "");
  for (const term of getBannedWords()) {
    if (!term) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "[REDACTED]");
  }
  return out;
}

/**
 * Detect whether a string contains any restricted legacy term.
 */
export function hasHygieneViolation(text) {
  const lower = String(text ?? "").toLowerCase();
  for (const term of getBannedWords()) {
    if (term && lower.includes(term.toLowerCase())) return true;
  }
  return false;
}

export const NOEME_IDS = Object.freeze([
  "F",
  "I",
  "B",
  "P",
  "A",
  "H",
  "R",
  "C",
  "S",
  "G",
  "M",
  "D",
]);

export const CONSTRUCTIVE_NOEMES = Object.freeze(["F", "I", "B", "P", "A", "H", "R", "C", "S"]);
export const PATHOLOGICAL_NOEMES = Object.freeze(["G", "M", "D"]);

export const NOEME_INDEX = Object.freeze(
  Object.fromEntries(NOEME_IDS.map((id, idx) => [id, idx])),
);

export const NOEME_SPECS = Object.freeze({
  F: Object.freeze({
    id: "F",
    ipa: "/F/",
    name: "FALSIFY",
    jaName: "反証先置き",
    manner: "stop",
    locus: "boundary",
    polarity: 1,
    description: "Encode a failure mode or blind spot as an executable counterexample gate before optimizing.",
    articulatory: Object.freeze({ cut: 1.0, probe: 0.4, synthesis: 0.0, polarity: 1.0 }),
  }),
  I: Object.freeze({
    id: "I",
    ipa: "/I/",
    name: "ISOLATE",
    jaName: "単一因子分離",
    manner: "stop",
    locus: "factor",
    polarity: 1,
    description: "Lock nuisance variables or probe neutral zero-input baseline to isolate one causal factor.",
    articulatory: Object.freeze({ cut: 0.9, probe: 0.6, synthesis: 0.0, polarity: 1.0 }),
  }),
  B: Object.freeze({
    id: "B",
    ipa: "/B/",
    name: "PINCH",
    jaName: "両側挟み撃ち",
    manner: "stop",
    locus: "spectrum",
    polarity: 1,
    description: "Bracket optimization between opposing lower and upper invariant bounds (anti-muffle & anti-buzzer).",
    articulatory: Object.freeze({ cut: 0.85, probe: 0.5, synthesis: 0.15, polarity: 1.0 }),
  }),
  P: Object.freeze({
    id: "P",
    ipa: "/P/",
    name: "PROBE",
    jaName: "因果・格子外摂動",
    manner: "fricative",
    locus: "temporal",
    polarity: 1,
    description: "Perturb t+2 suffix (causal prefix leak check), off-grid interior midpoints, or permutation nulls.",
    articulatory: Object.freeze({ cut: 0.3, probe: 1.0, synthesis: 0.0, polarity: 1.0 }),
  }),
  A: Object.freeze({
    id: "A",
    ipa: "/A/",
    name: "ABLATE",
    jaName: "留一除去検証",
    manner: "fricative",
    locus: "dependency",
    polarity: 1,
    description: "Leave-one-out removal (GRADUATION-style) to test causal necessity of a rule or module.",
    articulatory: Object.freeze({ cut: 0.5, probe: 0.9, synthesis: 0.0, polarity: 1.0 }),
  }),
  H: Object.freeze({
    id: "H",
    ipa: "/H/",
    name: "HOLDOUT",
    jaName: "保留隔離開封",
    manner: "fricative",
    locus: "split",
    polarity: 1,
    description: "Seal held-out evaluation away from tuning and open it exactly once after fixing code & weights.",
    articulatory: Object.freeze({ cut: 0.6, probe: 0.8, synthesis: 0.0, polarity: 1.0 }),
  }),
  R: Object.freeze({
    id: "R",
    ipa: "/R/",
    name: "REFRAME",
    jaName: "表現昇華",
    manner: "resonant",
    locus: "representation",
    polarity: 1,
    description: "Lift ad-hoc patches into an invariant representation, explicit contract, or exact algorithm.",
    articulatory: Object.freeze({ cut: 0.1, probe: 0.2, synthesis: 1.0, polarity: 1.0 }),
  }),
  C: Object.freeze({
    id: "C",
    ipa: "/C/",
    name: "COUPLE",
    jaName: "副経路同期",
    manner: "resonant",
    locus: "coupling",
    polarity: 1,
    description: "Synchronize a lagging or left-behind auxiliary pathway to the primary moving state manifold.",
    articulatory: Object.freeze({ cut: 0.1, probe: 0.3, synthesis: 0.9, polarity: 1.0 }),
  }),
  S: Object.freeze({
    id: "S",
    ipa: "/S/",
    name: "SIMPLIFY",
    jaName: "重複・二重計上除去",
    manner: "resonant",
    locus: "parsimony",
    polarity: 1,
    description: "Strip duplicate rules, double-counted static offsets, or redundant formats.",
    articulatory: Object.freeze({ cut: 0.45, probe: 0.2, synthesis: 0.75, polarity: 1.0 }),
  }),
  G: Object.freeze({
    id: "G",
    ipa: "/G/",
    name: "GOODHART_DRIFT",
    jaName: "単一指標暴走",
    manner: "pathology",
    locus: "proxy",
    polarity: -1,
    description: "Optimize a single proxy metric while sacrificing unmeasured essential invariants.",
    articulatory: Object.freeze({ cut: 0.0, probe: 0.0, synthesis: 0.5, polarity: -1.0 }),
  }),
  M: Object.freeze({
    id: "M",
    ipa: "/M/",
    name: "MASK_FALLBACK",
    jaName: "黙殺・空の成功",
    manner: "pathology",
    locus: "contract",
    polarity: -1,
    description: "Swallow exceptions or edge tokens via silent default fallback or coarse grid sampling.",
    articulatory: Object.freeze({ cut: 0.0, probe: 0.0, synthesis: 0.1, polarity: -1.0 }),
  }),
  D: Object.freeze({
    id: "D",
    ipa: "/D/",
    name: "DOUBLE_COUNT",
    jaName: "二重適用・層重複",
    manner: "pathology",
    locus: "overlap",
    polarity: -1,
    description: "Stack an uncentered delta or duplicate layer onto an already-calibrated base.",
    articulatory: Object.freeze({ cut: 0.0, probe: 0.0, synthesis: 0.4, polarity: -1.0 }),
  }),
});

export function getNoemeSpec(id) {
  const spec = NOEME_SPECS[id];
  if (!spec) {
    throw new Error(`Unknown Noeme id "${id}". Valid: ${NOEME_IDS.join(", ")}`);
  }
  return spec;
}

export function formatNoemeSequence(ids) {
  return (Array.isArray(ids) ? ids : [ids]).map((id) => `/${id}/`).join(" ▷ ");
}

export function noemeArticulatoryVector(id) {
  const { cut, probe, synthesis, polarity } = getNoemeSpec(id).articulatory;
  return [cut, probe, synthesis, polarity];
}
