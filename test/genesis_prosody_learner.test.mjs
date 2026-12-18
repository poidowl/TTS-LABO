import assert from "node:assert/strict";
import test from "node:test";

import {
  falsifiedGenesisProsodyLearners,
  predictGenesisProsodyLine,
  reconstructUtterancesFromMaxiShards,
  trainGenesisProsodyModel,
} from "../src/index.mjs";

const LN2_OVER_12 = Math.LN2 / 12.0;

/**
 * Synthesize realistic `maxi-v1-[01]/%04d.json`-schema shards (grouped/shuffled by `key`, storing
 * `[key, ctx, a, b, hexdata]`) encoding a distinct kawaii speaker prosody signature:
 *   - Base F0 = 292 Hz (`ln(292) = 5.67675`)
 *   - Unhurried 80 ms voiceless plosive closures (`k, t, p` -> 8 frames) vs 30 ms taps (`r` -> 3 frames)
 *   - Distinct HEIBAN / ATAMADAKA / NAKADAKA pitch-accent waterfalls (-2.4 st drop)
 *   - Phrase-final `RISE_INVITE` (+2.6 st bounce on `?` / `ね` / `かな`) vs `SETTLE_DROP` (-2.1 st settle on `。`)
 *   - Phrase-final vowel lengthening (`1.25x`) & 240 ms breath pause (`24` frames) with post-pause pitch reset
 */
function buildSyntheticMaxiShardRecord(id, text, phraseSpecs) {
  let frameCursor = 10;
  const chronoUnits = [];

  for (let pIdx = 0; pIdx < phraseSpecs.length; pIdx++) {
    const ph = phraseSpecs[pIdx];
    if (pIdx > 0 && ph.prePauseFrames > 0) {
      frameCursor += ph.prePauseFrames;
    }
    const M = ph.moras.length;
    const pDecl = -0.028 * Math.min(3, pIdx) + (pIdx > 0 && ph.prePauseFrames >= 10 ? 0.022 : 0.0);

    for (let k = 0; k < M; k++) {
      const [c, v] = ph.moras[k];
      const prev = k === 0 ? "pau" : ph.moras[k - 1][1];
      const nxt = k + 1 < M ? ph.moras[k + 1][0] || ph.moras[k + 1][1] : "pau";

      let cFrames = 0;
      if (c) {
        if ("ktp".includes(c[0]) || c === "ch" || c === "ts") cFrames = 8; // 80 ms kawaii stop hold!
        else if (c === "s" || c === "sh") cFrames = 6;
        else if (c === "r") cFrames = 3;
        else cFrames = 4;
      }
      let vFrames = v === "i" || v === "u" ? 8 : 10;
      const devoiced =
        (v === "i" || v === "u") &&
        ["k", "s", "sh", "t", "ch", "ts", "p"].includes(c) &&
        ["k", "s", "sh", "t", "ch", "ts", "p"].includes(nxt);
      if (devoiced) vFrames = 5;
      else if (k === M - 1) vFrames = Math.round(vFrames * 1.25);
      else if (ph.accentKernel > 0 && k === ph.accentKernel - 1) vFrames = Math.round(vFrames * 1.1);

      // Ground-truth kawaii F0 trajectory
      let archSt = 0.0;
      if (ph.accentKernel === 0) {
        const u = M > 1 ? k / (M - 1) : 0;
        archSt = k === 0 ? -0.6 : 0.9 - 0.7 * u;
      } else if (ph.accentKernel === 1) {
        const u = M > 1 ? (k - 1) / Math.max(1, M - 1) : 0;
        archSt = k === 0 ? 2.1 : -0.6 - 1.5 * u;
      } else {
        const pk = ph.accentKernel - 1;
        if (k <= pk) {
          archSt = -0.5 + 2.4 * (k / Math.max(1, pk));
        } else {
          archSt = -0.8 - 1.3 * ((k - pk) / Math.max(1, M - 1 - pk));
        }
      }

      if (k === M - 1 && M >= 2) {
        if (ph.boundaryTone === "RISE_INVITE") archSt += 2.6;
        else if (ph.boundaryTone === "SETTLE_DROP") archSt -= 1.8;
      }

      const h = Math.log(292.0) + pDecl + archSt * LN2_OVER_12;
      const a = frameCursor;
      const b = a + cFrames + vFrames;
      frameCursor = b;

      // Build authentic 132-byte Maxi-FS01 rows: first `cFrames` rows have high-band residual only,
      // remaining `vFrames` rows have a strong 292 Hz low sinusoidal atom (`freqQ = 292*4 = 1168`, `magQ = 196`)
      const totalRows = b - a;
      const raw = new Uint8Array(totalRows * 132);
      for (let r = 0; r < totalRows; r++) {
        const off = r * 132;
        if (r < cFrames) {
          raw[off + 96 + 24] = 178; // unvoiced consonant high-band residual
        } else {
          const fq = 1168;
          raw[off] = fq & 255;
          raw[off + 1] = (fq >> 8) & 255;
          raw[off + 2] = 196; // voiced H1 atom
        }
      }
      const hex = Buffer.from(raw).toString("hex");
      chronoUnits.push([
        [c, v],
        [prev, nxt, Number(h.toFixed(6)), k === 0, k === M - 1],
        a,
        b,
        hex,
      ]);
    }
  }

  // Group by key (destroying chronological array order, exactly like maxi.py `for key, pool in part.items()`)!
  const byKey = new Map();
  for (const u of chronoUnits) {
    const kStr = `${u[0][0]}:${u[0][1]}`;
    if (!byKey.has(kStr)) byKey.set(kStr, []);
    byKey.get(kStr).push(u);
  }
  const groupedUnits = [...byKey.values()].flat();
  return { id, text, units: groupedUnits, groundTruthChrono: chronoUnits };
}

