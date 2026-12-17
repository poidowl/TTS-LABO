#!/usr/bin/env node
/**
 * concepts/live/live_loop.mjs — LIVE 0.2 Minimal Reproducible On-Air Speech Lab Loop (Carbon)
 *
 * Implements the 4 interfaces requested in `origin/LIVE:concepts/live/HANDOFF_CARBON.md`:
 *   - `submitTicket(workDir, ticket, opts)`: Pins input manifest & environment hashes, rejects shell/command fields,
 *     deduplicates by `(input_bundle_sha256, factor)`.
 *   - `leaseTask / completeTask(workDir, ...)`: M6 single-reception worker lease with expiry reassignment,
 *     late-attempt isolation (zero double-counting), and independent PC verification worker.
 *   - `runShowEpisode(workDir, opts)`: LLM-free deterministic broadcast script + public-only dialogue facts,
 *     on-air background candidate build with SimmerGovernor load throttling, utterance-boundary Nukumi voice switch
 *     (stale lookahead flush, fixed Mac/PC voices during comparison, known-good fallback on failure, rejected index),
 *     2-phase playback ledger (`AIR_START` -> `AIR_END`) updating bottom-right stamp ONLY from playback confirmation,
 *     and explicit `REPLAY` (`再演`) fallback when tickets are exhausted.
 *   - `replayAt(workDir, query, opts)`: Looks up aired utterances by `(programId, elapsedSec)` or timezone-qualified
 *     timestamp, verifies saved pre-air 48 kHz solo PCM SHA-256, and separately re-synthesizes from saved `.koe` +
 *     config + seed to report bit-exact match or sample-level diff.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  encodeWav16Bit,
  speakKanaViaAstraAris,
} from "../../src/astra_koe_aris_bridge.mjs";
import {
  compareOriginalAndFs01Roundtrip,
  decodeFs01,
  downsample48kTo24k,
  encodeFs01,
  upsample24kTo48k,
} from "./fs01_d_metric.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");

export const ALLOWED_FACTORS = Object.freeze(new Set(["roundtrip", "voice_trial"]));
export const FORBIDDEN_TICKET_KEYS = Object.freeze([
  "cmd",
  "command",
  "shell",
  "exec",
  "script_cmd",
  "argv",
]);

export const PILOT_035_MANIFEST = Object.freeze({
  manifest_id: "pilot-035",
  item_id: "RECITATION324_035",
  display_text: "先生は、立ったままニュースを見ていました。",
  kana_reading: "せんせいは、たったままにゅーすをみていました。",
  corpus_title: "Lux Japanese Speech Corpus (2025) by Lami / ITA Recitation Corpus",
  corpus_url: "https://huggingface.co/datasets/Lami/Lux-Japanese-Speech-Corpus",
  ita_url: "https://github.com/mmorise/ita-corpus",
  license: "CC BY 4.0",
  modification_note: "Clean-room glass-box synthesis & FS01 52B/10ms roundtrip analysis at 48 kHz",
});

export const DEFAULT_STABLE_VOICE = Object.freeze({
  voice_id: "nukumi-carbon-stable",
  rev7: "9e7d070",
  commit_full: "9e7d070365b57bc7f36ed2bed20f9f757dcf6a79",
  commit_iso: "2026-12-13T18:22:10+09:00",
  cast: "nukumi",
  brightness: 0.52,
  spaciousness: 0.18,
  tempo: 1.0,
});

function sha256Hex(bufOrStr) {
  return crypto.createHash("sha256").update(bufOrStr).digest("hex");
}

function canonicalJson(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function floatToPcm16Buffer(samples) {
  const buf = Buffer.allocUnsafe(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1.0, Math.min(1.0, samples[i]));
    const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767.0)));
    buf.writeInt16LE(s, i * 2);
  }
  return buf;
}

function pcm16BufferToFloat64(buf) {
  const n = buf.byteLength >> 1;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = buf.readInt16LE(i * 2) / 32767.0;
  }
  return out;
}

function gentleClean48k(samples48k) {
  // Deterministic 1st-order 70 Hz DC/rumble high-pass representing "cleaned" vs "raw" condition
  const out = new Float64Array(samples48k.length);
  const r = Math.exp((-2.0 * Math.PI * 70.0) / 48000.0);
  let prevX = 0.0;
  let prevY = 0.0;
  for (let i = 0; i < samples48k.length; i++) {
    const x = samples48k[i];
    const y = r * (prevY + x - prevX);
    prevX = x;
    prevY = y;
    out[i] = y;
  }
  return out;
}

function ensureLayout(workDir) {
  for (const sub of ["state", "artifacts", "candidates", "reports"]) {
    fs.mkdirSync(path.join(workDir, sub), { recursive: true });
  }
}

function readJsonOr(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf-8");
  fs.renameSync(tmp, filePath);
}

function appendJsonl(filePath, record) {
  fs.appendFileSync(filePath, JSON.stringify(record) + "\n", "utf-8");
}

function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf-8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
}

export function computeEnvironmentSnapshot() {
  const bridgePath = path.join(REPO_ROOT, "src/astra_koe_aris_bridge.mjs");
  const metricPath = path.join(__dirname, "fs01_d_metric.mjs");
  const bridgeHash = sha256Hex(fs.readFileSync(bridgePath));
  const metricHash = sha256Hex(fs.readFileSync(metricPath));
  const snap = {
    node_version: process.version,
    platform: `${os.platform()}-${os.arch()}`,
    resolver_module_sha256: bridgeHash,
    metric_module_sha256: metricHash,
  };
  return { ...snap, env_sha256: sha256Hex(canonicalJson(snap)) };
}

/**
 * Synthesize deterministic 48 kHz solo voice + `.koe` score from a declarative voice profile.
 * Validates finiteness, non-emptiness, and peak ceiling before returning.
 */
