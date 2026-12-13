/**
 * src/avian_syrinx_mindlin.mjs — Zero-Weight Physical Songbird Synthesizer
 *   Based on Gabriel B. Mindlin, Ana Amador, Rodrigo Laje & Neville Fletcher's Bio-Acoustic Models:
 *     1. Bipartite Syringeal Labia (Left Bronchus = Low Voice, Right Bronchus = High Voice):
 *        Bogdanov-Takens / SNIC Normal-Form Nonlinear ODE (Amador et al. 2013 / Mindlin 2017 Chaos Eq. 6):
 *          dx/dt = y
 *          dy/dt = +alpha(t)*gamma^2 + beta(t)*gamma^2*x - gamma^2*x^3 - gamma*x^2*y + gamma^2*x^2 - gamma*x*y
 *        integrated via 4th-order Runge-Kutta (RK4) at 4x oversampling (96 kHz internal, 24 kHz audio).
 *     2. Power-Normalized Orthogonal Tracheal Waveguide (12 cells, ~1.5 kHz & 4.5 kHz resonances,
 *        guaranteed Lyapunov passive V(n+1) <= V(n) + E_in!).
 *     3. Dynamic OEC (Oropharyngeal-Esophageal Cavity) Tunable Helmholtz Resonator + Beak Gape Radiation
 *        tracking F0 across 1.2 - 7.5 kHz (Fletcher, Riede & Suthers 2006; Riede et al. 2025 J. Exp. Biol.).
 */

import { runPowerNormalizedVocalTraxWithProof } from "./formal_dsp_proofs.mjs";

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Evaluates 1 RK4 step of Mindlin's Bogdanov-Takens / SNIC syringeal labium ODE:
 *   dx/dt = y
 *   dy/dt = +alpha * g^2 + beta * g^2 * x - g^2 * x^3 - g * x^2 * y + g^2 * x^2 - g * x * y
 * Sign convention (verified numerically): the oscillatory region of this form is alpha < 0 AND beta < 0
 * (alpha ~ -0.05..-0.5, beta ~ -0.2..-1 gives 1.7-4.9 kHz whistles; beta -> 0^- approaches the SNIC / low-pitch pulse regime).
 * The previous '-alpha ... -beta' form never left its fixed point for the alpha < 0, beta < 0 scores below (silent songbird).
 * Note: For alpha < 0 (positive air-sac pressure above phonation threshold!), limit-cycle self-oscillation
 * emerges spontaneously via SNIC (low beta -> harmonic-rich zebra-finch pulses) or Hopf (high beta -> tonal canary whistle)!
 */
export function stepMindlinLabiumRk4(state, alpha, beta, gamma, dt) {
  const g = gamma;
  const g2 = g * g;

  const accel = (x, y) => {
    const xc = clamp(x, -2.5, 2.5);
    const yc = clamp(y, -4.0 * g, 4.0 * g);
    return alpha * g2 + beta * g2 * xc - g2 * xc * xc * xc - g * xc * xc * yc + g2 * xc * xc - g * xc * yc;
  };

  const x0 = state[0], y0 = state[1];
  const k1x = y0;
  const k1y = accel(x0, y0);

  const x1 = x0 + 0.5 * dt * k1x, y1 = y0 + 0.5 * dt * k1y;
  const k2x = y1;
  const k2y = accel(x1, y1);

  const x2 = x0 + 0.5 * dt * k2x, y2 = y0 + 0.5 * dt * k2y;
  const k3x = y2;
  const k3y = accel(x2, y2);

  const x3 = x0 + dt * k3x, y3 = y0 + dt * k3y;
  const k4x = y3;
  const k4y = accel(x3, y3);

  state[0] = clamp(x0 + (dt / 6.0) * (k1x + 2.0 * k2x + 2.0 * k3x + k4x), -2.5, 2.5);
  state[1] = clamp(y0 + (dt / 6.0) * (k1y + 2.0 * k2y + 2.0 * k3y + k4y), -4.0 * g, 4.0 * g);
}

/**
 * Generates physiological air-sac pressure alpha(t), left/right labial tensions betaL(t)/betaR(t),
 * and OEC Helmholtz resonance frequency fOec(t) for 4 iconic bird species!
 */
