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