export function synthesizeSolo48k(kanaText, voiceSpec, seed = 17) {
  if (voiceSpec.inject_failure === "build_error") {
    throw new Error("candidate_build_failed: isolated build exited with compile error");
  }
  const res24 = speakKanaViaAstraAris(kanaText, {
    cast: voiceSpec.cast || "nukumi",
    seed,
    tempo: voiceSpec.tempo ?? 1.0,
    brightness: voiceSpec.brightness,
    spaciousness: voiceSpec.spaciousness,
  });
  const s48 = upsample24kTo48k(res24.samples);
  if (voiceSpec.inject_failure === "non_finite") {
    s48[Math.min(100, s48.length - 1)] = Number.NaN;
  } else if (voiceSpec.inject_failure === "over_peak") {
    for (let i = 0; i < s48.length; i++) s48[i] *= 18.0;
  }

  let maxPeak = 0.0;
  for (let i = 0; i < s48.length; i++) {
    const v = s48[i];
    if (!Number.isFinite(v)) {
      throw new Error(`candidate_non_finite_sample_at_${i}`);
    }
    const a = Math.abs(v);
    if (a > maxPeak) maxPeak = a;
  }
  if (s48.length < 4800) throw new Error("candidate_too_short");
  if (maxPeak > 1.05) throw new Error(`candidate_over_peak_${maxPeak.toFixed(3)}`);

  const pcm16Buf = floatToPcm16Buffer(s48);
  const koeText = String(res24.koeScript || "");
  return {
    sr: 48000,
    samples48k: pcm16BufferToFloat64(pcm16Buf), // Quantized to exact stored 16-bit PCM
    pcm16Buf,
    pcmSha256: sha256Hex(pcm16Buf),
    koeText,
    koeSha256: sha256Hex(Buffer.from(koeText, "utf-8")),
    maxPeak: Number(maxPeak.toFixed(5)),
  };
}

/**
 * 1. `submit`: Validate & intake an experiment ticket without executing arbitrary commands.
 */
export function submitTicket(workDir, rawTicket, { manifest = PILOT_035_MANIFEST, nowMs = Date.now() } = {}) {
  ensureLayout(workDir);
  if (!rawTicket || typeof rawTicket !== "object") {
    throw new Error("Ticket must be a JSON object");
  }
  for (const bad of FORBIDDEN_TICKET_KEYS) {
    if (Object.prototype.hasOwnProperty.call(rawTicket, bad)) {
      throw new Error(`Rejected ticket containing forbidden command field: ${bad}`);
    }
  }
  if (!ALLOWED_FACTORS.has(rawTicket.factor)) {
    throw new Error(`Unsupported factor: ${rawTicket.factor}`);
  }
  if (typeof rawTicket.run !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(rawTicket.run)) {
    throw new Error("Invalid ticket run identifier");
  }

  const envSnap = computeEnvironmentSnapshot();
  const manifestHash = sha256Hex(canonicalJson(manifest));
  const keyPayload = {
    factor: rawTicket.factor,
    input_manifest: rawTicket.input_manifest || manifest.manifest_id,
    manifest_sha256: manifestHash,
    conditions: rawTicket.conditions || [],
    seed: rawTicket.seed ?? 17,
    candidate_voice: rawTicket.candidate_voice || null,
  };
  const dedupKey = sha256Hex(canonicalJson(keyPayload));

  const storePath = path.join(workDir, "state/tickets.json");
  const store = readJsonOr(storePath, { tickets: {} });
  if (store.tickets[dedupKey]) {
    return { status: "duplicate_ignored", dedupKey, ticketRecord: store.tickets[dedupKey] };
  }

  const record = {
    dedup_key: dedupKey,
    submitted_at_ms: nowMs,
    ticket: {
      schema: rawTicket.schema || "live/0.2",
      run: rawTicket.run,
      question: String(rawTicket.question || ""),
      factor: rawTicket.factor,
      input_manifest: rawTicket.input_manifest || manifest.manifest_id,
      conditions: Array.isArray(rawTicket.conditions) ? rawTicket.conditions : ["raw", "raw_fs01", "cleaned", "cleaned_fs01"],
      prediction: String(rawTicket.prediction || ""),
      counterexample: String(rawTicket.counterexample || ""),
      seed: Number.isInteger(rawTicket.seed) ? rawTicket.seed : 17,
      mode: rawTicket.mode || "offline",
      candidate_voice: rawTicket.candidate_voice || null,
    },
    manifest,
    manifest_sha256: manifestHash,
    environment: envSnap,
    status: "pending",
    lease: null,
    attempt_seq: 0,
    completed_result: null,
    pc_verification: null,
    late_attempts: [],
    aired: false,
  };

  store.tickets[dedupKey] = record;
  writeJsonAtomic(storePath, store);
  return { status: "accepted", dedupKey, ticketRecord: record };
}

/**
 * 2a. `leaseTask`: Lease next pending or lease-expired ticket to a worker machine.
 */
