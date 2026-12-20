#!/usr/bin/env node
/**
 * tools/constitutional_guard.mjs — Automated Clean-Room & Cinderella Constitution Enforcer
 *
 * Replaces human (P) manual review on autonomous commits and CI runs by enforcing 4 hard invariants:
 *   1. Rule 1 (Never Delete Failed Hypotheses):
 *      - `concepts/cinderella/HYPOTHESES.md` must retain >= 55 preserved falsified/self-falsified rows
 *        including every canonical baseline ID (`H1-v0` .. `H30-v0b`).
 *      - `concepts/cinderella/autopilot_ledger.json` (when present) must preserve all recorded
 *        `AUTO_FALSIFIED` entries monotonically with valid SHA-256 chain links.
 *   2. Rule 2 (Zero Audio/Video/Score Binaries & Zero Private/Third-Party Proper Nouns):
 *      - Zero tracked or staged `.wav`, `.mp4`, `.koep`, `.pcm`, `.zip`, `.flac`, `.ogg`, `.m4a` files.
 *      - Zero newly added `.koe` files beyond the 14 legacy UTF-8 DSL shader scripts, and zero files
 *        starting with binary `RIFF....WAVE` or binary `KOE1` magic headers.
 *      - Zero local user home paths or personal / non-public voicebank proper nouns in tracked text files.
 *   3. Rule 3 (52-Byte KOE1 Bedrock Stability):
 *      - Verifies `encodeKaruiToKoe` emits exact `16B header + 52B * N` frames (`0` format bloat).
 *   4. Automated Exit Code Gate:
 *      - Exits `0` on full compliance, `1` on any violation (blocking autonomous `--commit` and CI).
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { encodeKaruiToKoe } from "../src/neon_clear_koe.mjs";

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), "..");

const LEGACY_TEXT_KOE_ALLOWLIST = new Set([
  "concepts/koe-meta/examples/01_sleepy_shy_ontology.koe",
  "concepts/koe-meta/examples/02_formant_phonetician.koe",
  "concepts/koe-meta/examples/03_4axis_vhyf.koe",
  "concepts/koe-meta/examples/04_spatial_anger_game.koe",
  "concepts/koe-meta/examples/05_midi_vocal_synth.koe",
  "concepts/koe-meta/examples/06_plain_text_zero_header.koe",
  "neon/clear_voice.koe",
  "neon/karui_clear_voice.koe",
  "neon/karui_tsuya_voice.koe",
  "neon/sayo_tsuya_voice.koe",
  "neon/tsuya_deep_voice.koe",
  "neon/tsuya_fresh_voice.koe",
  "neon/tsuya_neon_voice.koe",
  "neon/tsuya_voice.koe",
]);

const FORBIDDEN_BINARY_EXTS = new Set([
  ".wav",
  ".mp4",
  ".koep",
  ".pcm",
  ".zip",
  ".flac",
  ".ogg",
  ".m4a",
]);

const REQUIRED_BASELINE_FALSIFIED_IDS = [
  "H1-v0",
  "H3-v0a",
  "H3-v0b",
  "H4-v0a",
  "H4-v0b",
  "H_ENV_ONLY",
  "H6-v0",
  "H3-v1a",
  "H7-v0",
  "H_CARESS_RAW",
  "H8-v0a",
  "H8-v0b",
  "H2-v1",
  "H9-v0a",
  "H9-v0b",
  "H9-v0c",
  "H9-v0d",
  "H10-v0",
  "H8-v1a",
  "H8-v1b",
  "H8-v1c",
  "H11-v0a",
  "H11-v0b",
  "H11-v0c",
  "H13-v0a",
  "H13-v0b",
  "H13-v0c",
  "H13-v0d",
  "H13-v0e",
  "H14-v0",
  "H15-v0a",
  "H15-v0b",
  "H19-v0a",
  "H19-v0b",
  "H20-v0a",
  "H20-v0b",
  "H20-v0c",
  "H21-v0",
  "H22-v0",
  "H23-v0a",
  "H23-v0b",
  "H23-v0c",
  "H24-v0",
  "H24-v0b",
  "H24-v0c",
  "H25-v0",
  "H25-v0b",
  "H25-v0c",
  "H26-v0a",
  "H26-v0b",
  "H27-v0",
  "H28-v0",
  "H29-v0",
  "H30-v0a",
  "H30-v0b",
];

// Encoded via UTF-16 codepoints so this guard file itself contains zero literal forbidden tokens.
const FORBIDDEN_CODEPOINT_SEQS = [
  [0x002f, 0x0055, 0x0073, 0x0065, 0x0072, 0x0073, 0x002f], // local macOS user path prefix
  [0x6e80, 0x5225], // non-public voicebank token 1
  [0x4e2d, 0x68ee], // non-public proper noun 2
  [0x660e, 0x83dc], // non-public proper noun 3
  [0x0041, 0x006b, 0x0069, 0x006e, 0x0061], // non-public proper noun 4 (Romaji Title)
  [0x0061, 0x006b, 0x0069, 0x006e, 0x0061], // non-public proper noun 5 (Romaji lower)
  [0x004e, 0x0069, 0x0063, 0x0065, 0x005f, 0x0062, 0x006f, 0x0061, 0x0074, 0x005f, 0x0070, 0x0065, 0x0072, 0x0069, 0x006f, 0x0064],
];

// Files initialized on `core` / Cinderella / Autonomy / Hanabi / Neon FS01 where strict clean-room text scanning applies
const STRICT_TEXT_SCAN_PREFIXES = [
  "concepts/cinderella/",
  "concepts/core/",
  "concepts/hanabi/",
  "concepts/noise/",
  "neon/fs01/",
  "neon/demon/",
  "src/autonomy/",
  "src/blind_phoneme_asr.mjs",
  "src/core_blindspots.mjs",
  "test/core_blindspots.test.mjs",
  "test/autonomy.test.mjs",
  "test/arena_hanabi_fs01.test.mjs",
  "test/blind_phoneme_asr.test.mjs",
  "test/de_clown_core.test.mjs",
  "test/genesis_prosody_learner.test.mjs",
  "test/ear_broadcast_blindspots.test.mjs",
  "tools/constitutional_guard.mjs",
  "tools/core_autopilot.mjs",
  "tools/install_core_autopilot_launchd.sh",
];

function resolveGitBin() {
  for (const cand of ["/usr/local/bin/git", "/opt/homebrew/bin/git", "git"]) {
    try {
      execFileSync(cand, ["--version"], { stdio: "ignore" });
      return cand;
    } catch (_) {}
  }
  return "git";
}

function listTrackedAndStagedFiles(repoRoot = REPO_ROOT) {
  const git = resolveGitBin();
  const tracked = execFileSync(git, ["ls-files"], { cwd: repoRoot, encoding: "utf8" })
    .split(/\r?\n/)
    .filter(Boolean);
  let staged = [];
  try {
    staged = execFileSync(git, ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
      cwd: repoRoot,
      encoding: "utf8",
    })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (_) {}
  return [...new Set([...tracked, ...staged])].sort();
}

export function computeLedgerEntryHash(prevHash, entryCore) {
  return crypto
    .createHash("sha256")
    .update(`${prevHash}|${JSON.stringify(entryCore)}`)
    .digest("hex")
    .slice(0, 16);
}

export function runConstitutionalGuard({ repoRoot = REPO_ROOT, extraPaths = [] } = {}) {
  const violations = [];
  const files = [...new Set([...listTrackedAndStagedFiles(repoRoot), ...extraPaths])].sort();
  const forbiddenTokens = FORBIDDEN_CODEPOINT_SEQS.map((seq) => String.fromCharCode(...seq));

  // 1. Scan files for binary extensions, RIFF/KOE1 binary headers, and clean-room text rules
  for (const rel of files) {
    const abs = path.resolve(repoRoot, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    const ext = path.extname(rel).toLowerCase();

    if (FORBIDDEN_BINARY_EXTS.has(ext)) {
      violations.push(`forbidden_binary_extension:${rel}`);
      continue;
    }
    if (ext === ".koe" && !LEGACY_TEXT_KOE_ALLOWLIST.has(rel)) {
      violations.push(`unauthorized_new_koe_file:${rel}`);
      continue;
    }

    const buf = fs.readFileSync(abs);
    if (buf.length >= 12 && !LEGACY_TEXT_KOE_ALLOWLIST.has(rel)) {
      const m4 = buf.subarray(0, 4).toString("ascii");
      const m8 = buf.subarray(8, 12).toString("ascii");
      if (m4 === "RIFF" && m8 === "WAVE") {
        violations.push(`embedded_riff_wave_binary:${rel}`);
        continue;
      }
      if (m4 === "KOE1") {
        violations.push(`embedded_koe1_binary_score:${rel}`);
        continue;
      }
    }

    const inStrictScope = STRICT_TEXT_SCAN_PREFIXES.some(
      (p) => rel === p || rel.startsWith(p)
    );
    if (inStrictScope) {
      const txt = buf.toString("utf8");
      for (const tok of forbiddenTokens) {
        if (txt.includes(tok)) {
          violations.push(`clean_room_token_violation:${rel}`);
        }
      }
    }
  }

  // 2. Rule 1: Verify >= 43 preserved falsified hypotheses in HYPOTHESES.md
  const hypPath = path.resolve(repoRoot, "concepts/cinderella/HYPOTHESES.md");
  let preservedMarkdownCount = 0;
  if (!fs.existsSync(hypPath)) {
    violations.push("missing_hypotheses_md");
  } else {
    const hypTxt = fs.readFileSync(hypPath, "utf8");
    const rows = hypTxt.split(/\r?\n/).filter((l) => l.startsWith("| **`H"));
    preservedMarkdownCount = rows.length;
    if (preservedMarkdownCount < 55) {
      violations.push(`falsified_hypotheses_deleted:${preservedMarkdownCount}<55`);
    }
    for (const id of REQUIRED_BASELINE_FALSIFIED_IDS) {
      if (!hypTxt.includes(`\`${id}\``)) {
        violations.push(`missing_baseline_falsified_id:${id}`);
      }
    }
  }

  // 3. Rule 1b: Verify append-only hash chain of autopilot_ledger.json (when present)
  const ledgerPath = path.resolve(repoRoot, "concepts/cinderella/autopilot_ledger.json");
  let autopilotLedgerEntries = 0;
  let autopilotFalsifiedCount = 0;
  if (fs.existsSync(ledgerPath)) {
    try {
      const ledger = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
      if (!Array.isArray(ledger.entries)) {
        violations.push("invalid_autopilot_ledger_entries");
      } else {
        autopilotLedgerEntries = ledger.entries.length;
        let prevHash = "GENESIS_CORE_V08";
        for (let i = 0; i < ledger.entries.length; i++) {
          const e = ledger.entries[i];
          if (e.status === "AUTO_FALSIFIED") autopilotFalsifiedCount++;
          const core = {
            index: e.index,
            id: e.id,
            status: e.status,
            hypothesis: e.hypothesis,
            retractionCondition: e.retractionCondition,
          };
          const expected = computeLedgerEntryHash(prevHash, core);
          if (e.index !== i || e.chainHash !== expected) {
            violations.push(`ledger_hash_chain_tampered_at_${i}:${e.id}`);
            break;
          }
          prevHash = e.chainHash;
        }
      }
    } catch (err) {
      violations.push(`corrupt_autopilot_ledger_json:${err.message}`);
    }
  }

  // 4. Rule 3: Verify 52-byte KOE1 frame bedrock
  const sampleKoe = encodeKaruiToKoe("あさひ。").koeBytes;
  const koeValid = sampleKoe.byteLength > 16 && (sampleKoe.byteLength - 16) % 52 === 0;
  if (!koeValid) {
    violations.push(`koe1_bedrock_frame_size_broken:${sampleKoe.byteLength}`);
  }

  return {
    passed: violations.length === 0,
    checkedFilesCount: files.length,
    preservedMarkdownFalsifiedCount: preservedMarkdownCount,
    autopilotLedgerEntries,
    autopilotFalsifiedCount,
    totalPreservedFalsifications: preservedMarkdownCount + autopilotFalsifiedCount,
    koeFrameBytes: 52,
    violations,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const report = runConstitutionalGuard();
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.passed ? 0 : 1);
}
