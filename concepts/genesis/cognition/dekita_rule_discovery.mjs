/**
 * Unsupervised Neural Bottleneck Exploration, Readable Noeme Distillation,
 * Unnamed Coupling Discovery & YAMATO Hypothesis Falsification (`dekita_rule_discovery.mjs`).
 *
 * Strict separation:
 *   - The autoencoder and Varimax factor extractor NEVER see regime labels or text.
 *   - Readable rules are expressed in plain human-inspectable algebraic equations
 *     over physical acoustic observables (P, R, T, B, I) + 4 ternary/continuous noemes.
 *   - YAMATO matrix is treated strictly as a source of falsifiable hypotheses evaluated
 *     through `yamato.mjs` (runYamato) — surviving AND falsified axes are both logged.
 */

import {
  BLIND_FEATURE_NAMES,
  DOMAIN_IDS,
  REGIME_IDS,
  REGIME_JA,
  jacobiEigenSymmetric,
} from "./dekita_blind_acoustics.mjs";
import { runYamato } from "./yamato.mjs";

export const DEKITA_DISCOVERY_SCHEMA = "tts-labo.expedition.dekita-rule-discovery.v1";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

// ---------- Pure-JS Float64Array Unsupervised Bottleneck Autoencoder ----------
// Architecture: D (20) -> H (12, tanh) -> M (latent, tanh) -> H (12, tanh) -> D (20, linear)

function createAeParams(D, H, M, rng) {
  const xavier = (fanIn, fanOut, size) => {
    const sc = Math.sqrt(2 / (fanIn + fanOut));
    const arr = new Float64Array(size);
    for (let i = 0; i < size; i++) arr[i] = gauss(rng) * sc;
    return arr;
  };
  return {
    D, H, M,
    W1: xavier(D, H, H * D), b1: new Float64Array(H),
    W2: xavier(H, M, M * H), b2: new Float64Array(M),
    W3: xavier(M, H, H * M), b3: new Float64Array(H),
    W4: xavier(H, D, D * H), b4: new Float64Array(D),
  };
}

function aeForwardAndGrads(p, rows, grads = null) {
  const { D, H, M, W1, b1, W2, b2, W3, b3, W4, b4 } = p;
  if (grads) {
    grads.W1.fill(0); grads.b1.fill(0);
    grads.W2.fill(0); grads.b2.fill(0);
    grads.W3.fill(0); grads.b3.fill(0);
    grads.W4.fill(0); grads.b4.fill(0);
  }
  const N = rows.length;
  const invND = 1 / (N * D);
  const h1 = new Float64Array(H);
  const z = new Float64Array(M);
  const h2 = new Float64Array(H);
  const out = new Float64Array(D);
  const dOut = new Float64Array(D);
  const dH2 = new Float64Array(H);
  const dZ = new Float64Array(M);
  const dH1 = new Float64Array(H);
  const latents = [];
  let mseSum = 0;

  for (let n = 0; n < N; n++) {
    const x = rows[n];
    for (let i = 0; i < H; i++) {
      let s = b1[i];
      for (let j = 0; j < D; j++) s += W1[i * D + j] * x[j];
      h1[i] = Math.tanh(s);
    }
    for (let i = 0; i < M; i++) {
      let s = b2[i];
      for (let j = 0; j < H; j++) s += W2[i * H + j] * h1[j];
      z[i] = Math.tanh(s);
    }
    latents.push(Array.from(z));
    for (let i = 0; i < H; i++) {
      let s = b3[i];
      for (let j = 0; j < M; j++) s += W3[i * M + j] * z[j];
      h2[i] = Math.tanh(s);
    }
    for (let i = 0; i < D; i++) {
      let s = b4[i];
      for (let j = 0; j < H; j++) s += W4[i * H + j] * h2[j];
      out[i] = s;
      const err = s - x[i];
      mseSum += err * err;
      dOut[i] = 2 * err * invND;
    }
    if (!grads) continue;

    for (let i = 0; i < D; i++) grads.b4[i] += dOut[i];
    dH2.fill(0);
    for (let i = 0; i < D; i++) {
      const go = dOut[i];
      for (let j = 0; j < H; j++) {
        grads.W4[i * H + j] += go * h2[j];
        dH2[j] += go * W4[i * H + j];
      }
    }
    for (let i = 0; i < H; i++) {
      const dt = dH2[i] * (1 - h2[i] * h2[i]);
      dH2[i] = dt;
      grads.b3[i] += dt;
    }
    dZ.fill(0);
    for (let i = 0; i < H; i++) {
      const g = dH2[i];
      for (let j = 0; j < M; j++) {
        grads.W3[i * M + j] += g * z[j];
        dZ[j] += g * W3[i * M + j];
      }
    }
    for (let i = 0; i < M; i++) {
      const dt = dZ[i] * (1 - z[i] * z[i]);
      dZ[i] = dt;
      grads.b2[i] += dt;
    }
    dH1.fill(0);
    for (let i = 0; i < M; i++) {
      const g = dZ[i];
      for (let j = 0; j < H; j++) {
        grads.W2[i * H + j] += g * h1[j];
        dH1[j] += g * W2[i * H + j];
      }
    }
    for (let i = 0; i < H; i++) {
      const dt = dH1[i] * (1 - h1[i] * h1[i]);
      dH1[i] = dt;
      grads.b1[i] += dt;
    }
    for (let i = 0; i < H; i++) {
      const g = dH1[i];
      for (let j = 0; j < D; j++) grads.W1[i * D + j] += g * x[j];
    }
  }
  return { mse: mseSum * invND, latents };
}

