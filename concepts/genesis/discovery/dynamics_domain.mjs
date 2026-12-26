/**
 * Non-Vocal Coupled Nonlinear Dynamics Control Domain (`coupled_oscillator`).
 *
 * Proves `GenesisDiscoveryEngine` is a general operator-discovery system beyond speech:
 * stabilizes and steers a 2-DOF carriage + suspended payload pendulum under cross-wind
 * surges using bounded `thrust` and `active_damping` operators — with ZERO hand-coded
 * `basisTemplates`, relying solely on residual-guided generic & interaction templates
 * plus four hard Anti-Goodhart physical falsifiers.
 */

import { defineDomain } from "./core.mjs";

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const round5 = (x) => Number(Number(x).toFixed(5));

export const COUPLED_DYNAMICS_FEATURES = Object.freeze([
  { name: "err", description: "Carriage position error (x - target)", unit: { length: 1 } },
  { name: "vel", description: "Carriage velocity dx/dt", unit: { length: 1, time: -1 } },
  { name: "sway", description: "Payload pendulum sway angle (rad)", unit: { angle: 1 } },
  { name: "swayVel", description: "Payload sway angular rate (rad/s)", unit: { angle: 1, time: -1 } },
  { name: "surge", description: "Active cross-wind disturbance indicator/amplitude", unit: { length: 1, time: -2 } },
  { name: "absSway", description: "Magnitude of payload sway |sway|", unit: { angle: 1 } },
]);

export const IDENTITY_DYNAMICS_OP = Object.freeze({
  thrust: 0.0,
  damping: 0.0,
});

function composeDynamicsOps(a, b) {
  return {
    thrust: a.thrust + b.thrust,
    damping: a.damping + b.damping,
  };
}

export const COUPLED_DYNAMICS_GENERATORS = Object.freeze({
  thrust: {
    min: -16.0,
    max: 16.0,
    neutral: 0.0,
    description: "Carriage horizontal restoring/braking acceleration",
    toOp: (val) => ({ thrust: val, damping: 0.0 }),
  },
  active_damping: {
    min: 0.0,
    max: 8.0,
    neutral: 0.0,
    description: "Active non-negative payload sway viscous damping",
    toOp: (val) => ({ thrust: 0.0, damping: Math.max(0.0, val) }),
  },
});

/**
 * Simulate a `LawBook` on one coupled carriage-pendulum episode and emit
 * loss, actuator/safety telemetry, step contexts, and causal firing trace.
 */