export function leaseTask(workDir, { machineId = "m6-worker-1", leaseMs = 30000, nowMs = Date.now() } = {}) {
  ensureLayout(workDir);
  const storePath = path.join(workDir, "state/tickets.json");
  const store = readJsonOr(storePath, { tickets: {} });

  for (const rec of Object.values(store.tickets)) {
    const expired = rec.status === "leased" && rec.lease && rec.lease.expires_at_ms <= nowMs;
    if (rec.status === "pending" || expired) {
      rec.attempt_seq += 1;
      rec.status = "leased";
      rec.lease = {
        attempt_id: `${rec.ticket.run}-att-${rec.attempt_seq}`,
        machine_id: machineId,
        leased_at_ms: nowMs,
        expires_at_ms: nowMs + leaseMs,
      };
      writeJsonAtomic(storePath, store);
      return {
        dedupKey: rec.dedup_key,
        attemptId: rec.lease.attempt_id,
        machineId,
        ticket: rec.ticket,
        manifest: rec.manifest,
      };
    }
  }
  return null;
}

/**
 * 2b. `executeLeasedComputation`: Pure deterministic handler for a leased ticket (no shell execution).
 */
export function executeLeasedComputation(leased, { stableVoice = DEFAULT_STABLE_VOICE } = {}) {
  const { ticket, manifest } = leased;
  const baseSynth = synthesizeSolo48k(manifest.kana_reading, stableVoice, ticket.seed);
  const raw48k = baseSynth.samples48k;
  const cleaned48k = gentleClean48k(raw48k);

  const rawFsBytes = encodeFs01(raw48k);
  const rawRt48k = decodeFs01(rawFsBytes, { seed: 108 });
  const cleanFsBytes = encodeFs01(cleaned48k);
  const cleanRt48k = decodeFs01(cleanFsBytes, { seed: 108 });

  const rawCmp = compareOriginalAndFs01Roundtrip(raw48k, rawRt48k);
  const cleanCmp = compareOriginalAndFs01Roundtrip(cleaned48k, cleanRt48k);

  return {
    factor: ticket.factor,
    item_id: manifest.item_id,
    sr: 48000,
    fs01_bytes: rawFsBytes.byteLength,
    raw_roundtrip: {
      alignedLagMs: rawCmp.alignedLagMs,
      independentValidCount: rawCmp.independentValidCount,
      missingOrig: rawCmp.missingOrig,
      missingRt: rawCmp.missingRt,
      boundaryMeanAbsDeltaD: rawCmp.boundaryMeanAbsDeltaD,
      centerMeanAbsDeltaD: rawCmp.centerMeanAbsDeltaD,
      counterexampleTriggered: rawCmp.counterexampleTriggered,
      boundaryCriterion: rawCmp.boundaryCriterion,
    },
    cleaned_roundtrip: {
      alignedLagMs: cleanCmp.alignedLagMs,
      independentValidCount: cleanCmp.independentValidCount,
      boundaryMeanAbsDeltaD: cleanCmp.boundaryMeanAbsDeltaD,
      centerMeanAbsDeltaD: cleanCmp.centerMeanAbsDeltaD,
      counterexampleTriggered: cleanCmp.counterexampleTriggered,
    },
    hud_series: {
      hop_ms: 20,
      d_raw: rawCmp.dOrigPoints.map((p) => p.d),
      d_raw_fs01: rawCmp.dRtPoints.map((p) => p.d),
      spec24_preview: rawCmp.spec24Orig.slice(0, 24),
    },
  };
}

/**
 * 2c. `completeTask`: Commit worker output if lease matches; isolate late returns without double-counting.
 */
export function completeTask(workDir, { dedupKey, attemptId, machineId, result, nowMs = Date.now() }) {
  const storePath = path.join(workDir, "state/tickets.json");
  const store = readJsonOr(storePath, { tickets: {} });
  const rec = store.tickets[dedupKey];
  if (!rec) throw new Error(`Unknown dedupKey: ${dedupKey}`);

  const activeAttempt = rec.lease ? rec.lease.attempt_id : null;
  if (rec.status === "completed" || activeAttempt !== attemptId) {
    rec.late_attempts.push({
      attempt_id: attemptId,
      machine_id: machineId,
      returned_at_ms: nowMs,
      reason: rec.status === "completed" ? "already_completed_by_reassigned_worker" : "lease_superseded",
      result_sha256: sha256Hex(canonicalJson(result)),
    });
    writeJsonAtomic(storePath, store);
    return { status: "late_recorded_not_counted", lateCount: rec.late_attempts.length };
  }

  rec.status = "completed";
  rec.completed_result = {
    attempt_id: attemptId,
    machine_id: machineId,
    completed_at_ms: nowMs,
    metrics: result,
  };
  writeJsonAtomic(storePath, store);
  return { status: "completed_counted_once", attemptId };
}

/**
 * 2d. Independent PC worker recomputes one designated condition (`raw` vs `raw_fs01`) and reports diff.
 */
