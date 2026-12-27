/**
 * Thought Corpus Miner — Extracts epistemic observables, struggle dipoles
 * (scar transitions vs surviving cure transitions), and empirical lab specimens
 * directly from TTS-LABO's git history and markdown lab records.
 *
 * Raw git history & markdown prose = the "Thought WAV" (polluted with detours,
 * Goodhart traps, silent fallbacks, and rewrite dipoles).
 * Every mined string is scrubbed through `scrubHygieneText()`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { scrubHygieneText } from "./noemes.mjs";

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const round5 = (x) => Number(Number(x).toFixed(5));

const CODE_EXT_RE = /\.(mjs|cjs|js|py|rs|blood|smt2)$/i;
const TEST_FILE_RE = /(?:^|\/)(?:tests?|test_[^/]+|[^/]+\.test\.[^/]+|bgenesis_tests\.blood|audit_[^/]+)$/i;
const SELF_COGNITION_PATH_RE = /^(?:concepts\/genesis\/cognition\/|test\/genesis_cognition)/i;

function isSelfCognitionCommit(commit) {
  if (
    commit.files.length > 0 &&
    commit.files.every((f) => SELF_COGNITION_PATH_RE.test(f.path))
  ) {
    return true;
  }
  return /Thinking Theory Synthesis|\bconcepts\/genesis\/cognition\b|^(?:chore|docs|feat|fix|refactor)\(tts\):/i.test(
    commit.subject || "",
  );
}

const LAB_DOC_PATHS = Object.freeze([
  "GUARDRAILS.md",
  "TREASURES.md",
  "concepts/astra/PAPER-EARS.md",
  "concepts/astra/talk-mc/solo02/ORDER.md",
  "concepts/astra/trajectory/BRIDGE.md",
  "concepts/genesis/GRADUATION.md",
  "concepts/genesis/SMALL_STEPS.md",
  "concepts/live/DESIGN_CARBON.md",
  "neon/solo02_kawaii/KOMORU_SPECIMEN.md",
  "neon/solo02_kawaii/NEON_TO_ASTRA_FINDINGS.md",
]);

function parseGitCommits(repoRoot, untilRevision = null) {
  const revArgs = untilRevision ? [untilRevision] : ["--all"];
  const raw = execFileSync(
    "git",
    ["log", ...revArgs, "--numstat", "--pretty=format:COMMIT|%H|%P|%ct|%s"],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  const lines = raw.split(/\r?\n/);
  const commits = [];
  let cur = null;
  for (const line of lines) {
    if (line.startsWith("COMMIT|")) {
      const parts = line.split("|");
      const hash = parts[1];
      const parents = (parts[2] || "").split(" ").filter(Boolean);
      const ts = Number(parts[3] || 0);
      const subject = scrubHygieneText(parts.slice(4).join("|"));
      cur = { hash, shortHash: hash.slice(0, 7), parents, ts, subject, files: [] };
      commits.push(cur);
    } else if (cur && line.trim()) {
      const cols = line.split("\t");
      if (cols.length === 3) {
        const add = cols[0] === "-" ? 0 : Number(cols[0]) || 0;
        const del = cols[1] === "-" ? 0 : Number(cols[1]) || 0;
        const filePath = scrubHygieneText(cols[2]);
        cur.files.push({ add, del, path: filePath });
      }
    }
  }
  return commits;
}

function parsePatchSignals(repoRoot, untilRevision = null) {
  const revArgs = untilRevision ? [untilRevision] : ["--all"];
  const raw = execFileSync(
    "git",
    ["log", ...revArgs, "--unified=0", "-n", "131", "--pretty=format:COMMIT|%H"],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const map = new Map();
  let curHash = null;
  let curStats = null;

  const flush = () => {
    if (curHash && curStats) map.set(curHash, curStats);
  };

  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("COMMIT|")) {
      flush();
      curHash = line.slice(7).trim();
      curStats = {
        addedLines: 0,
        removedLines: 0,
        assertHits: 0,
        guardHits: 0,
        throwHits: 0,
        catchHits: 0,
        probeHits: 0,
        syncHits: 0,
        ablateHits: 0,
        reframeHits: 0,
      };
      continue;
    }
    if (!curStats) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      curStats.addedLines++;
      const s = line.slice(1);
      if (/\b(assert|expect|unsat|proofStatus|verdict|falsif)/i.test(s)) curStats.assertHits++;
      if (/\b(guard|clamp|pinch|veto|reject|audit|threshold|min_jump|maxForce)/i.test(s)) curStats.guardHits++;
      if (/\b(throw new|Err\(|Error\(|panic!)/i.test(s)) curStats.throwHits++;
      if (/\bcatch\s*(\([^)]*\))?\s*\{\s*(?:return|continue|;|\}|\/\/)/i.test(s)) curStats.catchHits++;
      if (/\b(t\+2|prefix|causal|midpoint|off_grid|permut|shuffl|seed|residual|holdout|finite_diff|fd0|fd1)/i.test(s)) curStats.probeHits++;
      if (/\b(couple|sync|coher|link|cross_band|vEnvSm|lock|anchor|align|relative)/i.test(s)) curStats.syncHits++;
      if (/\b(ablat|without|leave-one|no_bank|no_fill|empty_prosody|drop)/i.test(s)) curStats.ablateHits++;
      if (/\b(class |Vessel|EGraph|LawBook|Algebra|Operator|Tangent|Flow|Dual|Tarjan)/i.test(s)) curStats.reframeHits++;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      curStats.removedLines++;
    }
  }
  flush();
  return map;
}

function extractCommitObservables(commit, pStats) {
  const codeFiles = commit.files.filter((f) => CODE_EXT_RE.test(f.path));
  const testFiles = commit.files.filter((f) => TEST_FILE_RE.test(f.path));
  const docFiles = commit.files.filter((f) => /\.md$/i.test(f.path));
  const totalAdd = commit.files.reduce((a, f) => a + f.add, 0);
  const totalDel = commit.files.reduce((a, f) => a + f.del, 0);
  const codeAdd = codeFiles.reduce((a, f) => a + f.add, 0);
  const codeDel = codeFiles.reduce((a, f) => a + f.del, 0);
  const testAdd = testFiles.reduce((a, f) => a + f.add, 0);
  const subj = commit.subject;

  const ps = pStats || {
    addedLines: totalAdd,
    removedLines: totalDel,
    assertHits: 0,
    guardHits: 0,
    throwHits: 0,
    catchHits: 0,
    probeHits: 0,
    syncHits: 0,
    ablateHits: 0,
    reframeHits: 0,
  };
  const denom = Math.max(10, ps.addedLines);

  const testDeltaRatio = clamp01(testAdd / Math.max(1, codeAdd + 1));
  const testPrecedence = clamp01(
    (testFiles.length > 0 && codeFiles.length > 0 ? 0.5 : 0) +
      Math.min(0.5, ps.assertHits / Math.max(8, denom * 0.2)),
  );
  const dirs = new Set(commit.files.map((f) => f.path.split("/").slice(0, 2).join("/")));
  const locusBreadth = clamp01(dirs.size / 6);
  const rewriteChurn = clamp01(codeDel / Math.max(1, codeAdd + codeDel));
  const guardCoupling = clamp01(
    ps.guardHits / Math.max(10, denom * 0.16) +
      (/guard|falsif|reject|反例|拒否|防ぐ|分離/i.test(subj) ? 0.35 : 0),
  );
  const causalProbeDensity = clamp01(
    ps.probeHits / Math.max(8, denom * 0.14) +
      (/causal|prefix|holdout|保留|独立|比較|検算|差|誤差/i.test(subj) ? 0.3 : 0),
  );
  const pathwaySync = clamp01(
    ps.syncHits / Math.max(8, denom * 0.15) +
      (/連結|同期|独立|isolate|couple|coher|二重|補正/i.test(subj) ? 0.3 : 0),
  );
  const silentFallbackSignal = clamp01(
    (ps.catchHits > 0 ? 0.45 : 0) +
      Math.max(0, (ps.catchHits - ps.throwHits) * 0.2) +
      (/fallback|黙って|空の成功|省略|default/i.test(subj) ? 0.35 : 0),
  );
  const duplicateProliferation = clamp01(
    (totalAdd > 180 && totalDel < 20 && docFiles.length === 0 ? 0.35 : 0) +
      (/二重|重複|copy|sync|pin|取り除く|集約|整理/i.test(subj) ? 0.4 : 0),
  );
  const ablationStructure = clamp01(
    ps.ablateHits / Math.max(6, denom * 0.1) +
      (/外して|ablat|留一|入れ替え|独立|graduation|small_steps/i.test(subj) ? 0.45 : 0),
  );
  const abstractionLift = clamp01(
    ps.reframeHits / Math.max(8, denom * 0.14) +
      (/algebra|operator|vessel|lawbook|e-graph|dual|bytecode|代数|作用素|形式/i.test(subj) ? 0.4 : 0),
  );
  const metricPlurality = clamp01(
    (testFiles.length >= 2 ? 0.4 : testFiles.length >= 1 ? 0.2 : 0) +
      Math.min(0.6, (ps.assertHits + ps.probeHits + ps.guardHits) / 36),
  );

  return {
    testDeltaRatio: round5(testDeltaRatio),
    testPrecedence: round5(testPrecedence),
    locusBreadth: round5(locusBreadth),
    rewriteChurn: round5(rewriteChurn),
    guardCoupling: round5(guardCoupling),
    causalProbeDensity: round5(causalProbeDensity),
    pathwaySync: round5(pathwaySync),
    silentFallbackSignal: round5(silentFallbackSignal),
    duplicateProliferation: round5(duplicateProliferation),
    ablationStructure: round5(ablationStructure),
    abstractionLift: round5(abstractionLift),
    metricPlurality: round5(metricPlurality),
  };
}

function classifyCureNoemes(commit, obs) {
  const s = commit.subject;
  if (/二重|重複|double|取り除く|整理|simplify|e-graph|egraph|dedup|pin/i.test(s) || obs.duplicateProliferation >= 0.45) {
    return {
      syndrome: { baseOverlap: 0.85, complexityPressure: 0.65, churnRate: Math.max(0.35, obs.rewriteChurn) },
      cureSeq: ["I", "S"],
      scarNoeme: "D",
      archetype: "FIT_DOUBLE_OFFSET_CRASH",
    };
  }
  if (/連結|同期|coher|link|息|摩擦|追従|couple|sync|位相/i.test(s) || obs.pathwaySync >= 0.55) {
    return {
      syndrome: { auxLag: 0.85, singleMetricPressure: 0.35, churnRate: Math.max(0.3, obs.rewriteChurn) },
      cureSeq: ["I", "C"],
      scarNoeme: "G",
      archetype: "LEFT_BEHIND_PATHWAY_DESYNC",
    };
  }
  if (/黙って|空の成功|拒否|fallback|mask|小書き|未読|契約|contract|throw/i.test(s) || obs.silentFallbackSignal >= 0.4) {
    return {
      syndrome: { edgeTokenRate: 0.88, complexityPressure: 0.35, churnRate: Math.max(0.3, obs.rewriteChurn) },
      cureSeq: ["F", "R"],
      scarNoeme: "M",
      archetype: "SILENT_EMPTY_SUCCESS_MASK",
    };
  }
  if (/因果|\u672a\u6765|先読み|prefix|独立|t\+2|格子|nyquist|bell|clamp|interval|probe|保留|holdout/i.test(s) || obs.causalProbeDensity >= 0.55) {
    return {
      syndrome: { streamGridExposure: 0.86, singleMetricPressure: 0.35, churnRate: Math.max(0.3, obs.rewriteChurn) },
      cureSeq: ["I", "P"],
      scarNoeme: "M",
      archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
    };
  }
  if (/反例|goodhart|gate|篩|sieve|こも|sobriety|buzzer|pinch|両側|yopparai/i.test(s) || obs.guardCoupling >= 0.55) {
    return {
      syndrome: { singleMetricPressure: 0.88, proxyOrthGap: 0.65, churnRate: Math.max(0.3, obs.rewriteChurn) },
      cureSeq: ["F", "B"],
      scarNoeme: "G",
      archetype: "KOMORU_MUFFLED_GOODHART",
    };
  }
  if (/外して|ablat|graduation|入れ替え|留一|検証|replay|small_steps|順序|order/i.test(s) || obs.ablationStructure >= 0.5) {
    return {
      syndrome: { churnRate: 0.82, complexityPressure: 0.55 },
      cureSeq: ["A", "H"],
      scarNoeme: "G",
      archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
    };
  }
  return {
    syndrome: {
      singleMetricPressure: clamp01(0.45 + 0.3 * (1 - obs.metricPlurality)),
      edgeTokenRate: 0.45,
      churnRate: Math.max(0.55, obs.rewriteChurn),
    },
    cureSeq: ["F", "R"],
    scarNoeme: "G",
    archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
  };
}

function makeTransition({
  id,
  sourceType,
  sourceRef,
  syndrome,
  gates = {},
  prefixNoemes = [],
  noeme,
  credit,
  archetype,
  label,
}) {
  return {
    id,
    sourceType,
    sourceRef: scrubHygieneText(sourceRef),
    syndrome: {
      singleMetricPressure: round5(clamp01(syndrome.singleMetricPressure ?? 0.08)),
      baseOverlap: round5(clamp01(syndrome.baseOverlap ?? 0.08)),
      auxLag: round5(clamp01(syndrome.auxLag ?? 0.08)),
      streamGridExposure: round5(clamp01(syndrome.streamGridExposure ?? 0.08)),
      edgeTokenRate: round5(clamp01(syndrome.edgeTokenRate ?? 0.08)),
      churnRate: round5(clamp01(syndrome.churnRate ?? 0.12)),
      proxyOrthGap: round5(clamp01(syndrome.proxyOrthGap ?? 0.1)),
      complexityPressure: round5(clamp01(syndrome.complexityPressure ?? 0.12)),
    },
    gates: {
      isolated: round5(clamp01(gates.isolated ?? 0)),
      falsifierArmed: round5(clamp01(gates.falsifierArmed ?? 0)),
      pinchArmed: round5(clamp01(gates.pinchArmed ?? 0)),
      coupledSync: round5(clamp01(gates.coupledSync ?? 0)),
      causalProbed: round5(clamp01(gates.causalProbed ?? 0)),
      loudContract: round5(clamp01(gates.loudContract ?? 0)),
    },
    prefixNoemes: prefixNoemes.slice(),
    noeme,
    credit: round5(credit),
    archetype,
    label: scrubHygieneText(label),
  };
}

function mineLabDocSpecimens(repoRoot, { untilRevision = null, knownShortHashes = null } = {}) {
  const docsAnalyzed = [];
  const docTransitions = [];

  const checkDoc = (relPath) => {
    let rawText = null;
    if (untilRevision) {
      try {
        rawText = execFileSync("git", ["show", `${untilRevision}:${relPath}`], {
          cwd: repoRoot,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          stdio: ["ignore", "pipe", "ignore"],
        });
      } catch {
        return null;
      }
    } else {
      const full = path.join(repoRoot, relPath);
      if (!fs.existsSync(full)) return null;
      rawText = fs.readFileSync(full, "utf8");
    }
    const body = scrubHygieneText(rawText);
    docsAnalyzed.push({ path: relPath, bytes: Buffer.byteLength(body, "utf8"), lines: body.split(/\r?\n/).length });
    return body;
  };

  for (const rel of LAB_DOC_PATHS) {
    const body = checkDoc(rel);
    if (!body) continue;

    if (rel === "neon/solo02_kawaii/KOMORU_SPECIMEN.md" && /KOMORU|こもる|93%/.test(body)) {
      docTransitions.push(
        makeTransition({
          id: "doc_komoru_scar",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { singleMetricPressure: 0.94, proxyOrthGap: 0.85, churnRate: 0.25 },
          noeme: "G",
          credit: -0.92,
          archetype: "KOMORU_MUFFLED_GOODHART",
          label: "KOMORU specimen: single proxy reached 93% while audio muffled",
        }),
        makeTransition({
          id: "doc_komoru_cure_f",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { singleMetricPressure: 0.94, proxyOrthGap: 0.85, churnRate: 0.25 },
          noeme: "F",
          credit: 0.90,
          archetype: "KOMORU_MUFFLED_GOODHART",
          label: "KOMORU cure: add opposing bound falsifier first",
        }),
        makeTransition({
          id: "doc_komoru_cure_b",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { singleMetricPressure: 0.94, proxyOrthGap: 0.6, churnRate: 0.2 },
          gates: { falsifierArmed: 0.8 },
          prefixNoemes: ["F"],
          noeme: "B",
          credit: 0.95,
          archetype: "KOMORU_MUFFLED_GOODHART",
          label: "KOMORU cure: pinch between lower clarity & upper anti-buzz bounds",
        }),
      );
    }

    if (rel === "neon/solo02_kawaii/NEON_TO_ASTRA_FINDINGS.md") {
      if (/WahSwing|12\.64|0\.00/.test(body)) {
        docTransitions.push(
          makeTransition({
            id: "doc_wah_iso_scar",
            sourceType: "lab_doc",
            sourceRef: rel,
            syndrome: { baseOverlap: 0.86, complexityPressure: 0.55 },
            noeme: "D",
            credit: -0.82,
            archetype: "FIT_DOUBLE_OFFSET_CRASH",
            label: "WahSwing specimen: moving delta stacked onto moving pitch",
          }),
          makeTransition({
            id: "doc_wah_iso_cure_i",
            sourceType: "lab_doc",
            sourceRef: rel,
            syndrome: { baseOverlap: 0.86, complexityPressure: 0.55 },
            noeme: "I",
            credit: 0.88,
            archetype: "FIT_DOUBLE_OFFSET_CRASH",
            label: "WahSwing cure: lock baseline median before applying correction",
          }),
          makeTransition({
            id: "doc_wah_iso_cure_s",
            sourceType: "lab_doc",
            sourceRef: rel,
            syndrome: { baseOverlap: 0.86, complexityPressure: 0.55 },
            gates: { isolated: 1.0 },
            prefixNoemes: ["I"],
            noeme: "S",
            credit: 0.92,
            archetype: "FIT_DOUBLE_OFFSET_CRASH",
            label: "WahSwing cure: strip redundant moving offset after isolation",
          }),
        );
      }
      if (/置いてけぼり|0\.46|0\.73|vEnvSm/.test(body)) {
        docTransitions.push(
          makeTransition({
            id: "doc_lag_scar",
            sourceType: "lab_doc",
            sourceRef: rel,
            syndrome: { auxLag: 0.92, singleMetricPressure: 0.35 },
            noeme: "G",
            credit: -0.84,
            archetype: "LEFT_BEHIND_PATHWAY_DESYNC",
            label: "Left-behind breath pathway desynced auxiliary dynamics",
          }),
          makeTransition({
            id: "doc_lag_cure_c",
            sourceType: "lab_doc",
            sourceRef: rel,
            syndrome: { auxLag: 0.92, singleMetricPressure: 0.35 },
            gates: { isolated: 1.0 },
            prefixNoemes: ["I"],
            noeme: "C",
            credit: 0.94,
            archetype: "LEFT_BEHIND_PATHWAY_DESYNC",
            label: "Couple auxiliary pathway directly to primary moving state",
          }),
        );
      }
    }

    if (rel === "GUARDRAILS.md") {
      docTransitions.push(
        makeTransition({
          id: "doc_guardrails_causal_scar",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { streamGridExposure: 0.92, singleMetricPressure: 0.25 },
          noeme: "M",
          credit: -0.88,
          archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
          label: "Guardrails: symmetric smoothing / global min leak breaks causality",
        }),
        makeTransition({
          id: "doc_guardrails_causal_cure",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { streamGridExposure: 0.92, singleMetricPressure: 0.25 },
          gates: { isolated: 1.0 },
          prefixNoemes: ["I"],
          noeme: "P",
          credit: 0.96,
          archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
          label: "Guardrails: perturb t+2 suffix and assert exact prefix invariance",
        }),
        makeTransition({
          id: "doc_guardrails_dedup_scar",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { baseOverlap: 0.88, complexityPressure: 0.72 },
          noeme: "D",
          credit: -0.78,
          archetype: "FIT_DOUBLE_OFFSET_CRASH",
          label: "Guardrails: duplicate format proliferation instead of simplifying base",
        }),
      );
    }

    if (rel === "concepts/astra/trajectory/BRIDGE.md" && /unsat|smt/i.test(body)) {
      docTransitions.push(
        makeTransition({
          id: "doc_bridge_order_scar",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { churnRate: 0.72, complexityPressure: 0.60, edgeTokenRate: 0.45 },
          gates: { falsifierArmed: 0.0 },
          prefixNoemes: [],
          noeme: "R",
          credit: -0.80,
          archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
          label: "Bridge SMT: reframing without pre-armed invariant risks rounding collisions",
        }),
        makeTransition({
          id: "doc_bridge_order_cure_f",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { churnRate: 0.72, complexityPressure: 0.60, edgeTokenRate: 0.45 },
          gates: { falsifierArmed: 0.0 },
          noeme: "F",
          credit: 0.93,
          archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
          label: "Bridge SMT: prove capacity & rounding invariant before compiling",
        }),
        makeTransition({
          id: "doc_bridge_order_cure_r",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { churnRate: 0.72, complexityPressure: 0.60, edgeTokenRate: 0.45 },
          gates: { falsifierArmed: 0.9, loudContract: 0.8 },
          prefixNoemes: ["F"],
          noeme: "R",
          credit: 0.94,
          archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
          label: "Bridge SMT: compile target visits after invariant gate is armed",
        }),
      );
    }

    if (rel === "concepts/genesis/GRADUATION.md" && /no_bank|no_fill|flat|clock/.test(body)) {
      docTransitions.push(
        makeTransition({
          id: "doc_grad_ablate_cure",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { churnRate: 0.85, complexityPressure: 0.52 },
          gates: { isolated: 0.8 },
          prefixNoemes: ["I"],
          noeme: "A",
          credit: 0.91,
          archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
          label: "Graduation: 7-condition leave-one-out ablation attributes causal dependency",
        }),
      );
    }

    if (rel === "concepts/astra/talk-mc/solo02/ORDER.md") {
      docTransitions.push(
        makeTransition({
          id: "doc_order_counterex_cure",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { streamGridExposure: 0.82, singleMetricPressure: 0.72 },
          noeme: "P",
          credit: 0.89,
          archetype: "FUTURE_LEAK_AND_GRID_ALIAS",
          label: "Order 03: permutation null exposes metric fooled by reversed trajectory",
        }),
      );
    }

    if (rel === "concepts/live/DESIGN_CARBON.md") {
      docTransitions.push(
        makeTransition({
          id: "doc_live_fallback_scar",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { edgeTokenRate: 0.86, singleMetricPressure: 0.25 },
          noeme: "M",
          credit: -0.86,
          archetype: "SILENT_EMPTY_SUCCESS_MASK",
          label: "Live Carbon: silent acceptance of shell keys / unconfirmed playback masks failure",
        }),
        makeTransition({
          id: "doc_live_fallback_cure",
          sourceType: "lab_doc",
          sourceRef: rel,
          syndrome: { edgeTokenRate: 0.86, singleMetricPressure: 0.25 },
          noeme: "F",
          credit: 0.90,
          archetype: "SILENT_EMPTY_SUCCESS_MASK",
          label: "Live Carbon: reject unexpected keys loudly and separate prepared vs aired",
        }),
      );
    }
  }

  const hasGuardrails = docsAnalyzed.some((d) => d.path === "GUARDRAILS.md");
  const hasTreasures = docsAnalyzed.some((d) => d.path === "TREASURES.md");
  const hasCommit = (prefix) => !knownShortHashes || knownShortHashes.has(prefix);
  if (hasGuardrails && hasTreasures) {
    const unificationSyndrome = { baseOverlap: 0.84, auxLag: 0.82, complexityPressure: 0.68 };
    if (hasCommit("75eca24")) {
      docTransitions.push(
        makeTransition({
          id: "doc_unify_scar_75eca24",
          sourceType: "lab_doc",
          sourceRef: "GUARDRAILS.md#75eca24",
          syndrome: unificationSyndrome,
          noeme: "M",
          credit: -0.90,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification scar (75eca24): duplicate voice path survived smoke tests",
        }),
        makeTransition({
          id: "doc_unify_cure_i_75eca24",
          sourceType: "lab_doc",
          sourceRef: "GUARDRAILS.md#75eca24",
          syndrome: unificationSyndrome,
          noeme: "I",
          credit: 0.93,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (75eca24): isolate diverse input cohort before trusting unification",
        }),
        makeTransition({
          id: "doc_unify_cure_c_75eca24",
          sourceType: "lab_doc",
          sourceRef: "GUARDRAILS.md#75eca24",
          syndrome: unificationSyndrome,
          gates: { isolated: 1.0 },
          prefixNoemes: ["I"],
          noeme: "C",
          credit: 0.95,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (75eca24): compare execution spines across inputs and delete duplicate path",
        }),
      );
    }
    if (hasCommit("3c90748")) {
      docTransitions.push(
        makeTransition({
          id: "doc_unify_scar_3c90748",
          sourceType: "lab_doc",
          sourceRef: "TREASURES.md#3c90748",
          syndrome: unificationSyndrome,
          noeme: "M",
          credit: -0.90,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification scar (3c90748): symlink entrypoint exited 0 with empty stdout",
        }),
        makeTransition({
          id: "doc_unify_cure_i_3c90748",
          sourceType: "lab_doc",
          sourceRef: "TREASURES.md#3c90748",
          syndrome: unificationSyndrome,
          noeme: "I",
          credit: 0.93,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (3c90748): isolate direct vs alias invocation cohort",
        }),
        makeTransition({
          id: "doc_unify_cure_c_3c90748",
          sourceType: "lab_doc",
          sourceRef: "TREASURES.md#3c90748",
          syndrome: unificationSyndrome,
          gates: { isolated: 1.0 },
          prefixNoemes: ["I"],
          noeme: "C",
          credit: 0.95,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (3c90748): verify aliased invocation enters the canonical dominator spine",
        }),
      );
    }
    if (hasCommit("fb9d55b")) {
      docTransitions.push(
        makeTransition({
          id: "doc_unify_cure_i_fb9d55b",
          sourceType: "lab_doc",
          sourceRef: "GUARDRAILS.md#fb9d55b",
          syndrome: unificationSyndrome,
          noeme: "I",
          credit: 0.93,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (fb9d55b/972cb7e): isolate probe vs runtime vs comparison input cohort",
        }),
        makeTransition({
          id: "doc_unify_cure_c_fb9d55b",
          sourceType: "lab_doc",
          sourceRef: "TREASURES.md#972cb7e",
          syndrome: unificationSyndrome,
          gates: { isolated: 1.0 },
          prefixNoemes: ["I"],
          noeme: "C",
          credit: 0.95,
          archetype: "PATH_DIVERGENCE_BYPASS",
          label: "Unification cure (fb9d55b/972cb7e): couple probe and comparison modes to one connected renderer spine",
        }),
      );
    }
  }

  return { docsAnalyzed, docTransitions };
}

/**
 * Mine TTS-LABO git commit graph + patch signals + lab markdown specimens
 * into a structured dataset of epistemic transitions (`trainTransitions` & `holdoutTransitions`).
 */