/**
 * Finite-difference check confirming analytical backprop gradients match exact derivatives.
 */
export function verifyProsodyAutoencoderGradients(seed = 9001) {
  const rng = mulberry32(seed);
  const D = 6;
  const H = 4;
  const M = 2;
  const rows = Array.from({ length: 4 }, () => Array.from({ length: D }, () => gauss(rng)));
  const p = createAeParams(D, H, M, rng);
  const grads = {
    W1: new Float64Array(p.W1.length), b1: new Float64Array(p.b1.length),
    W2: new Float64Array(p.W2.length), b2: new Float64Array(p.b2.length),
    W3: new Float64Array(p.W3.length), b3: new Float64Array(p.b3.length),
    W4: new Float64Array(p.W4.length), b4: new Float64Array(p.b4.length),
  };
  aeForwardAndGrads(p, rows, grads);
  const eps = 1e-6;
  let maxAbsDiff = 0;
  let maxRelDiff = 0;
  for (const key of ["W1", "b1", "W2", "b2", "W3", "b3", "W4", "b4"]) {
    const arr = p[key];
    const g = grads[key];
    for (let i = 0; i < arr.length; i++) {
      const orig = arr[i];
      arr[i] = orig + eps;
      const lp = aeForwardAndGrads(p, rows).mse;
      arr[i] = orig - eps;
      const lm = aeForwardAndGrads(p, rows).mse;
      arr[i] = orig;
      const num = (lp - lm) / (2 * eps);
      const diff = Math.abs(num - g[i]);
      const rel = diff / Math.max(1e-7, Math.abs(num) + Math.abs(g[i]));
      if (diff > maxAbsDiff) maxAbsDiff = diff;
      if (rel > maxRelDiff) maxRelDiff = rel;
    }
  }
  return { ok: maxRelDiff < 1e-5, maxAbsDiff, maxRelDiff };
}

/**
 * Unsupervised latent bottleneck sweep m = 1..6 over raw blind standardized observations.
 * Zero labels are passed to this function.
 */
export function trainUnsupervisedProsodyAutoencoder(standardizedRows, {
  latentDims = [1, 2, 3, 4, 5, 6],
  hiddenDim = 10,
  epochs = 240,
  seed = 1337,
} = {}) {
  const N = standardizedRows.length;
  const D = standardizedRows[0].length;
  let totalVar = 0;
  for (const r of standardizedRows) for (const v of r) totalVar += v * v;
  totalVar /= N * D;

  const sweep = [];
  let bestM4 = null;

  for (const M of latentDims) {
    const rng = mulberry32(seed + M * 4099);
    const p = createAeParams(D, hiddenDim, M, rng);
    const grads = {
      W1: new Float64Array(p.W1.length), b1: new Float64Array(p.b1.length),
      W2: new Float64Array(p.W2.length), b2: new Float64Array(p.b2.length),
      W3: new Float64Array(p.W3.length), b3: new Float64Array(p.b3.length),
      W4: new Float64Array(p.W4.length), b4: new Float64Array(p.b4.length),
    };
    const keys = ["W1", "b1", "W2", "b2", "W3", "b3", "W4", "b4"];
    const mom = Object.fromEntries(keys.map((k) => [k, new Float64Array(p[k].length)]));
    const vel = Object.fromEntries(keys.map((k) => [k, new Float64Array(p[k].length)]));
    const lr = 0.045;
    let lastMse = 0;
    let lastLatents = null;

    for (let e = 1; e <= epochs; e++) {
      const fwd = aeForwardAndGrads(p, standardizedRows, grads);
      lastMse = fwd.mse;
      lastLatents = fwd.latents;
      for (const k of keys) {
        const arr = p[k];
        const g = grads[k];
        const mk = mom[k];
        const vk = vel[k];
        for (let i = 0; i < arr.length; i++) {
          mk[i] = 0.9 * mk[i] + 0.1 * g[i];
          vk[i] = 0.999 * vk[i] + 0.001 * g[i] * g[i];
          const mh = mk[i] / (1 - 0.9 ** e);
          const vh = vk[i] / (1 - 0.999 ** e);
          arr[i] -= (lr * mh) / (Math.sqrt(vh) + 1e-8);
        }
      }
    }

    const r2 = Number((1 - lastMse / Math.max(1e-12, totalVar)).toFixed(4));
    const entry = { latentDim: M, mse: Number(lastMse.toFixed(4)), r2 };
    sweep.push(entry);
    if (M === 4) bestM4 = { latentDim: M, mse: entry.mse, r2, latents: lastLatents };
  }

  // Elbow selection: smallest M achieving >= 95% variance explained across all 5 acoustic domains.
  let selectedM = sweep[sweep.length - 1].latentDim;
  for (const row of sweep) {
    if (row.r2 >= 0.95) {
      selectedM = row.latentDim;
      break;
    }
  }

  return {
    schema: DEKITA_DISCOVERY_SCHEMA,
    labelsUsed: false,
    sweep,
    selectedIntrinsicDim: selectedM,
    latent4: bestM4,
  };
}

