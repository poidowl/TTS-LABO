// Structural observability at the BEFORE-mask command port. No samples,
// timings, speaker labels or access to hidden state in the inverse.
import { drives, step } from "./mind.mjs";

export function readPort(s) {
  const { height, level, length, slope, bow, repair } = drives(s);
  return { height, level, length, slope, bow, repair };
}

// Each row starts from the same snapshot. No speech is delivered. A prior
// wording is a known input in the transcript, not an estimate from sound.
export function experiments(lastText) {
  const word = lastText || "あ";
  return {
    now: [],
    looked: [{ type: "orient" }, { type: "feel", doubt: 1 }],
    calm: [{ type: "feel", arousal: 0, doubt: 0 }],
    quiet: [{ type: "begin", text: word, want: 0 }],
    call: [{ type: "begin", text: word, want: 1 }],
  };
}

export function samplePort(s, lastText) {
  const result = {};
  for (const [key, interventions] of Object.entries(experiments(lastText))) {
    const branch = interventions.reduce((x, e) => step(x, e).state, s);
    result[key] = readPort(branch);
  }
  return result;
}

const join = (a, b) => a + (1 - a) * b;
// Near-singular columns are deliberately left unidentified in double
// precision. No rounding or guessing a value for an unobservable parameter.
export function solvePort({ now, looked, calm, quiet, call }, knownLast = true) {
  const tol = 1e-10;
  const want = looked.slope,
    load = -quiet.height;
  const arousal = looked.height + load;
  const contact = 1 - (call.height - quiet.height);
  const due = want > tol ? calm.slope / want : null;
  const remaining = want - calm.slope;
  const doubt = remaining > tol ? (now.slope - calm.slope) / remaining : null;
  const echo = knownLast ? -quiet.length : null;
  const values = { want, doubt, arousal, valence: now.bow, contact, repair: now.repair, due, echo, load };
  const unknown = Object.keys(values).filter((k) => values[k] === null);
  const residual = {
    push: now.height + load - join(arousal, want * (1 - contact)),
    reach: calm.height + load - want * (1 - contact),
    echo: quiet.length - call.length,
    level: quiet.level + join(load, -quiet.length),
  };
  if (
    Object.values(values).some((x) => x !== null && !Number.isFinite(x)) ||
    Object.values(residual).some((x) => !Number.isFinite(x))
  )
    throw Error("制御値を確認してください");
  return { values, unknown, residual };
}

// Two visibly different histories can have the same first acoustic score.
// Only the first sound is committed. The second is always an audition.
export function twins(api, text, ms) {
  const out = [];
  for (const want of [1, 0]) {
    const events = [
      { type: "begin", text, want, arousal: 1 - want },
      { type: "try" },
      { type: "wait", ms },
      { type: "orient" },
      { type: "probe" },
    ];
    const log = api.sequence(events).log;
    for (const i of [1, 4]) {
      const { before, output } = log[i];
      out.push({ want, first: i === 1, events: events.slice(0, i + 1), before, output });
    }
  }
  return [out[0], out[2], out[1], out[3]];
}
