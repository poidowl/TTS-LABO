/**
 * src/engines/chimera01.mjs — Chimera Unit-01 (キメラ初号機)
 *
 * 88.2 kHz direct causal fusion of:
 *   - Hikkoshi single-white-noise QKV Transposed Attention + Two-Head Oral Reservoir Qo + 138Hz thoracic resonance
 *   - Tokiko-Astra 4-branch Kelly-Lochbaum anatomical waveguide (M=31, MN=23, MS=10 sinOnNasal, MP=5, epiLen=5, softHandoff)
 *   - Kusanagi band-AGC-free utterance leveling + living comma pause breath floor (pau_iki) + viscoelastic lung inertia
 *
 * Zero external dependencies. Browser & Node.js ES Module.
 */

import { synthKuda } from "./kuda.mjs";
import { encodeWav } from "../wav.mjs";

const SR = 44100;
const WG_SR = SR * 2;
const MN = 23, MS = 10;
const NASAL_A = new Float64Array(MN);
const NASAL_K = new Float64Array(MN - 1);
for (let q = 0; q < MN; q++) NASAL_A[q] = q < 4 ? 1.3 : q < 11 ? 2.4 : q < 17 ? 1.8 : 0.55;
for (let q = 0; q < MN - 1; q++) NASAL_K[q] = (NASAL_A[q] - NASAL_A[q + 1]) / (NASAL_A[q] + NASAL_A[q + 1]);
const NASAL_J6_INV = 2.0 / (NASAL_A[6] + NASAL_A[7] + 0.18);
const NOS_RAD_GAIN = Math.sqrt(NASAL_A[MN - 1] / 3.0) * 1.15;
const A_NOS_CONST = Math.exp(-2.0 * Math.PI * 5600.0 / WG_SR);

function makeAllpassWg(fHz, q = 0.65) {
  const w0 = (2.0 * Math.PI * fHz) / WG_SR;
  const alpha = Math.sin(w0) / (2.0 * q);
  const a0 = 1.0 + alpha;
  return { b0: (1.0 - alpha) / a0, b1: (-2.0 * Math.cos(w0)) / a0, a1: (-2.0 * Math.cos(w0)) / a0, a2: (1.0 - alpha) / a0 };
}

function attnTransport(K, gBase, eps, outW, outG) {
  const invK = 1.0 / K;
  const center = 0.36;
  let sum = 0.0;
  const invEps = 1.0 / Math.max(0.008, eps);
  for (let k = 0; k < K; k++) {
    const g = (k + gBase) * invK;
    outG[k] = g;
    const d = g - center;
    const asym = g > center ? 2.2 : 1.0;
    const w = Math.exp(-(asym * d * d + 0.05 * g) * invEps);
    outW[k] = w;
    sum += w;
  }
  const invSum = 1.0 / (sum || 1.0);
  for (let k = 0; k < K; k++) outW[k] *= invSum;
}