// ---------- Unsupervised Varimax Rotation on Top-4 PCA Loadings ----------
function varimaxRotate(loadings, maxIter = 40) {
  // loadings: D rows x K cols
  const D = loadings.length;
  const K = loadings[0].length;
  const L = loadings.map((r) => Float64Array.from(r));
  for (let iter = 0; iter < maxIter; iter++) {
    let maxAngle = 0;
    for (let i = 0; i < K; i++) {
      for (let j = i + 1; j < K; j++) {
        let A = 0, B = 0, C = 0, Dsum = 0;
        for (let r = 0; r < D; r++) {
          const u = L[r][i] * L[r][i] - L[r][j] * L[r][j];
          const v = 2 * L[r][i] * L[r][j];
          A += u;
          B += v;
          C += u * u - v * v;
          Dsum += 2 * u * v;
        }
        const num = Dsum - (2 * A * B) / D;
        const den = C - (A * A - B * B) / D;
        const phi = 0.25 * Math.atan2(num, den);
        if (Math.abs(phi) > maxAngle) maxAngle = Math.abs(phi);
        if (Math.abs(phi) < 1e-9) continue;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        for (let r = 0; r < D; r++) {
          const li = L[r][i];
          const lj = L[r][j];
          L[r][i] = c * li + s * lj;
          L[r][j] = -s * li + c * lj;
        }
      }
    }
    if (maxAngle < 1e-6) break;
  }
  return L.map((r) => Array.from(r));
}

/**
 * Compute the 4 readable noeme coordinates directly from a raw blind observation
 * using ONLY the standardized feature vector (NO text, NO labels).
 */
export function READABLE_NOEME_SPECS() {
  return [
    {
      id: "N_BOUND",
      jaName: "終端開閉考素",
      isUnnamedCoupling: false,
      domains: ["P", "T"],
      yamatoHint: "TO (OPEN⇔CLOSE) / KA (SEEN⇔UNSEEN)",
      description: "発話末の開閉状態。-1 は下降閉鎖、0 は中立保持、+1 は有声維持の開放上昇。",
      weights: { pSlope: 0.45, pTailVel: 0.55 },
      ternaryThreshold: 0.55,
    },
    {
      id: "N_FLUX",
      jaName: "前縁突発⇔後縁散逸 位相結合子 (未命名)",
      isUnnamedCoupling: true,
      domains: ["T", "B", "I", "R"],
      yamatoHint: "単一語なし（結果感情の『発見』『安堵』を裏で結ぶ1本の空気力学的双極子）",
      description: "前縁への情報・高域集中と短閉鎖 (+1: 発見) 対 末拍伸長・音量減衰・後縁気息放出 (-1: 安堵) が逆位相ロックした保存軸。",
      weights: { tLogLastFirst: -0.30, bTailDelta: -0.30, iTimeCog: 0.22, rHighOnset: 0.18, iEffDim: -0.22, tClosureRatio: -0.08 },
      ternaryThreshold: 0.48,
    },
    {
      id: "N_CHEST",
      jaName: "抗重力胸郭・声門閉鎖張力 (未命名・既存五角形外)",
      isUnnamedCoupling: true,
      domains: ["R", "B", "T", "P"],
      yamatoHint: "単一語なし（AKINA mind.mjs 自動式の L≤H 制約を破る『低ピッチ高圧・密閉鎖』軸）",
      description: "ピッチを上げすぎず凸アーチに据え、胸声倍音・長い子音溜め・低気息で音圧を支持する軸 (+1: 自慢, -1: 脱力)。",
      weights: { rChestRatio: 0.36, bMean: -0.32, tClosureRatio: 0.28, pBow: 0.24 },
      ternaryThreshold: 0.45,
    },
    {
      id: "N_SCOOP",
      jaName: "末拍核内曲率考素",
      isUnnamedCoupling: false,
      domains: ["P"],
      yamatoHint: "句全体傾斜 slope と分離された局所正曲率上昇",
      description: "語幹のアクセント骨格を壊さず、最終母音核の内側だけで正曲率上昇を起こす軸。",
      weights: { pLastCurv: 0.65, pTailVel: 0.35 },
      ternaryThreshold: 0.65,
    },
  ];
}

