import test from "node:test";
import assert from "node:assert/strict";
import { synthHaruko } from "../src/engines/haruko.mjs";
import {
  buildEarSindyLibrary,
  decodeEarSindyPosteriors,
  extractEarSindyTrajectory,
  computeEarSindyFeatureRow,
  EAR_SINDY_PHONES,
  fitMultinomialL1,
  formatRuleLine,
  getEarSindyLibrary,
  screenEarSindyFeatures,
  serializeEarSindyModel,
  standardizeApply,
  standardizeFit,
} from "../src/ear_sindy.mjs";

test("Ear-SINDy library enumerates 10^4 readable candidates", () => {
  const lib = buildEarSindyLibrary();
  assert.ok(lib.length >= 10000, `library too small: ${lib.length}`);
  assert.ok(lib.length <= 100000, `library too large: ${lib.length}`);
  for (const cand of lib.slice(0, 40)) {
    assert.equal(typeof cand.ja, "string");
    assert.equal(typeof cand.en, "string");
    assert.ok(cand.ja.length > 4);
    assert.ok(formatRuleLine(cand).includes(cand.ja));
  }
  const ids = new Set(lib.map((c) => c.id));
  assert.equal(ids.size, lib.length);
});

test("Ear-SINDy features are finite on a short Haruko utterance", () => {
  const wav = synthHaruko("あいうえお。", { preset: "haruko", seed: 2026 });
  const traj = extractEarSindyTrajectory(wav.samples, wav.sr);
  assert.ok(traj.numFrames > 8);
  const lib = getEarSindyLibrary();
  const row = computeEarSindyFeatureRow(traj, lib, Math.min(6, traj.numFrames - 1), [0, 10, 100, 1000, lib.length - 1]);
  for (const v of row) assert.ok(Number.isFinite(v), `non-finite feature ${v}`);
});

test("sparse multinomial fit recovers a planted class cue", () => {
  const n = 240;
  const p = 12;
  const C = 3;
  const X = new Float64Array(n * p);
  const y = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    y[i] = i % C;
    for (let j = 0; j < p; j++) X[i * p + j] = ((i * 17 + j * 13) % 10) / 10 - 0.5;
    X[i * p + y[i]] += 2.4;
  }
  const scaler = standardizeFit(X, n, p);
  const Z = standardizeApply(X, n, p, scaler.mean, scaler.std);
  const screened = screenEarSindyFeatures(Z, y, n, p, C, 6);
  assert.ok(screened.includes(0) && screened.includes(1) && screened.includes(2));
  const fit = fitMultinomialL1(Z, y, n, p, C, { lambda: 0.01, steps: 30, lr: 0.25, seed: 3 });
  let correct = 0;
  for (let i = 0; i < n; i++) {
    let best = 0;
    let bestV = -1e18;
    for (let c = 0; c < C; c++) {
      let s = fit.intercept[c];
      for (let j = 0; j < p; j++) s += fit.weights[j][c] * Z[i * p + j];
      if (s > bestV) {
        bestV = s;
        best = c;
      }
    }
    if (best === y[i]) correct++;
  }
  assert.ok(correct / n > 0.9, `planted recovery ${correct}/${n}`);
});

test("duration Viterbi emits kana from peaked vowel posteriors", () => {
  const phones = [...EAR_SINDY_PHONES];
  const T = 30;
  const post = Array.from({ length: T }, () => {
    const row = new Float64Array(phones.length);
    row.fill(0.001);
    return row;
  });
  const ia = phones.indexOf("a");
  const ii = phones.indexOf("i");
  const isil = phones.indexOf("sil");
  for (let t = 0; t < 4; t++) post[t][isil] = 0.9;
  for (let t = 4; t < 16; t++) post[t][ia] = 0.9;
  for (let t = 16; t < 26; t++) post[t][ii] = 0.9;
  for (let t = 26; t < 30; t++) post[t][isil] = 0.9;
  const decoded = decodeEarSindyPosteriors(post, phones);
  assert.ok(decoded.kana.includes("あ") || decoded.phones.includes("a"));
  assert.ok(decoded.phones.length >= 1);
});

test("serialized model reports honest nonzero byte size", () => {
  const model = serializeEarSindyModel({
    version: "0.1.0",
    librarySize: 10028,
    phones: ["sil", "a"],
    featureIds: [1, 2],
    mean: [0, 0],
    std: [1, 1],
    intercept: [0, 0],
    weights: [[0.2, -0.1], [0.0, 0.3]],
    rules: [],
    train: { nUtterances: 1 },
  });
  assert.ok(model.modelBytes > 50);
});
