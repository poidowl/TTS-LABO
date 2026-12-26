import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { rules as fixtureRules } from "./kokoro-fixture.mjs";
import { generate as akinaGenerate } from "../concepts/akina/neon/algebra.mjs";
import { encode8 } from "../concepts/akina/neon/score.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { evaluateMimi01, measureCrossBandLink1D, synthHaruko } from "../src/index.mjs";
import {
  BUILT_IN_VESSELS,
  CANONICAL_GESTURES,
  FrameOp,
  N_ENV,
  TrajectoryOp,
  VACUUM,
  VesselOp,
  auditEnergyConservation,
  auditVesselPrivacy,
  compareProjectionKernels,
  composeOps,
  estimateLogPsdSlopeDbPerOct,
  evaluateEnv129,
  extractPersonaVessel,
  extractSpeakerProfile,
  invertWaveformToOperators,
  projectAkinaDm02,
  projectFs01_132,
  projectFs01_52,
  relativeSpeakerOperator,
  renderAkinaNeon,
  renderSparkless132,
  renderSparkless52,
  resolveVessel,
  sparklessCycleModulatorRms,
  speakerOperator,
  speakerProfileDistance,
  spectralCentroidHz,
  vesselDistance,
} from "../concepts/genesis/operators/index.mjs";

const maxAbsDiff = (a, b) => {
  let m = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > m) m = d;
  }
  return m;
};

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function makeRng(seed = 1234567) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rms(x, lo = 0, hi = x.length) {
  let sum = 0;
  const n = Math.max(1, hi - lo);
  for (let i = lo; i < hi; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / n);
}

test("1. Exact semidirect operator algebra laws, inverses, non-commutativity, and 2-category interchange", () => {
  const rng = makeRng(20261225);
  const randOp = () => {
    const choice = Math.floor(rng() * 5);
    if (choice === 0) return FrameOp.tilt((rng() - 0.5) * 4);
    if (choice === 1) return FrameOp.dilate(0.75 + rng() * 0.6);
    if (choice === 2) return FrameOp.gauge((rng() - 0.5) * 16);
    if (choice === 3) return FrameOp.pole(400 + rng() * 2800, 80 + rng() * 200);
    return FrameOp.prosodyShift((rng() - 0.5) * 8, (rng() - 0.5) * 12);
  };

  for (let i = 0; i < 25; i++) {
    const a = randOp();
    const b = randOp();
    const c = randOp();
    const sLeft = a.then(b).then(c).apply(VACUUM);
    const sRight = a.then(b.then(c)).apply(VACUUM);
    const sSeq = c.apply(b.apply(a.apply(VACUUM)));

    assert.ok(maxAbsDiff(evaluateEnv129(sLeft), evaluateEnv129(sRight)) < 1e-11, `assoc env ${i}`);
    assert.ok(maxAbsDiff(evaluateEnv129(sLeft), evaluateEnv129(sSeq)) < 1e-11, `seq env ${i}`);
    assert.ok(maxAbsDiff(sLeft.body, sSeq.body) < 1e-11, `seq body ${i}`);
    assert.ok(Math.abs(sLeft.st - sSeq.st) < 1e-12);
    assert.ok(Math.abs(sLeft.levelDb - sSeq.levelDb) < 1e-12);

    const comp = a.then(b);
    const inv = comp.inverse();
    const restored = comp.then(inv).apply(VACUUM);
    assert.ok(maxAbsDiff(evaluateEnv129(restored), evaluateEnv129(VACUUM)) < 1e-11, `inv ${i}`);
    assert.ok(maxAbsDiff(restored.body, VACUUM.body) < 1e-11);
  }

  // Abelian spectral tilt group: White = Id, Pink ▷ Pink = Brown, Tilt(a) ▷ Tilt(-a) = Id
  assert.ok(maxAbsDiff(evaluateEnv129(FrameOp.white().apply(VACUUM)), evaluateEnv129(VACUUM)) < 1e-14);
  assert.ok(
    maxAbsDiff(
      evaluateEnv129(FrameOp.pink().then(FrameOp.pink()).apply(VACUUM)),
      evaluateEnv129(FrameOp.brown().apply(VACUUM)),
    ) < 1e-12,
  );
  assert.ok(
    maxAbsDiff(
      evaluateEnv129(FrameOp.tilt(1.73).then(FrameOp.tilt(-1.73)).apply(VACUUM)),
      evaluateEnv129(VACUUM),
    ) < 1e-12,
  );
  // Multiplicative dilation group
  assert.ok(
    maxAbsDiff(
      evaluateEnv129(
        FrameOp.pole(900, 120)
          .then(FrameOp.dilate(1.37))
          .then(FrameOp.dilate(1 / 1.37))
          .apply(VACUUM),
      ),
      evaluateEnv129(FrameOp.pole(900, 120).apply(VACUUM)),
    ) < 1e-12,
  );

  // Non-commutativity of vowel coarticulation: e -> a -> u -> i vs e -> u -> a -> i
  const envE = evaluateEnv129(FrameOp.tract(CANONICAL_GESTURES.e).apply(VACUUM));
  const envA = evaluateEnv129(FrameOp.tract(CANONICAL_GESTURES.a).apply(VACUUM));
  const envU = evaluateEnv129(FrameOp.tract(CANONICAL_GESTURES.u).apply(VACUUM));
  const envI = evaluateEnv129(FrameOp.tract(CANONICAL_GESTURES.i).apply(VACUUM));
  const seqAU = FrameOp.toward(envE, 0)
    .then(FrameOp.toward(envA, 0.45))
    .then(FrameOp.toward(envU, 0.45))
    .then(FrameOp.toward(envI, 0.45));
  const seqUA = FrameOp.toward(envE, 0)
    .then(FrameOp.toward(envU, 0.45))
    .then(FrameOp.toward(envA, 0.45))
    .then(FrameOp.toward(envI, 0.45));
  assert.ok(
    maxAbsDiff(evaluateEnv129(seqAU.apply(VACUUM)), evaluateEnv129(seqUA.apply(VACUUM))) > 1.0,
    "Coarticulation order must be non-commutative",
  );

  // 2-category interchange law: (u1.then(u2)).pipe(f.then(g)) === (u1.pipe(f).pipe(g)).then(u2.pipe(f).pipe(g))
  const u1 = TrajectoryOp.hold(4, FrameOp.pink().then(FrameOp.tract(CANONICAL_GESTURES.a)));
  const u2 = TrajectoryOp.hold(5, FrameOp.pink().then(FrameOp.tract(CANONICAL_GESTURES.i)));
  const f = FrameOp.dilate(1.12).then(FrameOp.prosodyShift(1.5, -2));
  const g = FrameOp.condense({ s: 0.7 }).then(FrameOp.tilt(0.3));
  const lhs = u1.then(u2).pipe(f.then(g)).toGenesisFrames().frames;
  const rhs = u1.pipe(f).pipe(g).then(u2.pipe(f).pipe(g)).toGenesisFrames().frames;
  assert.equal(lhs.length, rhs.length);
  for (let i = 0; i < lhs.length; i++) {
    assert.ok(maxAbsDiff(lhs[i].row, rhs[i].row) < 1e-11, `interchange row ${i}`);
    assert.ok(Math.abs(lhs[i].hz - rhs[i].hz) < 1e-11);
  }
});