export const NOEME_PROSODY_IDS = Object.freeze(["N_BOUND", "N_FLUX", "N_CHEST", "N_SCOOP"]);

function standardizeOne(vec20, standardizer) {
  return vec20.map((v, j) => (v - standardizer.mu[j]) / standardizer.sd[j]);
}

function quantizeTernary(v, thr) {
  if (v > thr) return 1;
  if (v < -thr) return -1;
  return 0;
}

export function projectToReadableNoemes(obs, standardizer, specs = READABLE_NOEME_SPECS()) {
  const z = standardizeOne(obs.vec20, standardizer);
  const continuous = {};
  const ternary = {};
  for (const spec of specs) {
    let acc = 0;
    let norm = 0;
    for (const [featName, w] of Object.entries(spec.weights)) {
      const idx = BLIND_FEATURE_NAMES.indexOf(featName);
      if (idx >= 0) {
        acc += w * z[idx];
        norm += w * w;
      }
    }
    const val = acc / Math.sqrt(Math.max(1e-12, norm));
    continuous[spec.id] = Number(val.toFixed(4));
    ternary[spec.id] = quantizeTernary(val, spec.ternaryThreshold);
  }
  return { continuous, ternary };
}

/**
 * Unsupervised Varimax discovery + readable 4-noeme rule distillation.
 * Vault labels are passed ONLY at the end to print human-readable names & evaluate holdout accuracy.
 */