export function mineTtsLaboCorpus({
  repoRoot = process.cwd(),
  dipoleWindow = 6,
  untilRevision = null,
} = {}) {
  const rawCommits = parseGitCommits(repoRoot, untilRevision);
  const excludedSelfCommits = rawCommits.filter((c) => isSelfCognitionCommit(c));
  const commits = rawCommits.filter((c) => !isSelfCognitionCommit(c));
  const knownShortHashes = untilRevision ? new Set(commits.map((c) => c.shortHash)) : null;
  const patchMap = parsePatchSignals(repoRoot, untilRevision);
  const commitObs = commits.map((c) => extractCommitObservables(c, patchMap.get(c.hash)));

  const transitions = [];
  let dipolesFound = 0;

  // 1. Struggle Dipole Deconvolution across git commit history
  for (let i = 0; i < commits.length; i++) {
    const later = commits[i];
    const laterObs = commitObs[i];
    const codeDelFiles = later.files.filter(
      (f) => CODE_EXT_RE.test(f.path) && !TEST_FILE_RE.test(f.path) && f.del > 0,
    );
    const isFixCommit = /fix|解消|防ぐ|取り除く|補正|独立|分離|反例|guard|falsif|拒否|二重/i.test(later.subject);

    let overlapEarlier = null;
    if (codeDelFiles.length > 0) {
      for (let j = i + 1; j < Math.min(commits.length, i + 1 + dipoleWindow); j++) {
        const earlier = commits[j];
        const hit = codeDelFiles.some((df) =>
          earlier.files.some((ef) => ef.path === df.path && ef.add > 0),
        );
        if (hit) {
          overlapEarlier = { commit: earlier, obs: commitObs[j], lag: j - i };
          break;
        }
      }
    }

    if (overlapEarlier || isFixCommit) {
      dipolesFound++;
      const cls = classifyCureNoemes(later, laterObs);
      const sev = overlapEarlier ? clamp01(0.55 + 0.45 * laterObs.rewriteChurn) : 0.65;
      const scarCredit = -clamp01(0.45 + 0.42 * sev);

      // Scar transition: flawed initial move (G, M, D, or unguarded premature R)
      transitions.push(
        makeTransition({
          id: `git_scar_${later.shortHash}`,
          sourceType: "git_dipole",
          sourceRef: overlapEarlier ? `${overlapEarlier.commit.shortHash}->${later.shortHash}` : later.shortHash,
          syndrome: cls.syndrome,
          gates: { falsifierArmed: 0, isolated: 0 },
          prefixNoemes: [],
          noeme: cls.scarNoeme,
          credit: scarCredit,
          archetype: cls.archetype,
          label: `Rewritten/fixed move preceding: ${later.subject.slice(0, 72)}`,
        }),
      );

      // Also emit unguarded premature /R/ scar when a refactor/fix occurred without prior falsifier
      if (laterObs.testPrecedence < 0.35 || cls.archetype === "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION") {
        transitions.push(
          makeTransition({
            id: `git_order_scar_${later.shortHash}`,
            sourceType: "git_dipole",
            sourceRef: later.shortHash,
            syndrome: { ...cls.syndrome, churnRate: Math.max(0.5, laterObs.rewriteChurn) },
            gates: { falsifierArmed: 0, isolated: 0 },
            prefixNoemes: [],
            noeme: "R",
            credit: -0.62,
            archetype: "POSTHOC_TAUTOLOGY_ROUNDING_COLLISION",
            label: `Unguarded premature reframe before arming falsifier: ${later.subject.slice(0, 60)}`,
          }),
        );
      }

      // Cure transition(s): surviving epistemic gesture sequence
      const cureCredit = clamp01(0.65 + 0.3 * Math.max(laterObs.testPrecedence, laterObs.guardCoupling, laterObs.ablationStructure));
      let runningGates = {};
      let prefix = [];
      for (let k = 0; k < cls.cureSeq.length; k++) {
        const nid = cls.cureSeq[k];
        transitions.push(
          makeTransition({
            id: `git_cure_${later.shortHash}_${k}_${nid}`,
            sourceType: "git_dipole",
            sourceRef: later.shortHash,
            syndrome: cls.syndrome,
            gates: runningGates,
            prefixNoemes: prefix,
            noeme: nid,
            credit: cureCredit,
            archetype: cls.archetype,
            label: `Surviving cure /${nid}/ in: ${later.subject.slice(0, 68)}`,
          }),
        );
        if (nid === "F") runningGates = { ...runningGates, falsifierArmed: 0.9, loudContract: 0.85 };
        if (nid === "I") runningGates = { ...runningGates, isolated: 1.0 };
        if (nid === "B") runningGates = { ...runningGates, pinchArmed: 0.9 };
        if (nid === "P") runningGates = { ...runningGates, causalProbed: 0.95 };
        if (nid === "C") runningGates = { ...runningGates, coupledSync: 1.0 };
        prefix = [...prefix, nid];
      }
    } else if (laterObs.testPrecedence >= 0.45 && laterObs.abstractionLift >= 0.3) {
      // Clean well-tested structural commit
      transitions.push(
        makeTransition({
          id: `git_clean_${later.shortHash}_F`,
          sourceType: "git_clean",
          sourceRef: later.shortHash,
          syndrome: { churnRate: 0.3, complexityPressure: 0.35, edgeTokenRate: 0.4 },
          noeme: "F",
          credit: 0.72,
          archetype: "CLEAN_HYPOTHESIS_TEST",
          label: `Tested structural commit: ${later.subject.slice(0, 68)}`,
        }),
        makeTransition({
          id: `git_clean_${later.shortHash}_R`,
          sourceType: "git_clean",
          sourceRef: later.shortHash,
          syndrome: { churnRate: 0.3, complexityPressure: 0.35, edgeTokenRate: 0.4 },
          gates: { falsifierArmed: 0.85, loudContract: 0.8 },
          prefixNoemes: ["F"],
          noeme: "R",
          credit: 0.78,
          archetype: "CLEAN_HYPOTHESIS_TEST",
          label: `Guarded reframe: ${later.subject.slice(0, 68)}`,
        }),
      );
    }
  }

  // 2. Documented lab specimens from markdown records
  const { docsAnalyzed, docTransitions } = mineLabDocSpecimens(repoRoot, {
    untilRevision,
    knownShortHashes,
  });
  transitions.push(...docTransitions);

  // Deterministic 75/25 train/holdout split
  const trainTransitions = [];
  const holdoutTransitions = [];
  for (let i = 0; i < transitions.length; i++) {
    if (i % 4 === 3) holdoutTransitions.push(transitions[i]);
    else trainTransitions.push(transitions[i]);
  }

  const scarCount = transitions.filter((t) => t.credit < 0).length;
  const cureCount = transitions.filter((t) => t.credit > 0).length;

  return {
    untilRevision: untilRevision || "HEAD",
    commitsAnalyzed: commits.length,
    excludedSelfCommits: excludedSelfCommits.length,
    docsAnalyzed: docsAnalyzed.length,
    docInventory: docsAnalyzed,
    dipolesFound,
    scarCount,
    cureCount,
    summary: {
      untilRevision: untilRevision || "HEAD",
      commitsAnalyzed: commits.length,
      excludedSelfCommits: excludedSelfCommits.length,
      docsAnalyzed: docsAnalyzed.length,
      dipolesFound,
      totalTransitions: transitions.length,
      trainCount: trainTransitions.length,
      holdoutCount: holdoutTransitions.length,
      scarCount,
      cureCount,
      withTestsCommits: commitObs.filter((o) => o.testDeltaRatio > 0).length,
      fixLabeledCommits: commits.filter((c) => /fix|解消|防ぐ|取り除く|補正|独立|分離|反例|guard|falsif/i.test(c.subject)).length,
    },
    trainTransitions,
    holdoutTransitions,
    allTransitions: transitions,
  };
}