export function buildBirdMotorGestureScore(species = "canary", durationSec = 1.6, sr = 24000) {
  const N = Math.max(256, Math.round(durationSec * sr));
  const alphaL = new Float64Array(N);
  const betaL = new Float64Array(N);
  const alphaR = new Float64Array(N);
  const betaR = new Float64Array(N);
  const oecHz = new Float64Array(N);
  let gammaL = 23500.0;
  let gammaR = 31000.0;

  for (let n = 0; n < N; n++) {
    const t = n / sr;
    if (species === "canary") {
      // Canary phrase: rapid 18 Hz trill -> sweeping high tonal whistles with OEC F0 tracking!
      gammaL = 25000.0; gammaR = 34000.0;
      if (t < 0.65) {
        const syllPhase = (t * 17.0) % 1.0;
        const active = syllPhase < 0.74;
        const env = active ? Math.sin((Math.PI * syllPhase) / 0.74) : 0.0;
        alphaL[n] = active ? -0.02 - 0.11 * env : 0.04; // Air-sac burst (<0 oscillates, >0 silent)
        betaL[n] = -0.18 - 0.32 * (1.0 - syllPhase);    // Rapid downward frequency sweep per trill syllable
        alphaR[n] = 0.05; // Left side dominant during low trill
        betaR[n] = -0.20;
        oecHz[n] = 2100.0 + 1100.0 * (1.0 - syllPhase);
      } else {
        const u = (t - 0.65) / Math.max(0.1, durationSec - 0.65);
        const phraseNum = Math.floor(u * 4.0);
        const sub = (u * 4.0) % 1.0;
        const active = sub < 0.84;
        const env = active ? Math.sin((Math.PI * sub) / 0.84) : 0.0;
        alphaL[n] = 0.05;
        alphaR[n] = active ? -0.02 - 0.13 * env : 0.05; // Switch to high right bronchus!
        const sweep = phraseNum % 2 === 0 ? sub : (1.0 - sub);
        betaR[n] = -0.22 - 0.58 * sweep;
        oecHz[n] = 3100.0 + 2200.0 * sweep;
      }
    } else if (species === "nightingale") {
      // Nightingale / Bush-warbler ("ホーホケキョ"-like sustained whistle -> liquid rapid warble!)
      gammaL = 22000.0; gammaR = 30000.0;
      if (t < 0.55) {
        const env = Math.sin((Math.PI * t) / 0.55);
        alphaL[n] = -0.015 - 0.10 * Math.pow(env, 0.5);
        betaL[n] = -0.28 - 0.04 * Math.sin(2.0 * Math.PI * 6.5 * t);
        alphaR[n] = 0.05;
        betaR[n] = -0.25;
        oecHz[n] = 2150.0;
      } else {
        const u = t - 0.55;
        const cyc = (u * 9.5) % 1.0;
        const active = cyc < 0.78;
        alphaL[n] = 0.05;
        alphaR[n] = active ? -0.02 - 0.13 * Math.sin((Math.PI * cyc) / 0.78) : 0.05;
        betaR[n] = -0.16 - 0.65 * Math.pow(cyc, 0.7);
        oecHz[n] = 2600.0 + 2600.0 * Math.pow(cyc, 0.7);
      }
    } else if (species === "zebra_finch") {
      // Zebra finch: operates very close to the SNIC bifurcation (small |beta|) -> dense harmonic stacks!
      gammaL = 17500.0; gammaR = 24000.0;
      const motifT = t % 0.52;
      const idx = Math.floor(motifT / 0.13);
      const local = (motifT % 0.13) / 0.13;
      const active = local < 0.78;
      const betas = [-0.045, -0.095, -0.032, -0.16]; // Near-SNIC low-pitch harmonic stacks + sharp downsweep
      alphaL[n] = active ? -0.018 - 0.085 * Math.sin((Math.PI * local) / 0.78) : 0.04;
      betaL[n] = betas[idx % 4] * (idx === 3 ? (1.8 - 1.2 * local) : 1.0);
      alphaR[n] = 0.05;
      betaR[n] = -0.10;
      oecHz[n] = 1600.0 + 1800.0 * (idx * 0.25 + 0.2 * (1.0 - local));
    } else {
      // Biphonic Two-Voice Songbird (Brown Thrasher / Cowbird): Left bronchus rises while Right bronchus falls SIMULTANEOUSLY!
      gammaL = 21500.0; gammaR = 29500.0;
      const seg = (t * 3.2) % 1.0;
      const active = seg < 0.86;
      const env = active ? Math.sin((Math.PI * seg) / 0.86) : 0.0;
      alphaL[n] = active ? -0.02 - 0.10 * env : 0.05;
      alphaR[n] = active ? -0.02 - 0.10 * env : 0.05;
      betaL[n] = -0.14 - 0.48 * seg;         // Left bronchus sweeps UP in pitch
      betaR[n] = -0.64 + 0.46 * seg;         // Right bronchus sweeps DOWN in pitch simultaneously!
      oecHz[n] = 2800.0 + 900.0 * Math.sin(2.0 * Math.PI * seg);
    }
  }

  return { species, sr, durationSec, alphaL, betaL, alphaR, betaR, oecHz, gammaL, gammaR };
}