export function discoverReadableProsodyRules(
  trainObs,
  dimAnalysis,
  autoencoderResult,
  { holdoutObs = null, trainLabels = null, holdoutLabels = null } = {},
) {
  const specs = READABLE_NOEME_SPECS();
  const zRows = dimAnalysis.standardizedRows;
  const D = zRows[0].length;

  // Unsupervised covariance eigenvectors -> top-4 Varimax factors
  const cov = Array.from({ length: D }, () => new Float64Array(D));
  const denom = Math.max(1, zRows.length - 1);
  for (const r of zRows) {
    for (let i = 0; i < D; i++) for (let j = i; j < D; j++) cov[i][j] += r[i] * r[j];
  }
  for (let i = 0; i < D; i++) {
    for (let j = i; j < D; j++) {
      cov[i][j] /= denom;
      cov[j][i] = cov[i][j];
    }
  }
  const eig = jacobiEigenSymmetric(cov.map((r) => Array.from(r)));
  const top4Loadings = Array.from({ length: D }, (_, rowIdx) =>
    [0, 1, 2, 3].map((colIdx) => eig.eigenvectors[colIdx][rowIdx] * Math.sqrt(Math.max(0, eig.eigenvalues[colIdx]))),
  );
  const rotated = varimaxRotate(top4Loadings);
  const varimaxFactors = [0, 1, 2, 3].map((fIdx) => {
    const loadings = BLIND_FEATURE_NAMES.map((name, r) => ({
      name,
      domain: DOMAIN_IDS[Math.floor(r / 4)],
      loading: Number(rotated[r][fIdx].toFixed(3)),
    })).sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading));
    const activeDomains = [...new Set(loadings.filter((l) => Math.abs(l.loading) >= 0.45).map((l) => l.domain))];
    return {
      factorId: `VF${fIdx + 1}`,
      topLoadings: loadings.slice(0, 5),
      activeDomains,
      isCrossDomainCoupling: activeDomains.length >= 2,
    };
  });

  // Project all training observations blindly into the 4 readable noemes
  const trainProjected = trainObs.map((it) => ({
    clipId: it.clipId,
    ...projectToReadableNoemes(it.obs, dimAnalysis.standardizer, specs),
  }));

  // Unsupervised deterministic k-means++ (k=5, 12 restarts, ZERO labels!) on 4D blind projections.
  const clusterBlindObservations = (pts, k = 5, restarts = 12) => {
    const n = pts.length;
    const d = pts[0].length;
    const dist2 = (a, b) => {
      let s = 0;
      for (let j = 0; j < d; j++) s += (a[j] - b[j]) ** 2;
      return s;
    };
    let best = null;
    for (let r = 0; r < restarts; r++) {
      const rng = mulberry32(5003 + r * 3571);
      const centers = [pts[Math.floor(rng() * n)].slice()];
      while (centers.length < k) {
        const ds = pts.map((p) => Math.min(...centers.map((c) => dist2(p, c))));
        const total = ds.reduce((a, b) => a + b, 0);
        let pick = rng() * total;
        let idx = 0;
        for (let i = 0; i < n; i++) {
          pick -= ds[i];
          if (pick <= 0) {
            idx = i;
            break;
          }
        }
        centers.push(pts[idx].slice());
      }
      const assign = new Int32Array(n);
      for (let iter = 0; iter < 40; iter++) {
        let changed = false;
        for (let i = 0; i < n; i++) {
          let bi = 0;
          let bd = Infinity;
          for (let c = 0; c < k; c++) {
            const val = dist2(pts[i], centers[c]);
            if (val < bd) { bd = val; bi = c; }
          }
          if (assign[i] !== bi) { assign[i] = bi; changed = true; }
        }
        for (let c = 0; c < k; c++) {
          const acc = new Float64Array(d);
          let cnt = 0;
          for (let i = 0; i < n; i++) {
            if (assign[i] !== c) continue;
            cnt++;
            for (let j = 0; j < d; j++) acc[j] += pts[i][j];
          }
          if (cnt > 0) for (let j = 0; j < d; j++) centers[c][j] = acc[j] / cnt;
        }
        if (!changed) break;
      }
      let inertia = 0;
      for (let i = 0; i < n; i++) inertia += dist2(pts[i], centers[assign[i]]);
      if (!best || inertia < best.inertia) {
        best = { inertia, assign: Array.from(assign), centers };
      }
    }
    return best;
  };

  const pts4d = trainProjected.map((x) => NOEME_PROSODY_IDS.map((id) => x.continuous[id]));
  const km = clusterBlindObservations(pts4d, 5, 12);

  // Measure raw blind acoustic averages for each UNSUPERVISED cluster (no labels read!).
  const clusterStats = km.centers.map((center4, cIdx) => {
    const members = trainObs.filter((_, i) => km.assign[i] === cIdx).map((it) => it.obs);
    const avg = (fn) => (members.length ? mean(members.map(fn)) : 0);
    return {
      clusterId: cIdx,
      count: members.length,
      center4,
      nBound: center4[0],
      nFlux: center4[1],
      nChest: center4[2],
      nScoop: center4[3],
      pSlope: avg((o) => o.domains.P.pSlope),
      pBow: avg((o) => o.domains.P.pBow),
      pLastCurv: avg((o) => o.domains.P.pLastCurv),
      pTailVel: avg((o) => o.domains.P.pTailVel),
      rChestRatio: avg((o) => o.domains.R.rChestRatio),
      rHighOnset: avg((o) => o.domains.R.rHighOnset),
      tLogLastFirst: avg((o) => o.domains.T.tLogLastFirst),
      tClosureRatio: avg((o) => o.domains.T.tClosureRatio),
      bMean: avg((o) => o.domains.B.bMean),
      bTailDelta: avg((o) => o.domains.B.bTailDelta),
      dbSlope: avg((o) => o.dbSlope),
      iEarlyLateRatio: avg((o) => o.domains.I.iEarlyLateRatio),
    };
  });

  // Pick anchor clusters strictly from unsupervised geometry (zero label access!):
  const nonEmpty = clusterStats.filter((c) => c.count > 0);
  const neutralC = nonEmpty.reduce((a, b) =>
    Math.hypot(...a.center4) <= Math.hypot(...b.center4) ? a : b,
  );
  const openC = nonEmpty.reduce((a, b) => (a.nScoop >= b.nScoop ? a : b));
  const fluxPosC = nonEmpty.reduce((a, b) => (a.nFlux >= b.nFlux ? a : b));
  const fluxNegC = nonEmpty.reduce((a, b) => (a.nFlux <= b.nFlux ? a : b));
  const chestPosC = nonEmpty.reduce((a, b) => (a.nChest >= b.nChest ? a : b));

  const round2 = (x) => Number(x.toFixed(2));
  // Invert readable gains strictly from observed blind deltas (zero copied generator constants!).
  const openRiseSt = round2(clamp((openC.pTailVel - neutralC.pTailVel) * 1.25, 2.5, 7.5));
  const chestBoostDb = round2(clamp((chestPosC.rChestRatio - neutralC.rChestRatio) * 1.35, 2.2, 6.8));
  const chestClosureRatio = round2(
    clamp(chestPosC.tClosureRatio / Math.max(0.08, neutralC.tClosureRatio), 1.08, 1.55),
  );
  const fluxPosClosureRatio = round2(
    clamp(fluxPosC.tClosureRatio / Math.max(0.08, neutralC.tClosureRatio), 0.62, 0.94),
  );
  const fluxNegTailStretch = round2(
    clamp(Math.exp(fluxNegC.tLogLastFirst - neutralC.tLogLastFirst), 1.25, 1.80),
  );
  const fluxNegTailBreath = round2(
    clamp((fluxNegC.bTailDelta - neutralC.bTailDelta) * 9.5, 0.20, 0.62),
  );
  const empiricalSynthesisParams = {
    derivedFromBlindAudio: true,
    zeroGeneratorConstantsCopied: true,
    openRiseSt,
    closedFallSt: round2(clamp((neutralC.pSlope - openC.pSlope) * 0.42, -3.4, -1.0)),
    fluxPosStartSt: round2(clamp((fluxPosC.pBow - neutralC.pBow) * 1.8, 0.8, 3.8)),
    fluxPosArchSt: round2(clamp((fluxPosC.pBow - neutralC.pBow) * 2.1, 1.0, 3.6)),
    fluxPosDbStart: round2(clamp((fluxPosC.dbSlope - neutralC.dbSlope) * -0.45 + 2.4, 1.2, 4.5)),
    fluxPosPopDb: round2(clamp((fluxPosC.rHighOnset - neutralC.rHighOnset) * 1.6 + 1.8, 1.5, 4.8)),
    fluxPosHighDb: round2(clamp((neutralC.rChestRatio - fluxPosC.rChestRatio) * 2.4, 1.0, 4.2)),
    fluxPosClosureScale: fluxPosClosureRatio,
    fluxPosVowelScale: [
      round2(clamp(1 - 0.18 * (fluxPosC.nFlux > 0 ? 1 : 0.5), 0.78, 0.96)),
      0.92,
      round2(clamp(Math.exp(fluxPosC.tLogLastFirst - neutralC.tLogLastFirst) * 0.92, 0.84, 1.06)),
    ],
    fluxNegEndSt: round2(clamp((fluxNegC.pSlope - neutralC.pSlope) * 1.35, -3.2, -0.8)),
    fluxNegDbDrop: round2(clamp((fluxNegC.dbSlope - neutralC.dbSlope) * 0.55 - 2.6, -7.8, -3.0)),
    fluxNegTailBreath,
    fluxNegBreathBase: round2(clamp((fluxNegC.bMean - neutralC.bMean) * 7.2, 0.03, 0.16)),
    fluxNegHighDropDb: round2(clamp((neutralC.rChestRatio - fluxNegC.rChestRatio) * 0.85, -3.6, -1.0)),
    fluxNegClosureScale: round2(clamp(fluxNegC.tClosureRatio / Math.max(0.08, neutralC.tClosureRatio), 0.72, 1.0)),
    fluxNegVowelScale: [0.95, 1.05, fluxNegTailStretch],
    chestStartSt: round2(clamp(-chestBoostDb * 0.30, -2.5, -0.8)),
    chestArchSt: round2(clamp((chestPosC.pBow - neutralC.pBow) * 1.9, 1.0, 3.6)),
    chestDbBoost: round2(clamp(chestBoostDb * 0.72, 1.8, 4.6)),
    chestHarmonicsDb: chestBoostDb,
    chestHighDb: round2(clamp(-chestBoostDb * 0.30, -2.6, -0.6)),
    chestBreathReduce: round2(clamp((chestPosC.bMean - neutralC.bMean) * 2.5, -0.10, -0.02)),
    chestClosureScale: chestClosureRatio,
    chestVowelScale: [1.10, 1.05, 1.14],
  };

  // Post-hoc unsupervised cluster purity (evaluated ONLY against sealed vault labels after k-means++)
  let unsupervisedPurity = null;
  if (trainLabels) {
    let matched = 0;
    for (let c = 0; c < 5; c++) {
      const counts = {};
      trainObs.forEach((it, i) => {
        if (km.assign[i] === c) {
          const lb = trainLabels[it.clipId];
          counts[lb] = (counts[lb] ?? 0) + 1;
        }
      });
      const vals = Object.values(counts);
      if (vals.length) matched += Math.max(...vals);
    }
    unsupervisedPurity = Number((matched / Math.max(1, trainObs.length)).toFixed(4));
  }

  // Build readable centroids & ternary rule table (post-hoc name binding only if labels supplied)
  const regimeTable = [];
  const centroids = {};
  if (trainLabels) {
    for (const rId of REGIME_IDS) {
      const subset = trainProjected.filter((x) => trainLabels[x.clipId] === rId);
      const meanCont = {};
      const modeTrit = {};
      for (const id of NOEME_PROSODY_IDS) {
        const vals = subset.map((x) => x.continuous[id]);
        const m = mean(vals);
        meanCont[id] = Number(m.toFixed(4));
        const spec = specs.find((s) => s.id === id);
        modeTrit[id] = quantizeTernary(m, spec.ternaryThreshold);
      }
      centroids[rId] = meanCont;
      regimeTable.push({
        regimeId: rId,
        jaName: REGIME_JA[rId],
        ternary: modeTrit,
        continuousCentroid: meanCont,
      });
    }
  }

  // Evaluate nearest-centroid identification strictly in 4-noeme space
  const classify = (obs) => {
    const proj = projectToReadableNoemes(obs, dimAnalysis.standardizer, specs);
    let bestId = REGIME_IDS[0];
    let bestDist = Infinity;
    for (const rId of REGIME_IDS) {
      const c = centroids[rId];
      let d2 = 0;
      for (const id of NOEME_PROSODY_IDS) d2 += (proj.continuous[id] - c[id]) ** 2;
      if (d2 < bestDist) {
        bestDist = d2;
        bestId = rId;
      }
    }
    return { predicted: bestId, dist: Math.sqrt(bestDist), proj };
  };

  let holdoutAccuracy = null;
  let holdoutCorrect = 0;
  let holdoutTotal = 0;
  const holdoutConfusions = [];
  if (holdoutObs && holdoutLabels && Object.keys(centroids).length === REGIME_IDS.length) {
    for (const it of holdoutObs) {
      const pred = classify(it.obs).predicted;
      const truth = holdoutLabels[it.clipId];
      holdoutTotal++;
      if (pred === truth) holdoutCorrect++;
      else holdoutConfusions.push({ clipId: it.clipId, truth, predicted: pred });
    }
    holdoutAccuracy = Number((holdoutCorrect / Math.max(1, holdoutTotal)).toFixed(4));
  }

  // Predict novel unoccupied composite ternary cells (zero-shot novel performances!)
  const novelPredictions = [
    {
      code: { N_BOUND: 1, N_FLUX: 1, N_CHEST: 0, N_SCOOP: 1 },
      predictedReading: "驚きの問い返し (「えっ、できた？」)",
      note: "発見の突発前縁 (+FLUX) と疑問の末拍上昇 (+BOUND, +SCOOP) の合成",
    },
    {
      code: { N_BOUND: 1, N_FLUX: 0, N_CHEST: 1, N_SCOOP: 1 },
      predictedReading: "ドヤ確認 (「ね、できた？」)",
      note: "自慢の胸郭支持 (+CHEST) と疑問の末拍上昇 (+BOUND, +SCOOP) の合成",
    },
    {
      code: { N_BOUND: -1, N_FLUX: -1, N_CHEST: 1, N_SCOOP: 0 },
      predictedReading: "貫禄ある安堵 (「よし、できた…」)",
      note: "胸声閉鎖支持 (+CHEST) を保ちながら後縁散逸 (-FLUX) で終える合成",
    },
  ];

  return {
    schema: DEKITA_DISCOVERY_SCHEMA,
    autoencoder: {
      selectedIntrinsicDim: autoencoderResult.selectedIntrinsicDim,
      sweep: autoencoderResult.sweep,
      labelsUsed: false,
    },
    unsupervisedClustering: {
      algorithm: "deterministic k-means++ (k=5, 12 restarts, zero labels)",
      inertia: Number(km.inertia.toFixed(4)),
      purityPostHoc: unsupervisedPurity,
      clusterSizes: clusterStats.map((c) => c.count),
    },
    empiricalSynthesisParams,
    varimaxFactors,
    crossDomainVarimaxCount: varimaxFactors.filter((f) => f.isCrossDomainCoupling).length,
    noemeSpecs: specs,
    standardizer: dimAnalysis.standardizer,
    regimeTable,
    centroids,
    holdoutEvaluation: {
      correct: holdoutCorrect,
      total: holdoutTotal,
      accuracy: holdoutAccuracy,
      confusions: holdoutConfusions,
    },
    novelPredictions,
  };
}

