/** Offline reproduction of the 32 plants. No evaluation words or interventions
 * enter training. Full-batch binary cross-entropy, gradient summed over words. */
import { lessons, score, step } from "./hibiki_net.mjs";

export function gradient(w) {
  const g = w.map(() => 0);
  let maxError = 0;
  for (const [word, label] of lessons) {
    const h = [[0, 0]];
    for (const bit of word) h.push(step(w, h.at(-1), Number(bit)));
    const error = score(w, h.at(-1)) - label;
    maxError = Math.max(maxError, Math.abs(error));
    g[10] += error;
    let d = h.at(-1).map((a, i) => {
      g[8 + i] += error * a;
      return w[8 + i] * error;
    });
    for (let t = word.length; t > 0; t--) {
      const prev = [0, 0];
      for (let i = 0; i < 2; i++) {
        const z = d[i] * (1 - h[t][i] ** 2);
        g[4 + i] += z * Number(word[t - 1]);
        g[6 + i] += z;
        for (let j = 0; j < 2; j++) {
          g[2 * i + j] += z * h[t - 1][j];
          prev[j] += w[2 * i + j] * z;
        }
      }
      d = prev;
    }
  }
  return { g, maxError };
}

export function trainPlant(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError("Expected uint32 seed");
  let s = seed;
  const rand = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296;
  const w = Array.from({ length: 11 }, () => rand() * 2 - 1);
  const m = w.map(() => 0), v = m.slice();
  for (let epoch = 1; epoch <= 1000; epoch++) {
    const { g, maxError } = gradient(w);
    if (maxError < .02) return { seed, w, updates: epoch - 1 };
    for (let i = 0; i < w.length; i++) {
      m[i] = .9 * m[i] + .1 * g[i];
      v[i] = .999 * v[i] + .001 * g[i] * g[i];
      w[i] -= .035 * m[i] / (1 - .9 ** epoch) / (Math.sqrt(v[i] / (1 - .999 ** epoch)) + 1e-8);
    }
  }
  return { seed, w, updates: 1000 };
}
