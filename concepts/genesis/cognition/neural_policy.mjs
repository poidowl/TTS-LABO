/**
 * Pure-JS Analytical-Autodiff Neural Policy-Value Network for Thought Phonemes (Noemes).
 *
 * Architecture:
 *   x (26-D: 8 syndrome + 6 gates + 12 decayed prefix Noemes)
 *     -> Linear(26 -> 32) + SiLU      [h1]
 *     -> Residual Linear(32 -> 32) + SiLU [h2 = SiLU(W2 * h1 + b2) + h1]
 *     -> Policy Head: Linear(32 -> 12) + Softmax  [p]
 *     -> Value Head : Linear(32 -> 1)  + tanh     [v]
 *
 * Exact analytical backpropagation (verified against central finite differences < 1e-7)
 * supports two learning objectives:
 *   - mode: "bc"             : Behavioral Cloning -log p_c (absorbs scars blindly!)
 *   - mode: "counterfactual" : Credit-weighted CE for y>0 + unlikelihood repulsion
 *                              -|y| * log(1 - p_c + eps) for y<0 + value MSE.
 */

import { NOEME_IDS, NOEME_INDEX } from "./noemes.mjs";
import { GATE_KEYS, SYNDROME_KEYS } from "./epistemic_algebra.mjs";

const EPS_UNLIKELY = 1e-6;
const INPUT_DIM = 26;
const HIDDEN_DIM = 32;
const NUM_ACTIONS = NOEME_IDS.length; // 12

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function silu(x) {
  const s = x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
  return x * s;
}

function siluDeriv(x) {
  const s = x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
  return s * (1 + x * (1 - s));
}

function softmax(logits) {
  let mx = -Infinity;
  for (let i = 0; i < logits.length; i++) if (logits[i] > mx) mx = logits[i];
  const out = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - mx);
    out[i] = e;
    sum += e;
  }
  const inv = 1 / Math.max(1e-30, sum);
  for (let i = 0; i < logits.length; i++) out[i] *= inv;
  return out;
}

/**
 * Convert a mined transition record into its 26-D input feature vector.
 */
export function transitionToVector(t, decay = 0.72) {
  const x = new Float64Array(INPUT_DIM);
  for (let i = 0; i < SYNDROME_KEYS.length; i++) x[i] = Number(t.syndrome?.[SYNDROME_KEYS[i]] ?? 0);
  for (let i = 0; i < GATE_KEYS.length; i++) x[8 + i] = Number(t.gates?.[GATE_KEYS[i]] ?? 0);
  const pref = t.prefixNoemes || [];
  for (let k = 0; k < pref.length; k++) {
    const idx = NOEME_INDEX[pref[k]];
    if (idx !== undefined) {
      const age = pref.length - 1 - k;
      x[14 + idx] += Math.pow(decay, age);
    }
  }
  return x;
}

export class NeuralNoemePolicy {
  constructor({ seed = 42, inputDim = INPUT_DIM, hiddenDim = HIDDEN_DIM, numActions = NUM_ACTIONS } = {}) {
    this.inputDim = inputDim;
    this.hiddenDim = hiddenDim;
    this.numActions = numActions;
    this.ablatedUnits = new Set();

    const rng = mulberry32(seed);
    const randn = () => {
      const u1 = Math.max(1e-12, rng());
      const u2 = rng();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };
    const initMat = (rows, cols, scale) => {
      const arr = new Float64Array(rows * cols);
      for (let i = 0; i < arr.length; i++) arr[i] = randn() * scale;
      return arr;
    };

    this.params = {
      W1: initMat(hiddenDim, inputDim, Math.sqrt(2 / (inputDim + hiddenDim))),
      b1: new Float64Array(hiddenDim),
      W2: initMat(hiddenDim, hiddenDim, Math.sqrt(2 / (hiddenDim * 2)) * 0.6),
      b2: new Float64Array(hiddenDim),
      Wp: initMat(numActions, hiddenDim, Math.sqrt(1 / hiddenDim) * 0.5),
      bp: new Float64Array(numActions),
      Wv: initMat(1, hiddenDim, Math.sqrt(1 / hiddenDim) * 0.5),
      bv: new Float64Array(1),
    };
  }

  paramNames() {
    return Object.keys(this.params);
  }

  zeroGrads() {
    const g = {};
    for (const k of this.paramNames()) g[k] = new Float64Array(this.params[k].length);
    return g;
  }