test("2. White, Pink, and Brown noise are one Vacuum orbit under Tilt(α) and stay scale-invariant", () => {
  const hops = 200; // 2.0 s @ 48 kHz
  const cases = [
    { name: "white", op: FrameOp.white(), target: 0.0, tol: 0.65 },
    { name: "pink", op: FrameOp.pink(), target: -3.0103, tol: 0.65 },
    { name: "brown", op: FrameOp.brown(), target: -6.0206, tol: 0.75 },
  ];

  for (const c of cases) {
    const frames = TrajectoryOp.hold(hops, c.op).toGenesisFrames().frames;
    const b132 = projectFs01_132(frames);
    const b52 = projectFs01_52(frames);

    // Every single row must contain zero harmonic atoms (pure uncondensed noise)
    for (let i = 0; i < hops; i++) {
      const off132 = 16 + i * 132;
      for (let k = 0; k < 24; k++) assert.equal(b132[off132 + k * 4 + 2], 0, `${c.name} 132 atom`);
      const off52 = 16 + i * 52;
      for (let k = 0; k < 10; k++) assert.equal(b52[off52 + k * 4 + 2], 0, `${c.name} 52 atom`);
    }

    const wav132 = renderSparkless132(b132, { seed: 42 });
    const wav52 = renderSparkless52(b52, { seed: 42 });
    const s132 = estimateLogPsdSlopeDbPerOct(wav132, 48000, 250, 10000);
    const s52 = estimateLogPsdSlopeDbPerOct(wav52, 48000, 250, 10000);

    assert.ok(
      Math.abs(s132.slopeDbPerOct - c.target) < c.tol,
      `${c.name} FS01/132 slope=${s132.slopeDbPerOct.toFixed(2)} vs ${c.target}`,
    );
    assert.ok(
      Math.abs(s52.slopeDbPerOct - c.target) < c.tol,
      `${c.name} FS01/52 slope=${s52.slopeDbPerOct.toFixed(2)} vs ${c.target}`,
    );
  }

  // Colored noise is strictly scale-invariant modulo Gauge:
  // Pink ▷ Dilate(1.35) === Dilate(1.35) ▷ Pink === Pink (byte-for-byte in FS01/132!)
  const fPink = TrajectoryOp.hold(12, FrameOp.pink()).toGenesisFrames().frames;
  const fPD = TrajectoryOp.hold(12, FrameOp.pink().then(FrameOp.dilate(1.35))).toGenesisFrames().frames;
  const fDP = TrajectoryOp.hold(12, FrameOp.dilate(1.35).then(FrameOp.pink())).toGenesisFrames().frames;
  assert.deepEqual(projectFs01_132(fPD), projectFs01_132(fPink));
  assert.deepEqual(projectFs01_132(fDP), projectFs01_132(fPink));
});

