import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { initial, propose, explore, localEndpoint, selectedRecipe } from './planner.mjs';
import { reference, synthesize } from './voice.mjs';
import { report } from './report.mjs';

const { values } = parseArgs({ options: {
  model: { type: 'string', default: process.env.NIGHT_MODEL || '' },
  endpoint: { type: 'string', default: 'http://127.0.0.1:11434/v1/chat/completions' },
  rounds: { type: 'string', default: '6' },
  hours: { type: 'string', default: '8' },
  out: { type: 'string', default: path.join(os.homedir(), 'TTS-Night') },
  from: { type: 'string' },
  pick: { type: 'string' },
  reference: { type: 'string' },
  goal: { type: 'string', default: 'ブザー感とノ・ネの硬い入りを減らし、かわいさと響きを残す' }
}});
const rounds = Number(values.rounds);
const hours = Number(values.hours);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 1000 ||
    !Number.isFinite(hours) || hours <= 0 || hours > 24) throw Error('rounds 1..1000, hours (0,24]');
if (Boolean(values.from) !== Boolean(values.pick)) throw Error('Supply --from and --pick together');
const seed = values.from
  ? selectedRecipe(JSON.parse(fs.readFileSync(values.from, 'utf8')), Number(values.pick))
  : initial;
const endpoint = localEndpoint(values.endpoint);
const target = values.reference ? reference(values.reference) : null;
const phrases = [target?.reading ?? 'あのね、まるいおつきさま。', 'すずしいかぜが、ふいてきたよ。'];
const started = new Date();
const deadline = started.getTime() + hours * 3600000;
fs.mkdirSync(values.out, { recursive: true });
const dir = fs.mkdtempSync(path.resolve(values.out, started.toISOString().replaceAll(':', '-') + '-'));
console.log('Report:', path.join(dir, 'index.html'));
const config = { started, phrases, goal: values.goal, model: values.model, target, rounds, hours };
const trials = [];
const failures = [];
let stopping = false;
process.on('SIGINT', () => { stopping = true; });

function save(filename, content) {
  const dest = path.join(dir, filename);
  fs.writeFileSync(dest + '.tmp', content);
  fs.renameSync(dest + '.tmp', dest);
}

function publish(status) {
  const state = { config, status, trials, failures };
  save('results.json', JSON.stringify(state, null, 2));
  save('index.html', report(state));
}

function evaluate(id, recipe, plan, parent) {
  const name = 'trial-' + id;
  const tmp = fs.mkdtempSync(path.join(dir, '.work-'));
  try {
    const fixed = phrases.map((phrase, i) => synthesize(phrase, recipe, tmp, 'line-' + i));
    const core = fixed.reduce((sum, row) => sum + row.core, 0);
    const ten = fixed.reduce((sum, row) => sum + row.ten, 0) / fixed.length;
    const result = { id, name, recipe, core, ten, fixed };
    if (plan) {
      const before = synthesize(plan.probe, parent.recipe, tmp, 'before');
      const after = synthesize(plan.probe, recipe, tmp, 'after');
      Object.assign(result, { parent: parent.id, plan, before, after });
    }
    fs.renameSync(tmp, path.join(dir, name));
    return result;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function better(a, b) {
  return a.core < b.core || (a.core === b.core && a.ten > b.ten);
}

let best = evaluate(0, seed);
trials.push(best);
publish('実験中');
for (let id = 1; id <= rounds && !stopping && Date.now() < deadline; id++) {
  let plan;
  if (values.model) {
    try {
      const recent = trials.filter(t => t.plan).slice(-3).map(t => ({
        changes: t.plan.changes, hypothesis: t.plan.hypothesis, probe: t.plan.probe,
        parent: t.parent, core: t.core, ten: t.ten,
        parentTen: trials.find(p => p.id === t.parent).ten,
        probeTen: [t.before.ten, t.after.ten],
        before: t.before.flags, after: t.after.flags
      }));
      plan = await propose(endpoint, values.model, {
        goal: values.goal, phrases, target, parent: best.recipe, measured: best.fixed, recent
      });
      const proposed = { ...best.recipe, ...plan.changes };
      if (trials.some(t => Object.keys(initial).every(k => t.recipe[k] === proposed[k])))
        throw Error('Repeated recipe');
      plan.source = 'LLM';
    } catch (error) {
      failures.push({ id, stage: 'LLM', reason: error.message.slice(0, 200) });
      console.warn('LLM → 単独変更:', error.message);
    }
  }
  if (stopping || Date.now() >= deadline) break;
  plan ??= { ...explore(id, best.recipe), source: '単独変更' };
  try {
    const trial = evaluate(id, { ...best.recipe, ...plan.changes }, plan, best);
    trials.push(trial);
    if (better(trial, best)) best = trial;
    console.log(id, plan.source, plan.changes, 'core', trial.core, 'ten', trial.ten);
  } catch (error) {
    failures.push({ id, stage: '合成・測定', reason: error.message, plan });
    console.warn(error.message);
  }
  publish('実験中');
}
publish(stopping ? '中断' : '終了');
if (trials.length === 1) process.exitCode = 1;