test("reconstructUtterancesFromMaxiShards recovers 100% of chronological moras, pauses, CV splits, and latent accent waterfalls from key-grouped shards", () => {
  const rec = buildSyntheticMaxiShardRecord(0, "こんやは、だれのりくえすとかな？", [
    {
      prePauseFrames: 0,
      accentKernel: 1, // ATAMADAKA: こ＼んやは
      boundaryTone: "FLOAT_HOLD",
      moras: [["k", "o"], ["", "N"], ["y", "a"], ["h", "a"]],
    },
    {
      prePauseFrames: 24, // 240 ms comma breath pause
      accentKernel: 4, // NAKADAKA
      boundaryTone: "RISE_INVITE",
      moras: [["d", "a"], ["r", "e"], ["n", "o"], ["r", "i"], ["k", "u"], ["", "e"], ["s", "u"], ["t", "o"], ["k", "a"], ["n", "a"]],
    },
  ]);

  const [utt] = reconstructUtterancesFromMaxiShards([rec]);
  assert.equal(utt.phrases.length, 2);
  assert.equal(utt.phrases[0].moras.length, 4);
  assert.equal(utt.phrases[0].accentClass, "ATAMADAKA");
  assert.equal(utt.phrases[0].accentKernel, 1);
  assert.equal(utt.phrases[0].moras[0].cFrames, 8); // 80 ms /k/ closure recovered from 132B FS01 rows!

  assert.equal(utt.phrases[1].prePauseFrames, 24);
  assert.equal(utt.phrases[1].accentClass, "NAKADAKA");
  assert.equal(utt.phrases[1].boundaryTone, "RISE_INVITE");
});

