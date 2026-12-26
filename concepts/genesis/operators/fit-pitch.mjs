// Offline only. The existing MoraPlan applies the fitted phrase contour.
// Never load the operator analyzer on the station's rendering path.
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadVoice } from "../../akina/neon/voice.mjs";
import { renderLine, mainEntry } from "../kokoro/runtime.mjs";
import { pairedRequest, checkSplit } from "./fit-vessel.mjs";
import { readSet, saveMoraPair } from "./vessel-data.mjs";

const rev = "fb6d97e061f28e326387e74153ba86264775529c";
const mean = xs => xs.reduce((a,b) => a+b, 0) / xs.length;
function check(ok) { if (!ok) throw Error("Invalid pitch fit"); }

async function observer(root) {
  const cwd = resolve(root);
  const git = (...args) => execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  check(git("rev-parse","HEAD") === rev && !git("status","--porcelain","--untracked-files=no"));
  const file = join(cwd,"concepts/genesis/discovery/vocal_domain.mjs");
  const { buildObservationEpisode } = await import(pathToFileURL(file).href);
  return (pcm, sr) => buildObservationEpisode({pcm, sr, id:"phrase", kana:""}).target;
}

// VesselOp contourP2(t) = 1.44 * arch(t) - 0.88, arch(t) = 4t(1-t).
// Change all three anchors equally; preserve the within-mora gesture.
export function projectBow(model, b) {
  const plan = model.moraPlan;
  check(plan?.version === 1 && Number.isFinite(b) && Math.abs(b) <= 1);
  const weights = plan.weights, p = {...weights.p};
  for (const [key, delta] of [["arch", 1.44*b], ["*", -0.88*b]]) {
    const a = p[key];
    check(Array.isArray(a) && a.length === 3 && a.every(Number.isFinite));
    p[key] = a.map(x => x + delta);
  }
  return {...model, moraPlan:{...plan, weights:{...weights,p}}};
}

// Split at actual station pauses. Match the identical sequence of teacher
// nuclei, never assume equal durations or equal amounts of edge silence.
export function phrases(ref, line) {
  const rows = ref.rows.filter(r => r.phone !== "sil" && r.phone !== "pau");
  const groups = [];
  let start = 0, i = 0;
  for (const [k, r] of rows.entries()) {
    if (!/^(?:[aiueoAIUEON]|cl)$/.test(r.phone)) continue;
    const m = line.marks[i++];
    check(m);
    const next = line.marks[i];
    if (!next || next.group !== m.group) {
      const first = line.marks[start];
      const lo = groups.length ? groups.at(-1).nextLo : rows[0].lo;
      groups.push({lo, hi:r.hi, nextLo:rows[k+1]?.lo, a:first.start*480, z:m.end*480,
        count:i-start});
      start = i;
    }
  }
  check(i === line.marks.length && groups.length);
  return groups;
}

function inspect(ref, voice, observe) {
  const req = pairedRequest(ref, voice.model.moraPlan);
  const line = renderLine(req,voice);
  const spans = phrases(ref,line);
  const targets = spans.map(({lo,hi}) => observe(ref.pcm.subarray(lo,hi),24000));
  const measure = trial => spans.map(({a,z}) => observe(trial.pcm.subarray(a,z),48000));
  const baseline = measure(line);
  return {req,line,spans,targets,baseline,measure};
}

// With uniform time, the middle-third mean of contourP2 exceeds the
// outer-thirds mean by 0.64. This is an approximation on irregular morae.
// Give each sentence one vote and cap the correction at 0.88 st per knot.
export function learnBow(lines) {
  const offsets = [];
  for (const {spans,targets,baseline} of lines) {
    const ds = [];
    for (const [i,span] of spans.entries()) {
      if (span.count < 3 || Math.min(targets[i].activeSpan,baseline[i].activeSpan) < 9) continue;
      ds.push(targets[i].bowSt - baseline[i].bowSt);
    }
    if (ds.length) offsets.push(mean(ds));
  }
  check(offsets.length && offsets.every(Number.isFinite));
  return Math.max(-1, Math.min(1, mean(offsets)/0.64));
}

function audit(a,b) {
  check(a.pcm.length === b.pcm.length && isDeepStrictEqual(a.marks,b.marks)
    && isDeepStrictEqual(a.gaps,b.gaps) && a.score.frames.length === b.score.frames.length);
  let changed = 0, clips = 0;
  for (const [i,x] of a.score.frames.entries()) {
    const y = b.score.frames[i];
    if (!x || !y) { check(x === y); continue; }
    check(isDeepStrictEqual(x.row,y.row) && x.db === y.db && x.shift === y.shift);
    check(Math.abs(12*Math.log2(y.hz/x.hz)) <= 0.88+1e-8);
    if (x.hz !== y.hz) changed++;
  }
  for (const x of b.pcm) if (Math.abs(x)>=1) clips++;
  return {changed,clips};
}

export async function run(ops, baseDir, trainDir, testDir, outDir) {
  const observe = await observer(ops);
  const load = dir => loadVoice(join(dir,"voice.laws.json"),join(dir,"units.json"));
  const voice = load(baseDir);
  check(voice.model.moraPlan?.version === 1 && voice.model.vesselResidual);
  const train = readSet(trainDir), test = readSet(testDir);
  checkSplit(train,test);
  const seen = new Set();
  function read(ref) {
    const entry = inspect(ref, voice, observe);
    const text = entry.req.moras.join("");
    check(!seen.has(text));
    seen.add(text);
    return entry;
  }
  const data = train.map(ref => {
    const {spans,targets,baseline} = read(ref);
    return {spans,targets,baseline};
  });
  const b = learnBow(data);
  const trial = {...voice,model:projectBow(voice.model,b)};
  const lines = test.map(ref => {
    const {req,line,targets,baseline,measure} = read(ref);
    const next = renderLine(req,trial);
    const errors = obs => mean(obs.map((x,i) => Math.abs(targets[i].bowSt - x.bowSt)));
    return {before:errors(baseline), after:errors(measure(next)), ...audit(line,next)};
  });
  const sum = key => lines.reduce((n,x) => n+x[key],0);
  const changed = sum("changed"), clips = sum("clips");
  const ok = changed > 0 && clips === 0 && lines.every(x => Number.isFinite(x.before+x.after));
  if (ok) {
    const pins = saveMoraPair(baseDir,outDir,trial.model.moraPlan,voice);
    const saved = load(outDir);
    check(saved.modelHash === pins.modelHash && saved.unitsHash === pins.unitsHash &&
      isDeepStrictEqual(saved.model,trial.model) && isDeepStrictEqual(saved.unit,voice.unit));
  }
  return {training:train.length, holdout:test.length, bowCoefficient:b,
    before:sum("before")/lines.length, after:sum("after")/lines.length,
    wins:lines.filter(x=>x.after<x.before).length, losses:lines.filter(x=>x.after>x.before).length,
    changed,clips,ok,lines};
}

if (mainEntry(import.meta.url,process.argv[1])) {
  try {
    check(process.argv.length === 7);
    const report = await run(...process.argv.slice(2));
    console.log(JSON.stringify(report));
    if (!report.ok) process.exitCode = 2;
  } catch {
    console.error("Check pinned operators, private source, disjoint aligned input sets, timing and new output directory.");
    process.exitCode = 1;
  }
}