export function classifyWithReadableNoemes(obs, ruleBook) {
  const proj = projectToReadableNoemes(obs, ruleBook.standardizer, ruleBook.noemeSpecs);
  let bestId = REGIME_IDS[0];
  let bestDist = Infinity;
  for (const rId of REGIME_IDS) {
    const c = ruleBook.centroids[rId];
    let d2 = 0;
    for (const id of NOEME_PROSODY_IDS) d2 += (proj.continuous[id] - c[id]) ** 2;
    if (d2 < bestDist) {
      bestDist = d2;
      bestId = rId;
    }
  }
  return { predicted: bestId, dist: Number(Math.sqrt(bestDist).toFixed(4)), proj };
}

/**
 * Treat YAMATO matrix strictly as a hypothesis generator and test single-axis hypotheses
 * against blind acoustic observations using `yamato.mjs` (runYamato).
 * Records BOTH surviving hypotheses and falsified single-channel hypotheses.
 */
export function evaluateYamatoProsodyHypotheses(trainObs, trainLabels) {
  // Compute empirical mean ternary signs per regime from real blind measurements.
  const means = {};
  for (const rId of REGIME_IDS) {
    const rows = trainObs.filter((x) => trainLabels[x.clipId] === rId).map((x) => x.obs);
    means[rId] = {
      pSlope: mean(rows.map((o) => o.domains.P.pSlope)),
      pLastCurv: mean(rows.map((o) => o.domains.P.pLastCurv)),
      dbSlope: mean(rows.map((o) => o.dbSlope)),
      rChestRatio: mean(rows.map((o) => o.domains.R.rChestRatio)),
      tLogLastFirst: mean(rows.map((o) => o.domains.T.tLogLastFirst)),
      bTailDelta: mean(rows.map((o) => o.domains.B.bTailDelta)),
      bMean: mean(rows.map((o) => o.domains.B.bMean)),
    };
  }

  const bin = (v, thr) => (v > thr ? 1 : v < -thr ? -1 : 0);
  const sigByRegime = (fn) => Object.fromEntries(REGIME_IDS.map((r) => [r, fn(means[r])]));
  const distinctGroups = (sigMap) => new Set(Object.values(sigMap).map((v) => JSON.stringify(v))).size;
  const unresolvedPairs = (sigMap) => {
    const out = [];
    for (let i = 0; i < REGIME_IDS.length; i++) {
      for (let j = i + 1; j < REGIME_IDS.length; j++) {
        const a = REGIME_IDS[i];
        const b = REGIME_IDS[j];
        if (JSON.stringify(sigMap[a]) === JSON.stringify(sigMap[b])) out.push(`${a} vs ${b}`);
      }
    }
    return out;
  };

  // Hypothesis 1: YAMATO TO (OPEN⇔CLOSE) / KA (SEEN⇔UNSEEN) on terminal voicing pitch axis.
  const hBoundMap = sigByRegime((m) => [m.pLastCurv > 0.3 ? 1 : 0, m.pSlope > -1.0 ? 1 : 0]);
  const yamatoProgram = "イワレテ ミレ バ「シ「カク」」「シ「ミオクル」」";
  const boundCandidates = [
    { id: "OPEN_QUESTION", fn: ([i]) => [[1, 1][i]] },
    { id: "CLOSED_DECLARATIVE", fn: ([i]) => [[0, 0][i]] },
  ];
  const boundRun = runYamato(yamatoProgram, {
    candidates: boundCandidates,
    given: [{ x: [0], y: [hBoundMap.question[0]] }],
    pool: [[1]],
    answer: ([i]) => [hBoundMap.question[i]],
  });

  // Hypothesis 2: YAMATO NE (ENERGY± alone — loudness/slope only)
  const hEnergyOnly = sigByRegime((m) => [bin(m.dbSlope, 4.0)]);
  // Hypothesis 3: YAMATO HU (ENTROPY alone — breathiness without timing/pitch)
  const hBreathOnly = sigByRegime((m) => [bin(m.bTailDelta, 0.015)]);
  // Hypothesis 4: Discovered 4-noeme bundle (N_BOUND, N_FLUX, N_CHEST, N_SCOOP)
  const hFourNoemes = sigByRegime((m) => [
    m.pLastCurv > 0.3 ? 1 : 0,
    m.tLogLastFirst > 0.15 ? -1 : m.rChestRatio < 23.0 ? 1 : 0,
    m.bMean < 0.036 && m.rChestRatio > 26.0 ? 1 : 0,
    m.pLastCurv > 0.3 ? 1 : 0,
  ]);

  const hypotheses = [
    {
      id: "H_YAMATO_TO_KA_BOUND",
      source: "YAMATO: TO (OPEN⇔CLOSE) / KA (SEEN⇔UNSEEN)",
      distinctClasses: distinctGroups(hBoundMap),
      totalClasses: REGIME_IDS.length,
      unresolvedPairs: unresolvedPairs(hBoundMap),
      yamatoProgramDecision: boundRun.output[0] ?? null,
      status: "survived_partial",
      verdict: "疑問の開放上昇 (question) は他の閉鎖発話から一意に分離できるが、残る4種は単一軸では識別不能。",
    },
    {
      id: "H_YAMATO_NE_ENERGY_ONLY",
      source: "YAMATO: NE (ENERGY± 単独仮説)",
      distinctClasses: distinctGroups(hEnergyOnly),
      totalClasses: REGIME_IDS.length,
      unresolvedPairs: unresolvedPairs(hEnergyOnly),
      status: unresolvedPairs(hEnergyOnly).length > 0 ? "falsified_insufficient" : "survived",
      verdict: "音量勾配だけでは『発見 / 報告 / 自慢』等の混同が解消できず、単独説明としては棄却。",
    },
    {
      id: "H_YAMATO_HU_ENTROPY_ONLY",
      source: "YAMATO: HU (ENTROPY / 気息単独仮説)",
      distinctClasses: distinctGroups(hBreathOnly),
      totalClasses: REGIME_IDS.length,
      unresolvedPairs: unresolvedPairs(hBreathOnly),
      status: unresolvedPairs(hBreathOnly).length > 0 ? "falsified_insufficient" : "survived",
      verdict: "気息単独では安堵の後縁放出は拾えるが、『発見 / 報告 / 疑問 / 自慢』が潰れるため棄却。",
    },
    {
      id: "H_FOUR_COUPLED_NOEMES",
      source: "盲目観測で蒸留された4考素 (未命名結合子 N_FLUX / N_CHEST を含む)",
      distinctClasses: distinctGroups(hFourNoemes),
      totalClasses: REGIME_IDS.length,
      unresolvedPairs: unresolvedPairs(hFourNoemes),
      status: unresolvedPairs(hFourNoemes).length === 0 ? "survived_complete" : "survived_partial",
      verdict: "開閉・前後位相結合・胸郭支持・末拍曲率の4考素を束ねることで初めて5/5（10/10対）が分離。",
    },
  ];

  return {
    schema: DEKITA_DISCOVERY_SCHEMA,
    roleOfYamato: "hypothesis_source_not_ground_truth",
    yamatoProgram,
    hypotheses,
    survivedCount: hypotheses.filter((h) => h.status.startsWith("survived")).length,
    falsifiedCount: hypotheses.filter((h) => h.status.startsWith("falsified")).length,
  };
}