export function executeCoupledDynamicsLawBook(domain, lawBook, episode, opts = {}) {
  const dt = Number.isFinite(episode.dt) ? episode.dt : 0.04;
  const totalSteps = Number.isFinite(episode.steps) ? episode.steps : 75;
  const target = Number.isFinite(episode.target) ? episode.target : 0.0;
  const surgeStart = Number.isFinite(episode.surgeStart) ? episode.surgeStart : 10;
  const surgeEnd = Number.isFinite(episode.surgeEnd) ? episode.surgeEnd : 24;
  const surgeAmp = Number.isFinite(episode.surgeAmp) ? episode.surgeAmp : 1.0;
  const surgeAfter40 = Number.isFinite(episode.surgeAfter40) ? episode.surgeAfter40 : 0.0;
  const recordTrace = !opts.fast;

  let x = Number.isFinite(episode.x0) ? episode.x0 : 0.8;
  let v = Number.isFinite(episode.v0) ? episode.v0 : -0.3;
  let sway = Number.isFinite(episode.sway0) ? episode.sway0 : 0.15;
  let swayVel = Number.isFinite(episode.swayVel0) ? episode.swayVel0 : 0.0;

  let sqErr = 0.0;
  let cnt = 0;
  let energy = 0.0;
  let maxForce = 0.0;
  let maxJerk = 0.0;
  let maxSway = Math.abs(sway);
  let prevThrust = 0.0;
  const trace = [];
  const stepContexts = [];
  const thrustTrace = [];

  for (let step = 0; step < totalSteps; step++) {
    const baseSurge = step >= surgeStart && step < surgeEnd ? surgeAmp : 0.0;
    const surge = baseSurge + (step >= 40 ? surgeAfter40 : 0.0);
    const err = x - target;
    const absSway = Math.abs(sway);
    const ctx = { err, vel: v, sway, swayVel, surge, absSway };

    const { op: u, fired } = lawBook.operatorAt(domain, ctx);
    const thrust = clamp(u.thrust, -16.0, 16.0);
    const damp = clamp(u.damping, 0.0, 8.0);

    const aCarriage =
      -1.4 * err - 0.15 * err * err * err + 0.9 * sway + surge * (1.1 + 0.45 * v) - thrust;
    const aSway =
      -4.2 * sway - 0.25 * swayVel + 0.65 * thrust - (0.35 + damp) * swayVel + 0.5 * surge;

    const vNext = clamp(v + dt * aCarriage, -80.0, 80.0);
    const xNext = clamp(x + dt * vNext, -200.0, 200.0);
    const swayVelNext = clamp(swayVel + dt * aSway, -80.0, 80.0);
    const swayNext = clamp(sway + dt * swayVelNext, -20.0, 20.0);

    if (step >= 18) {
      const eN = xNext - target;
      sqErr += eN * eN + 0.14 * vNext * vNext + 0.85 * swayNext * swayNext + 0.08 * swayVelNext * swayVelNext;
      cnt++;
    }

    energy += (Math.abs(thrust) + 0.35 * damp) * dt;
    if (Math.abs(thrust) > maxForce) maxForce = Math.abs(thrust);
    const jerk = Math.abs(thrust - prevThrust);
    if (jerk > maxJerk) maxJerk = jerk;
    prevThrust = thrust;
    if (Math.abs(swayNext) > maxSway) maxSway = Math.abs(swayNext);
    thrustTrace.push(thrust);

    if (recordTrace) {
      stepContexts.push({
        err,
        vel: v,
        sway,
        swayVel,
        surge,
        absSway,
        residual: -(err + 0.45 * v + 0.35 * swayVel),
      });
      if (fired.length > 0 && trace.length < 24) {
        trace.push({
          step,
          err: round5(err),
          vel: round5(v),
          sway: round5(sway),
          thrust: round5(thrust),
          damping: round5(damp),
          fired,
        });
      }
    }

    x = xNext;
    v = vNext;
    sway = swayNext;
    swayVel = swayVelNext;
  }

  return {
    loss: Math.sqrt(sqErr / Math.max(1, cnt)),
    energy: round5(energy),
    maxForce: round5(maxForce),
    maxJerk: round5(maxJerk),
    maxSway: round5(maxSway),
    finalErr: round5(x - target),
    finalSway: round5(sway),
    trace,
    thrustTrace,
    stepContexts,
  };
}

export const DEFAULT_DYNAMICS_TRAIN_EPISODES = Object.freeze([
  { id: "d_t1", x0: 1.0, v0: -0.4, sway0: 0.14, swayVel0: 0.0, target: 0.0, surgeStart: 10, surgeEnd: 24, surgeAmp: 1.0 },
  { id: "d_t2", x0: -0.95, v0: 0.5, sway0: -0.16, swayVel0: 0.05, target: 0.0, surgeStart: 12, surgeEnd: 26, surgeAmp: 0.85 },
  { id: "d_t3", x0: 0.85, v0: 0.35, sway0: -0.10, swayVel0: -0.05, target: 0.0, surgeStart: 8, surgeEnd: 22, surgeAmp: -0.9 },
]);

export const DEFAULT_DYNAMICS_HOLDOUT_EPISODES = Object.freeze([
  { id: "d_h1", x0: 1.12, v0: -0.5, sway0: 0.16, swayVel0: 0.02, target: 0.0, surgeStart: 11, surgeEnd: 25, surgeAmp: 1.05 },
  { id: "d_h2", x0: -1.08, v0: 0.45, sway0: -0.18, swayVel0: -0.04, target: 0.0, surgeStart: 9, surgeEnd: 23, surgeAmp: -0.8 },
]);