  forward(x) {
    const { W1, b1, W2, b2, Wp, bp, Wv, bv } = this.params;
    const D = this.inputDim;
    const H = this.hiddenDim;
    const A = this.numActions;

    const z1 = new Float64Array(H);
    const h1 = new Float64Array(H);
    for (let i = 0; i < H; i++) {
      let s = b1[i];
      const row = i * D;
      for (let j = 0; j < D; j++) s += W1[row + j] * x[j];
      z1[i] = s;
      h1[i] = this.ablatedUnits.has(i) ? 0 : silu(s);
    }

    const z2 = new Float64Array(H);
    const h2 = new Float64Array(H);
    for (let i = 0; i < H; i++) {
      let s = b2[i];
      const row = i * H;
      for (let j = 0; j < H; j++) s += W2[row + j] * h1[j];
      z2[i] = s;
      const act = this.ablatedUnits.has(i) ? 0 : silu(s);
      h2[i] = act + h1[i];
    }

    const logits = new Float64Array(A);
    for (let a = 0; a < A; a++) {
      let s = bp[a];
      const row = a * H;
      for (let i = 0; i < H; i++) s += Wp[row + i] * h2[i];
      logits[a] = s;
    }
    const probs = softmax(logits);

    let vPre = bv[0];
    for (let i = 0; i < H; i++) vPre += Wv[i] * h2[i];
    const value = Math.tanh(vPre);

    return { x, z1, h1, z2, h2, logits, probs, vPre, value };
  }

  predict(x) {
    const f = this.forward(x);
    return {
      logits: f.logits,
      probs: f.probs,
      value: f.value,
      scores: Object.fromEntries(NOEME_IDS.map((id, idx) => [id, f.logits[idx]])),
      probMap: Object.fromEntries(NOEME_IDS.map((id, idx) => [id, f.probs[idx]])),
    };
  }

  /**
   * Compute scalar loss and accumulate exact analytical gradients into `grads`.
   */
  backwardSample(x, actionIdx, credit, grads, { mode = "counterfactual", valueWeight = 0.35 } = {}) {
    const f = this.forward(x);
    const { W1, W2, Wp, Wv } = this.params;
    const D = this.inputDim;
    const H = this.hiddenDim;
    const A = this.numActions;

    const p = f.probs;
    const pc = Math.max(1e-12, Math.min(1 - 1e-12, p[actionIdx]));
    let loss = 0;
    const dLogits = new Float64Array(A);
    let dv = 0;

    if (mode === "bc") {
      const w = Math.max(0.25, Math.abs(credit || 1));
      loss = -w * Math.log(pc);
      for (let j = 0; j < A; j++) {
        dLogits[j] = w * (p[j] - (j === actionIdx ? 1 : 0));
      }
    } else {
      const y = Number(credit);
      if (y >= 0) {
        const w = Math.max(0.05, y);
        loss += -w * Math.log(pc);
        for (let j = 0; j < A; j++) {
          dLogits[j] = w * (p[j] - (j === actionIdx ? 1 : 0));
        }
      } else {
        // Exact unlikelihood repulsion: L = -|y| * log(1 - p_c + eps)
        // dL/d(logit_j) = |y| * (p_c / (1 - p_c + eps)) * (delta_{cj} - p_j)
        const w = Math.abs(y);
        const q = Math.max(1e-12, 1 - p[actionIdx] + EPS_UNLIKELY);
        loss += -w * Math.log(q);
        const coef = w * (p[actionIdx] / q);
        for (let j = 0; j < A; j++) {
          dLogits[j] = coef * ((j === actionIdx ? 1 : 0) - p[j]);
        }
      }
      const vErr = f.value - Math.max(-1, Math.min(1, y));
      loss += 0.5 * valueWeight * vErr * vErr;
      dv = valueWeight * vErr * (1 - f.value * f.value);
    }

    const dh2 = new Float64Array(H);
    for (let a = 0; a < A; a++) {
      const dl = dLogits[a];
      grads.bp[a] += dl;
      const row = a * H;
      for (let i = 0; i < H; i++) {
        grads.Wp[row + i] += dl * f.h2[i];
        dh2[i] += Wp[row + i] * dl;
      }
    }

    grads.bv[0] += dv;
    for (let i = 0; i < H; i++) {
      grads.Wv[i] += dv * f.h2[i];
      dh2[i] += Wv[i] * dv;
    }

    const dh1 = new Float64Array(H);
    for (let i = 0; i < H; i++) dh1[i] = dh2[i]; // skip connection

    for (let i = 0; i < H; i++) {
      const dz2 = this.ablatedUnits.has(i) ? 0 : dh2[i] * siluDeriv(f.z2[i]);
      grads.b2[i] += dz2;
      const row = i * H;
      for (let j = 0; j < H; j++) {
        grads.W2[row + j] += dz2 * f.h1[j];
        dh1[j] += W2[row + j] * dz2;
      }
    }

    for (let i = 0; i < H; i++) {
      const dz1 = this.ablatedUnits.has(i) ? 0 : dh1[i] * siluDeriv(f.z1[i]);
      grads.b1[i] += dz1;
      const row = i * D;
      for (let j = 0; j < D; j++) {
        grads.W1[row + j] += dz1 * x[j];
      }
    }

    return loss;
  }