test("3. Falling into voice: power-conserving condensation, Sparkless L2 isometry, and VTL symmetry breaking", () => {
  const vowelA = CANONICAL_GESTURES.a;
  const condLevels = [0.0, 0.25, 0.5, 0.75, 1.0];
  const exactFrames = condLevels.map(
    (s) =>
      TrajectoryOp.hold(
        1,
        composeOps(FrameOp.pink(), FrameOp.tract(vowelA), FrameOp.condense({ s, st: 4.0 })),
      ).toGenesisFrames().frames[0],
  );

  const energyAudit = auditEnergyConservation(exactFrames);
  assert.equal(energyAudit.conserved, true);
  assert.ok(energyAudit.maxRelError < 1e-12);
  assert.equal(energyAudit.harmonicShareByFrame[0], 0.0);
  assert.ok(energyAudit.harmonicShareByFrame[4] > 0.9);
  for (let i = 1; i < energyAudit.harmonicShareByFrame.length; i++) {
    assert.ok(
      energyAudit.harmonicShareByFrame[i] > energyAudit.harmonicShareByFrame[i - 1],
      "harmonic share must rise strictly monotonically with condensation s",
    );
  }

  // Exact L^2(T) isometry of Sparkless cycle modulator
  for (const d of [0.0, 0.3, 0.58, 1.0]) {
    const r = sparklessCycleModulatorRms(d);
    assert.ok(Math.abs(r - 1.0) < 1e-12, `cycle modulator RMS for d=${d} was ${r}`);
  }

  // Vocal-tract resonance breaks the scale invariance of colored noise
  const fBase = TrajectoryOp.hold(
    10,
    composeOps(FrameOp.pink(), FrameOp.tract(vowelA), FrameOp.condense({ s: 1.0 })),
  ).toGenesisFrames().frames;
  const fDil = TrajectoryOp.hold(
    10,
    composeOps(
      FrameOp.pink(),
      FrameOp.tract(vowelA),
      FrameOp.dilate(1.25),
      FrameOp.condense({ s: 1.0 }),
    ),
  ).toGenesisFrames().frames;
  const diff = compareProjectionKernels(fBase, fDil);
  assert.ok(diff.fs01_132Diff > 0, "Dilation of voiced vowel must change FS01/132");
  assert.ok(diff.dm02Diff > 0, "Dilation of voiced vowel must change AKINA DM02");
  assert.ok(
    spectralCentroidHz(fDil[0]) > spectralCentroidHz(fBase[0]),
    "Dilation λ=1.25 must shift spectral centroid upward",
  );
});

test("4. Quotient homomorphisms and distinct kernels across DM02, FS01/132, and FS01/52", () => {
  const baseOp = composeOps(
    FrameOp.pink(),
    FrameOp.tract(CANONICAL_GESTURES.a),
    FrameOp.condense({ s: 1.0, st: 2.0 }),
  );
  const fBase = TrajectoryOp.hold(8, baseOp).toGenesisFrames().frames;

  // Gauge(+6 dB) lies in the kernel of ALL three projections
  const fGauge = TrajectoryOp.hold(8, baseOp.then(FrameOp.gauge(6.0))).toGenesisFrames().frames;
  const kGauge = compareProjectionKernels(fBase, fGauge);
  assert.equal(kGauge.dm02Diff, 0);
  assert.equal(kGauge.fs01_132Diff, 0);
  assert.equal(kGauge.fs01_52Diff, 0);
  assert.equal(kGauge.inBothKernels, true);

  // Spectral-only operator at 3 kHz (body unchanged) is blind to DM02 but visible to FS01
  const fSpec = TrajectoryOp.hold(
    8,
    baseOp.then(FrameOp.pole(3000, 180, 0.45)),
  ).toGenesisFrames().frames;
  const kSpec = compareProjectionKernels(fBase, fSpec);
  assert.equal(kSpec.dm02Diff, 0);
  assert.ok(kSpec.fs01_132Diff > 0);
  assert.equal(kSpec.dm02BlindOnly, true);

  // Body-only perturbation (spectrum unchanged) is blind to FS01 but visible to DM02
  const fBody = fBase.map((fr) => {
    const row = fr.row.slice();
    row[135] += 180; // shift F2 coordinate only
    return { ...fr, row };
  });
  const kBody = compareProjectionKernels(fBase, fBody);
  assert.equal(kBody.fs01_132Diff, 0);
  assert.equal(kBody.fs01_52Diff, 0);
  assert.ok(kBody.dm02Diff > 0);
  assert.equal(kBody.fs01BlindOnly, true);
});