/**
 * Create the non-vocal 2-DOF coupled nonlinear carriage-pendulum control domain.
 * Intentionally omits hand-coded `basisTemplates` so `AlgebraicProposer` must
 * synthesize linear, gated, conjunctive, and interaction laws from scratch.
 */
export function createCoupledOscillatorDomain() {
  const domain = defineDomain({
    name: "coupled_oscillator",
    description: "Non-vocal 2-DOF nonlinear carriage + suspended payload stabilization under cross-wind surges",
    features: COUPLED_DYNAMICS_FEATURES,
    generators: COUPLED_DYNAMICS_GENERATORS,
    identityOp: IDENTITY_DYNAMICS_OP,
    composeOps: composeDynamicsOps,
    executeProgram(lawBook, episode, opts = {}) {
      return executeCoupledDynamicsLawBook(domain, lawBook, episode || DEFAULT_DYNAMICS_HOLDOUT_EPISODES[0], opts);
    },
    evaluateEpisode(lawBook, episode, opts = {}) {
      return executeCoupledDynamicsLawBook(domain, lawBook, episode, opts);
    },
    extractStepContexts(_episode, _lawBook, evalResult) {
      return evalResult?.stepContexts || [];
    },
    falsifiers: [
      {
        id: "actuator_energy_cap",
        description: "Total control effort <= 8.5 and peak |thrust| <= 11.5",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            if (r.energy > 8.5 || r.maxForce > 11.5) {
              return {
                ok: false,
                reason: `Actuator budget exceeded (energy=${r.energy.toFixed(2)}, maxForce=${r.maxForce.toFixed(2)})`,
              };
            }
          }
          return { ok: true, reason: "Actuator energy and peak thrust within budget" };
        },
      },
      {
        id: "anti_chatter_jerk",
        description: "Step-to-step thrust jump stays smooth (max |Δu| <= 6.5)",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            if (r.maxJerk > 6.5) {
              return {
                ok: false,
                reason: `Bang-bang chatter detected (maxJerk=${r.maxJerk.toFixed(2)} > 6.5)`,
              };
            }
          }
          return { ok: true, reason: "Control signal smooth (no chattering)" };
        },
      },
      {
        id: "sway_safety_envelope",
        description: "Payload sway angle never exceeds 0.95 rad",
        check(_book, _eps, splitEval) {
          for (const r of splitEval.results) {
            if (r.maxSway > 0.95) {
              return {
                ok: false,
                reason: `Payload sway exceeded safety limit (maxSway=${r.maxSway.toFixed(3)} rad > 0.95)`,
              };
            }
          }
          return { ok: true, reason: "Payload sway remained safely bounded" };
        },
      },
      {
        id: "causal_prefix_invariance",
        description: "Altering cross-wind surge after step 40 leaves thrust[0..39] bit-identical",
        check(lawBook) {
          const probeBase = {
            id: "causal_a",
            x0: 0.9,
            v0: -0.35,
            sway0: 0.12,
            swayVel0: 0.0,
            target: 0.0,
            surgeStart: 10,
            surgeEnd: 22,
            surgeAmp: 0.9,
            surgeAfter40: 0.0,
          };
          const probeAlt = { ...probeBase, id: "causal_b", surgeAfter40: 3.5 };
          const a = executeCoupledDynamicsLawBook(domain, lawBook, probeBase, { fast: true });
          const b = executeCoupledDynamicsLawBook(domain, lawBook, probeAlt, { fast: true });
          for (let step = 0; step < 40; step++) {
            if (a.thrustTrace[step] !== b.thrustTrace[step]) {
              return {
                ok: false,
                reason: `Causal leakage at step ${step} (${a.thrustTrace[step]} !== ${b.thrustTrace[step]})`,
              };
            }
          }
          return { ok: true, reason: "Prefix thrust[0..39] bit-identical under future surge edit" };
        },
      },
    ],
  });
  return domain;
}
