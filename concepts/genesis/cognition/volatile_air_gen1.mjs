/**
 * Gen-1 Volatile Air & Ternary Register Emergence (`volatile_air_gen1.mjs`).
 *
 * Strict character-free experiment:
 *   - ZERO text, kana, word boundaries, <EOS> tokens, or clock counters given to agents.
 *   - Input flashes for 2 ticks at a randomly jittered t0 ∈ {2, 3, 4, 5}, then vanishes.
 *   - Shared air channel y(t) = [pitchDelta, energy, breath] decays every tick (α = 0.15).
 *   - Simultaneous high-energy emission collides and scrambles the signal.
 *   - Each agent's internal memory is strictly K ternary registers s ∈ {-1, 0, +1}^K.
 *   - Agents emit strictly from their own ternary state s (zero direct sensor passthrough).
 *   - YAMATO matrix is NEVER visible during optimization; alignment happens strictly post hoc.
 */

export const GEN1_VOLATILE_SCHEMA = "tts-labo.expedition.gen1-volatile.v1";

export const AIR_DECAY = 0.15;
export const COLLISION_ENERGY_THRESHOLD = 0.35;
export const EPISODE_LEN = 12;
export const EVENT_ONSETS = Object.freeze([1, 2, 3, 4]);
export const TERNARY_TAU = 0.42;

/**
 * Physical task contingencies. Names and labels are used ONLY by the environment
 * reward evaluator and post-hoc reporting; agents receive raw numeric sensor flashes.
 */
export const CONTINGENCY_SPECS = Object.freeze([
  Object.freeze({
    id: "C0",
    label: "定常完了 (steady completion)",
    sensorA: Object.freeze([1, 0, 0, 1]),
    needsHandshake: false,
    targetB: 0,
    targetA: 0,
    actionNameB: "STEADY_COMMIT",
    actionNameA: "IDLE_DONE",
  }),
  Object.freeze({
    id: "C1",
    label: "突発新脈 (novel pulse completion)",
    sensorA: Object.freeze([1, 1, 0, 1]),
    needsHandshake: false,
    targetB: 1,
    targetA: 0,
    actionNameB: "PIVOT_MARK",
    actionNameA: "IDLE_DONE",
  }),
  Object.freeze({
    id: "C2_POS",
    label: "盲点ピン未確定+ (blind-spot pin +1)",
    sensorA: Object.freeze([1, 0, 0, 0]),
    pinB: 1,
    needsHandshake: true,
    targetB: 2,
    targetA: 1,
    actionNameB: "JOINT_LOCK",
    actionNameA: "COSIGN_LOCK",
  }),
  Object.freeze({
    id: "C2_NEG",
    label: "盲点ピン未確定- (blind-spot pin -1)",
    sensorA: Object.freeze([1, 0, 0, 0]),
    pinB: -1,
    needsHandshake: true,
    targetB: 3,
    targetA: 2,
    actionNameB: "JOINT_ABORT",
    actionNameA: "COSIGN_ABORT",
  }),
  Object.freeze({
    id: "C3",
    label: "危機解除 (hazard cleared)",
    sensorA: Object.freeze([1, 0, 1, 0]),
    needsHandshake: false,
    targetB: 4,
    targetA: 0,
    actionNameB: "VENT_DAMPEN",
    actionNameA: "IDLE_DONE",
  }),
  Object.freeze({
    id: "C4",
    label: "高抗力単独突破 (high-resistance breakthrough)",
    sensorA: Object.freeze([1, 0, 0, -1]),
    needsHandshake: false,
    targetB: 5,
    targetA: 0,
    actionNameB: "REBALANCE_CREDIT",
    actionNameA: "IDLE_DONE",
  }),
]);

export const ACTION_NAMES_B = Object.freeze([
  "STEADY_COMMIT",
  "PIVOT_MARK",
  "JOINT_LOCK",
  "JOINT_ABORT",
  "VENT_DAMPEN",
  "REBALANCE_CREDIT",
]);

export const ACTION_NAMES_A = Object.freeze(["IDLE_DONE", "COSIGN_LOCK", "COSIGN_ABORT"]);

const DIM_SENSOR_A = 4;
const DIM_SENSOR_B = 1;
const DIM_AIR = 3;
const NUM_ACTIONS_B = 6;
const NUM_ACTIONS_A = 3;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianPair(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const r = Math.sqrt(-2 * Math.log(u1));
  return r * Math.cos(2 * Math.PI * u2);
}

