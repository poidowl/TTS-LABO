import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rules as fixtureRules } from "./kokoro-fixture.mjs";
import { generate as akinaGenerate } from "../concepts/akina/neon/algebra.mjs";
import { encode8 } from "../concepts/akina/neon/score.mjs";
import { encode132 } from "../concepts/genesis/algebra/desk-engine.mjs";
import { evaluateMimi01, measureCrossBandLink1D } from "../src/index.mjs";
import {
  CANONICAL_GESTURES,
  FrameOp,
  N_ENV,
  TrajectoryOp,
  VACUUM,
  auditEnergyConservation,
  compareProjectionKernels,
  composeOps,
  estimateLogPsdSlopeDbPerOct,
  evaluateEnv129,
  projectAkinaDm02,
  projectFs01_132,
  projectFs01_52,
  renderAkinaNeon,
  renderSparkless132,
  renderSparkless52,
  sparklessCycleModulatorRms,
  spectralCentroidHz,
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
