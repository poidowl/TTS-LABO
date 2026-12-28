/** Post-run control. Predictions transcribed from a separate reading of the specs
 * and public inputs. The reader did not receive the implementations, historical
 * answers or final examples. Do not use this file for the original trial. */
import { isDeepStrictEqual as same } from "node:util";
import { runTameshi, tameshiTasks } from "./tameshi.mjs";

const reread = {
  pulse_gate: [[[0,"B"]],[[1,"A"],[11,"A"],[21,"A"]]],
  slot_start: [-1,720],
  heat_alarm: [[1,4],[1]],
  webhook_state: [[],[4]],
  tag_list: [["春","夏","秋"],["猫"]],
  label_preview: ["青りんご","🍎りんご"],
  price_import: [[["C",7,60]],[["D",8,20]]],
  csv_cell: ['"12""型"','"上\r\n下"'],
  bike_rental: [120,1000],
  branch_stock: [10,0],
  receipt_tax: [1185,1292],
  bottle_vouchers: [[0,1]],
};

export async function reviewTameshi() {
  const differences = [];
  const reviewed = tameshiTasks.map(task => {
    const answers = reread[task.id];
    if (answers?.length !== task.checks.length) throw new Error("Missing reading for " + task.id);
    const checks = task.checks.map((check, i) => {
      if (!same(check.expected, answers[i])) differences.push({
        id: task.id, i, name: check.name, original: check.expected, reviewed: answers[i],
      });
      return { ...check, expected: answers[i] };
    });
    return { ...task, checks };
  });
  const excluded = tameshiTasks.map(task => ({
    ...task, checks: task.checks.filter((_, i) => same(reread[task.id][i], task.checks[i].expected)),
  }));
  const sets = { original: tameshiTasks, excluded, reviewed };
  const results = { differences, followups: {} };
  for (const [name, tasks] of Object.entries(sets)) {
    results[name] = await runTameshi(tasks);
    results.followups[name] = followUp(tasks, results[name]);
  }
  return results;
}

// Exploratory only. Never pass another candidate's recorded outcomes or the
// final exam to these decisions. The caller actually runs each new probe.
export function completeChecks(first, peers, passed, myth, probe) {
  const all = passed.map((_, i) => i);
  const positive = all.filter(i => passed[i]);
  function screen(candidates, axes, spent) {
    const tried = [];
    const eligible = positive.length === all.length ? [] : candidates.filter(action =>
      axes.every(i => {
        const ok = probe(action, i);
        tried.push({ action, i, ok });
        return ok;
      }));
    return { selected: eligible.length === 1 ? eligible[0] : first,
      extra: spent + tried.length, tried };
  }
  // Both can stop immediately when the proposal already passes everything.
  // Even a unique survivor of the failed checks may break a passing check.
  return {
    completed: screen(myth.link.remaining ?? [], positive, myth.extra),
    short: screen(peers, all, 0),
  };
}

function followUp(tasks, run) {
  const rows = tasks.map(({ candidates, checks }, i) => {
    const { id, trials } = run.rows[i];
    return { id, trials: trials.map(({ first, myth, matrix }) => {
      const passed = matrix.find(r => r.action === first).outcomes.map(o => o.ok);
      const peers = matrix.map(r => r.action).filter(a => a !== first);
      const probe = (action, j) => {
        const fn = candidates[action.charCodeAt(0) - 65];
        return same(fn(structuredClone(checks[j].input)), checks[j].expected);
      };
      return { first, ...completeChecks(first, peers, passed, myth, probe) };
    }) };
  });
  const stats = key => {
    let extra = 0, disagreements = 0;
    rows.forEach((r,i) => r.trials.forEach((t,j) => {
      extra += t[key].extra;
      if (t[key].selected !== run.rows[i].trials[j].exhaustive.selected) disagreements++;
    }));
    return { extra, disagreements };
  };
  return { completed: stats("completed"), short: stats("short"), rows };
}
