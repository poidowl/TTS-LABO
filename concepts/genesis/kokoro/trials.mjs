import { advance, deadline, next, replay, session } from "./exchange.mjs";

export const histories = [
  [2000,2000,300,300,800],
  [300,300,2000,2000,800],
];

// Freeze the same first sound. Only the ensuing events may differ.
// An explicit response takes precedence over polling at the same instant.
export function fork({ text="おかえり", lang="ja", history=histories[0], rate=0.5,
    ms=800, scene="daily" } = {}) {
  const first = replay([{type:"begin",text,lang,scene},{type:"try"}], session({history,rate}));
  const turn = first.state.mind.turn, wait = {type:"wait",ms};
  const after = events => {
    const { log } = replay([...events,{type:"try"}], first.state);
    return log.at(-1);
  };
  return {
    first:first.log[1], waitMs:ms,
    quiet:after([wait]),
    ask:after([wait,{type:"ask",turn}]),
    ack:after([wait,{type:"ack",turn}]),
    busy:after([{type:"busy"},wait]),
  };
}

// Scripted partner. A reply ready while the caller is speaking is queued
// until delivery ends. Count availability relative to the end of take 1.
// "availableMs" is visible to the simulator only, never to the learner.
export function adaptation({ backoff = true, replies = Array(8).fill(1400),
    text="おかえり", lang="ja", history=[300,300,300] } = {}) {
  let x = session({history,backoff});
  const step = e => {
    const result = advance(x,e);
    x = result.state;
    return result;
  };
  return replies.map(availableMs => {
    if (!Number.isSafeInteger(availableMs) || availableMs < 0 || availableMs > 86400000)
      throw Error("Bad reply time");
    const predicted = x.responseMs, limit = deadline(x);
    step({type:"begin",text,lang,scene:"daily"});
    if (next(x).action === "rest") step({type:"wait",ms:next(x).ms});
    if (step({type:"try"}).action !== "say") throw Error("Cannot deliver call");
    const start = x.timeMs, threshold = next(x).ms;
    const retried = threshold !== null && threshold < availableMs;
    if (retried) {
      step({type:"wait",ms:threshold});
      if (step({type:"try"}).action !== "say") throw Error("Cannot deliver retry");
    }
    const remaining = Math.max(0, availableMs - (x.timeMs - start));
    step({type:"wait",ms:remaining});
    const { observation } = step({type:"ack",turn:x.mind.turn});
    return { availableMs, predicted, limit, threshold, retried, observation,
      replyMs:x.timeMs-start, learned:x.responseMs, nextLimit:deadline(x) };
  });
}

// Compare a new, unmarked line after an acknowledged greeting. A faster
// reply has its own effect on contact, so vary only time *after* ack.
export function afterglow({ text="おかえり", follow="よかった", lang="ja",
    scene="reunion", ms=250 } = {}) {
  const { log } = replay([
    {type:"begin", text, lang, scene}, {type:"try"},
    {type:"wait", ms:300}, {type:"ack", turn:1},
    {type:"wait", ms}, {type:"begin", text:follow, lang},
    {type:"try"},
  ]);
  return { first:log[1], next:log.at(-1), gapMs:ms };
}
