import { runYamato } from "./yamato.mjs";

/** Explicit hypotheses for the lab. The two bits mean "has my tone / has my view". */
export const questions = Object.freeze({
  "1,1": "失敗したやつも見せてや。",
  "0,0": "成功例だけを見せてください。",
  "1,0": "うまいこといったやつだけ見せてや。",
  "0,1": "失敗した例も見せてください。",
});

export function voiceOrView(replies = []) {
  if (!Array.isArray(replies) || replies.some(x => ![0, 1].includes(x))) {
    throw new TypeError("回答は 1 または 0 です");
  }
  const answers = replies.slice();
  return {
    candidates: [
      { id: "口調だけで決まる", fn: ([tone]) => [tone] },
      { id: "考えだけで決まる", fn: ([, view]) => [view] },
      { id: "両方そろってほしい", fn: ([tone, view]) => [tone & view] },
      { id: "どちらかでいい", fn: ([tone, view]) => [tone | view] },
    ],
    given: [{ x: [1, 1], y: [1] }, { x: [0, 0], y: [0] }],
    pool: [[0, 0], [1, 1], [1, 0], [0, 1]],
    answer: () => answers.length ? [answers.shift()] : null,
  };
}

// The task uses kana code points for x, and only the observed words 橋 / 未知 for y.
// No character in the instruction source names the shared kana or a separating probe.
const signInput = s => Array.from(s, c => c.codePointAt(0));
export const fudaSign = x => x.length ? String.fromCodePoint(...x) : "札なし";
export const fudaWord = ([y]) => ["橋", "未知"][y];
export const fudaScene = "まだ見たことがないところへ";
export const fudaSource = "イレテ ウタガウ ミレバ ウタガウ ミレバ";
const initialId = "二枚を丸ごと覚える";
const poolSigns = ["アメ", "ウミ", "カエル", "カミ", "キク", "シルシ", "ツゲル", "ナオス", "ハシ", "ミチ"];

// Replay in acquisition order. 0 = 橋, 1 = 未知. The repeated ツゲル disagreement matters.
const forward = ["カミ", "アメ", "カエル", "キク", "シルシ", "ツゲル", "ナオス", "", "ハシ", "ミチ", "ウミ"];
const reverse = forward.slice().reverse();
const round = (order, bridges) => order.map(sign => ({ x: signInput(sign), y: [Number(!bridges.includes(sign))] }));
const rounds = [
  round(forward, ["", "ハシ"]),
  round(reverse, ["", "ハシ", "ツゲル"]),
  round(reverse, ["", "ハシ", "ツゲル"]),
  round(forward, ["", "ハシ", "ツゲル"]),
  round(reverse, ["", "ハシ", "ツゲル"]),
];

function explain({ current, observations }) {
  if (current === initialId) {
    const positives = observations.filter(({ y }) => y[0] === 1);
    if (!positives.length) return [];
    const common = [...new Set(positives[0].x)].filter(c => positives.every(({ x }) => x.includes(c)));
    return common.map(c => ({ id: "「" + fudaSign([c]) + "」を含む", fn: x => [Number(x.includes(c))] }));
  }
  const negatives = observations.filter(({ y }) => y[0] === 0).map(({ x }) => fudaSign(x));
  return [{ id: negatives.join("と") + "以外", fn: x => [Number(!negatives.includes(fudaSign(x)))] }];
}

export function fudaTrial(reveal = false) {
  if (typeof reveal !== "boolean" && (!Number.isSafeInteger(reveal) || reveal < 0)) {
    throw new RangeError("開く件数は非負の整数で指定してください");
  }
  let left = reveal === true ? Infinity : Number(reveal);
  const given = [["", 0], ["ハシ", 0], ["ミチ", 1], ["ウミ", 1]]
    .map(([s, y]) => ({ x: signInput(s), y: [y] }));
  const positives = given.filter(r => r.y[0]).map(r => fudaSign(r.x));
  return {
    given, pool: poolSigns.map(signInput), doubt: explain,
    candidates: [{ id: initialId, fn: x => [Number(positives.includes(fudaSign(x)))] }],
    answer(x) {
      if (left <= 0) return null;
      left--;
      return rounds[0].find(r => fudaSign(x) === fudaSign(r.x))?.y.slice() ?? null;
    },
  };
}

/** Score the actual surviving predictor on every stored reading, without feeding it back. */
export function auditFuda() {
  const task = fudaTrial(true);
  const proposed = [];
  const run = runYamato(fudaSource, { ...task, doubt(input) {
    const options = task.doubt(input);
    proposed.push(...options);
    return options;
  } });
  if (run.result.status !== "unique") throw new Error("照合する仮説を一つに絞れません");
  const winner = [...task.candidates, ...proposed].find(c => c.id === run.result.remaining[0]);
  const records = rounds.flatMap((rows, i) => rows.map(({ x, y }) => ({
    round: i + 1, sign: fudaSign(x), prediction: fudaWord(winner.fn(x)), observed: fudaWord(y),
  })));
  const conflicts = records.filter(r => r.prediction !== r.observed);
  return { hypothesis: winner.id, records, conflicts };
}