test("5. Exact Genesis voice.laws.json embedding and 0 KB first-principles Kana speech", () => {
  // Exact bit-for-bit embedding of existing Genesis/AKINA fixture
  const embedded = TrajectoryOp.fromVoiceLaws("きいて、できた！", fixtureRules);
  const embRes = embedded.toGenesisFrames();
  const refRes = akinaGenerate("きいて、できた！", fixtureRules);
  assert.equal(embRes.frames.length, refRes.frames.length);
  for (let i = 0; i < refRes.frames.length; i++) {
    if (refRes.frames[i] === null) {
      assert.equal(embRes.frames[i], null);
    } else {
      assert.ok(maxAbsDiff(embRes.frames[i].row, refRes.frames[i].row) < 1e-11);
      assert.ok(Math.abs(embRes.frames[i].hz - refRes.frames[i].hz) < 1e-11);
    }
  }
  const dmEmb = projectAkinaDm02(embRes.frames).bytes;
  assert.equal(
    sha256(dmEmb),
    "5b0e9700416ca5231308bf440ab0934f55c05f22d24b143d39953b6c8dd1673f",
  );
  assert.deepEqual(projectFs01_132(embRes.frames), encode132(refRes.frames));
  assert.ok(embedded.ops.some((o) => o.chain?.includes("Coarticulate7")));

  // Pure first-principles 0 KB Kana utterance rendered through BOTH FS01/132 and AKINA DM02
  const traj = TrajectoryOp.fromKana("あきなのこえ、きこえる？", {
    pitchHz: 280,
    speakerScale: 1.0,
  });
  const { events, frames } = traj.toGenesisFrames();
  assert.ok(frames.length > 80);
  const eAudit = auditEnergyConservation(frames);
  assert.equal(eAudit.conserved, true);

  const b132 = projectFs01_132(frames);
  const wavFs = renderSparkless132(b132, { seed: 108 });
  const dm = projectAkinaDm02(frames);
  const { full: wavDm } = renderAkinaNeon(dm, { announcer: true });

  for (const [label, sig] of [
    ["FS01/132", wavFs],
    ["AKINA DM02", wavDm],
  ]) {
    assert.equal(sig.length, frames.length * 480);
    let finite = true;
    let peak = 0;
    for (let i = 0; i < sig.length; i++) {
      if (!Number.isFinite(sig[i])) finite = false;
      const a = Math.abs(sig[i]);
      if (a > peak) peak = a;
    }
    assert.equal(finite, true, `${label} must be finite`);
    assert.ok(peak > 0.01 && peak < 1.0, `${label} peak=${peak}`);
  }

  // Leading/trailing rests stay silent
  const firstRest = events[0];
  assert.equal(firstRest.symbol, "_");
  assert.ok(rms(wavFs, 0, (firstRest.hi - 1) * 480) < 1e-4);

  // Distinct spectral centroids across the five Japanese vowels from VACUUM + Tract
  const vCentroids = {};
  for (const v of ["a", "i", "u", "e", "o"]) {
    const f = TrajectoryOp.hold(
      1,
      composeOps(FrameOp.tilt(1.1), FrameOp.tract(CANONICAL_GESTURES[v]), FrameOp.condense({ s: 1.0 })),
    ).toGenesisFrames().frames[0];
    vCentroids[v] = spectralCentroidHz(f);
  }
  assert.ok(
    new Set(Object.values(vCentroids).map((x) => Math.round(x / 20))).size >= 4,
    `Expected distinct vowel centroids, got ${JSON.stringify(vCentroids)}`,
  );

  // MIMI 0.1 and Cross-Band Link checks on first-principles output
  const mimi = evaluateMimi01(wavFs, 48000);
  assert.ok(mimi.rules?.SOLO, "Expected SOLO rule in evaluateMimi01 output");
  assert.equal(
    mimi.rules.SOLO.events.length,
    0,
    `Unexpected MIMI 0.1 events: ${JSON.stringify(mimi.rules.SOLO.events)}`,
  );
  const link = measureCrossBandLink1D(wavFs, 48000);
  assert.ok(link.diffCosine > 0, `Expected positive cross-band diffCosine, got ${link.diffCosine}`);
});

test("6. Blind audio-to-operator left-inverse recovers noise tilt, voicing condensation, pitch, and VTL scale from raw PCM", () => {
  // 1. Blindly invert raw 48 kHz White / Pink / Brown noise waveforms with zero metadata
  for (const [name, op, targetAlpha] of [
    ["white", FrameOp.white(), 0.0],
    ["pink", FrameOp.pink(), 1.0],
    ["brown", FrameOp.brown(), 2.0],
  ]) {
    const pcm = renderSparkless132(
      projectFs01_132(TrajectoryOp.hold(120, op).toGenesisFrames().frames),
      { seed: 77 },
    );
    const inv = invertWaveformToOperators(pcm);
    assert.equal(inv.summary.voicedHops, 0, `${name} noise must have 0 false voiced hops`);
    assert.equal(inv.summary.meanCondensationS, 0.0);
    assert.ok(
      Math.abs(inv.summary.meanAlpha - targetAlpha) < 0.15,
      `${name} blind alpha=${inv.summary.meanAlpha} vs ${targetAlpha}`,
    );
    assert.ok(Math.abs(inv.summary.meanLevelDb - -28.0) < 0.6);
  }

  // 2. Blindly recover monotonic condensation s in [0, 1] and fundamental f0 = 260 Hz
  const recConds = [];
  for (const s of [0.0, 0.35, 0.7, 1.0]) {
    const op = composeOps(
      FrameOp.pink(),
      FrameOp.tract(CANONICAL_GESTURES.a),
      FrameOp.dilate(1.12),
      FrameOp.condense({ s, st: 12.0 * Math.log2(260.0 / 220.0) }),
    );
    const pcm = renderSparkless132(
      projectFs01_132(TrajectoryOp.hold(70, op).toGenesisFrames().frames),
      { seed: 77 },
    );
    const inv = invertWaveformToOperators(pcm);
    recConds.push(inv.summary.meanCondensationS);
    if (s >= 0.7) {
      assert.ok(
        Math.abs(inv.summary.meanVoicedF0Hz - 260.0) < 1.2,
        `s=${s} blind f0=${inv.summary.meanVoicedF0Hz} vs 260`,
      );
    }
  }
  assert.ok(recConds[0] < 0.15, `whispered vowel s=0 got recS=${recConds[0]}`);
  assert.ok(recConds[3] > 0.92, `voiced vowel s=1 got recS=${recConds[3]}`);
  for (let i = 1; i < recConds.length; i++) {
    assert.ok(recConds[i] > recConds[i - 1], `Expected monotonic recConds: ${recConds}`);
  }

  // 3. Blindly recover monotonic VTL dilation across 5-vowel utterances from raw PCM
  const recLambdas = [0.85, 1.0, 1.2].map((lam) => {
    const pcm = renderSparkless132(
      projectFs01_132(
        TrajectoryOp.fromKana("あいうえお", { pitchHz: 230, speakerScale: lam }).toGenesisFrames()
          .frames,
      ),
      { seed: 77 },
    );
    return extractSpeakerProfile(pcm, { name: `lam_${lam}` }).lambda;
  });
  assert.ok(
    recLambdas[0] < recLambdas[1] && recLambdas[1] < recLambdas[2],
    `Expected monotonic blind VTL lambdas, got ${recLambdas}`,
  );

  // 4. Blindly invert external TTS speech (Haruko) into a TrajectoryOp and re-project cleanly
  const harukoWav = synthHaruko("あきなのこえ", { preset: "haruko" }).samples;
  const invHaruko = invertWaveformToOperators(harukoWav);
  assert.ok(invHaruko.summary.voicedHops > 20);
  const invFrames = invHaruko.trajectory.toGenesisFrames().frames;
  assert.equal(auditEnergyConservation(invFrames).conserved, true);
  const reconWav = renderSparkless132(projectFs01_132(invFrames), { seed: 108 });
  assert.equal(reconWav.length, invFrames.length * 480);
});