  ablateHiddenUnits(unitIndices) {
    const clone = new NeuralNoemePolicy({
      seed: 1,
      inputDim: this.inputDim,
      hiddenDim: this.hiddenDim,
      numActions: this.numActions,
    });
    for (const k of this.paramNames()) clone.params[k].set(this.params[k]);
    clone.ablatedUnits = new Set(unitIndices);
    return clone;
  }
}

/**
 * Verify exact analytical backpropagation gradients against central finite differences
 * across every single parameter tensor.
 */
export function verifyNeuralGradientsFiniteDiff(
  model,
  sample,
  { mode = "counterfactual", valueWeight = 0.35, h = 1e-6 } = {},
) {
  const x = sample.x instanceof Float64Array ? sample.x : transitionToVector(sample);
  const actionIdx = sample.actionIdx ?? NOEME_INDEX[sample.noeme];
  const credit = sample.credit ?? 0.8;

  const grads = model.zeroGrads();
  model.backwardSample(x, actionIdx, credit, grads, { mode, valueWeight });

  const lossOnly = () => {
    const tmp = model.zeroGrads();
    return model.backwardSample(x, actionIdx, credit, tmp, { mode, valueWeight });
  };

  let maxAbsErr = 0;
  let checkedParams = 0;
  for (const name of model.paramNames()) {
    const p = model.params[name];
    const g = grads[name];
    for (let i = 0; i < p.length; i++) {
      const orig = p[i];
      p[i] = orig + h;
      const lp = lossOnly();
      p[i] = orig - h;
      const lm = lossOnly();
      p[i] = orig;
      const fd = (lp - lm) / (2 * h);
      const err = Math.abs(g[i] - fd);
      if (err > maxAbsErr) maxAbsErr = err;
      checkedParams++;
    }
  }
  return { maxAbsErr, checkedParams, mode, ok: maxAbsErr < 1e-7 };
}

/**
 * Train `NeuralNoemePolicy` with AdamW on mined struggle transitions.
 */
export function trainNeuralNoemePolicy(
  transitions,
  {
    mode = "counterfactual",
    epochs = 90,
    lr = 0.025,
    weightDecay = 1e-3,
    valueWeight = 0.35,
    seed = 108,
  } = {},
) {
  const model = new NeuralNoemePolicy({ seed });
  const data = transitions.map((t) => ({
    x: transitionToVector(t),
    actionIdx: NOEME_INDEX[t.noeme],
    credit: t.credit,
  }));

  const m = model.zeroGrads();
  const v = model.zeroGrads();
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  let step = 0;
  let initialLoss = 0;
  let finalLoss = 0;

  for (let ep = 0; ep < epochs; ep++) {
    const grads = model.zeroGrads();
    let totalLoss = 0;
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      totalLoss += model.backwardSample(d.x, d.actionIdx, d.credit, grads, { mode, valueWeight });
    }
    const invN = 1 / Math.max(1, data.length);
    const meanLoss = totalLoss * invN;
    if (ep === 0) initialLoss = meanLoss;
    finalLoss = meanLoss;

    step++;
    const b1c = 1 - Math.pow(beta1, step);
    const b2c = 1 - Math.pow(beta2, step);
    for (const name of model.paramNames()) {
      const p = model.params[name];
      const g = grads[name];
      const mn = m[name];
      const vn = v[name];
      for (let i = 0; i < p.length; i++) {
        const gi = g[i] * invN;
        mn[i] = beta1 * mn[i] + (1 - beta1) * gi;
        vn[i] = beta2 * vn[i] + (1 - beta2) * gi * gi;
        const mHat = mn[i] / b1c;
        const vHat = vn[i] / b2c;
        p[i] = p[i] * (1 - lr * weightDecay) - lr * (mHat / (Math.sqrt(vHat) + eps));
      }
    }
  }

  return {
    model,
    mode,
    epochs,
    initialLoss: Number(initialLoss.toFixed(6)),
    finalLoss: Number(finalLoss.toFixed(6)),
    trainCount: data.length,
  };
}