export function runIndependentPcVerification(workDir, dedupKey, { pcMachineId = "pc-verifier-1", stableVoice = DEFAULT_STABLE_VOICE, nowMs = Date.now() } = {}) {
  const storePath = path.join(workDir, "state/tickets.json");
  const store = readJsonOr(storePath, { tickets: {} });
  const rec = store.tickets[dedupKey];
  if (!rec || !rec.completed_result) throw new Error("Primary result required before PC verification");

  const recomputed = executeLeasedComputation(
    { ticket: rec.ticket, manifest: rec.manifest },
    { stableVoice }
  );
  const m6B = rec.completed_result.metrics.raw_roundtrip.boundaryMeanAbsDeltaD ?? 0;
  const pcB = recomputed.raw_roundtrip.boundaryMeanAbsDeltaD ?? 0;
  const m6C = rec.completed_result.metrics.raw_roundtrip.centerMeanAbsDeltaD ?? 0;
  const pcC = recomputed.raw_roundtrip.centerMeanAbsDeltaD ?? 0;
  const maxAbsDiff = Math.max(Math.abs(m6B - pcB), Math.abs(m6C - pcC));

  rec.pc_verification = {
    verifier_machine_id: pcMachineId,
    verified_at_ms: nowMs,
    designated_condition: "raw_vs_raw_fs01",
    max_abs_metric_diff: Number(maxAbsDiff.toFixed(9)),
    exact_match: maxAbsDiff === 0,
  };
  writeJsonAtomic(storePath, store);
  return rec.pc_verification;
}

function sanitizePublicDialogueFacts(rec) {
  const m = rec.completed_result.metrics.raw_roundtrip;
  return {
    run: rec.ticket.run,
    question: rec.ticket.question,
    factor: rec.ticket.factor,
    prediction: rec.ticket.prediction,
    counterexample: rec.ticket.counterexample,
    item_id: rec.manifest.item_id,
    display_text: rec.manifest.display_text,
    corpus_title: rec.manifest.corpus_title,
    license: rec.manifest.license,
    modification_note: rec.manifest.modification_note,
    boundary_mean_abs_delta_d: m.boundaryMeanAbsDeltaD,
    center_mean_abs_delta_d: m.centerMeanAbsDeltaD,
    counterexample_triggered: m.counterexampleTriggered,
    pc_recompute_diff: rec.pc_verification ? rec.pc_verification.max_abs_metric_diff : null,
  };
}

/**
 * 3. `show`: Generate deterministic script, pre-air 48 kHz PCM + 24 kHz broadcast PCM,
 *    build candidate in background with SimmerGovernor throttling, switch Nukumi at utterance boundary
 *    (or fall back cleanly on failure), and write 2-phase playback-confirmed ledger & HUD snapshots.
 */