test("7. Relative speaker groupoid S_{A->B} = S_A^{-1} ▷ S_B cancels warped source timbre and transfers identity onto held-out Kana", () => {
  // 1. Exact groupoid laws & frequency-warped timbre cancellation
  const profA = {
    name: "A",
    lambda: 0.91,
    meanAlpha: 1.45,
    meanSt: -3.2,
    sdSt: 1.8,
    meanLevelDb: -28.0,
    meanSigma: [0.008, 0.02, 0.08, 0.2, 0.38],
    timbre129: Array.from({ length: N_ENV }, (_, k) => 2.2 * Math.sin(k * 0.11)),
  };
  const profB = {
    name: "B",
    lambda: 1.15,
    meanAlpha: 0.82,
    meanSt: 4.3,
    sdSt: 2.6,
    meanLevelDb: -28.0,
    meanSigma: [0.004, 0.012, 0.05, 0.15, 0.3],
    timbre129: Array.from({ length: N_ENV }, (_, k) => -1.8 * Math.cos(k * 0.07)),
  };
  const profC = {
    name: "C",
    lambda: 1.04,
    meanAlpha: 1.9,
    meanSt: 1.0,
    sdSt: 2.1,
    meanLevelDb: -28.0,
    meanSigma: [0.01, 0.025, 0.09, 0.22, 0.42],
    timbre129: Array.from({ length: N_ENV }, (_, k) => 1.1 * Math.sin(k * 0.05 + 0.4)),
  };

  const sA = speakerOperator(profA);
  const sB = speakerOperator(profB);
  const relAB = relativeSpeakerOperator(profA, profB);
  const relBC = relativeSpeakerOperator(profB, profC);
  const relAC = relativeSpeakerOperator(profA, profC);
  const relBA = relativeSpeakerOperator(profB, profA);

  const neutralState = composeOps(
    FrameOp.pink(),
    FrameOp.tract(CANONICAL_GESTURES.a),
    FrameOp.condense({ s: 1.0, st: 1.4 }),
  ).apply(VACUUM);

  const stateA = sA.apply(neutralState);
  const stateBDirect = sB.apply(neutralState);
  const stateBViaRel = relAB.apply(stateA);

  assert.ok(maxAbsDiff(evaluateEnv129(stateBViaRel), evaluateEnv129(stateBDirect)) < 1e-11);
  assert.ok(Math.abs(stateBViaRel.st - stateBDirect.st) < 1e-11);
  assert.ok(maxAbsDiff(stateBViaRel.sigma, stateBDirect.sigma) < 1e-11);
  assert.ok(maxAbsDiff(stateBViaRel.body, stateBDirect.body) < 1e-11);

  // Transitivity & inverse identity
  assert.ok(
    maxAbsDiff(
      evaluateEnv129(relAB.then(relBC).apply(stateA)),
      evaluateEnv129(relAC.apply(stateA)),
    ) < 1e-11,
  );
  assert.ok(
    maxAbsDiff(evaluateEnv129(relAB.then(relBA).apply(stateA)), evaluateEnv129(stateA)) < 1e-11,
  );

  // 2. Empirical held-out speaker transfer from 0 KB Kana voice -> Koharu waveform identity
  const calibText = "あきなのこえ、きこえる？";
  const baseOpts = { pitchHz: 220, speakerScale: 0.92 };
  const wav0Calib = renderSparkless132(
    projectFs01_132(TrajectoryOp.fromKana(calibText, baseOpts).toGenesisFrames().frames),
    { seed: 108 },
  );
  const wavKoharuCalib = synthHaruko(calibText, { preset: "koharu" }).samples;

  const p0 = extractSpeakerProfile(wav0Calib, { name: "ZeroKB" });
  const pKoharu = extractSpeakerProfile(wavKoharuCalib, { name: "Koharu" });
  const op0ToKoharu = relativeSpeakerOperator(p0, pKoharu);

  // Apply single FrameOp to an UNSEEN held-out Kana utterance
  const heldText = "きいて、できた！";
  const heldTraj0 = TrajectoryOp.fromKana(heldText, baseOpts);
  const heldTrajConverted = heldTraj0.pipe(op0ToKoharu);
  const wavBefore = renderSparkless132(projectFs01_132(heldTraj0.toGenesisFrames().frames), {
    seed: 108,
  });
  const convertedFrames = heldTrajConverted.toGenesisFrames().frames;
  assert.equal(auditEnergyConservation(convertedFrames).conserved, true);
  const wavAfter = renderSparkless132(projectFs01_132(convertedFrames), { seed: 108 });
  const wavTargetHeld = synthHaruko(heldText, { preset: "koharu" }).samples;

  const pTargetHeld = extractSpeakerProfile(wavTargetHeld, { name: "KoharuHeld" });
  const distBefore = speakerProfileDistance(
    extractSpeakerProfile(wavBefore, { name: "Before" }),
    pTargetHeld,
  );
  const distAfter = speakerProfileDistance(
    extractSpeakerProfile(wavAfter, { name: "After" }),
    pTargetHeld,
  );

  assert.ok(distAfter.pitchStDiff < distBefore.pitchStDiff * 0.45);
  assert.ok(distAfter.timbreRmsDb < distBefore.timbreRmsDb * 0.65);
  assert.ok(
    distAfter.total < distBefore.total * 0.65,
    `Expected >=35% speaker distance drop on held-out text: ${distBefore.total.toFixed(2)} -> ${distAfter.total.toFixed(2)}`,
  );
  assert.equal(evaluateMimi01(wavAfter, 48000).rules.SOLO.events.length, 0);
});

