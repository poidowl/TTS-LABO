// Three takes with one immutable AKINA/English performance and one renderer.
import { score, renderScore } from "../expression/perform.mjs";
import { balance } from "./balance.mjs";
import { witness } from "./witness.mjs";

export function compare(text, options = {}) {
  const source = score(text, { ...options, fluent:false });
  const { frames, trace } = source;
  const render = (plan) => {
    const take = renderScore(plan);
    return { ...take, measured:witness(take.audio, trace.events, { kinematics:true }) };
  };
  const run = guard => {
    const changed = balance(frames, trace.events, { guard });
    return render({ frames:changed.frames, trace:{ ...trace, fluency:changed.joins, guard } });
  };
  return { original:render(source), retimed:run(false), guarded:run(true) };
}

export function summary(takes) {
  const { original, retimed, guarded } = takes;
  const joins = guarded.trace.fluency;
  const revised = joins.filter(j => j.timing).length;
  const vetoed = joins.filter((j,i) =>
    JSON.stringify(j.timing) !== JSON.stringify(retimed.trace.fluency[i].timing)).length;
  const tracks = Object.values(takes);
  // Omit a time for all three if the PCM probe abstained on any take.
  function shared(series, key) {
    const valid = series[0].map((_,i) => i).filter(i => series.every(s => Number.isFinite(s[i][key])));
    const means = valid.length ? series.map(s => valid.reduce((sum,i) => sum+s[i][key],0)/valid.length)
      : series.map(() => null);
    return { count:valid.length, means };
  }
  return {
    lang:original.trace.lang, text:original.trace.text, guessed:original.trace.guessed,
    margins:joins.length, revised, vetoed,
    flux:shared(tracks.map(t => t.measured.boundaries), "flux"),
    vane:shared(tracks.map(t => t.measured.hops), "vane"),
  };
}