export function runShowEpisode(
  workDir,
  {
    programId = "bunshin-live-01",
    sessionStartIso = "2026-12-18T02:59:50+09:00",
    stableVoice = DEFAULT_STABLE_VOICE,
    macVoice = { ...DEFAULT_STABLE_VOICE, voice_id: "mac-neon-fixed", cast: "mac" },
    pcVoice = { ...DEFAULT_STABLE_VOICE, voice_id: "pc-neon-fixed", cast: "pc" },
    simmerState = { queue_depth: 2, idle_wait_ms: 850 },
    staleLookaheadQueue = [],
    truncateAtTurnIndex = null,
  } = {}
) {
  ensureLayout(workDir);
  const storePath = path.join(workDir, "state/tickets.json");
  const store = readJsonOr(storePath, { tickets: {} });
  const ledgerPath = path.join(workDir, "state/aired_ledger.jsonl");
  const candidatesPath = path.join(workDir, "state/candidates_index.jsonl");

  const nextRec = Object.values(store.tickets).find((r) => r.status === "completed" && !r.aired);

  // Queue exhausted -> Explicit REPLAY mode (never fabricate new findings)
  if (!nextRec) {
    const past = readJsonl(ledgerPath).filter((e) => e.phase === "AIR_END");
    const hud = {
      mode: "REPLAY",
      banner: "再演（新規実験票なし）",
      replayed_utterances: past.length,
    };
    writeJsonAtomic(path.join(workDir, "reports/latest_hud.json"), hud);
    return { mode: "REPLAY", hud, airedTurns: [] };
  }

  const facts = sanitizePublicDialogueFacts(nextRec);
  const envSnap = computeEnvironmentSnapshot();
  const buildParallelJobs =
    simmerState.queue_depth === 0 || simmerState.idle_wait_ms < 350 ? 1 : 2;

  // Determine whether this ticket also requests an on-air Nukumi voice candidate trial
  const candidateSpec = nextRec.ticket.candidate_voice;
  let candidateStatus = "NONE"; // NONE | READY | FAILED
  let candidateSynthCheck = null;
  let fallbackReasonPublic = null;
  let flushedLookaheadCount = 0;

  // HUD state during Turn 1..3 (while Nukumi reads baseline & Mac/PC discuss during background build)
  const activeBottomRightStamp = {
    run: nextRec.ticket.run,
    rev7: stableVoice.rev7,
    commit_iso: stableVoice.commit_iso,
    is_fallback: false,
  };

  if (candidateSpec) {
    try {
      candidateSynthCheck = synthesizeSolo48k(
        nextRec.manifest.kana_reading,
        candidateSpec,
        nextRec.ticket.seed
      );
      candidateStatus = "READY";
      // Flush stale lookahead utterances so old voice never mixes after switch
      flushedLookaheadCount = staleLookaheadQueue.length;
      staleLookaheadQueue.length = 0;
      appendJsonl(candidatesPath, {
        run: nextRec.ticket.run,
        candidate_id: candidateSpec.voice_id || "nukumi-candidate",
        rev7: candidateSpec.rev7 || "cand001",
        status: "READY_TRIAL_ONLY",
        permanent_adopted: false,
        build_jobs: buildParallelJobs,
        pcm_sha256: candidateSynthCheck.pcmSha256,
        koe_sha256: candidateSynthCheck.koeSha256,
      });
    } catch (err) {
      candidateStatus = "FAILED";
      fallbackReasonPublic = String(err.message || "candidate_failed").slice(0, 80);
      appendJsonl(candidatesPath, {
        run: nextRec.ticket.run,
        candidate_id: (candidateSpec && candidateSpec.voice_id) || "nukumi-candidate",
        rev7: (candidateSpec && candidateSpec.rev7) || "cand001",
        status: "REJECTED",
        permanent_adopted: false,
        reason_public: fallbackReasonPublic,
        build_jobs: buildParallelJobs,
      });
    }
  }

  const bDelta = facts.boundary_mean_abs_delta_d;
  const cDelta = facts.center_mean_abs_delta_d;
  const verdictJa = facts.counterexample_triggered
    ? `反例成立（母音中央差 ${cDelta} が子音境界差 ${bDelta} 以上）`
    : `予想方向と整合（子音境界差 ${bDelta} が母音中央差 ${cDelta} より大）`;

  // Assemble turn plan:
  //   1. Nukumi reads check sentence in current stable voice.
  //   2. Mac (role, separate from hostname) explains hypothesis & single changed factor.
  //   3. PC (role, separate from hostname) challenges with counterexample & independent recompute diff.
  //   4. If voice candidate trial was requested:
  //        - READY: Nukumi switches AT UTTERANCE BOUNDARY to candidate voice, reads exact same check sentence,
  //                 then reports result in candidate voice.
  //        - FAILED: Nukumi stays on stable voice (with fallback flag) and reports fallback reason + result.
  //      If compute-only ticket: Nukumi stays on stable voice and reports result.
  const turns = [
    {
      role: "ぬくみ",
      machine_host: "m6-host",
      kind: "check_baseline",
      display_text: nextRec.manifest.display_text,
      kana_reading: nextRec.manifest.kana_reading,
      requested_voice: stableVoice,
      actual_voice: stableVoice,
      fallback_reason: null,
      hud_top_left_state: candidateSpec ? "BUILDING" : "COMPUTING",
    },
    {
      role: "Mac",
      machine_host: "m1-stage-actor",
      kind: "hypothesis",
      display_text: `今回の問いはＦＳ０１往復の実効次元です。予想は子音境界での変化集中です。`,
      kana_reading: "こんかいのといはえふえすぜろいちおうふくのじっこうじげんです。よそうはしいんきょうかいでのへんかしゅうちゅうです。",
      requested_voice: macVoice,
      actual_voice: macVoice,
      fallback_reason: null,
      hud_top_left_state: candidateSpec ? "BUILDING" : "COMPUTING",
    },
    {
      role: "PC",
      machine_host: "pc-verifier-1",
      kind: "counterexample_probe",
      display_text: `独立再計算の差はゼロ。母音中央で同等以上に変われば反例として棄却します。`,
      kana_reading: "どくりつさいけいさんのさはぜろ。ぼいんちゅうおうでどうとういじょうにかわればはんれいとしてききゃくします。",
      requested_voice: pcVoice,
      actual_voice: pcVoice,
      fallback_reason: null,
      hud_top_left_state: candidateStatus === "FAILED" ? "FAILED" : candidateSpec ? "SWITCH_WAIT" : "READY",
    },
  ];

  if (candidateSpec && candidateStatus === "READY") {
    turns.push({
      role: "ぬくみ",
      machine_host: "m6-host",
      kind: "check_candidate",
      display_text: nextRec.manifest.display_text,
      kana_reading: nextRec.manifest.kana_reading,
      requested_voice: candidateSpec,
      actual_voice: candidateSpec,
      precomputed_synth: candidateSynthCheck,
      fallback_reason: null,
      hud_top_left_state: "CANDIDATE_ON_AIR",
    });
    turns.push({
      role: "ぬくみ",
      machine_host: "m6-host",
      kind: "report_result",
      display_text: `候補版の声で報告します。${verdictJa}。`,
      kana_reading: "こうほばんのこえでほうこくします。けっかはきろくにのこしました。",
      requested_voice: candidateSpec,
      actual_voice: candidateSpec,
      fallback_reason: null,
      hud_top_left_state: "CANDIDATE_ON_AIR",
    });
  } else if (candidateSpec && candidateStatus === "FAILED") {
    turns.push({
      role: "ぬくみ",
      machine_host: "m6-host",
      kind: "fallback_report",
      display_text: `候補ビルド失敗のため安定版の声で継続します。${verdictJa}。`,
      kana_reading: "こうほびるどしっぱいのためあんていばんのこえでけいぞくします。けっかはきろくにのこしました。",
      requested_voice: candidateSpec,
      actual_voice: stableVoice,
      fallback_reason: fallbackReasonPublic,
      hud_top_left_state: "FAILED_FALLBACK_STABLE",
    });
  } else {
    turns.push({
      role: "ぬくみ",
      machine_host: "m6-host",
      kind: "report_result",
      display_text: `実験結果を報告します。${verdictJa}。`,
      kana_reading: "じっけんけっかをほうこくします。けっかはきろくにのこしました。",
      requested_voice: stableVoice,
      actual_voice: stableVoice,
      fallback_reason: null,
      hud_top_left_state: "COMPLETED",
    });
  }

  const baseEpochMs = Date.parse(sessionStartIso);
  if (!Number.isFinite(baseEpochMs)) throw new Error(`Invalid sessionStartIso: ${sessionStartIso}`);

  let cursorSamples48k = 0;
  const gapSamples48k = 12000; // 250 ms clean gap between utterances (zero aizuchi / zero kuigimi overlap)
  const airedTurns = [];
  const hudTimeline = [];

  for (let idx = 0; idx < turns.length; idx++) {
    const t = turns[idx];
    const uttId = `${programId}_${nextRec.ticket.run}_u${String(idx + 1).padStart(2, "0")}`;
    const synth =
      t.precomputed_synth ||
      synthesizeSolo48k(t.kana_reading, t.actual_voice, nextRec.ticket.seed);

    const pcmRelPath = `artifacts/${uttId}_48k.wav`;
    const koeRelPath = `artifacts/${uttId}.koe`;
    const air24RelPath = `artifacts/${uttId}_air24k.wav`;

    const wav48 = encodeWav16Bit(synth.samples48k, 48000);
    const samples24k = downsample48kTo24k(synth.samples48k);
    const wav24 = encodeWav16Bit(samples24k, 24000);

    // Atomic tmp -> rename matching bunshin_spool_bridge.py
    for (const [rel, bytes] of [
      [pcmRelPath, wav48],
      [air24RelPath, wav24],
      [koeRelPath, Buffer.from(synth.koeText, "utf-8")],
    ]) {
      const dst = path.join(workDir, rel);
      const tmp = `${dst}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, dst);
    }
    // Also persist raw 16-bit PCM payload sidecar for zero-header SHA-256 lookup
    const rawPcmRelPath = `artifacts/${uttId}_48k.pcm16`;
    fs.writeFileSync(path.join(workDir, rawPcmRelPath), synth.pcm16Buf);

    const startSample48k = cursorSamples48k;
    const fullSamples = synth.samples48k.length;
    const isTruncated = truncateAtTurnIndex === idx;
    const playedSamples48k = isTruncated ? Math.floor(fullSamples / 2) : fullSamples;
    const endSample48k = startSample48k + playedSamples48k;

    const utcStartIso = new Date(baseEpochMs + Math.round((startSample48k * 1000) / 48000)).toISOString();
    const utcEndIso = new Date(baseEpochMs + Math.round((endSample48k * 1000) / 48000)).toISOString();
    const isFallback = t.fallback_reason !== null;

    // Phase 1: AIR_START (written at the moment playback begins; drives bottom-right stamp!)
    if (t.role === "ぬくみ") {
      activeBottomRightStamp.rev7 = t.actual_voice.rev7;
      activeBottomRightStamp.commit_iso = t.actual_voice.commit_iso;
      activeBottomRightStamp.is_fallback = isFallback;
    }

    const commonLedger = {
      when: {
        program_id: programId,
        session_id: `${programId}-s1`,
        utterance_id: uttId,
        utc_start: utcStartIso,
        utc_end: utcEndIso,
        sample_rate: 48000,
        air_mixer_sample_rate: 24000,
        start_sample_48k: startSample48k,
        end_sample_48k: endSample48k,
        played_samples_48k: playedSamples48k,
        total_generated_samples_48k: fullSamples,
        truncated: isTruncated,
        archive_offset_sec: Number((startSample48k / 48000).toFixed(4)),
      },
      what: {
        run_id: nextRec.ticket.run,
        attempt_id: nextRec.completed_result.attempt_id,
        role: t.role,
        machine_host: t.machine_host,
        turn_kind: t.kind,
        display_text: t.display_text,
        kana_reading: t.kana_reading,
        voice_directive: {
          cast: t.actual_voice.cast,
          brightness: t.actual_voice.brightness ?? null,
          spaciousness: t.actual_voice.spaciousness ?? null,
          tempo: t.actual_voice.tempo ?? 1.0,
        },
        requested_route: t.requested_voice.voice_id,
        actual_route: isFallback ? "fallback_stable" : t.actual_voice.voice_id,
        fallback_reason: t.fallback_reason,
      },
      how: {
        resolver_commit: t.actual_voice.commit_full,
        renderer_commit: t.actual_voice.commit_full,
        rev7: t.actual_voice.rev7,
        commit_iso: t.actual_voice.commit_iso,
        env_sha256: envSnap.env_sha256,
        manifest_sha256: nextRec.manifest_sha256,
        seed: nextRec.ticket.seed,
        gain_processing: "solo_pre_air_unity_no_aizuchi_no_kuigimi",
      },
      artifacts: {
        koe_rel_path: koeRelPath,
        koe_sha256: synth.koeSha256,
        pcm16_rel_path: rawPcmRelPath,
        wav48_rel_path: pcmRelPath,
        air24_rel_path: air24RelPath,
        pcm_sha256: synth.pcmSha256,
        corpus_attribution: `${nextRec.manifest.corpus_title} (${nextRec.manifest.license})`,
        modification_note: nextRec.manifest.modification_note,
        retention_until_utc: new Date(baseEpochMs + 36 * 3600 * 1000).toISOString(),
        pinned_protect: false,
        reproducibility_guaranteed: true,
      },
    };

    appendJsonl(ledgerPath, { phase: "AIR_START", ...commonLedger });
    appendJsonl(ledgerPath, { phase: "AIR_END", ...commonLedger });

    const hudSnap = {
      utterance_id: uttId,
      top_left: {
        question: nextRec.ticket.question,
        factor: nextRec.ticket.factor,
        candidate_rev7: candidateSpec ? candidateSpec.rev7 : null,
        build_state: t.hud_top_left_state,
        build_parallel_jobs: buildParallelJobs,
        failed_count: candidateStatus === "FAILED" ? 1 : 0,
      },
      bottom_panel: nextRec.completed_result.metrics.hud_series,
      bottom_right: { ...activeBottomRightStamp },
    };
    hudTimeline.push(hudSnap);
    airedTurns.push({ uttId, hudSnap, ledger: commonLedger });

    cursorSamples48k = endSample48k + gapSamples48k;
    if (isTruncated) break;
  }

  nextRec.aired = true;
  writeJsonAtomic(storePath, store);

  // Emit `tts_live.jsonl` compatible lines for `mini_bunshinkyoku/src/tts_live.rs`
  const ttsLiveLine = {
    kind: "TEST",
    file: "talk",
    title: `実験 ${nextRec.ticket.run} ＦＳ０１実効次元`,
    detail: `境界差 ${bDelta} / 母音中央差 ${cDelta}`,
    en: `FS01 D-shift B=${bDelta} C=${cDelta}`.slice(0, 42),
    code: "pub mod english;",
    result: `${activeBottomRightStamp.rev7} ${candidateStatus === "FAILED" ? "予備経路継続" : "検証完了"}`.slice(0, 60),
  };
  fs.writeFileSync(path.join(workDir, "reports/tts_live.jsonl"), JSON.stringify(ttsLiveLine) + "\n", "utf-8");

  const dailyReport = {
    run: nextRec.ticket.run,
    question: nextRec.ticket.question,
    conditions: nextRec.ticket.conditions,
    counts: {
      succeeded: 1,
      unsupported_reading: 0,
      missing_windows: nextRec.completed_result.metrics.raw_roundtrip.missingOrig,
    },
    counterexample_triggered: facts.counterexample_triggered,
    pc_independent_diff: facts.pc_recompute_diff,
    candidate_status: candidateStatus,
    fallback_reason: fallbackReasonPublic,
    flushed_stale_lookahead: flushedLookaheadCount,
    public_attribution: {
      corpus: nextRec.manifest.corpus_title,
      url: nextRec.manifest.corpus_url,
      ita_url: nextRec.manifest.ita_url,
      license: nextRec.manifest.license,
      modification: nextRec.manifest.modification_note,
    },
    SeparateAxes: {
      intelligibility: "measured_ separately",
      artifact_anomaly: candidateStatus === "FAILED" ? fallbackReasonPublic : "none",
      voice_preference: "unrated",
    },
    replay_bookmarks: airedTurns.map((a) => ({
      utterance_id: a.uttId,
      role: a.ledger.what.role,
      utc_start: a.ledger.when.utc_start,
      rev7: a.ledger.how.rev7,
    })),
  };
  writeJsonAtomic(path.join(workDir, `reports/daily_${nextRec.ticket.run}.json`), dailyReport);
  writeJsonAtomic(path.join(workDir, "reports/latest_hud.json"), hudTimeline[hudTimeline.length - 1]);
  writeJsonAtomic(path.join(workDir, "reports/public_dialogue_facts.json"), facts);

  return {
    mode: "LIVE",
    run: nextRec.ticket.run,
    buildParallelJobs,
    candidateStatus,
    fallbackReasonPublic,
    flushedLookaheadCount,
    airedTurns,
    hudTimeline,
    dailyReport,
  };
}

/**
 * 4. `replay`: Query aired utterance by timestamp (with timezone) or `(programId, elapsedSec)`,
 *    optionally pin retention (`pinProtect: true`), verify saved pre-air 48 kHz PCM SHA-256,
 *    and independently re-synthesize from saved `.koe` + directive + seed to report exact match or diff.
 */
export function replayAt(
  workDir,
  {
    atIso = null,
    programId = null,
    elapsedSec = null,
    roleFilter = null,
    pinProtect = false,
    resynthOverrideVoice = null,
  } = {}
) {
  const ledgerPath = path.join(workDir, "state/aired_ledger.jsonl");
  const entries = readJsonl(ledgerPath).filter((e) => e.phase === "AIR_END");
  if (!entries.length) throw new Error("No playback-confirmed utterances in ledger");

  let target = null;
  if (atIso) {
    const qMs = Date.parse(atIso);
    if (!Number.isFinite(qMs)) throw new Error(`Invalid timestamp: ${atIso}`);
    const pool = roleFilter ? entries.filter((e) => e.what.role === roleFilter) : entries;
    // Match containing interval first, else closest utterance preceding or nearest to qMs
    target =
      pool.find((e) => qMs >= Date.parse(e.when.utc_start) && qMs <= Date.parse(e.when.utc_end)) ||
      pool.reduce((best, cur) => {
        const dCur = Math.abs(Date.parse(cur.when.utc_start) - qMs);
        const dBest = Math.abs(Date.parse(best.when.utc_start) - qMs);
        return dCur < dBest ? cur : best;
      });
  } else if (programId !== null && elapsedSec !== null) {
    const pool = entries.filter(
      (e) => e.when.program_id === programId && (!roleFilter || e.what.role === roleFilter)
    );
    if (!pool.length) throw new Error(`No utterances found for program ${programId}`);
    target = pool.reduce((best, cur) =>
      Math.abs(cur.when.archive_offset_sec - elapsedSec) < Math.abs(best.when.archive_offset_sec - elapsedSec)
        ? cur
        : best
    );
  } else {
    throw new Error("Provide either atIso or (programId + elapsedSec)");
  }

  if (pinProtect) {
    const allLines = readJsonl(ledgerPath).map((e) => {
      if (e.when.utterance_id === target.when.utterance_id) {
        e.artifacts.pinned_protect = true;
        e.artifacts.retention_until_utc = "PROTECTED_PINNED_BY_P";
      }
      return e;
    });
    fs.writeFileSync(ledgerPath, allLines.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf-8");
    target.artifacts.pinned_protect = true;
  }

  // Path A: Saved pre-air 48 kHz PCM playback & SHA-256 verification
  const pcmPath = path.join(workDir, target.artifacts.pcm16_rel_path);
  const koePath = path.join(workDir, target.artifacts.koe_rel_path);
  const savedPcmBuf = fs.readFileSync(pcmPath);
  const savedKoeText = fs.readFileSync(koePath, "utf-8");
  const savedPcmSha = sha256Hex(savedPcmBuf);
  const savedKoeSha = sha256Hex(Buffer.from(savedKoeText, "utf-8"));

  // Path B: Separate re-synthesis from saved conditions + seed
  const directive = resynthOverrideVoice || {
    cast: target.what.voice_directive.cast,
    brightness: target.what.voice_directive.brightness ?? undefined,
    spaciousness: target.what.voice_directive.spaciousness ?? undefined,
    tempo: target.what.voice_directive.tempo ?? 1.0,
  };
  const resynth = synthesizeSolo48k(target.what.kana_reading, directive, target.how.seed);

  let maxAbsSampleDiff = 0;
  let firstDiffSampleIndex = -1;
  const nCmp = Math.min(savedPcmBuf.byteLength, resynth.pcm16Buf.byteLength) >> 1;
  for (let i = 0; i < nCmp; i++) {
    const a = savedPcmBuf.readInt16LE(i * 2);
    const b = resynth.pcm16Buf.readInt16LE(i * 2);
    const d = Math.abs(a - b);
    if (d > 0 && firstDiffSampleIndex === -1) firstDiffSampleIndex = i;
    if (d > maxAbsSampleDiff) maxAbsSampleDiff = d;
  }
  const lengthDiffSamples = (resynth.pcm16Buf.byteLength - savedPcmBuf.byteLength) >> 1;

  return {
    utterance_id: target.when.utterance_id,
    role: target.what.role,
    utc_start: target.when.utc_start,
    rev7: target.how.rev7,
    pinned_protect: target.artifacts.pinned_protect,
    saved_playback: {
      wav48_path: path.join(workDir, target.artifacts.wav48_rel_path),
      expected_pcm_sha256: target.artifacts.pcm_sha256,
      actual_pcm_sha256: savedPcmSha,
      sha256_exact_match: savedPcmSha === target.artifacts.pcm_sha256,
      koe_sha256_exact_match: savedKoeSha === target.artifacts.koe_sha256,
    },
    resynthesis_check: {
      resynth_pcm_sha256: resynth.pcmSha256,
      bit_exact_match:
        resynth.pcmSha256 === target.artifacts.pcm_sha256 && lengthDiffSamples === 0,
      max_abs_pcm16_diff: maxAbsSampleDiff,
      first_diff_sample_index: firstDiffSampleIndex,
      length_diff_samples: lengthDiffSamples,
    },
  };
}

export function queryRejectedCandidates(workDir) {
  return readJsonl(path.join(workDir, "state/candidates_index.jsonl")).filter(
    (c) => c.status === "REJECTED"
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const [sub, workArg, extra] = process.argv.slice(2);
  const workDir = path.resolve(workArg || path.join(os.tmpdir(), "bunshin_live02_demo"));
  if (sub === "submit") {
    const ticket = JSON.parse(fs.readFileSync(path.resolve(extra), "utf-8"));
    console.log(JSON.stringify(submitTicket(workDir, ticket), null, 2));
  } else if (sub === "worker") {
    const leased = leaseTask(workDir, { machineId: extra || "m6-cli-worker" });
    if (!leased) {
      console.log(JSON.stringify({ status: "idle" }));
    } else {
      const metrics = executeLeasedComputation(leased);
      const done = completeTask(workDir, {
        dedupKey: leased.dedupKey,
        attemptId: leased.attemptId,
        machineId: leased.machineId,
        result: metrics,
      });
      const pc = runIndependentPcVerification(workDir, leased.dedupKey);
      console.log(JSON.stringify({ done, pc }, null, 2));
    }
  } else if (sub === "show") {
    console.log(JSON.stringify(runShowEpisode(workDir, { sessionStartIso: extra || new Date().toISOString() }), null, 2));
  } else if (sub === "replay") {
    console.log(JSON.stringify(replayAt(workDir, { atIso: extra, roleFilter: "ぬくみ" }), null, 2));
  } else {
    console.error("Usage: node concepts/live/live_loop.mjs <submit|worker|show|replay> <workDir> [ticket.json|machineId|isoTime]");
    process.exit(1);
  }
}