test("8. VesselOp 30-parameter Lie group laws, 1-parameter geodesics, and exact Lagrangian functor action", () => {
  const rng = makeRng(20261226);
  const randVessel = (name) =>
    new VesselOp({
      lambda: 0.84 + rng() * 0.34,
      dAlpha: (rng() - 0.5) * 0.8,
      c0: (rng() - 0.5) * 4.0,
      cavityCos: Array.from({ length: 4 }, () => (rng() - 0.5) * 1.4),
      cavitySin: Array.from({ length: 4 }, () => (rng() - 0.5) * 1.4),
      sigmaScale: Array.from({ length: 5 }, () => 0.65 + rng() * 1.1),
      depthScale: 0.72 + rng() * 0.55,
      pitchRangeScale: 0.78 + rng() * 0.52,
      pitchMeanSt: (rng() - 0.5) * 8.0,
      slopeSt: (rng() - 0.5) * 3.2,
      bowSt: (rng() - 0.5) * 2.4,
      endingSt: (rng() - 0.5) * 2.2,
      levelShiftDb: (rng() - 0.5) * 4.0,
      endingFeatherDb: (rng() - 0.5) * 4.0,
      logSpeed: (rng() - 0.5) * 0.32,
      vowelTilt: (rng() - 0.5) * 0.28,
      pauseScale: (rng() - 0.5) * 0.4,
      finalLengthening: (rng() - 0.5) * 0.25,
      coarticulationLogit: (rng() - 0.5) * 0.9,
      releaseGainDb: (rng() - 0.5) * 2.5,
      endingBreathLogit: (rng() - 0.5) * 0.8,
      name,
    });

  const baseTraj = TrajectoryOp.fromKana("あきなのこえ、きこえる？", { pitchHz: 275 });
  const baseFrames = baseTraj.toGenesisFrames().frames;
  const baseFs132 = projectFs01_132(baseFrames);
  const baseDm02 = projectAkinaDm02(baseFrames).bytes;

  // Neutral vessel is exact identity (bit-for-bit in both FS01/132 and DM02)
  const neutralFrames = baseTraj.through(VesselOp.neutral()).toGenesisFrames().frames;
  assert.deepEqual(projectFs01_132(neutralFrames), baseFs132);
  assert.deepEqual(projectAkinaDm02(neutralFrames).bytes, baseDm02);

  for (let i = 0; i < 6; i++) {
    const a = randVessel(`A${i}`);
    const b = randVessel(`B${i}`);
    const c = randVessel(`C${i}`);

    // Lie group associativity on frameOpAt across tau and role
    for (const tau of [0.1, 0.5, 0.87]) {
      for (const role of ["nucleus", "obstruent"]) {
        const s0 = baseFrames[12];
        const st0 = composeOps(
          FrameOp.setEnv129(s0.row.slice(0, 129)),
          FrameOp.setF0(s0.hz),
        ).apply(VACUUM);
        const lhs = a.then(b).then(c).frameOpAt(tau, role).apply(st0);
        const rhs = a.then(b.then(c)).frameOpAt(tau, role).apply(st0);
        const seq = c.frameOpAt(tau, role).apply(b.frameOpAt(tau, role).apply(a.frameOpAt(tau, role).apply(st0)));
        assert.ok(maxAbsDiff(evaluateEnv129(lhs), evaluateEnv129(rhs)) < 1e-11);
        assert.ok(maxAbsDiff(evaluateEnv129(lhs), evaluateEnv129(seq)) < 1e-11);
        assert.ok(Math.abs(lhs.st - seq.st) < 1e-11);
        assert.ok(Math.abs(lhs.levelDb - seq.levelDb) < 1e-11);
        assert.ok(maxAbsDiff(lhs.sigma, seq.sigma) < 1e-11);
      }
    }

    // 1-parameter Lie subgroup: scale(s).then(scale(t)) === scale(s + t)
    const sExp = -0.37;
    const tExp = 0.82;
    const f1 = a.scale(sExp).then(a.scale(tExp)).frameOpAt(0.82, "nucleus").apply(VACUUM);
    const f2 = a.scale(sExp + tExp).frameOpAt(0.82, "nucleus").apply(VACUUM);
    assert.ok(maxAbsDiff(evaluateEnv129(f1), evaluateEnv129(f2)) < 1e-11);
    assert.ok(Math.abs(f1.st - f2.st) < 1e-11);
    assert.ok(maxAbsDiff(f1.sigma, f2.sigma) < 1e-11);

    // Geodesic endpoints: morph(a, b, 0) === a, morph(a, b, 1) === b
    const m0 = VesselOp.morph(a, b, 0).frameOpAt(0.85, "nucleus").apply(VACUUM);
    const m1 = VesselOp.morph(a, b, 1).frameOpAt(0.85, "nucleus").apply(VACUUM);
    const fa = a.frameOpAt(0.85, "nucleus").apply(VACUUM);
    const fb = b.frameOpAt(0.85, "nucleus").apply(VACUUM);
    assert.ok(maxAbsDiff(evaluateEnv129(m0), evaluateEnv129(fa)) < 1e-11);
    assert.ok(maxAbsDiff(evaluateEnv129(m1), evaluateEnv129(fb)) < 1e-11);

    // Exact inverse restores trajectory hop count & bit-for-bit FS01/132 bytes!
    const roundtrip = baseTraj.through(a).through(a.inverse()).toGenesisFrames().frames;
    assert.equal(roundtrip.length, baseFrames.length);
    for (let k = 0; k < baseFrames.length; k++) {
      if (baseFrames[k] === null) assert.equal(roundtrip[k], null);
      else {
        assert.ok(maxAbsDiff(roundtrip[k].row, baseFrames[k].row) < 1e-10, `inv row ${k}`);
        assert.ok(Math.abs(roundtrip[k].hz - baseFrames[k].hz) < 1e-10, `inv hz ${k}`);
      }
    }
    assert.deepEqual(projectFs01_132(roundtrip), baseFs132);
  }

  // Exact functor action homomorphism: traj.through(v1).through(v2) === traj.through(v1.then(v2))
  const v1 = BUILT_IN_VESSELS.hidamari;
  const v2 = BUILT_IN_VESSELS.yorukaze;
  const viaSeq = baseTraj.through(v1).through(v2).toGenesisFrames().frames;
  const viaComp = baseTraj.through(v1.then(v2)).toGenesisFrames().frames;
  assert.equal(viaSeq.length, viaComp.length);
  for (let k = 0; k < viaSeq.length; k++) {
    if (viaSeq[k] === null) assert.equal(viaComp[k], null);
    else {
      assert.ok(maxAbsDiff(viaSeq[k].row, viaComp[k].row) < 1e-10, `hom row ${k}`);
      assert.ok(Math.abs(viaSeq[k].hz - viaComp[k].hz) < 1e-10, `hom hz ${k}`);
    }
  }
  assert.ok(vesselDistance(v1, v1).total < 1e-14);
});