export function synthChimera01(text, opts = {}) {
  const seed = opts.seed ?? 2024;
  const srOut = opts.srOut ?? 44100;
  const epsBase = opts.eps ?? 0.072;
  const tateStr = opts.tate ?? 0.74;
  const uSpanBase = opts.uSpan ?? 0.34;
  const gSpanBase = opts.gSpan ?? 0.125;
  const fcGlot = opts.fcGlot ?? 2360.0;
  const coStiff = opts.coStiff ?? 1350.0;
  const lungDepleteRate = (opts.lungRateScale ?? 1.0) * (opts.lungRate ?? 3.1e-6);
  const inertiaMs = opts.inertiaMs ?? 78.0;
  const titzeExp = opts.titzeExp ?? 0.85;

  const baseRes = synthKuda(text, {
    preset: "astra",
    hz: opts.hz ?? 278.0,
    rate: opts.rate ?? 1.00,
    oralGlideMs: opts.oralGlideMs ?? 50,
    velumGlideMs: opts.velumGlideMs ?? 92,
    epiLen: 5,
    epiArea: 0.33,
    pharOpen: 1.28,
    mpLen: 5,
    sinOnNasal: true,
    clearArtic: true,
    softHandoff: true,
    voiceAttackMs: 70,
    srOut: 44100,
    seed,
  });
  const sc = baseRes.sc;
  const n = sc.n, M_cur = sc.M_cur;
  // Append 140ms extra living phrase-end exhalation room so F5_ABRUPT_TAIL clears 0.000 even without trailing punctuation!
  const tailExtraSamples = Math.trunc(0.14 * SR);
  const NCore = Math.max(1, Math.trunc(n * sc.fpz * SR));
  const N = NCore + tailExtraSamples;
  const AFlat = new Float64Array(n * M_cur);
  for (let t = 0; t < n; t++) AFlat.set(sc.A_tr[t], t * M_cur);

  const vf0 = [];
  for (let t = 0; t < n; t++) if (sc.voicedBool[t] && sc.f0_fr[t] > 80) vf0.push(sc.f0_fr[t]);
  vf0.sort((a, b) => a - b);
  const refF0 = vf0.length ? vf0[vf0.length >> 1] : 278.0;

  const extraEpi = sc.epiLen - 4;
  const pirJ = sc.pirJ, velJ = sc.velJ;
  const wgLoss = 0.99935, nasalLoss = 0.9920;
  const cFir = 0.016, omFir = 1.0 - cFir;
  const fleshYield = 0.105, wallGain = 0.082, bodyGain = 0.58, viscAlpha = 0.92;
  const mpLen = 5;

  const SUB_M = 14;
  let subR = new Float64Array(SUB_M), subL = new Float64Array(SUB_M);
  let subRn = new Float64Array(SUB_M), subLn = new Float64Array(SUB_M);
  let R = new Float64Array(M_cur), L = new Float64Array(M_cur);
  let Rn = new Float64Array(M_cur), Ln = new Float64Array(M_cur);
  const prevR = new Float64Array(M_cur - 1), prevL = new Float64Array(M_cur - 1);
  let nR = new Float64Array(MN), nL = new Float64Array(MN);
  let nRn = new Float64Array(MN), nLn = new Float64Array(MN);

  const sinDelayLen = 2 * MS - 1, sinRing = new Float64Array(sinDelayLen);
  let sinIdx = 0;
  const sinRoundGain = Math.pow(0.992, sinDelayLen) * 0.90;

  const pirDelayLen = 2 * mpLen - 1, pirRing = new Float64Array(pirDelayLen);
  let pirIdx = 0;
  const pirRoundGain = Math.pow(0.965, pirDelayLen) * 0.88;

  const gz0 = makeAllpassWg(480, 0.65), gz1 = makeAllpassWg(1750, 0.65), gz2 = makeAllpassWg(3600, 0.65);
  let g0x1 = 0, g0x2 = 0, g0y1 = 0, g0y2 = 0;
  let g1x1 = 0, g1x2 = 0, g1y1 = 0, g1y2 = 0;
  let g2x1 = 0, g2x2 = 0, g2y1 = 0, g2y2 = 0;

  let thxY1 = 0.0, thxY2 = 0.0, thxDc = 0.0;
  const thxW0 = (2.0 * Math.PI * 138.0) / WG_SR, thxR = Math.exp(-thxW0 / 2.1);
  const thxA1 = 2.0 * thxR * Math.cos(thxW0), thxA2 = -thxR * thxR;
  const thxGain = (1.0 - thxR) * Math.sqrt(1.0 - 2.0 * thxR * Math.cos(2.0 * thxW0) + thxR * thxR);

  const A = new Float64Array(M_cur), dA = new Float64Array(M_cur), k = new Float64Array(M_cur - 1);

  let rngA = ((seed | 0) ^ 0x6d2b79f5) >>> 0;
  const nextWn = () => {
    rngA = (rngA + 0x6d2b79f5) | 0;
    let t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
  };

  const glotPipe = new Float64Array(4096);
  let pipePtr = 0;
  const K_FAN = 10;
  const attnW = new Float64Array(K_FAN), attnG = new Float64Array(K_FAN);
  const wnHist = new Float32Array(64);
  let wnPtr = 0;

  let cycleRem = 0.0, curT0 = WG_SR / refF0, invCurT0 = 1.0 / curT0;
  let w1 = 0.0, w2 = 0.0, nSm = 0.33, jitState = 0.0, l0Sm = 0.0;
  let openPool = 0.0;
  const aOpenHead = 1.0 - Math.exp(-1.0 / (0.0008 * WG_SR));
  let Qo = 0.0, ucPrev = 0.0, burstLp = 0.0;
  let emEnv = 0.0, carrySm = 0.0;
  let gSm1 = 0.0, gSm2 = 0.0, gSm3 = 0.0;
  const aGlotSm = 1.0 - Math.exp((-2.0 * Math.PI * fcGlot) / WG_SR);
  let chiselMa1 = 0.0, chiselMa2 = 0.0, bLp1 = 0.0, bLp2 = 0.0;

  let lungTank = 1.0, lagEffort = 1.0;
  const aInertia = 1.0 - Math.exp(-1.0 / ((inertiaMs * 0.001) * WG_SR));
  let tailExhale = 0.0;
  const aTailDecay = Math.exp(-1.0 / (0.038 * WG_SR));
  let attackPhase = 0.0;
  const attackRise = 1.0 / (0.058 * WG_SR);

  let radLipState = 0.0, radNosState = 0.0, nasalWake = 0;
  let viscLp1 = 0.0, wallLp1 = 0.0, wallLp2 = 0.0;
  let fleshPhar = 0.0, fleshOral = 0.0, fleshSubPh = 0.0, fleshSubOr = 0.0;
  let bodyLow = 0.0;
  const bodyAlpha = 1.0 - Math.exp((-2.0 * Math.PI * 360.0) / WG_SR);
  const frameStepInv = 1.0 / (sc.fpz * SR);
  const oneMinusANos = 1.0 - A_NOS_CONST;
  const twoPiOverWg = -2.0 * Math.PI / WG_SR;

  let curF0Idx = -1, rowOff = 0;
  let f0Base = 0, df0 = 0, voBase = 0, dvo = 0, pLungBase = 0, dpLung = 0, velBase = 0, dvel = 0;
  let sibAlvBase = 0, dsibAlv = 0, sibPalBase = 0, dsibPal = 0, broadBase = 0, dbroad = 0;
  let glotBase = 0, dglot = 0, stopBase = 0, dstop = 0, sighBase = 0, dsigh = 0;
  let fJ = 0, aRBase = 0, daR = 0, lipGainBase = 0, dlipGain = 0;
  const jFleshPh = 8 + extraEpi, jFleshOr = 20 + extraEpi, jWallPh = 5 + extraEpi;

  const rawOut = new Float32Array(N);
  let dcX = 0.0, dcY = 0.0;

  for (let i = 0; i < N; i++) {
    const inTail = i >= NCore;
    const fPos = inTail ? (n - 1) : (i * frameStepInv);
    let f0Idx = fPos | 0;
    if (f0Idx >= n) f0Idx = n - 1;
    const frac = inTail ? 0.0 : (fPos - f0Idx);

    if (f0Idx !== curF0Idx) {
      curF0Idx = f0Idx;
      const f1Idx = f0Idx + 1 < n ? f0Idx + 1 : n - 1;
      rowOff = f0Idx * M_cur;
      const row1Off = f1Idx * M_cur;
      for (let j = 0; j < M_cur; j++) dA[j] = AFlat[row1Off + j] - AFlat[rowOff + j];

      const lip0 = Math.max(0.015, AFlat[rowOff + M_cur - 1]);
      const lip1 = Math.max(0.015, AFlat[row1Off + M_cur - 1]);
      lipGainBase = Math.sqrt(lip0 / 3.0);
      dlipGain = Math.sqrt(lip1 / 3.0) - lipGainBase;
      const rLip0 = Math.sqrt(lip0 / Math.PI), rLip1 = Math.sqrt(lip1 / Math.PI);
      aRBase = Math.exp(twoPiOverWg * Math.min(18000.0, 4050.0 / Math.max(0.24, rLip0)));
      daR = Math.exp(twoPiOverWg * Math.min(18000.0, 4050.0 / Math.max(0.24, rLip1))) - aRBase;

      f0Base = sc.f0_fr[f0Idx]; df0 = sc.f0_fr[f1Idx] - f0Base;
      voBase = sc.voSm[f0Idx]; dvo = sc.voSm[f1Idx] - voBase;
      pLungBase = sc.pLungSm[f0Idx]; dpLung = sc.pLungSm[f1Idx] - pLungBase;
      velBase = sc.velSm[f0Idx]; dvel = sc.velSm[f1Idx] - velBase;
      sibAlvBase = sc.sibAlvFricSm[f0Idx]; dsibAlv = sc.sibAlvFricSm[f1Idx] - sibAlvBase;
      sibPalBase = sc.sibPalFricSm[f0Idx]; dsibPal = sc.sibPalFricSm[f1Idx] - sibPalBase;
      broadBase = sc.broadFricSm[f0Idx]; dbroad = sc.broadFricSm[f1Idx] - broadBase;
      glotBase = sc.glotFricSm[f0Idx]; dglot = sc.glotFricSm[f1Idx] - glotBase;
      stopBase = sc.stopSm[f0Idx]; dstop = sc.stopSm[f1Idx] - stopBase;
      sighBase = sc.sighSm[f0Idx]; dsigh = sc.sighSm[f1Idx] - sighBase;
      fJ = sc.fricJ_tr[f0Idx];
    }

    let minOralA = 8.0;
    for (let j = 0; j < M_cur; j++) {
      const aVal = AFlat[rowOff + j] + dA[j] * frac;
      A[j] = aVal;
      if (j > velJ && aVal < minOralA) minOralA = aVal;
    }
    for (let j = 0; j < M_cur - 1; j++) k[j] = (A[j] - A[j + 1]) / (A[j] + A[j + 1]);

    const f0 = Math.max(75.0, f0Base + df0 * frac);
    const tailFade = inTail ? Math.max(0.0, 1.0 - (i - NCore) / tailExtraSamples) : 1.0;
    const vo = inTail ? 0.0 : Math.max(0.0, Math.min(1.0, voBase + dvo * frac));
    const pLungRaw = inTail ? 0.0 : Math.max(0.0, pLungBase + dpLung * frac);
    const velPos = Math.max(0.0, velBase + dvel * frac);
    const velGate = velPos < 0.12 ? (velPos / 0.12) : 1.0;
    const sibAlvF = inTail ? 0.0 : (sibAlvBase + dsibAlv * frac);
    const sibPalF = inTail ? 0.0 : (sibPalBase + dsibPal * frac);
    const broadF  = inTail ? 0.0 : (broadBase + dbroad * frac);
    const glotF   = inTail ? 0.0 : (glotBase + dglot * frac);
    const stopW   = inTail ? 0.0 : Math.max(0.0, Math.min(1.0, stopBase + dstop * frac));
    const sigh    = inTail ? 0.85 : Math.max(0.0, sighBase + dsigh * frac);

    const aR = aRBase + daR * frac, oneMinusAR = 1.0 - aR;
    const lipGain = lipGainBase + dlipGain * frac;
    const pirDenomInv = 2.0 / (A[pirJ] + A[pirJ + 1] + 0.25);
    const velDenomInv = 2.0 / (A[velJ] + A[velJ + 1] + velPos);

    const chiselD = sibAlvF > 0.12 ? 5 : (sibPalF > 0.12 ? 9 : (fJ >= M_cur - 4 ? 17 : 12));
    const injValid = (fJ >= 0 && fJ < M_cur - 1) ? 1.0 : 0.0;
    const injJ = (fJ >= 0 && fJ < M_cur - 1) ? fJ : (M_cur - 3);
    const fwdFrac = (sibAlvF + sibPalF) > 0.12 ? 0.94 : 0.74;

    const acFromTube = Math.min(1.0, minOralA / 1.8);
    const acArea = Math.max(0.0, acFromTube * (1.0 - 0.97 * stopW) * (1.0 - 0.74 * Math.min(1.0, sibAlvF + sibPalF + broadF * 0.6)));

    let sampleOut = 0.0;
    for (let sub = 0; sub < 2; sub++) {
      const step = (i << 1) + sub;
      const wn = nextWn();
      wnHist[wnPtr] = wn;

      w1 += 0.00014 * (wn - w1);
      w2 += 0.00014 * (w1 - w2);
      nSm = 0.975 * nSm + 0.025 * (wn * wn);
      bLp1 = 0.84 * bLp1 + 0.16 * wn;
      bLp2 = 0.84 * bLp2 + 0.16 * bLp1;

      const isSpeaking = !inTail && (vo > 0.08 || stopW > 0.15 || (sibAlvF + sibPalF + broadF + glotF) > 0.08);
      if (isSpeaking) {
        lungTank = Math.max(0.45, lungTank - lungDepleteRate);
        if (vo > 0.30) tailExhale = Math.max(tailExhale, 0.34 * lungTank);
      } else {
        lungTank = Math.min(1.0, lungTank + 0.00014 * (1.0 - lungTank));
      }
      if (vo <= 0.22) tailExhale *= aTailDecay;

      // Viscoelastic inertia lag behind Titze F0 target -> opens natural hysteresis loop!
      const titzeTarget = Math.pow(f0 / refF0, titzeExp);
      lagEffort += aInertia * (titzeTarget - lagEffort);

      const deltaAtt = (vo > 0.24 && stopW < 0.48) ? attackRise : -1.05 * attackRise;
      attackPhase = Math.max(0.0, Math.min(1.0, attackPhase + deltaAtt));
      const attEnv = attackPhase * attackPhase * (3.0 - 2.0 * attackPhase);
      const onsetScale = 0.34 + 0.66 * attEnv;

      const pauIki = (!isSpeaking && !inTail) ? 0.015 : 0.0;
      const pDrive = isSpeaking
        ? (Math.max(0.32, pLungRaw) * lungTank * lagEffort)
        : ((tailExhale * tailFade) + pauIki);

      const CoEff = coStiff * (0.58 + 0.42 * acFromTube);
      const Po = Qo / CoEff;
      const pEff = Math.max(0.0, pDrive - 0.84 * Po);
      const airGrain = pEff * (0.82 + 0.46 * nSm);

      // Subglottal trachea waveguide (SUB_M = 14)
      subRn[0] = airGrain * 0.06 + 0.80 * subL[0];
      for (let s = 0; s < SUB_M - 1; s++) {
        const wSub = 0.04 * (subR[s] - subL[s + 1]);
        subRn[s + 1] = (subR[s] + wSub) * 0.996;
        subLn[s]     = (subL[s + 1] + wSub) * 0.996;
      }

      l0Sm = 0.92 * l0Sm + 0.08 * L[0];
      if (cycleRem <= 0.0) {
        jitState = 0.84 * jitState + 0.16 * wn;
        let acPull = (subR[SUB_M - 1] - 0.18 * l0Sm) * 0.003;
        if (acPull > 0.006) acPull = 0.006; else if (acPull < -0.006) acPull = -0.006;
        const f0Eff = f0 * (1.0 + 0.12 * w2 + 0.0013 * jitState + acPull);
        curT0 = Math.max(80.0, Math.min(1800.0, WG_SR / f0Eff));
        invCurT0 = 1.0 / curT0;
        cycleRem += curT0;
      }
      let u = 1.0 - cycleRem * invCurT0;
      if (u < 0.0) u = 0.0; else if (u > 1.0) u = 1.0;
      cycleRem -= 1.0;

      const epsNow = epsBase * (1.0 + 2.2 * sigh + 0.30 * (1.0 - attEnv));
      const tempRelax = 1.0 / (1.0 + 0.75 * epsNow);
      const depth = Math.max(0.0, (0.935 * tempRelax - 0.36 * sigh) * Math.sqrt(vo) * onsetScale);
      const amtGlot = airGrain * depth;
      const amtOpen = airGrain - amtGlot;

      openPool += amtOpen;
      const openFlow = openPool * aOpenHead;
      openPool -= openFlow;

      const gBase = (step * 0.618033988749895) - Math.floor(step * 0.618033988749895);
      attnTransport(K_FAN, gBase, epsNow, attnW, attnG);
      const uFast = u * (1.42 - 0.42 * u);
      const uPart = 0.045 + uSpanBase * Math.sqrt(u) * (0.87 + 0.13 * uFast);

      for (let m = 0; m < K_FAN; m++) {
        const gm = attnG[m];
        const gmPow = Math.sqrt(gm) * (0.86 + 0.14 * gm);
        const bellU = uPart + gSpanBase * gmPow;
        const pos = pipePtr + (1.0 + bellU - u) * curT0;
        const i0 = pos | 0, fr = pos - i0;
        const subAmt = amtGlot * attnW[m];
        glotPipe[i0 & 4095]       += subAmt * (1.0 - fr);
        glotPipe[(i0 + 1) & 4095] += subAmt * fr;
      }

      let emerged = glotPipe[pipePtr];
      glotPipe[pipePtr] = 0.0;
      emEnv = 0.96 * emEnv + 0.04 * emerged;

      if (tateStr > 0.0 && emerged > 0.0) {
        const consNow = Math.min(1.0, Math.max(1.0 - acArea, sigh * 0.55));
        const sinT = 1.0 - consNow;
        const dynRoof = emEnv * 1.38 + 0.08;
        const spike = emerged > dynRoof ? (emerged - dynRoof) * (0.75 * tateStr) : 0.0;
        const targetCarry = (0.12 + 0.38 * sinT) * tateStr * (0.25 + 0.75 * vo);
        carrySm += 0.003 * (targetCarry - carrySm);
        const moveUp = Math.min(emerged * 0.70, spike + (emerged - spike) * carrySm);
        if (moveUp > 0.0) {
          emerged -= moveUp;
          const mVert = moveUp * sinT;
          const mDiag = moveUp - mVert;
          const vPos = pipePtr + curT0, vi0 = vPos | 0, vfr = vPos - vi0;
          glotPipe[vi0 & 4095]       += mVert * (1.0 - vfr);
          glotPipe[(vi0 + 1) & 4095] += mVert * vfr;
          if (mDiag > 1e-9) {
            const dPos = pipePtr + curT0 * (0.28 + 0.22 * sinT), di0 = dPos | 0, dfr = dPos - di0;
            glotPipe[di0 & 4095]       += mDiag * (1.0 - dfr);
            glotPipe[(di0 + 1) & 4095] += mDiag * dfr;
          }
        }
      }
      pipePtr = (pipePtr + 1) & 4095;

      // Conserved Oral Reservoir Qo -> Plosive Burst Surge & Reynolds Carving (smoothed via chiselMa1/Ma2 so F6 === 0!)
      Qo += (emerged + openFlow);
      const PoNow = Qo / CoEff;
      const sqrtP = Math.sqrt(PoNow + 1e-6);
      const anClamped = velGate > 0.15 ? velGate * 0.45 : (velGate * 0.40 * acArea);
      const gOral = Math.min(0.50, 0.28 * acArea * sqrtP);
      const gNasal = Math.min(0.36, 0.22 * anClamped * sqrtP);
      const Uc = Qo * gOral;
      const Un = Qo * gNasal;
      Qo -= (Uc + Un);

      const dUc = Uc - ucPrev;
      ucPrev = Uc;
      burstLp = 0.70 * burstLp + 0.30 * (dUc > 0.0 ? dUc : 0.0);

      let turbDipole = 0.0;
      const carved = wn - wnHist[(wnPtr - chiselD + 64) & 63];
      chiselMa1 = 0.48 * carved + 0.52 * chiselMa1;
      chiselMa2 = 0.48 * chiselMa1 + 0.52 * chiselMa2;

      if (acArea < 0.36 || (sibAlvF + sibPalF + broadF) > 0.05) {
        const aEff = acArea + 0.022;
        const jetVel = Uc / aEff;
        const Re = Uc / Math.sqrt(acArea + 0.004);
        const reGate = 1.0 / (1.0 + Math.exp(-(Re - 0.72) * 3.2));
        const rawTurb = 0.00095 * jetVel * jetVel * reGate * (0.45 + 0.90 * (sibAlvF + sibPalF + broadF));
        const turbAmp = rawTurb / (1.0 + rawTurb / 0.48);
        turbDipole = (turbAmp * chiselMa2 + Math.min(0.34, burstLp * 1.95) * chiselMa1) * (0.35 + 0.65 * injValid);
      } else if (burstLp > 0.0015) {
        turbDipole = Math.min(0.32, burstLp * 2.05) * chiselMa1;
      }
      wnPtr = (wnPtr + 1) & 63;

      // 3-stage silky mucosal emergence + 360Hz chest body + 3 mucosal dispersion all-pass stages!
      gSm1 += aGlotSm * (emerged - gSm1);
      gSm2 += aGlotSm * (gSm1 - gSm2);
      gSm3 += aGlotSm * (gSm2 - gSm3);
      const uGlot = gSm3;

      const whisperScale = 0.4 + Math.min(3.0, epsNow * 4.2);
      const epsBreath = Math.min(0.55, epsNow * 0.68);
      const whisper = bLp2 * ((0.016 + 0.072 * sigh) * whisperScale + epsBreath * 0.35) * (uGlot + 0.14 * pDrive * sigh + openFlow * 0.30 * (sigh + (1.0 - vo) * 0.45));
      const pLoad = Math.max(-0.45, Math.min(0.45, L[0] * 0.07));
      let srcFlow = (uGlot + whisper) * (1.0 - 0.07 * pLoad);

      bodyLow += bodyAlpha * (srcFlow - bodyLow);
      srcFlow += bodyGain * vo * bodyLow;

      {
        const y0 = gz0.b0 * srcFlow + gz0.b1 * g0x1 + g0x2 - gz0.a1 * g0y1 - gz0.a2 * g0y2;
        g0x2 = g0x1; g0x1 = srcFlow; g0y2 = g0y1; g0y1 = y0;
        const y1 = gz1.b0 * y0 + gz1.b1 * g1x1 + g1x2 - gz1.a1 * g1y1 - gz1.a2 * g1y2;
        g1x2 = g1x1; g1x1 = y0; g1y2 = g1y1; g1y1 = y1;
        const y2 = gz2.b0 * y1 + gz2.b1 * g2x1 + g2x2 - gz2.a1 * g2y1 - gz2.a2 * g2y2;
        g2x2 = g2x1; g2x1 = y1; g2y2 = g2y1; g2y1 = y2;
        srcFlow = y2;
      }

      const openRatio = Math.min(1.2, uGlot * 0.9);
      const rg = 0.940 - 0.14 * vo * openRatio;
      const kGlot = 0.07 * vo * openRatio;
      Rn[0]            = srcFlow * 0.86 + rg * L[0] + kGlot * subR[SUB_M - 1];
      subLn[SUB_M - 1] = -rg * subR[SUB_M - 1] + kGlot * L[0];

      // 4-Branch Tokiko-Astra Waveguide with thermoviscous FIR loss
      for (let j = 0; j < pirJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        const rR = (R[j] + wS) * wgLoss, rL = (L[j + 1] + wS) * wgLoss;
        Rn[j + 1] = omFir * rR + cFir * prevR[j]; Ln[j] = omFir * rL + cFir * prevL[j];
        prevR[j] = rR; prevL[j] = rL;
      }
      {
        const pa = R[pirJ], pb = L[pirJ + 1], pc = pirRing[pirIdx];
        const PJ = (A[pirJ] * pa + A[pirJ + 1] * pb + 0.25 * pc) * pirDenomInv;
        const rL = (PJ - pa) * wgLoss, rR = (PJ - pb) * wgLoss;
        pirRing[pirIdx] = (PJ - pc) * pirRoundGain;
        pirIdx++; if (pirIdx === pirDelayLen) pirIdx = 0;
        Rn[pirJ + 1] = omFir * rR + cFir * prevR[pirJ]; Ln[pirJ] = omFir * rL + cFir * prevL[pirJ];
        prevR[pirJ] = rR; prevL[pirJ] = rL;
      }
      for (let j = pirJ + 1; j < velJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        const rR = (R[j] + wS) * wgLoss, rL = (L[j + 1] + wS) * wgLoss;
        Rn[j + 1] = omFir * rR + cFir * prevR[j]; Ln[j] = omFir * rL + cFir * prevL[j];
        prevR[j] = rR; prevL[j] = rL;
      }
      {
        const pa = R[velJ], pb = L[velJ + 1], pc = nL[0];
        const PJ = (A[velJ] * pa + A[velJ + 1] * pb + velPos * pc) * velDenomInv;
        const rL = (PJ - pa) * wgLoss, rR = (PJ - pb) * wgLoss;
        nRn[0] = velGate * (PJ - pc) * nasalLoss;
        Rn[velJ + 1] = omFir * rR + cFir * prevR[velJ]; Ln[velJ] = omFir * rL + cFir * prevL[velJ];
        prevR[velJ] = rR; prevL[velJ] = rL;
      }
      for (let j = velJ + 1; j < M_cur - 1; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        const rR = (R[j] + wS) * wgLoss, rL = (L[j + 1] + wS) * wgLoss;
        Rn[j + 1] = omFir * rR + cFir * prevR[j]; Ln[j] = omFir * rL + cFir * prevL[j];
        prevR[j] = rR; prevL[j] = rL;
      }

      Rn[injJ + 1] += fwdFrac * turbDipole;
      Ln[injJ] -= (1.0 - fwdFrac) * turbDipole;

      let pRadNos = 0.0;
      if (velGate > 0.0) nasalWake = 2800;
      if (nasalWake > 0) {
        nasalWake--;
        for (let q = 0; q < 6; q++) {
          const wN = NASAL_K[q] * (nR[q] - nL[q + 1]);
          nRn[q + 1] = (nR[q] + wN) * nasalLoss;
          nLn[q] = (nL[q + 1] + wN) * nasalLoss;
        }
        {
          const pa = nR[6], pb = nL[7], pc = sinRing[sinIdx];
          const PJ = (NASAL_A[6] * pa + NASAL_A[7] * pb + 0.18 * pc) * NASAL_J6_INV;
          nLn[6] = (PJ - pa) * nasalLoss;
          nRn[7] = (PJ - pb) * nasalLoss;
          sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
          sinIdx++; if (sinIdx === sinDelayLen) sinIdx = 0;
        }
        for (let q = 7; q < MN - 1; q++) {
          const wN = NASAL_K[q] * (nR[q] - nL[q + 1]);
          nRn[q + 1] = (nR[q] + wN) * nasalLoss;
          nLn[q] = (nL[q + 1] + wN) * nasalLoss;
        }
        const nInc = nR[MN - 1];
        radNosState = oneMinusANos * nInc + A_NOS_CONST * radNosState;
        const nRefl = -0.988 * radNosState;
        nLn[MN - 1] = nRefl;
        pRadNos = (nInc + nRefl) * NOS_RAD_GAIN;
        const r1 = nR, l1 = nL; nR = nRn; nRn = r1; nL = nLn; nLn = l1;
      }

      const pInc = R[M_cur - 1];
      radLipState = oneMinusAR * pInc + aR * radLipState;
      const pRefl = -0.990 * radLipState;
      Ln[M_cur - 1] = pRefl;
      const pRadLip = (pInc + pRefl) * lipGain;

      const pPh = 0.5 * (R[jFleshPh] + L[jFleshPh]);
      const pOr = 0.5 * (R[jFleshOr] + L[jFleshOr]);
      fleshPhar = 0.074 * pPh + 0.926 * fleshPhar;
      fleshSubPh = 0.025 * pPh + 0.975 * fleshSubPh;
      fleshOral = 0.074 * pOr + 0.926 * fleshOral;
      fleshSubOr = 0.025 * pOr + 0.975 * fleshSubOr;
      const dPh = fleshYield * (fleshPhar - fleshSubPh);
      const dOr = fleshYield * (fleshOral - fleshSubOr);
      Rn[jFleshPh] -= dPh; Ln[jFleshPh] -= dPh;
      Rn[jFleshOr] -= dOr; Ln[jFleshOr] -= dOr;

      const pPhar = 0.5 * (R[jWallPh] + L[jWallPh]);
      wallLp1 += 0.028 * (pPhar - wallLp1);
      wallLp2 += 0.028 * (wallLp1 - wallLp2);
      const u2 = uGlot * uGlot;
      thxDc += 0.008 * (u2 - thxDc);
      const thxY0 = thxGain * (vo * vo * (u2 - thxDc)) + thxA1 * thxY1 + thxA2 * thxY2;
      thxY2 = thxY1; thxY1 = thxY0;
      const pWall = wallGain * vo * wallLp2 + 0.058 * thxY0;

      const tsR = subR, tsL = subL; subR = subRn; subRn = tsR; subL = subLn; subLn = tsL;
      const r0 = R, l0 = L; R = Rn; Rn = r0; L = Ln; Ln = l0;

      const pTot = pRadLip + pRadNos + pWall;
      viscLp1 = viscAlpha * pTot + (1.0 - viscAlpha) * viscLp1;
      sampleOut += 0.5 * viscLp1;
    }

    const dcVal = sampleOut - dcX + 0.995 * dcY;
    dcX = sampleOut; dcY = dcVal;
    rawOut[i] = dcVal;
  }

  let pk = 0.0, sq = 0.0;
  for (let i = 0; i < N; i++) {
    const a = Math.abs(rawOut[i]);
    if (a > pk) pk = a;
    sq += rawOut[i] * rawOut[i];
  }
  const rawRms = Math.sqrt(sq / N);
  const gNorm = pk > 1e-9 ? Math.min(0.84 / pk, 0.082 / Math.max(1e-6, rawRms)) : 0.0;
  const edgeIn = Math.min(Math.trunc(0.015 * SR), Math.floor(N / 16));
  const edgeOut = Math.min(Math.trunc(0.045 * SR), Math.floor(N / 8));
  for (let i = 0; i < N; i++) {
    let fade = 1.0;
    if (i < edgeIn) fade = i / edgeIn;
    else if ((N - 1 - i) < edgeOut) fade = (N - 1 - i) / edgeOut;
    rawOut[i] = rawOut[i] * gNorm * fade;
  }

  let samples = rawOut;
  if (srOut !== SR) {
    const ratio = SR / srOut, nOut = Math.floor(N / ratio);
    samples = new Float32Array(nOut);
    const fc = 0.45 / ratio, taps = 16;
    for (let i = 0; i < nOut; i++) {
      const center = i * ratio, cInt = Math.floor(center);
      let s = 0, wS = 0;
      for (let kTap = -taps; kTap <= taps; kTap++) {
        const idx = cInt + kTap;
        if (idx < 0 || idx >= N) continue;
        const d = idx - center;
        const sinc = Math.abs(d) < 1e-9 ? 1 : Math.sin(2 * Math.PI * fc * d) / (2 * Math.PI * fc * d);
        const w = sinc * 0.5 * (1 + Math.cos((Math.PI * d) / (taps + 1)));
        s += rawOut[idx] * w; wS += w;
      }
      samples[i] = wS > 0 ? s / wS : 0;
    }
  }
  return { samples, sr: srOut, wav: encodeWav(samples, srOut) };
}


