/** The original two-cell greenhouse, with a single forward path for Node and the browser.
 * Order of weights: W_AA W_AB W_BA W_BB U_A U_B b_A b_B V_A V_B b_out.
 * Every word starts from zero. Only the output after the last beat has a label.
 */
export const lessons = Object.freeze([
  ["0", 0], ["1", 0], ["10", 0], ["11", 1], ["101", 1], ["10001", 0],
  ["100001", 0], ["100", 0], ["0001", 0], ["010", 0], ["011", 1], ["0101", 1],
].map(Object.freeze));

export function checkWord(word) {
  if (typeof word !== "string" || !/^[01]+$/.test(word)) {
    throw new TypeError("休みを0、刺激を1で一拍以上書いてください");
  }
}

export function step(w, [a, b], x) {
  return [
    Math.tanh(w[6] + w[4] * x + (a * w[0] + b * w[1])),
    Math.tanh(w[7] + w[5] * x + (a * w[2] + b * w[3])),
  ];
}

export function score(w, [a, b]) {
  return 1 / (1 + Math.exp(-(w[10] + a * w[8] + b * w[9])));
}

export function readPlant(w, word) {
  checkWord(word);
  let h = [0, 0];
  for (const x of word) h = step(w, h, Number(x));
  return Number(score(w, h) > 0.5);
}

// Only immediately after beat 1. Even a rest moves the state away from zero.
export function intervene(w, word, mask = 0) {
  return patch(w, word, 1, mask);
}

// An intervention on the state after "cut" beats. The counterfactual follows
// the same plant from reset through exactly "cut" rests. No retraining.
export function patch(w, word, cut, mask) {
  checkWord(word);
  if (!Number.isInteger(mask) || mask < 0 || mask > 3) throw new RangeError("mask must be 0..3");
  if (!Number.isInteger(cut) || cut < 1 || cut > word.length) throw new RangeError("Invalid beat");
  const points = [];
  let h = [0, 0], rest = [0, 0];
  for (let i = 0; i < word.length; i++) {
    h = step(w, h, Number(word[i]));
    if (i < cut) rest = step(w, rest, 0);
    if (i + 1 === cut) {
      if (mask & 1) h[0] = rest[0];
      if (mask & 2) h[1] = rest[1];
    }
    points.push(h);
  }
  const p = score(w, h);
  return { points, p, closed: Number(p > 0.5) };
}

// Rename the two coordinates everywhere, including both axes of the recurrent matrix.
export function swapCells(w) {
  return [3, 2, 1, 0, 5, 4, 7, 6, 9, 8, 10].map(i => w[i]);
}