/**
 * Synthesizes complete physical birdsong with Bipartite RK4 Labia + Power-Normalized Trachea + OEC Helmholtz Filter!
 */
export function synthesizeMindlinBirdsong(opts = {}) {
  const sr = opts.sr ?? 24000;
  const species = opts.species ?? "canary";
  const durationSec = opts.durationSec ?? 1.6;
  const score = buildBirdMotorGestureScore(species, durationSec, sr);
  const N = score.alphaL.length;

  // 1. Integrate Left & Right bronchial syringeal labia at 4x internal oversampling (96 kHz) for crisp high-F0 accuracy
  const subSteps = 4;
  const dt = 1.0 / (sr * subSteps);
  const stateL = new Float64Array([0.01, 0.0]);
  const stateR = new Float64Array([0.01, 0.0]);
  const syringealFlow = new Float64Array(N);

  // Warm-up: let both labia settle onto their limit cycle at the first score frame BEFORE recording. Starting from
  // the arbitrary rest state [0.01, 0] produces a ~0.4 ms start-up burst ~7x taller than the steady song, and the
  // peak normaliser below then scaled the whole song down by ~37 dB (RMS 0.0126 on a 0.88-peak signal).
  const warmSteps = Math.round(0.03 * sr * subSteps);
  for (let w = 0; w < warmSteps; w++) {
    stepMindlinLabiumRk4(stateL, score.alphaL[0], score.betaL[0], score.gammaL, dt);
    stepMindlinLabiumRk4(stateR, score.alphaR[0], score.betaR[0], score.gammaR, dt);
  }

  for (let n = 0; n < N; n++) {
    const aL = score.alphaL[n], bL = score.betaL[n];
    const aR = score.alphaR[n], bR = score.betaR[n];
    let vSum = 0.0;
    for (let s = 0; s < subSteps; s++) {
      stepMindlinLabiumRk4(stateL, aL, bL, score.gammaL, dt);
      stepMindlinLabiumRk4(stateR, aR, bR, score.gammaR, dt);
      vSum += (stateL[1] / score.gammaL) + (stateR[1] / score.gammaR);
    }
    syringealFlow[n] = vSum / subSteps;
  }

  // 2. Pass through 12-cell Power-Normalized Orthogonal Tracheal Waveguide (with Lyapunov Passivity Certificate!)
  const { samples: trachealOut, certificate: tracheaPassivity } = runPowerNormalizedVocalTraxWithProof(
    syringealFlow,
    (n) => {
      // Subtle syringeal-tracheal neck modulation coupled to OEC expansion
      const oecNorm = clamp((score.oecHz[n] - 1500.0) / 4000.0, 0.0, 1.0);
      return Float64Array.from({ length: 12 }, (_, i) => (i < 9 ? 0.45 : 0.55 + 0.65 * oecNorm));
    },
    { numCells: 12, damping: 0.994, glottisRefl: 0.65, lipRefl: -0.78 }
  );

  // 3. Dynamic OEC (Oropharyngeal-Esophageal Cavity) Tunable Helmholtz Resonator + Beak Gape High-Pass Radiation
  const out = new Float64Array(N);
  let oecY1 = 0.0, oecY2 = 0.0;
  let prevTrach = 0.0;
  let peak = 1e-6;

  for (let n = 0; n < N; n++) {
    const fOec = clamp(score.oecHz[n], 900.0, 0.43 * sr);
    const bwOec = 260.0 + 0.08 * fOec;
    const r = Math.min(0.985, Math.exp((-Math.PI * bwOec) / sr));
    const a1 = 2.0 * r * Math.cos((2.0 * Math.PI * fOec) / sr);
    const a2 = -r * r;

    // Beak radiation 1st-difference + OEC resonance boost
    const beakRad = trachealOut[n] - 0.88 * prevTrach;
    prevTrach = trachealOut[n];

    const y = (1.0 - r) * beakRad + a1 * oecY1 + a2 * oecY2;
    oecY2 = oecY1;
    oecY1 = y;

    const s = 0.35 * beakRad + 0.65 * y;
    out[n] = s;
    if (Math.abs(s) > peak) peak = Math.abs(s);
  }

  const scale = 0.88 / peak;
  for (let n = 0; n < N; n++) out[n] *= scale;

  return {
    species,
    sr,
    durationSec,
    samples: out,
    syringealFlow,
    tracheaPassivity,
  };
}