test("9. Built-in 0 KB Persona Vessels, geodesic blend, causal prefix invariance, and privacy guard", () => {
  const sampleText = "あきなのこえ、きこえる？";
  const signatures = [];
  for (const [id, v] of Object.entries(BUILT_IN_VESSELS)) {
    const doc = v.toJSON();
    const audit = auditVesselPrivacy(doc);
    assert.equal(audit.ok, true, `${id} privacy failed: ${audit.errors.join("; ")}`);
    assert.ok(audit.byteLength < 2048, `${id} byteLength=${audit.byteLength}`);
    assert.ok(audit.dofCount <= 32, `${id} dofCount=${audit.dofCount}`);

    const { frames } = TrajectoryOp.fromKana(sampleText, { vessel: v }).toGenesisFrames();
    assert.equal(auditEnergyConservation(frames).conserved, true, `${id} energy`);
    const b132 = projectFs01_132(frames);
    const wav = renderSparkless132(b132, { seed: 108 });
    const mimi = evaluateMimi01(wav, 48000);
    assert.equal(
      mimi.rules.SOLO.events.length,
      0,
      `${id} MIMI 0.1 SOLO events: ${JSON.stringify(mimi.rules.SOLO.events)}`,
    );
    const link = measureCrossBandLink1D(wav, 48000);
    assert.ok(link.diffCosine > 0.4, `${id} diffCosine=${link.diffCosine}`);

    const active = frames.filter(Boolean);
    const meanHz = active.reduce((a, f) => a + f.hz, 0) / active.length;
    signatures.push({ id, hops: frames.length, meanHz, lambda: v.lambda });
  }

  // All 6 built-in vessels produce distinct voices
  for (let i = 0; i < signatures.length; i++) {
    for (let j = i + 1; j < signatures.length; j++) {
      const a = signatures[i];
      const b = signatures[j];
      const d =
        Math.abs(a.hops - b.hops) +
        Math.abs(a.meanHz - b.meanHz) +
        Math.abs(a.lambda - b.lambda) * 100;
      assert.ok(d > 5.0, `Expected distinct built-in vessels ${a.id} vs ${b.id}`);
    }
  }

  // Geodesic blend string resolves and renders cleanly
  const blend = resolveVessel("hidamari:0.5+yorukaze:0.5");
  const blendFrames = TrajectoryOp.fromKana(sampleText, { vessel: blend }).toGenesisFrames().frames;
  assert.equal(auditEnergyConservation(blendFrames).conserved, true);
  assert.equal(evaluateMimi01(renderSparkless132(projectFs01_132(blendFrames), { seed: 108 }), 48000).rules.SOLO.events.length, 0);

  // Causal prefix invariance (Zero-Future-Leak): changing phrase 2 must leave phrase 1 bit-identical!
  const t1 = TrajectoryOp.fromKana("あきなのこえ、きこえる？", { vessel: BUILT_IN_VESSELS.hidamari }).toGenesisFrames();
  const t2 = TrajectoryOp.fromKana("あきなのこえ、ちがうぶん！", { vessel: BUILT_IN_VESSELS.hidamari }).toGenesisFrames();
  const p1End = t1.events.find((e) => e.group === -1 && e.lo > 0).lo;
  const p2End = t2.events.find((e) => e.group === -1 && e.lo > 0).lo;
  assert.equal(p1End, p2End);
  assert.deepEqual(
    projectFs01_132(t1.frames.slice(0, p1End)),
    projectFs01_132(t2.frames.slice(0, p2End)),
  );

  // Privacy guard rejects raw spectral templates / recordings
  const bad1 = BUILT_IN_VESSELS.neutral.toJSON();
  bad1.S.env129 = new Array(129).fill(0);
  assert.equal(auditVesselPrivacy(bad1).ok, false);
  assert.throws(() => VesselOp.fromJSON(bad1));

  const bad2 = BUILT_IN_VESSELS.neutral.toJSON();
  bad2.targets = { a: [1, 2, 3] };
  assert.equal(auditVesselPrivacy(bad2).ok, false);
  assert.throws(() => VesselOp.fromJSON(bad2));
});

