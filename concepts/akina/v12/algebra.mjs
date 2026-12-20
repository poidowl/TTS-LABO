// Offline audit. No modifications to compiler settings, atlas or emitted scores.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compile } from "./engine/gestures.mjs";
import { loadAtlas } from "./engine/path.mjs";
import { example } from "./example.mjs";
import { FS01_RES_EDGES, FS01_HOP, FS01_SR, parseFs01Bytes } from "../../../neon/fs01/fs01_codec.mjs";

const settings = JSON.parse(readFileSync(new URL("engine/settings.json", import.meta.url)));
const hopMs = 1000 * FS01_HOP / FS01_SR;

// Approximate band RMS. Ignore phase and cross terms. Extend end bins.
function bands({ atoms, resLevels }) {
  const power = Array.from(resLevels, x => x*x);
  for (const {freqHz, mag} of atoms) {
    let b = 0;
    while (b+1 < power.length && freqHz >= FS01_RES_EDGES[b+1]) b++;
    power[b] += mag*mag/2;
  }
  return power.map(Math.sqrt);
}

export function centre(rows) {
  let mass = 0, moment = 0;
  for (let i = 1; i < rows.length; i++) {
    const d = Math.hypot(...rows[i].map((x,j) => x - rows[i-1][j]));
    mass += d;
    moment += d * (i - 0.5) * hopMs;
  }
  return mass ? moment / mass : null;
}

// Fit T(x)=g+k(x-g) on the timing-only trial. Never fit to the joint trial.
export function predict(base, timing, gain, goal, span) {
  const g = goal === "REACH" ? 0 : span;
  if ([base,timing,gain].includes(null) || base === g) return null;
  const k = (timing-g)/(base-g);
  return { k, contraction: k >= 0 && k <= 1, affineMs: g+k*(gain-g),
    additiveMs: gain+(timing-base) };
}

function variant(src, time, gain, omit) {
  return src.split(/\r?\n/).filter(line => {
    const op = /^\s*INTENT\s+(REACH|LINGER|QUIET|DICTION)\b/.exec(line)?.[1];
    return !op || (["REACH","LINGER"].includes(op) ? time : gain && op !== omit);
  }).join("\n");
}

export function audit(src, atlas, options = settings) {
  function run(score) {
    const { koe, trace } = compile(score, atlas, options);
    const { rows } = parseFs01Bytes(koe);
    return { trace, rows };
  }
  const both = run(src); // validate the original before removing directives
  const trials = [run(variant(src,false,false)),run(variant(src,true,false)),
    run(variant(src,false,true)),both];
  const partial = {};
  if (both.trace.some(e => e.goals?.QUIET && e.goals?.DICTION)) {
    for (const omit of ["QUIET","DICTION"]) {
      partial[omit] = [false,true].map(time => run(variant(src,time,true,omit)));
    }
  }
  const layout = t => JSON.stringify(t.trace.map(e => [e.from,e.n,e.l,e.r,e.edge,e.src]));
  const reference = layout(both);
  if ([...trials,...Object.values(partial).flat()].some(t => t.rows.length !== both.rows.length || layout(t) !== reference))
    throw Error("Cannot compare different gesture layouts");
  const result = [];
  for (const e of both.trace) {
    const intent = e.tie?.intent;
    if (!intent) continue;
    const { from, n, l, r } = e;
    const span = (n-1)*hopMs;
    const measure = t => centre(t.rows.slice(from,from+n).map(bands));
    const [base,timing,gain,joint] = trials.map(measure);
    const model = predict(base,timing,gain,intent.goal,span);
    const error = key => model && joint !== null ? joint-model[key] : null;
    const delta = (a,b) => a === null || b === null ? null : a-b;
    const planned = delta(intent.target,intent.before);
    const interactionWithoutMs = {};
    for (const [omit,pair] of Object.entries(partial)) {
      const [alone,combined] = pair.map(measure);
      interactionWithoutMs[omit] = delta(delta(combined,alone),delta(timing,base));
    }
    result.push({ join: l+"~"+r, fromMs: from*hopMs, spanMs: span,
      goal: intent.goal, amount: intent.amount,
      targetShiftMs: planned === null ? null : span*planned,
      timingShiftMs: delta(timing,base), jointShiftVsGainMs: delta(joint,gain),
      centresMs: { base,timing,gain,joint }, model,
      affineErrorMs: error("affineMs"), interactionMs: delta(delta(joint,gain),delta(timing,base)), interactionWithoutMs });
  }
  if (!result.length) throw Error("Expected INTENT REACH or LINGER with ~");
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [profile,file] = process.argv.slice(2);
  if (!file) throw Error("node algebra.mjs --example|PROFILE input.akina");
  const atlas = profile === "--example" ? example() : loadAtlas(profile);
  console.log(JSON.stringify(audit(readFileSync(file,"utf8"),atlas),null,2));
}