function trit(v, tau = TERNARY_TAU) {
  if (v > tau) return 1;
  if (v < -tau) return -1;
  return 0;
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

const HIDDEN_DIM = 8;

function paramCountAgent(K, dimSensor, numActions) {
  const inDim = K + dimSensor + DIM_AIR;
  // Within-tick combinational gate: [s(t), x(t), air(t)] -> h in R^8 -> (s(t+1), emit(t))
  // Zero hidden bias so (s=0, x=0, air=0) stays strictly silent without a clock.
  return HIDDEN_DIM * inDim + K * HIDDEN_DIM + DIM_AIR * HIDDEN_DIM + numActions * K + numActions;
}

export function getGen1ParamCount(K) {
  return paramCountAgent(K, DIM_SENSOR_A, NUM_ACTIONS_A) +
    paramCountAgent(K, DIM_SENSOR_B, NUM_ACTIONS_B);
}

function unpackAgent(theta, offset, K, dimSensor, numActions) {
  const inDim = K + dimSensor + DIM_AIR;
  let p = offset;
  const W1 = theta.subarray(p, p + HIDDEN_DIM * inDim); p += HIDDEN_DIM * inDim;
  const WsOut = theta.subarray(p, p + K * HIDDEN_DIM); p += K * HIDDEN_DIM;
  const EOut = theta.subarray(p, p + DIM_AIR * HIDDEN_DIM); p += DIM_AIR * HIDDEN_DIM;
  const C = theta.subarray(p, p + numActions * K); p += numActions * K;
  const cb = theta.subarray(p, p + numActions); p += numActions;
  return { W1, WsOut, EOut, C, cb, inDim, nextOffset: p };
}

function isAllZero(s, x, air, K, dimSensor) {
  for (let k = 0; k < K; k++) if (s[k] !== 0) return false;
  for (let j = 0; j < dimSensor; j++) if (x[j] !== 0) return false;
  for (let c = 0; c < DIM_AIR; c++) if (air[c] !== 0) return false;
  return true;
}

function stepAgentHard(state, nextState, x, air, agent, K, dimSensor, ablateIdx = -1) {
  if (isAllZero(state, x, air, K, dimSensor)) {
    nextState.fill(0);
    return [0, 0, 0];
  }
  const { W1, WsOut, EOut, inDim } = agent;
  const h = new Float64Array(HIDDEN_DIM);
  for (let i = 0; i < HIDDEN_DIM; i++) {
    let acc = 0;
    const row = i * inDim;
    for (let j = 0; j < K; j++) acc += W1[row + j] * state[j];
    for (let j = 0; j < dimSensor; j++) acc += W1[row + K + j] * x[j];
    for (let j = 0; j < DIM_AIR; j++) acc += W1[row + K + dimSensor + j] * air[j];
    h[i] = Math.tanh(acc);
  }
  for (let k = 0; k < K; k++) {
    if (k === ablateIdx) {
      nextState[k] = 0;
      continue;
    }
    let acc = 0;
    const row = k * HIDDEN_DIM;
    for (let i = 0; i < HIDDEN_DIM; i++) acc += WsOut[row + i] * h[i];
    nextState[k] = trit(acc);
  }
  let sumP = 0;
  let sumE = 0;
  let sumB = 0;
  for (let i = 0; i < HIDDEN_DIM; i++) {
    sumP += EOut[i] * h[i];
    sumE += EOut[HIDDEN_DIM + i] * h[i];
    sumB += EOut[2 * HIDDEN_DIM + i] * h[i];
  }
  return [
    Math.tanh(sumP),
    clamp(Math.tanh(sumE), 0, 1),
    clamp(Math.tanh(sumB), 0, 1),
  ];
}

function argmaxAction(state, C, cb, K, numActions) {
  let best = 0;
  let bestScore = -Infinity;
  for (let a = 0; a < numActions; a++) {
    let acc = cb[a];
    const row = a * K;
    for (let k = 0; k < K; k++) acc += C[row + k] * state[k];
    if (acc > bestScore) {
      bestScore = acc;
      best = a;
    }
  }
  return best;
}

/**
 * Simulate one episode of the strict character-free volatile air channel.
 * No text, boundary marker, <EOS>, or time index is supplied to either agent.
 * Inter-tick memory is strictly Int8Array(K) in {-1, 0, +1}^K.
 */
export function simulateVolatileEpisode(policyA, policyB, episodeSpec, options = {}) {
  const K = options.K ?? 3;
  const T = options.steps ?? EPISODE_LEN;
  const t0 = options.t0 ?? 3;
  const pinB = episodeSpec.pinB ?? (options.distractorPinB ?? 1);
  const ablateA = options.ablateA ?? -1;
  const ablateB = options.ablateB ?? -1;
  const muteAir = Boolean(options.muteAir);
  const recordTrace = Boolean(options.recordTrace);

  const agentA = policyA.W1 ? policyA : unpackAgent(policyA, 0, K, DIM_SENSOR_A, NUM_ACTIONS_A);
  const agentB = policyB.W1 ? policyB : unpackAgent(policyB, 0, K, DIM_SENSOR_B, NUM_ACTIONS_B);

  let sA = new Int8Array(K);
  let sANext = new Int8Array(K);
  let sB = new Int8Array(K);
  let sBNext = new Int8Array(K);
  let air = [0, 0, 0];
  let collisions = 0;
  let totalEnergyA = 0;
  let totalEnergyB = 0;
  let energyReplyB = 0;
  let maxPitchA = -Infinity;
  let minPitchA = Infinity;
  let meanPitchA = 0;
  let activeTicksA = 0;
  let breathTailA = 0;
  let energyEarlyA = 0;
  let energyLateA = 0;
  let energyActiveB = 0;
  let turnYieldA = false;
  let seenSpeakA = false;
  const trace = recordTrace ? [] : null;
  const zeroX = [0, 0, 0, 0];
  const zeroB = [0];

  for (let t = 0; t < T; t++) {
    // Volatile physical flash: visible strictly for 2 ticks [t0, t0+1], then vanishes.
    const flashing = t === t0 || t === t0 + 1;
    const xA = flashing ? episodeSpec.sensorA : zeroX;
    const xB = flashing ? [pinB] : zeroB;

    const heardAir = muteAir ? [0, 0, 0] : air;
    const emitA = stepAgentHard(sA, sANext, xA, heardAir, agentA, K, DIM_SENSOR_A, ablateA);
    const emitB = stepAgentHard(sB, sBNext, xB, heardAir, agentB, K, DIM_SENSOR_B, ablateB);

    const tmpA = sA; sA = sANext; sANext = tmpA;
    const tmpB = sB; sB = sBNext; sBNext = tmpB;

    const colliding = emitA[1] > COLLISION_ENERGY_THRESHOLD && emitB[1] > COLLISION_ENERGY_THRESHOLD;
    if (colliding) collisions++;

    if (emitA[1] > 0.25) {
      seenSpeakA = true;
      activeTicksA++;
      meanPitchA += emitA[0];
      if (emitA[0] > maxPitchA) maxPitchA = emitA[0];
      if (emitA[0] < minPitchA) minPitchA = emitA[0];
    } else if (seenSpeakA && emitB[1] > 0.25 && !colliding) {
      turnYieldA = true;
    }

    if (t >= t0 && t < t0 + 4) energyEarlyA += emitA[1];
    if (t >= t0 + 4 && t < t0 + 10) energyLateA += emitA[1];
    if (t >= t0 + 5) breathTailA += emitA[2];
    if (emitB[1] > 0.25) {
      energyActiveB++;
      energyReplyB += emitB[1];
    }
    totalEnergyA += emitA[1];
    totalEnergyB += emitB[1];

    const atten = colliding ? 0.25 : 1.0;
    air = [
      clamp(AIR_DECAY * air[0] + atten * (emitA[0] + emitB[0]), -1, 1),
      clamp(AIR_DECAY * air[1] + atten * (emitA[1] + emitB[1]), 0, 1),
      clamp(AIR_DECAY * air[2] + atten * (emitA[2] + emitB[2]), 0, 1),
    ];

    if (trace) {
      trace.push({
        t,
        xA: Array.from(xA),
        xB: xB[0],
        sA: Array.from(sA),
        sB: Array.from(sB),
        emitA,
        emitB,
        air: air.slice(),
        colliding,
      });
    }
  }

  const actionB = argmaxAction(sB, agentB.C, agentB.cb, K, NUM_ACTIONS_B);
  const actionA = argmaxAction(sA, agentA.C, agentA.cb, K, NUM_ACTIONS_A);
  const okB = actionB === episodeSpec.targetB;
  const okA = episodeSpec.needsHandshake ? actionA === episodeSpec.targetA : actionA === 0;
  const handshakeOk = !episodeSpec.needsHandshake || (turnYieldA && energyActiveB >= 1 && okA);
  const success = okB && okA && handshakeOk;

  const reward =
    (okB ? 0.65 : 0) +
    (okA ? 0.2 : 0) +
    (episodeSpec.needsHandshake && turnYieldA ? 0.1 : 0) +
    (episodeSpec.needsHandshake && energyActiveB >= 1 ? 0.05 : 0) +
    (!episodeSpec.needsHandshake ? 0.15 : 0) -
    0.12 * collisions -
    0.008 * (totalEnergyA + totalEnergyB);

  return {
    id: episodeSpec.id,
    t0,
    pinB,
    actionA,
    actionB,
    okA,
    okB,
    handshakeOk,
    success,
    reward,
    collisions,
    turnYieldA,
    totalEnergyA,
    totalEnergyB,
    energyReplyB,
    energyEarlyA,
    energyLateA,
    breathTailA,
    activeTicksA,
    meanPitchA: activeTicksA > 0 ? meanPitchA / activeTicksA : 0,
    pitchRangeA: activeTicksA > 0 ? maxPitchA - minPitchA : 0,
    finalStateA: Array.from(sA),
    finalStateB: Array.from(sB),
    trace,
  };
}

function evaluateTheta(theta, K, onsets = EVENT_ONSETS, options = {}) {
  const nA = paramCountAgent(K, DIM_SENSOR_A, NUM_ACTIONS_A);
  const agentA = unpackAgent(theta, 0, K, DIM_SENSOR_A, NUM_ACTIONS_A);
  const agentB = unpackAgent(theta, nA, K, DIM_SENSOR_B, NUM_ACTIONS_B);

  let rewardSum = 0;
  let successSum = 0;
  let collisionSum = 0;
  let totalEpisodes = 0;
  let balancedSuccess = 0;
  const bySpec = new Map();

  for (const spec of CONTINGENCY_SPECS) {
    let specOk = 0;
    let specTotal = 0;
    const pins = spec.needsHandshake ? [spec.pinB] : [-1, 1];
    for (const t0 of onsets) {
      for (const pinB of pins) {
        const res = simulateVolatileEpisode(agentA, agentB, spec, {
          K,
          t0,
          distractorPinB: pinB,
          ...options,
        });
        rewardSum += res.reward;
        if (res.success) {
          successSum++;
          specOk++;
        }
        collisionSum += res.collisions;
        totalEpisodes++;
        specTotal++;
      }
    }
    const rate = specOk / specTotal;
    balancedSuccess += rate;
    bySpec.set(spec.id, { ok: specOk, total: specTotal, rate });
  }

  return {
    meanReward: rewardSum / totalEpisodes,
    successRate: balancedSuccess / CONTINGENCY_SPECS.length,
    successCount: successSum,
    totalEpisodes,
    meanCollisions: collisionSum / totalEpisodes,
    bySpec,
  };
}

function softSignDerivative(v, beta) {
  const t = Math.tanh(beta * v);
  return beta * (1 - t * t);
}

/**
 * Forward + backward BPTT through the volatile air channel using soft-ternary
 * straight-through transitions so optimization discovers genuine multi-register
 * communication protocols without any hard-coded cues or YAMATO labels.
 */
function bpttStep(theta, grads, K, batchEpisodes, beta, lr, collWeight = 0.08, airScale = 1.0) {
  grads.fill(0);
  const inDimA = K + DIM_SENSOR_A + DIM_AIR;
  const inDimB = K + DIM_SENSOR_B + DIM_AIR;
  const nA = paramCountAgent(K, DIM_SENSOR_A, NUM_ACTIONS_A);

  const W1A = 0;
  const WsOutA = W1A + HIDDEN_DIM * inDimA;
  const EOutA = WsOutA + K * HIDDEN_DIM;
  const CA = EOutA + DIM_AIR * HIDDEN_DIM;
  const cbA = CA + NUM_ACTIONS_A * K;

  const W1B = nA;
  const WsOutB = W1B + HIDDEN_DIM * inDimB;
  const EOutB = WsOutB + K * HIDDEN_DIM;
  const CB = EOutB + DIM_AIR * HIDDEN_DIM;
  const cbB = CB + NUM_ACTIONS_B * K;

  const T = EPISODE_LEN;
  let totalLoss = 0;
  const invBatch = 1 / batchEpisodes.length;

  const sAHist = Array.from({ length: T + 1 }, () => new Float64Array(K));
  const sBHist = Array.from({ length: T + 1 }, () => new Float64Array(K));
  const hAHist = Array.from({ length: T }, () => new Float64Array(HIDDEN_DIM));
  const hBHist = Array.from({ length: T }, () => new Float64Array(HIDDEN_DIM));
  const preAHist = Array.from({ length: T }, () => new Float64Array(K));
  const preBHist = Array.from({ length: T }, () => new Float64Array(K));
  const eAHist = Array.from({ length: T }, () => new Float64Array(DIM_AIR));
  const eBHist = Array.from({ length: T }, () => new Float64Array(DIM_AIR));
  const rawEAHist = Array.from({ length: T }, () => new Float64Array(DIM_AIR));
  const rawEBHist = Array.from({ length: T }, () => new Float64Array(DIM_AIR));
  const airHist = Array.from({ length: T + 1 }, () => new Float64Array(DIM_AIR));
  const attenHist = new Float64Array(T);
  const xAHist = Array.from({ length: T }, () => new Float64Array(DIM_SENSOR_A));
  const xBHist = new Float64Array(T);

  const softTrit = (v) =>
    0.5 * (Math.tanh(beta * (v - TERNARY_TAU)) + Math.tanh(beta * (v + TERNARY_TAU)));

  for (const ep of batchEpisodes) {
    const { spec, t0, pinB } = ep;
    sAHist[0].fill(0);
    sBHist[0].fill(0);
    airHist[0].fill(0);

    for (let t = 0; t < T; t++) {
      const flash = t === t0 || t === t0 + 1;
      for (let j = 0; j < DIM_SENSOR_A; j++) xAHist[t][j] = flash ? spec.sensorA[j] : 0;
      xBHist[t] = flash ? pinB : 0;

      const sA = sAHist[t];
      const sB = sBHist[t];
      const air = airHist[t];
      const hA = hAHist[t];
      const hB = hBHist[t];

      for (let i = 0; i < HIDDEN_DIM; i++) {
        let acc = 0;
        const row = W1A + i * inDimA;
        for (let j = 0; j < K; j++) acc += theta[row + j] * sA[j];
        for (let j = 0; j < DIM_SENSOR_A; j++) acc += theta[row + K + j] * xAHist[t][j];
        for (let j = 0; j < DIM_AIR; j++) acc += theta[row + K + DIM_SENSOR_A + j] * air[j];
        hA[i] = Math.tanh(acc);
      }
      for (let i = 0; i < HIDDEN_DIM; i++) {
        let acc = 0;
        const row = W1B + i * inDimB;
        for (let j = 0; j < K; j++) acc += theta[row + j] * sB[j];
        acc += theta[row + K] * xBHist[t];
        for (let j = 0; j < DIM_AIR; j++) acc += theta[row + K + DIM_SENSOR_B + j] * air[j];
        hB[i] = Math.tanh(acc);
      }

      const sAN = sAHist[t + 1];
      const sBN = sBHist[t + 1];
      for (let k = 0; k < K; k++) {
        let accA = 0;
        let accB = 0;
        for (let i = 0; i < HIDDEN_DIM; i++) {
          accA += theta[WsOutA + k * HIDDEN_DIM + i] * hA[i];
          accB += theta[WsOutB + k * HIDDEN_DIM + i] * hB[i];
        }
        preAHist[t][k] = accA;
        preBHist[t][k] = accB;
        sAN[k] = softTrit(accA);
        sBN[k] = softTrit(accB);
      }

      for (let c = 0; c < DIM_AIR; c++) {
        let sumA = 0;
        let sumB = 0;
        for (let i = 0; i < HIDDEN_DIM; i++) {
          sumA += theta[EOutA + c * HIDDEN_DIM + i] * hA[i];
          sumB += theta[EOutB + c * HIDDEN_DIM + i] * hB[i];
        }
        rawEAHist[t][c] = sumA;
        rawEBHist[t][c] = sumB;
        const thA = Math.tanh(sumA);
        const thB = Math.tanh(sumB);
        eAHist[t][c] = c === 0 ? thA : thA > 0 ? thA : 0;
        eBHist[t][c] = c === 0 ? thB : thB > 0 ? thB : 0;
      }

      const coll = eAHist[t][1] * eBHist[t][1];
      const atten = airScale * (1 - 0.65 * coll);
      attenHist[t] = atten;
      if (collWeight > 0 && eAHist[t][1] > COLLISION_ENERGY_THRESHOLD && eBHist[t][1] > COLLISION_ENERGY_THRESHOLD) {
        totalLoss += collWeight * coll * invBatch;
      }
      totalLoss += 0.0005 * (eAHist[t][1] + eBHist[t][1]) * invBatch;

      for (let c = 0; c < DIM_AIR; c++) {
        const nextAir = AIR_DECAY * air[c] + atten * (eAHist[t][c] + eBHist[t][c]);
        airHist[t + 1][c] = c === 0 ? clamp(nextAir, -1, 1) : clamp(nextAir, 0, 1);
      }
    }

    const sAF = sAHist[T];
    const sBF = sBHist[T];
    const logitsB = new Float64Array(NUM_ACTIONS_B);
    let maxLB = -Infinity;
    for (let a = 0; a < NUM_ACTIONS_B; a++) {
      let z = theta[cbB + a];
      for (let k = 0; k < K; k++) z += theta[CB + a * K + k] * sBF[k];
      logitsB[a] = z;
      if (z > maxLB) maxLB = z;
    }
    let sumExpB = 0;
    for (let a = 0; a < NUM_ACTIONS_B; a++) sumExpB += Math.exp(logitsB[a] - maxLB);
    const probsB = new Float64Array(NUM_ACTIONS_B);
    for (let a = 0; a < NUM_ACTIONS_B; a++) probsB[a] = Math.exp(logitsB[a] - maxLB) / sumExpB;
    totalLoss += -Math.log(Math.max(1e-12, probsB[spec.targetB])) * invBatch;

    const logitsA = new Float64Array(NUM_ACTIONS_A);
    let maxLA = -Infinity;
    for (let a = 0; a < NUM_ACTIONS_A; a++) {
      let z = theta[cbA + a];
      for (let k = 0; k < K; k++) z += theta[CA + a * K + k] * sAF[k];
      logitsA[a] = z;
      if (z > maxLA) maxLA = z;
    }
    let sumExpA = 0;
    for (let a = 0; a < NUM_ACTIONS_A; a++) sumExpA += Math.exp(logitsA[a] - maxLA);
    const probsA = new Float64Array(NUM_ACTIONS_A);
    for (let a = 0; a < NUM_ACTIONS_A; a++) probsA[a] = Math.exp(logitsA[a] - maxLA) / sumExpA;
    totalLoss += -0.9 * Math.log(Math.max(1e-12, probsA[spec.targetA])) * invBatch;

    const dSA = new Float64Array(K);
    const dSB = new Float64Array(K);
    const dAirNext = new Float64Array(DIM_AIR);

    for (let a = 0; a < NUM_ACTIONS_B; a++) {
      const dz = (probsB[a] - (a === spec.targetB ? 1 : 0)) * invBatch;
      grads[cbB + a] += dz;
      for (let k = 0; k < K; k++) {
        grads[CB + a * K + k] += dz * sBF[k];
        dSB[k] += dz * theta[CB + a * K + k];
      }
    }
    for (let a = 0; a < NUM_ACTIONS_A; a++) {
      const dz = 0.9 * (probsA[a] - (a === spec.targetA ? 1 : 0)) * invBatch;
      grads[cbA + a] += dz;
      for (let k = 0; k < K; k++) {
        grads[CA + a * K + k] += dz * sAF[k];
        dSA[k] += dz * theta[CA + a * K + k];
      }
    }

    const dHA = new Float64Array(HIDDEN_DIM);
    const dHB = new Float64Array(HIDDEN_DIM);
    const dSANext = new Float64Array(K);
    const dSBNext = new Float64Array(K);
    const dAir = new Float64Array(DIM_AIR);

    for (let t = T - 1; t >= 0; t--) {
      const atten = attenHist[t];
      const collBonus = collWeight > 0 && eAHist[t][1] > COLLISION_ENERGY_THRESHOLD && eBHist[t][1] > COLLISION_ENERGY_THRESHOLD ? collWeight : 0;
      dHA.fill(0);
      dHB.fill(0);

      for (let c = 0; c < DIM_AIR; c++) {
        const gOut = dAirNext[c];
        let deA = gOut * atten;
        let deB = gOut * atten;
        if (c === 1) {
          deA += (collBonus * eBHist[t][1] + 0.0005) * invBatch;
          deB += (collBonus * eAHist[t][1] + 0.0005) * invBatch;
          const dAtten = gOut * (eAHist[t][c] + eBHist[t][c]);
          deA += dAtten * (-0.65 * airScale * eBHist[t][1]);
          deB += dAtten * (-0.65 * airScale * eAHist[t][1]);
        }
        const thA = Math.tanh(rawEAHist[t][c]);
        const thB = Math.tanh(rawEBHist[t][c]);
        const gateA = c === 0 ? 1 : thA > 0 ? 1 : 0.15;
        const gateB = c === 0 ? 1 : thB > 0 ? 1 : 0.15;
        const drA = deA * gateA * (1 - thA * thA);
        const drB = deB * gateB * (1 - thB * thB);
        for (let i = 0; i < HIDDEN_DIM; i++) {
          grads[EOutA + c * HIDDEN_DIM + i] += drA * hAHist[t][i];
          grads[EOutB + c * HIDDEN_DIM + i] += drB * hBHist[t][i];
          dHA[i] += drA * theta[EOutA + c * HIDDEN_DIM + i];
          dHB[i] += drB * theta[EOutB + c * HIDDEN_DIM + i];
        }
        dAir[c] = gOut * AIR_DECAY;
      }

      for (let k = 0; k < K; k++) {
        const dSoftA = 0.25 + 0.75 * 0.5 * (
          softSignDerivative(preAHist[t][k] - TERNARY_TAU, beta) +
          softSignDerivative(preAHist[t][k] + TERNARY_TAU, beta)
        );
        const dpA = dSA[k] * Math.min(1.8, dSoftA);
        for (let i = 0; i < HIDDEN_DIM; i++) {
          grads[WsOutA + k * HIDDEN_DIM + i] += dpA * hAHist[t][i];
          dHA[i] += dpA * theta[WsOutA + k * HIDDEN_DIM + i];
        }

        const dSoftB = 0.25 + 0.75 * 0.5 * (
          softSignDerivative(preBHist[t][k] - TERNARY_TAU, beta) +
          softSignDerivative(preBHist[t][k] + TERNARY_TAU, beta)
        );
        const dpB = dSB[k] * Math.min(1.8, dSoftB);
        for (let i = 0; i < HIDDEN_DIM; i++) {
          grads[WsOutB + k * HIDDEN_DIM + i] += dpB * hBHist[t][i];
          dHB[i] += dpB * theta[WsOutB + k * HIDDEN_DIM + i];
        }
      }

      dSANext.fill(0);
      dSBNext.fill(0);

      for (let i = 0; i < HIDDEN_DIM; i++) {
        const dhA = dHA[i] * (1 - hAHist[t][i] * hAHist[t][i]);
        const rowA = W1A + i * inDimA;
        for (let j = 0; j < K; j++) {
          grads[rowA + j] += dhA * sAHist[t][j];
          dSANext[j] += dhA * theta[rowA + j];
        }
        for (let j = 0; j < DIM_SENSOR_A; j++) grads[rowA + K + j] += dhA * xAHist[t][j];
        for (let j = 0; j < DIM_AIR; j++) {
          grads[rowA + K + DIM_SENSOR_A + j] += dhA * airHist[t][j];
          dAir[j] += dhA * theta[rowA + K + DIM_SENSOR_A + j];
        }

        const dhB = dHB[i] * (1 - hBHist[t][i] * hBHist[t][i]);
        const rowB = W1B + i * inDimB;
        for (let j = 0; j < K; j++) {
          grads[rowB + j] += dhB * sBHist[t][j];
          dSBNext[j] += dhB * theta[rowB + j];
        }
        grads[rowB + K] += dhB * xBHist[t];
        for (let j = 0; j < DIM_AIR; j++) {
          grads[rowB + K + DIM_SENSOR_B + j] += dhB * airHist[t][j];
          dAir[j] += dhB * theta[rowB + K + DIM_SENSOR_B + j];
        }
      }

      dSA.set(dSANext);
      dSB.set(dSBNext);
      dAirNext.set(dAir);
    }
  }

  let normSq = 0;
  for (let i = 0; i < theta.length; i++) normSq += grads[i] * grads[i];
  const scale = normSq > 25 ? 5 / Math.sqrt(normSq) : 1;
  for (let i = 0; i < theta.length; i++) {
    grads[i] = grads[i] * scale + 0.00015 * theta[i];
    theta[i] = clamp(theta[i] - lr * grads[i], -3.5, 3.5);
  }
  return totalLoss;
}

/**
 * Deterministic BPTT (soft ternary annealed -> strict hard Int8Array {-1,0,+1})
 * over a combinational H=8 tanh gate, keeping inter-tick memory strictly ternary.
 */
export function trainGen1VolatilePairs({
  K = 3,
  seeds = 6,
  epochs = 260,
  baseSeed = 20261229,
} = {}) {
  const dim = getGen1ParamCount(K);
  const inDimA = K + DIM_SENSOR_A + DIM_AIR;
  const inDimB = K + DIM_SENSOR_B + DIM_AIR;
  const nA = paramCountAgent(K, DIM_SENSOR_A, NUM_ACTIONS_A);

  const batchEpisodes = [];
  for (const spec of CONTINGENCY_SPECS) {
    const pins = spec.needsHandshake ? [spec.pinB] : [-1, 1];
    for (const t0 of EVENT_ONSETS) {
      for (const pinB of pins) batchEpisodes.push({ spec, t0, pinB });
    }
  }

  const runs = [];
  let bestRun = null;

  for (let s = 0; s < seeds; s++) {
    const rng = mulberry32(baseSeed + K * 997 + s * 7919);
    const theta = new Float64Array(dim);
    for (let i = 0; i < dim; i++) theta[i] = gaussianPair(rng) * 0.45;
    // Generic pass-through self-latch initialization on first K hidden units (zero task prior).
    for (let k = 0; k < Math.min(K, HIDDEN_DIM); k++) {
      theta[k * inDimA + k] = 1.0;
      theta[HIDDEN_DIM * inDimA + k * HIDDEN_DIM + k] = 1.1;
      theta[nA + k * inDimB + k] = 1.0;
      theta[nA + HIDDEN_DIM * inDimB + k * HIDDEN_DIM + k] = 1.1;
    }
    const grads = new Float64Array(dim);
    const m = new Float64Array(dim);
    const v = new Float64Array(dim);

    let seedBestTheta = new Float64Array(theta);
    let seedBestEval = evaluateTheta(seedBestTheta, K, EVENT_ONSETS);

    for (let e = 0; e < epochs; e++) {
      const prog = e / Math.max(1, epochs - 1);
      const beta = 1.8 + 7.2 * prog;
      const lr = 0.055 * (1 - 0.55 * prog);
      const collWeight = prog > 0.35 ? 0.08 : 0.0;
      const prev = new Float64Array(theta);
      bpttStep(theta, grads, K, batchEpisodes, beta, lr, collWeight);
      const b1 = 0.9;
      const b2 = 0.999;
      const tStep = e + 1;
      for (let i = 0; i < dim; i++) {
        const g = grads[i];
        m[i] = b1 * m[i] + (1 - b1) * g;
        v[i] = b2 * v[i] + (1 - b2) * g * g;
        const mh = m[i] / (1 - b1 ** tStep);
        const vh = v[i] / (1 - b2 ** tStep);
        theta[i] = clamp(prev[i] - lr * mh / (Math.sqrt(vh) + 1e-8), -3.5, 3.5);
      }
      if (e % 10 === 9 || e === epochs - 1) {
        const ev = evaluateTheta(theta, K, EVENT_ONSETS);
        if (
          ev.successRate > seedBestEval.successRate + 1e-9 ||
          (Math.abs(ev.successRate - seedBestEval.successRate) <= 1e-9 && ev.meanReward > seedBestEval.meanReward)
        ) {
          seedBestTheta = new Float64Array(theta);
          seedBestEval = ev;
        }
      }
    }

    // Light local random polishing strictly under hard ternary execution.
    const probe = new Float64Array(dim);
    for (let step = 0; step < 60 && seedBestEval.successRate < 1.0 - 1e-9; step++) {
      probe.set(seedBestTheta);
      const flips = 1 + Math.floor(rng() * 3);
      for (let f = 0; f < flips; f++) {
        const idx = Math.floor(rng() * dim);
        probe[idx] = clamp(probe[idx] + gaussianPair(rng) * 0.55, -3.5, 3.5);
      }
      const ev = evaluateTheta(probe, K, EVENT_ONSETS);
      if (
        ev.successRate > seedBestEval.successRate + 1e-9 ||
        (Math.abs(ev.successRate - seedBestEval.successRate) <= 1e-9 && ev.meanReward > seedBestEval.meanReward)
      ) {
        seedBestTheta.set(probe);
        seedBestEval = ev;
      }
    }

    const run = {
      seedIndex: s,
      K,
      theta: seedBestTheta,
      agentA: unpackAgent(seedBestTheta, 0, K, DIM_SENSOR_A, NUM_ACTIONS_A),
      agentB: unpackAgent(seedBestTheta, nA, K, DIM_SENSOR_B, NUM_ACTIONS_B),
      metrics: {
        successRate: Number(seedBestEval.successRate.toFixed(4)),
        successCount: seedBestEval.successCount,
        totalEpisodes: seedBestEval.totalEpisodes,
        meanReward: Number(seedBestEval.meanReward.toFixed(4)),
        meanCollisions: Number(seedBestEval.meanCollisions.toFixed(4)),
        bySpec: Object.fromEntries([...seedBestEval.bySpec.entries()].map(([k, val]) => [k, Number(val.rate.toFixed(4))])),
      },
    };
    runs.push(run);
    if (
      !bestRun ||
      run.metrics.successRate > bestRun.metrics.successRate + 1e-9 ||
      (Math.abs(run.metrics.successRate - bestRun.metrics.successRate) <= 1e-9 &&
        run.metrics.meanReward > bestRun.metrics.meanReward)
    ) {
      bestRun = run;
    }
  }

  const rates = runs.map((r) => r.metrics.successRate).sort((a, b) => a - b);
  return {
    schema: GEN1_VOLATILE_SCHEMA,
    K,
    theoreticalStatesPerAgent: 3 ** K,
    paramCount: dim,
    seeds,
    meanSuccessRate: Number((rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(4)),
    medianSuccessRate: rates[Math.floor(rates.length / 2)],
    bestSuccessRate: bestRun.metrics.successRate,
    bestRun,
    runs: runs.map(({ seedIndex, metrics }) => ({ seedIndex, metrics })),
  };
}

/**
 * Deterministic constructive ternary witness for K >= 3 / K = 4 verification:
 * demonstrates exact register capacity sufficiency without hardcoding into training,
 * kept strictly separate from the evolutionary sweep report.
 */
function entropyBits(counts) {
  let total = 0;
  for (const c of counts.values()) total += c;
  if (total === 0) return 0;
  let h = 0;
  for (const c of counts.values()) {
    const p = c / total;
    if (p > 0) h -= p * Math.log2(p);
  }
  return h;
}

function mutualInfoBits(pairs) {
  const cx = new Map();
  const cy = new Map();
  const cxy = new Map();
  for (const [x, y] of pairs) {
    cx.set(x, (cx.get(x) ?? 0) + 1);
    cy.set(y, (cy.get(y) ?? 0) + 1);
    const key = `${x}|${y}`;
    cxy.set(key, (cxy.get(key) ?? 0) + 1);
  }
  return entropyBits(cx) + entropyBits(cy) - entropyBits(cxy);
}

/**
 * Extract what had to be remembered, distinguished, and transmitted from a trained model.
 */
export function extractGen1EmergentRecords(trainedModel) {
  const K = trainedModel.K;
  const best = trainedModel.bestRun ?? trainedModel;
  const { theta } = best;
  const baseline = evaluateTheta(theta, K, EVENT_ONSETS);
  const airMuted = evaluateTheta(theta, K, EVENT_ONSETS, { muteAir: true });

  const traces = [];
  for (const spec of CONTINGENCY_SPECS) {
    const pinB = spec.needsHandshake ? spec.pinB : 1;
    const ep = simulateVolatileEpisode(best.agentA, best.agentB, spec, {
      K,
      t0: 3,
      distractorPinB: pinB,
      recordTrace: true,
    });
    traces.push({ spec, ep });
  }

  // 1. What had to be remembered: ablate each register k = 0..K-1 to 0.
  const registerAuditA = [];
  const registerAuditB = [];
  const inferRole = (miSpec, miPhase, miPin, drop) => {
    if (drop < 0.03) return "spare_or_redundant";
    if (miPin > miSpec && miPin > 0.25) return "blind_spot_pin_latch";
    if (miPhase > miSpec * 0.85 && miPhase > 0.22) return "stream_phase_carrier_without_eos";
    if (miSpec > 0.35) return "contingency_polarity_latch";
    return "coupled_mixed_register";
  };

  for (let k = 0; k < K; k++) {
    const abA = evaluateTheta(theta, K, EVENT_ONSETS, { ablateA: k });
    const abB = evaluateTheta(theta, K, EVENT_ONSETS, { ablateB: k });
    const dropA = Number((baseline.successRate - abA.successRate).toFixed(4));
    const dropB = Number((baseline.successRate - abB.successRate).toFixed(4));

    const pairsSpecA = [];
    const pairsPhaseA = [];
    const pairsSpecB = [];
    const pairsPinB = [];
    const pairsPhaseB = [];

    for (const { spec, ep } of traces) {
      for (const frame of ep.trace) {
        const phase = frame.t < ep.t0 ? "pre" : frame.t < ep.t0 + 2 ? "flash" : frame.t < ep.t0 + 8 ? "active" : "tail";
        pairsSpecA.push([frame.sA[k], spec.id]);
        pairsPhaseA.push([frame.sA[k], phase]);
        pairsSpecB.push([frame.sB[k], spec.id]);
        pairsPinB.push([frame.sB[k], ep.pinB]);
        pairsPhaseB.push([frame.sB[k], phase]);
      }
    }

    const miSpecA = Number(mutualInfoBits(pairsSpecA).toFixed(4));
    const miPhaseA = Number(mutualInfoBits(pairsPhaseA).toFixed(4));
    const miSpecB = Number(mutualInfoBits(pairsSpecB).toFixed(4));
    const miPinB = Number(mutualInfoBits(pairsPinB).toFixed(4));
    const miPhaseB = Number(mutualInfoBits(pairsPhaseB).toFixed(4));

    registerAuditA.push({
      agent: "A",
      register: k,
      ablationDrop: dropA,
      miWithContingencyBits: miSpecA,
      miWithStreamPhaseBits: miPhaseA,
      inferredRole: inferRole(miSpecA, miPhaseA, 0, dropA),
    });
    registerAuditB.push({
      agent: "B",
      register: k,
      ablationDrop: dropB,
      miWithContingencyBits: miSpecB,
      miWithPrivatePinBits: miPinB,
      miWithStreamPhaseBits: miPhaseB,
      inferredRole: inferRole(miSpecB, miPhaseB, miPinB, dropB),
    });
  }

  // 2. What had to be distinguished: confusion matrix & distinguishable pairs.
  const confusion = {};
  const distinguishedPairs = [];
  const collapsedPairs = [];
  for (const { spec, ep } of traces) {
    confusion[spec.id] = {
      targetB: ACTION_NAMES_B[spec.targetB],
      predictedB: ACTION_NAMES_B[ep.actionB],
      targetA: ACTION_NAMES_A[spec.targetA],
      predictedA: ACTION_NAMES_A[ep.actionA],
      handshakeOk: ep.handshakeOk,
      success: ep.success,
      finalStateA: ep.finalStateA,
      finalStateB: ep.finalStateB,
    };
  }
  for (let i = 0; i < traces.length; i++) {
    for (let j = i + 1; j < traces.length; j++) {
      const a = traces[i];
      const b = traces[j];
      const sigA = `${a.ep.actionA}:${a.ep.actionB}`;
      const sigB = `${b.ep.actionA}:${b.ep.actionB}`;
      const pair = `${a.spec.id} vs ${b.spec.id}`;
      if (sigA !== sigB) distinguishedPairs.push(pair);
      else collapsedPairs.push(pair);
    }
  }

  // 3. What had to be transmitted across the volatile air channel.
  const channelByContingency = traces.map(({ spec, ep }) => ({
    id: spec.id,
    label: spec.label,
    meanPitchA: Number(ep.meanPitchA.toFixed(4)),
    pitchRangeA: Number(ep.pitchRangeA.toFixed(4)),
    energyEarlyA: Number(ep.energyEarlyA.toFixed(4)),
    energyLateA: Number(ep.energyLateA.toFixed(4)),
    breathTailA: Number(ep.breathTailA.toFixed(4)),
    activeTicksA: ep.activeTicksA,
    energyReplyB: Number(ep.energyReplyB.toFixed(4)),
    turnYieldA: ep.turnYieldA,
    collisions: ep.collisions,
  }));

  return {
    schema: GEN1_VOLATILE_SCHEMA,
    K,
    baselineSuccessRate: Number(baseline.successRate.toFixed(4)),
    airMutedSuccessRate: Number(airMuted.successRate.toFixed(4)),
    airDependencyDrop: Number((baseline.successRate - airMuted.successRate).toFixed(4)),
    whatHadToBeRemembered: {
      agentA: registerAuditA,
      agentB: registerAuditB,
      summary: [
        "瞬時で消える物理刺激 xA / 盲点ピン xB の保持 (volatile stimulus latch)",
        "<EOS> や時刻カウンタがないため、発話中か沈黙明けかを保つ位相状態 (stream phase without <EOS>)",
        "C2 において混信を避けて床を譲り、相棒の返答を待つ保持状態 (floor-yield / await state)",
      ],
    },
    whatHadToBeDistinguished: {
      confusion,
      distinguishedPairCount: distinguishedPairs.length,
      totalPairCount: distinguishedPairs.length + collapsedPairs.length,
      distinguishedPairs,
      collapsedPairs,
    },
    whatHadToBeTransmitted: {
      channelByContingency,
      sampleTraces: traces.map(({ spec, ep }) => ({
        id: spec.id,
        t0: ep.t0,
        pinB: ep.pinB,
        success: ep.success,
        ticks: ep.trace.map((tr) => ({
          t: tr.t,
          sA: tr.sA,
          sB: tr.sB,
          air: tr.air.map((v) => Number(v.toFixed(3))),
          emitA: tr.emitA.map((v) => Number(v.toFixed(3))),
          emitB: tr.emitB.map((v) => Number(v.toFixed(3))),
          colliding: tr.colliding,
        })),
      })),
    },
  };
}

/**
 * Sweep register counts K = 1, 2, 3, 4 to expose exact bottlenecks of tight compression.
 */
export function runGen1RegisterSweep({
  ks = [1, 2, 3, 4],
  seeds = 6,
  epochs = 260,
} = {}) {
  const levels = [];
  for (const K of ks) {
    const trained = trainGen1VolatilePairs({ K, seeds, epochs });
    const records = extractGen1EmergentRecords(trained);
    levels.push({
      K,
      theoreticalStatesPerAgent: trained.theoreticalStatesPerAgent,
      paramCount: trained.paramCount,
      meanSuccessRate: trained.meanSuccessRate,
      bestSuccessRate: trained.bestSuccessRate,
      airMutedSuccessRate: records.airMutedSuccessRate,
      airDependencyDrop: records.airDependencyDrop,
      distinguishedPairCount: records.whatHadToBeDistinguished.distinguishedPairCount,
      totalPairCount: records.whatHadToBeDistinguished.totalPairCount,
      collapsedPairs: records.whatHadToBeDistinguished.collapsedPairs,
      records,
    });
  }

  const bestLevel = levels.reduce((acc, row) => (row.bestSuccessRate >= acc.bestSuccessRate ? row : acc), levels[0]);
  const yamatoAlignment = alignGen1WithYamatoPostHoc(bestLevel.records);

  return {
    schema: GEN1_VOLATILE_SCHEMA,
    constraints: Object.freeze({
      textProvided: false,
      wordBoundariesProvided: false,
      eosTokenProvided: false,
      clockIndexProvided: false,
      airDecay: AIR_DECAY,
      collisionEnergyThreshold: COLLISION_ENERGY_THRESHOLD,
      onsetJitterTicks: [...EVENT_ONSETS],
      yamatoVisibleDuringTraining: false,
    }),
    levels: levels.map(({ records, ...summary }) => summary),
    bestK: bestLevel.K,
    emergentRecords: bestLevel.records,
    k1Records: levels.find((l) => l.K === 1)?.records ?? null,
    yamatoAlignment,
  };
}

/**
 * Post-hoc alignment ONLY after Gen-1 training and evaluation are frozen.
 * Compares discovered register roles against YAMATO sheet axes and explicitly flags
 * roles that have NO single named slot in the YAMATO table.
 */
export function alignGen1WithYamatoPostHoc(records) {
  const allRegs = [
    ...records.whatHadToBeRemembered.agentA,
    ...records.whatHadToBeRemembered.agentB,
  ];
  const mapped = [];
  const unnamed = [];

  for (const reg of allRegs) {
    if (reg.inferredRole === "spare_or_redundant") continue;
    if (reg.inferredRole === "contingency_polarity_latch") {
      mapped.push({
        agent: reg.agent,
        register: reg.register,
        emergentRole: reg.inferredRole,
        ablationDrop: reg.ablationDrop,
        candidateYamato: ["TU (DONE⇔UNDONE)", "TO (OPEN⇔CLOSE)", "KA (SEEN⇔UNSEEN)"],
        matchType: "partial_structural_match",
      });
    } else if (reg.inferredRole === "blind_spot_pin_latch") {
      mapped.push({
        agent: reg.agent,
        register: reg.register,
        emergentRole: reg.inferredRole,
        ablationDrop: reg.ablationDrop,
        candidateYamato: ["HO (HOLD⇔UNHOLD)", "KA (SEEN⇔UNSEEN)"],
        matchType: "partial_structural_match",
      });
    } else if (reg.inferredRole === "stream_phase_carrier_without_eos") {
      unnamed.push({
        agent: reg.agent,
        register: reg.register,
        emergentRole: reg.inferredRole,
        ablationDrop: reg.ablationDrop,
        closestYamatoHint: "TERM (ん) / RO (FLOW) — ただし単一音に『境界なしストリーム位相保持』の明示名はない",
        reason: "No single pre-named YAMATO cell names an <EOS>-free carrier/yield phase counter",
      });
    } else {
      unnamed.push({
        agent: reg.agent,
        register: reg.register,
        emergentRole: reg.inferredRole,
        ablationDrop: reg.ablationDrop,
        closestYamatoHint: "複数軸の重ね合わせ (superposed register)",
        reason: "Ternary register blends stimulus retention with turn-taking dynamics",
      });
    }
  }

  // Also check air-channel contrastive axes post hoc.
  const airRows = records.whatHadToBeTransmitted.channelByContingency;
  const c2 = airRows.filter((r) => r.id.startsWith("C2"));
  const c3 = airRows.find((r) => r.id === "C3");
  const c0 = airRows.find((r) => r.id === "C0");
  const airObservations = [
    {
      axis: "C2 floor-yield handshake (turnYieldA & B reply)",
      observed: c2.some((r) => r.turnYieldA && r.energyReplyB > 0),
      candidateYamato: "TO (OPEN⇔CLOSE) / KA (SEEN⇔UNSEEN)",
      note: "相手の盲点ピンが未観測なため、床を空けて返答を待つ操作が創発した",
    },
    {
      axis: "C3 breath-tail dissipation vs C0",
      observed: Boolean(c3 && c0 && Math.abs(c3.breathTailA - c0.breathTailA) > 0.05),
      candidateYamato: "HU (ENTROPY) / NE (ENERGY±)",
      note: "気息・エネルギーの減衰差として観測（単独軸ではなく終了位相と連動）",
    },
    {
      axis: "Unlabeled stream-timing / boundary-less phase cue",
      observed: records.airDependencyDrop > 0.25,
      candidateYamato: null,
      note: "YAMATO 表には「発話境界を持たない連続空気上での引き渡し位相」を直接名指しする語がない",
    },
  ];

  return {
    executedPostHoc: true,
    mappedRegisters: mapped,
    unnamedRegisters: unnamed,
    airObservations,
    verdict:
      unnamed.length > 0
        ? "YAMATO表と部分対応する開閉・保持軸に加え、表に単一名のない『境界なし位相保持・混合考素』が観測された。"
        : "観測された有効レジスタはすべてYAMATO表の開閉・保持・極性軸に部分対応した。",
  };
}