test("H26-v1 Kawaii Prosody Learner acquires 80ms stop holds, accent waterfalls & INVITE bounce from shards and crushes H26-v0a/v0b on unseen scripts", () => {
  const trainSpecs = [
    ["あさひが、しずかにのぼる。", [
      { prePauseFrames: 0, accentKernel: 1, boundaryTone: "FLOAT_HOLD", moras: [["", "a"], ["s", "a"], ["h", "i"], ["g", "a"]] },
      { prePauseFrames: 24, accentKernel: 1, boundaryTone: "SETTLE_DROP", moras: [["sh", "i"], ["z", "u"], ["k", "a"], ["n", "i"], ["n", "o"], ["b", "o"], ["r", "u"]] },
    ]],
    ["きょうは、いいおてんきですね？", [
      { prePauseFrames: 0, accentKernel: 1, boundaryTone: "FLOAT_HOLD", moras: [["ky", "o"], ["", "u"], ["h", "a"]] },
      { prePauseFrames: 24, accentKernel: 4, boundaryTone: "RISE_INVITE", moras: [["", "i"], ["", "i"], ["", "o"], ["t", "e"], ["", "N"], ["k", "i"], ["d", "e"], ["s", "u"], ["n", "e"]] },
    ]],
    ["さくらがきれいにさいた。", [
      { prePauseFrames: 0, accentKernel: 0, boundaryTone: "FLOAT_HOLD", moras: [["s", "a"], ["k", "u"], ["r", "a"], ["g", "a"]] },
      { prePauseFrames: 0, accentKernel: 1, boundaryTone: "SETTLE_DROP", moras: [["k", "i"], ["r", "e"], ["", "i"], ["n", "i"], ["s", "a"], ["", "i"], ["t", "a"]] },
    ]],
    ["つぎのおだいは、なんでしょうか？", [
      { prePauseFrames: 0, accentKernel: 0, boundaryTone: "FLOAT_HOLD", moras: [["ts", "u"], ["g", "i"], ["n", "o"], ["", "o"], ["d", "a"], ["", "i"], ["h", "a"]] },
      { prePauseFrames: 24, accentKernel: 3, boundaryTone: "RISE_INVITE", moras: [["n", "a"], ["", "N"], ["d", "e"], ["sh", "o"], ["", "u"], ["k", "a"]] },
    ]],
    ["こころから、おとどけします。", [
      { prePauseFrames: 0, accentKernel: 3, boundaryTone: "FLOAT_HOLD", moras: [["k", "o"], ["k", "o"], ["r", "o"], ["k", "a"], ["r", "a"]] },
      { prePauseFrames: 24, accentKernel: 0, boundaryTone: "SETTLE_DROP", moras: [["", "o"], ["t", "o"], ["d", "o"], ["k", "e"], ["sh", "i"], ["m", "a"], ["s", "u"]] },
    ]],
    ["もういちど、きいてみてね？", [
      { prePauseFrames: 0, accentKernel: 4, boundaryTone: "FLOAT_HOLD", moras: [["m", "o"], ["", "u"], ["", "i"], ["ch", "i"], ["d", "o"]] },
      { prePauseFrames: 24, accentKernel: 0, boundaryTone: "RISE_INVITE", moras: [["k", "i"], ["", "i"], ["t", "e"], ["m", "i"], ["t", "e"], ["n", "e"]] },
    ]],
  ];

  const trainRecords = trainSpecs.map(([txt, sp], idx) => buildSyntheticMaxiShardRecord(idx, txt, sp));
  const trainUtterances = reconstructUtterancesFromMaxiShards(trainRecords);

  const modelV1 = trainGenesisProsodyModel(trainUtterances);
  const modelV0a = falsifiedGenesisProsodyLearners.trainH26_v0a_kernelBlindArch(trainUtterances);
  const modelV0b = falsifiedGenesisProsodyLearners.trainH26_v0b_memorizedTrigram(trainUtterances);

  // Verify H26-v1 explicitly learned the speaker's 80 ms stop hold vs 30 ms /r/ tap!
  assert.ok(modelV1.cDurTable.k >= 0.074, `Expected learned /k/ closure >= 74ms, got ${modelV1.cDurTable.k}`);
  assert.ok(modelV1.cDurTable.t >= 0.074, `Expected learned /t/ closure >= 74ms, got ${modelV1.cDurTable.t}`);
  assert.ok(modelV1.cDurTable.r <= 0.038, `Expected learned /r/ tap <= 38ms, got ${modelV1.cDurTable.r}`);
  assert.ok(modelV1.tailTable.RISE_INVITE > 0.08, `Expected positive RISE_INVITE bounce, got ${modelV1.tailTable.RISE_INVITE}`);
  assert.ok(modelV1.tailTable.SETTLE_DROP < -0.04, `Expected negative SETTLE_DROP settle, got ${modelV1.tailTable.SETTLE_DROP}`);

  // Unseen held-out live-broadcast test sentences (zero template overlap with trainSpecs!)
  const heldOutSpecs = [
    ["いのちが、あかるくひかる。", "い＼のちが、あかる＼くひかる。", [
      { prePauseFrames: 0, accentKernel: 1, boundaryTone: "FLOAT_HOLD", moras: [["", "i"], ["n", "o"], ["ch", "i"], ["g", "a"]] },
      { prePauseFrames: 24, accentKernel: 4, boundaryTone: "SETTLE_DROP", moras: [["", "a"], ["k", "a"], ["r", "u"], ["k", "u"], ["h", "i"], ["k", "a"], ["r", "u"]] },
    ]],
    ["あたらしいうたは、だれがうたうかな？", "あたらし＼いうたは、だ＼れがうたうかな？", [
      { prePauseFrames: 0, accentKernel: 4, boundaryTone: "FLOAT_HOLD", moras: [["", "a"], ["t", "a"], ["r", "a"], ["sh", "i"], ["", "i"], ["", "u"], ["t", "a"], ["h", "a"]] },
      { prePauseFrames: 24, accentKernel: 1, boundaryTone: "RISE_INVITE", moras: [["d", "a"], ["r", "e"], ["g", "a"], ["", "u"], ["t", "a"], ["", "u"], ["k", "a"], ["n", "a"]] },
    ]],
  ];

  const calcErrors = (predLines, gtRecs) => {
    let sqSt = 0.0;
    let cAbsMs = 0.0;
    let cCnt = 0;
    let n = 0;
    for (let i = 0; i < gtRecs.length; i++) {
      const predMoras = predLines[i].filter((m) => m[2] !== "pau");
      const gtMoras = gtRecs[i].groundTruthChrono;
      assert.equal(predMoras.length, gtMoras.length);
      for (let j = 0; j < gtMoras.length; j++) {
        const dSt = (predMoras[j][5] - gtMoras[j][1][2]) / LN2_OVER_12;
        sqSt += dSt * dSt;
        n++;
        if (predMoras[j][1]) {
          // Ground truth c_dur from 132B row encoding
          const [utt] = reconstructUtterancesFromMaxiShards([gtRecs[i]]);
          const flatGt = utt.phrases.flatMap((p) => p.moras);
          cAbsMs += Math.abs(predMoras[j][3] * 1000 - flatGt[j].cFrames * 10);
          cCnt++;
        }
      }
    }
    return {
      f0RmseSt: Math.sqrt(sqSt / n),
      cMaeMs: cAbsMs / Math.max(1, cCnt),
    };
  };

  const gtHeldOut = heldOutSpecs.map(([txt, , sp], idx) => buildSyntheticMaxiShardRecord(100 + idx, txt, sp));
  const predV1 = heldOutSpecs.map(([, marked]) => predictGenesisProsodyLine(modelV1, marked));
  const predV0a = heldOutSpecs.map(([, marked]) => falsifiedGenesisProsodyLearners.predictH26_v0a(modelV0a, marked));
  const predV0b = heldOutSpecs.map(([, marked]) => falsifiedGenesisProsodyLearners.predictH26_v0b(modelV0b, marked));

  const errV1 = calcErrors(predV1, gtHeldOut);
  const errV0a = calcErrors(predV0a, gtHeldOut);
  const errV0b = calcErrors(predV0b, gtHeldOut);

  assert.ok(
    errV1.f0RmseSt <= 0.65,
    `Expected H26-v1 held-out F0 RMSE <= 0.65 st, got ${errV1.f0RmseSt.toFixed(3)} st`
  );
  assert.ok(
    errV1.f0RmseSt < errV0a.f0RmseSt * 0.48,
    `Expected H26-v1 (${errV1.f0RmseSt.toFixed(3)} st) to beat kernel-blind H26-v0a (${errV0a.f0RmseSt.toFixed(3)} st) by >2x`
  );
  assert.ok(
    errV1.f0RmseSt < errV0b.f0RmseSt * 0.48,
    `Expected H26-v1 (${errV1.f0RmseSt.toFixed(3)} st) to beat memorized-trigram H26-v0b (${errV0b.f0RmseSt.toFixed(3)} st) by >2x`
  );
  assert.ok(
    errV1.cMaeMs <= 6.0 && errV1.cMaeMs < errV0a.cMaeMs * 0.4,
    `Expected H26-v1 stop/consonant timing MAE <= 6ms (${errV1.cMaeMs.toFixed(2)}ms vs v0a=${errV0a.cMaeMs.toFixed(2)}ms)`
  );
});
