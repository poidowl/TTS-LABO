#!/usr/bin/env node
/**
 * concepts/live/test_live_loop.mjs — End-to-End Verification for All 5 LIVE 0.2 Delivery Criteria
 * + `concepts/live/lux_live.py` (`L001.prepared.jsonl`) playback-confirmation bridge on branch `LIVE`.
 *
 * Writes runtime audio/state strictly into an ephemeral `/tmp/live02_test_*` folder and removes it
 * on pass so zero `.wav` / `.koe` binaries ever touch the git working tree.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  DEFAULT_STABLE_VOICE,
  PILOT_035_MANIFEST,
  completeTask,
  confirmLuxPreparedPlayback,
  executeLeasedComputation,
  leaseTask,
  queryRejectedCandidates,
  replayAt,
  runIndependentPcVerification,
  runShowEpisode,
  submitTicket,
} from "./live_loop.mjs";

const tmpWork = fs.mkdtempSync(path.join(os.tmpdir(), "live02_branch_test_"));

try {
  // 0. Command-injection guard: arbitrary shell fields in tickets MUST be rejected
  assert.throws(
    () =>
      submitTicket(tmpWork, {
        schema: "live/0.2",
        run: "BAD1",
        factor: "roundtrip",
        cmd: "rm -rf /",
      }),
    /forbidden command field/
  );

  // 1. Criterion 1: Complete full loop WITHOUT LLM + worker crash/reassignment produces ZERO double-counting
  const ticketL001 = {
    schema: "live/0.2",
    run: "L001",
    question: "同じ録音のFS01往復で実効次元の時間変化はどこで変わるか",
    factor: "roundtrip",
    input_manifest: "pilot-035",
    conditions: ["raw", "raw_fs01", "cleaned", "cleaned_fs01"],
    prediction: "差は母音中央より子音境界に集中する",
    counterexample: "母音中央で同等以上に変わる",
    seed: 17,
    mode: "offline",
    candidate_voice: {
      ...DEFAULT_STABLE_VOICE,
      voice_id: "nukumi-cand-polish-v2",
      rev7: "c4fd02a",
      commit_full: "c4fd02a111111111111111111111111111111111",
      commit_iso: "2026-12-18T02:58:00+09:00",
      hz: 304.0,
      sigh: 0.26,
      caressPolish: 0.48,
    },
  };

  const sub1 = submitTicket(tmpWork, ticketL001, { nowMs: 1_000 });
  assert.equal(sub1.status, "accepted");
  const subDup = submitTicket(tmpWork, ticketL001, { nowMs: 1_005 });
  assert.equal(subDup.status, "duplicate_ignored");

  // Worker A leases task, then stalls past lease expiry (30s)
  const leaseA = leaseTask(tmpWork, { machineId: "m6-worker-A", leaseMs: 30_000, nowMs: 2_000 });
  assert.ok(leaseA);

  // Worker B takes over after lease expires at t = 35_000 and completes cleanly
  const leaseB = leaseTask(tmpWork, { machineId: "m6-worker-B", leaseMs: 30_000, nowMs: 35_000 });
  assert.ok(leaseB);
  assert.notEqual(leaseA.attemptId, leaseB.attemptId);

  const metricsB = executeLeasedComputation(leaseB);
  assert.equal(metricsB.sr, 48000);
  assert.ok(metricsB.raw_roundtrip.independentValidCount >= 4);
  assert.ok(metricsB.raw_roundtrip.boundaryMeanAbsDeltaD !== null);
  assert.ok(metricsB.raw_roundtrip.centerMeanAbsDeltaD !== null);

  const doneB = completeTask(tmpWork, {
    dedupKey: leaseB.dedupKey,
    attemptId: leaseB.attemptId,
    machineId: "m6-worker-B",
    result: metricsB,
    nowMs: 36_000,
  });
  assert.equal(doneB.status, "completed_counted_once");

  // Stalled Worker A finally wakes up late -> isolated in `late_attempts`, NEVER double-counted!
  const lateA = completeTask(tmpWork, {
    dedupKey: leaseA.dedupKey,
    attemptId: leaseA.attemptId,
    machineId: "m6-worker-A",
    result: metricsB,
    nowMs: 40_000,
  });
  assert.equal(lateA.status, "late_recorded_not_counted");
  assert.equal(lateA.lateCount, 1);

  // Independent PC worker recomputes and verifies zero numerical drift
  const pcVer = runIndependentPcVerification(tmpWork, sub1.dedupKey, { nowMs: 41_000 });
  assert.equal(pcVer.exact_match, true);
  assert.equal(pcVer.max_abs_metric_diff, 0);

  // 2. Criterion 3: Live on-air build succeeds while Mac/PC talk; Nukumi switches at utterance boundary!
  const staleLookahead = [{ speaker: "ぬくみ", stale: true }];
  let delivered = 0;
  const ep1 = runShowEpisode(tmpWork, {
    onPrepared24k(id, wav) {
      assert.ok(id);
      assert.equal(Buffer.from(wav).readUInt32LE(24), 24000);
      delivered++;
    },
    programId: "suji-tv-midnight",
    sessionStartIso: "2026-12-18T02:59:50+09:00", // Crosses 03:00:00 JST!
    simmerState: { queue_depth: 2, idle_wait_ms: 900 },
    staleLookaheadQueue: staleLookahead,
  });
  assert.equal(ep1.mode, "LIVE");
  assert.equal(ep1.candidateStatus, "READY");
  assert.equal(ep1.flushedLookaheadCount, 1);
  assert.equal(staleLookahead.length, 0);

  assert.equal(ep1.airedTurns[0].hudSnap.bottom_right.rev7, DEFAULT_STABLE_VOICE.rev7);
  assert.equal(ep1.airedTurns[1].hudSnap.bottom_right.rev7, DEFAULT_STABLE_VOICE.rev7);
  assert.equal(ep1.airedTurns[2].hudSnap.bottom_right.rev7, DEFAULT_STABLE_VOICE.rev7);
  assert.equal(ep1.airedTurns[3].ledger.what.display_text, PILOT_035_MANIFEST.display_text);
  assert.equal(ep1.airedTurns[3].hudSnap.bottom_right.rev7, "c4fd02a");

  // 3. Criterion 4: "昨日の午前3時、ぬくみの声がよかった。あれ、もう一回" — Timestamp lookup + PCM SHA-256 + KOE1 re-render!
  const candStartIso = ep1.airedTurns[3].ledger.when.utc_start;
  const rep3am = replayAt(tmpWork, {
    atIso: candStartIso,
    roleFilter: "ぬくみ",
    pinProtect: true,
  });
  assert.equal(rep3am.role, "ぬくみ");
  assert.equal(rep3am.rev7, "c4fd02a");
  assert.equal(rep3am.pinned_protect, true);
  assert.equal(rep3am.saved_playback.sha256_exact_match, true);
  assert.equal(rep3am.saved_playback.koe_sha256_exact_match, true);
  assert.equal(rep3am.resynthesis_check.koe_rerender_bit_exact, true);
  assert.equal(rep3am.resynthesis_check.bit_exact_match, true);
  assert.equal(rep3am.resynthesis_check.max_abs_pcm16_diff, 0);

  // Altered parameter during re-synthesis is caught and reports sample diff > 0
  const repTampered = replayAt(tmpWork, {
    atIso: candStartIso,
    roleFilter: "ぬくみ",
    resynthOverrideVoice: { ...DEFAULT_STABLE_VOICE, hz: 260.0, caressPolish: 0.1 },
  });
  assert.equal(repTampered.resynthesis_check.bit_exact_match, false);
  assert.ok(repTampered.resynthesis_check.max_abs_pcm16_diff > 0);

  // 4. Criterion 2: Intentional candidate failure -> fallback voice, HUD & ledger match, bottom-right unchanged, rejected searchable!
  submitTicket(
    tmpWork,
    {
      schema: "live/0.2",
      run: "L002",
      question: "非有限値候補をわざと失敗させて予備経路と記録の一致を確かめる",
      factor: "voice_trial",
      input_manifest: "pilot-035",
      conditions: ["raw", "raw_fs01"],
      prediction: "失敗時は安定版へ戻り右下の版は変わらない",
      counterexample: "失敗版が送出されるか表示が食い違う",
      seed: 23,
      candidate_voice: {
        ...DEFAULT_STABLE_VOICE,
        voice_id: "nukumi-broken-cand",
        rev7: "badcafe",
        inject_failure: "non_finite",
      },
    },
    { nowMs: 50_000 }
  );
  const leaseF = leaseTask(tmpWork, { machineId: "m6-worker-B", nowMs: 51_000 });
  completeTask(tmpWork, {
    dedupKey: leaseF.dedupKey,
    attemptId: leaseF.attemptId,
    machineId: "m6-worker-B",
    result: executeLeasedComputation(leaseF),
    nowMs: 52_000,
  });

  const epFail = runShowEpisode(tmpWork, {
    programId: "suji-tv-midnight",
    sessionStartIso: "2026-12-18T03:05:00+09:00",
    simmerState: { queue_depth: 0, idle_wait_ms: 120 },
  });
  assert.equal(epFail.buildParallelJobs, 1);
  assert.equal(epFail.candidateStatus, "FAILED");
  const lastTurn = epFail.airedTurns[epFail.airedTurns.length - 1];
  assert.equal(lastTurn.ledger.what.actual_route, "fallback_stable");
  assert.equal(lastTurn.hudSnap.bottom_right.rev7, DEFAULT_STABLE_VOICE.rev7);
  assert.equal(lastTurn.hudSnap.bottom_right.is_fallback, true);

  const rejected = queryRejectedCandidates(tmpWork);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].rev7, "badcafe");

  // 5. Criterion 5 + `lux_live.py` (`L001.prepared.jsonl`) playback confirmation bridge
  const pubFactsRaw = fs.readFileSync(path.join(tmpWork, "reports/public_dialogue_facts.json"), "utf-8");
  assert.ok(pubFactsRaw.includes("CC BY 4.0"));
  assert.ok(!pubFactsRaw.includes(os.homedir()));

  const epReplay = runShowEpisode(tmpWork, { programId: "suji-tv-midnight" });
  assert.equal(epReplay.mode, "REPLAY");
  assert.ok(epReplay.hud.banner.includes("再演"));

  assert.ok(delivered > 0);
  assert.equal(fs.readdirSync(tmpWork,{recursive:true}).some(f=>/\.(wav|pcm16|pcm)$/i.test(f)),false);
  const manifest = {
    status: "prepared",
    revision_hint: "7c037a509c51582ea1327c9f616c7a4b1d58da9f",
    config_sha256: "abc1234",
    credit: "Lux Japanese Speech Corpus (2025) by Lami, CC BY 4.0",
    config: { id: "RECITATION324_035", seed: 108, rate: 24000 },
    clips: [
      { route: "reference", bytes: 192000, shared_bytes: 0, start_sample: 0, samples: 96000, pcm_sha256: "111", fs01_sha256: null },
      { route: "FS01", bytes: 20816, shared_bytes: 0, start_sample: 105000, samples: 96000, pcm_sha256: "222", fs01_sha256: "333" },
    ],
  };
  assert.throws(()=>confirmLuxPreparedPlayback(tmpWork,manifest), /Explicit playback/);
  const luxConfirmed = confirmLuxPreparedPlayback(tmpWork,manifest,{
    airStartIso:"2026-12-18T03:10:00+09:00", playedClipsCount:2
  });
  assert.equal(luxConfirmed.confirmedCount, 2);
  assert.equal(luxConfirmed.rev7, "7c037a5");

  console.log(
    JSON.stringify(
      {
        ok: true,
        branch: "LIVE",
        criteria_passed: 5,
        lux_bridge_confirmed: luxConfirmed.confirmedCount,
        l001_raw_roundtrip: metricsB.raw_roundtrip,
        replay_03am_sha256: rep3am.saved_playback.actual_pcm_sha256.slice(0, 16),
        koe_rerender_bit_exact: rep3am.resynthesis_check.koe_rerender_bit_exact,
        rejected_searchable: rejected[0].rev7,
      },
      null,
      2
    )
  );
} finally {
  fs.rmSync(tmpWork, { recursive: true, force: true });
}
