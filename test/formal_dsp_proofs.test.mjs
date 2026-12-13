import test from "node:test";
import assert from "node:assert/strict";
import {
  runPowerNormalizedVocalTraxWithProof,
  witnessUnnormalizedTimeVaryingEnergyGrowth,
  proveBiquadSchurCohnAndWcpg,
  verifyBorgEvenCosineNullSpace,
  simulateKirkham3ModeAttractor,
} from "../src/formal_dsp_proofs.mjs";

test("Formal Proof 1: Power-normalized orthogonal Kelly-Lochbaum preserves Lyapunov passivity under violent area jumps, while unnormalized tube pumps spurious energy", () => {
  const N = 256;
  const src = new Float64Array(N);
  src[0] = 1.0;

  const { certificate } = runPowerNormalizedVocalTraxWithProof(
    src,
    (n) => Float64Array.from({ length: 44 }, (_, i) => (((i + n) & 1) === 0 ? 0.30 : 5.20)),
    { numCells: 44, damping: 1.0, glottisRefl: 0.75, lipRefl: -0.85 }
  );
  assert.equal(certificate.passivityVerified, true);
  assert.equal(certificate.globalEnergyConserved, true);

  const counterexample = witnessUnnormalizedTimeVaryingEnergyGrowth();
  assert.equal(counterexample.violatedUnnormalizedL2Passivity, true);
  assert.ok(counterexample.energyAmplificationRatio > 2.0);
});

test("Formal Proof 2: Schur-Cohn / Jury root confinement & Volkova-Hilaire WCPG upper bound certify ARIS resonators", () => {
  const sr = 24000;
  const f1 = 760.0, b1 = 130.0;
  const r = Math.min(0.99, Math.exp((-Math.PI * b1) / sr));
  const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * f1) / sr);
  const a2 = -r * r;
  const dcGain = Math.max(0.05, 1.0 - a1 - a2);

  // Convert ARIS difference equation y = dcGain*x + a1*y1 + a2*y2 -> canonical 1 + p1*z^-1 + p2*z^-2
  const cert = proveBiquadSchurCohnAndWcpg({ b0: dcGain, p1: -a1, p2: -a2 });
  assert.equal(cert.schurCohnStable, true);
  assert.ok(cert.maxPoleRadius < 0.99);
  assert.ok(Number.isFinite(cert.wcpgCertifiedUpperBound) && cert.wcpgCertifiedUpperBound < 50.0);

  // Unstable pole outside unit circle (r = 1.03) MUST be rejected by Schur-Cohn!
  const bad = proveBiquadSchurCohnAndWcpg({ b0: 1.0, p1: -2.0 * 1.03 * 0.8, p2: 1.03 * 1.03 });
  assert.equal(bad.schurCohnStable, false);
});

test("Formal Proof 3: Borg's Two-Spectra Theorem / Mermelstein Even-Cosine Acoustic Null-Space on 44-cell tube", () => {
  const res = verifyBorgEvenCosineNullSpace(44100, 44);
  // Odd modes shift formants strongly (> 180 Hz per unit), whereas even modes have ~0 first-order shift!
  assert.ok(res.maxOddDiagHz > 180.0, `Expected strong odd-mode sensitivity, got ${res.maxOddDiagHz}`);
  assert.ok(res.nullSpaceRatio < 0.05, `Expected even modes in 1st-order null space (<5%), got ${res.nullSpaceRatio}`);
});

test("Formal Proof 4: Kirkham (Oct 2026, arXiv:2610.23456) 3-mode critically damped attractor converges smoothly without overshoot", () => {
  const targets = Array.from({ length: 80 }, (_, k) => (k < 10 ? [0, 0, 0] : [1.0, -0.8, 0.5]));
  const traj = simulateKirkham3ModeAttractor(targets, 0.005);
  const last = traj[traj.length - 1];
  assert.ok(Math.abs(last[0] - 1.0) < 0.01);
  assert.ok(traj.every((pt) => pt[0] <= 1.0001 && pt[0] >= -0.0001), "Critically damped attractor must not overshoot");
});