test("10. Blind spatio-temporal extractPersonaVessel recovery & standalone CLI roundtrip", () => {
  const calText = "さくらがさく、かぜがふく。あさひがひかり、こえがとどく。";
  const targetVessel = new VesselOp({
    name: "TargetSynth",
    lambda: 1.15,
    dAlpha: -0.22,
    cavityCos: [0.6, -0.3, 0.2, 0.0],
    cavitySin: [-0.2, 0.4, -0.1, 0.0],
    pitchMeanSt: 4.5,
    pitchRangeScale: 1.25,
    slopeSt: 0.9,
    bowSt: 1.2,
    logSpeed: 0.14,
    vowelTilt: 0.12,
    pauseScale: 0.22,
    finalLengthening: 0.18,
  });

  const baseWav = renderSparkless132(
    projectFs01_132(TrajectoryOp.fromKana(calText).toGenesisFrames().frames),
    { seed: 108 },
  );
  const tgtWav = renderSparkless132(
    projectFs01_132(TrajectoryOp.fromKana(calText, { vessel: targetVessel }).toGenesisFrames().frames),
    { seed: 108 },
  );

  const vBase = extractPersonaVessel(baseWav, { name: "BaseRec" });
  const vTgt = extractPersonaVessel(tgtWav, { name: "TargetRec" });
  const dBaseNeutral = vesselDistance(vBase, VesselOp.neutral()).total;
  const dBaseTarget = vesselDistance(vBase, targetVessel).total;
  const dTgtTarget = vesselDistance(vTgt, targetVessel).total;
  assert.ok(dBaseNeutral < 0.15, `Expected identity retraction on neutral PCM, got ${dBaseNeutral}`);
  assert.ok(
    dTgtTarget < dBaseTarget * 0.55,
    `Expected vessel distance drop >=45%: ${dBaseTarget.toFixed(2)} -> ${dTgtTarget.toFixed(2)}`,
  );
  assert.ok(vTgt.pitchMeanSt > vBase.pitchMeanSt + 2.5, `pitch ${vBase.pitchMeanSt} -> ${vTgt.pitchMeanSt}`);
  assert.ok(vTgt.lambda > vBase.lambda, `lambda ${vBase.lambda} -> ${vTgt.lambda}`);
  assert.ok(vTgt.logSpeed > vBase.logSpeed + 0.05, `logSpeed ${vBase.logSpeed} -> ${vTgt.logSpeed}`);

  // Standalone zero-dependency CLI say + extract + inspect + relative roundtrip in os.tmpdir()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vessel-cli-"));
  const cliPath = path.resolve("concepts/genesis/operators/cli.mjs");
  try {
    const outWav = path.join(tmpDir, "hidamari.wav");
    const outVessel = path.join(tmpDir, "extracted.vessel.json");
    const outRel = path.join(tmpDir, "rel.vessel.json");
    execFileSync(process.execPath, [cliPath, "list"], { encoding: "utf8" });
    execFileSync(
      process.execPath,
      [cliPath, "say", calText, "--vessel", "hidamari:0.6+suzume_bright:0.4", "--codec", "fs132", "--out", outWav],
      { encoding: "utf8" },
    );
    assert.ok(fs.statSync(outWav).size > 44000);
    execFileSync(
      process.execPath,
      [cliPath, "extract", outWav, "--name", "cli_ext", "--out", outVessel],
      { encoding: "utf8" },
    );
    const extDoc = JSON.parse(fs.readFileSync(outVessel, "utf8"));
    assert.equal(auditVesselPrivacy(extDoc).ok, true);
    assert.ok(VesselOp.fromJSON(extDoc).name === "cli_ext");

    execFileSync(
      process.execPath,
      [cliPath, "relative", "neutral", outVessel, "--out", outRel],
      { encoding: "utf8" },
    );
    assert.equal(auditVesselPrivacy(JSON.parse(fs.readFileSync(outRel, "utf8"))).ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


