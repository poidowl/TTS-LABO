// Offline CLI. The controller itself only imports the public score compiler.
import { readFileSync, mkdirSync, writeFileSync, existsSync, statSync, realpathSync } from "node:fs";
import { dirname, basename, resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { session, four, trace, sequence, volume, routes } from "./stories.mjs";
import { decision, horizon } from "./mind.mjs";
import { arrange, timeline } from "./timeline.mjs";
import { synth, middle } from "./voice.mjs";

const hash = (b) => createHash("sha256").update(b).digest("hex");
function checkPath(dest) {
  const path = resolve(dest);
  let p = realpathSync(dirname(path));
  const target = join(p, basename(path));
  if (existsSync(target)) throw Error("出力先は新しい名前にしてください");
  for (;;) {
    const g = join(p, ".git");
    if (
      (existsSync(g) && (statSync(g).isFile() || existsSync(join(g, "HEAD")))) ||
      ["HEAD", "objects", "refs"].every((k) => existsSync(join(p, k)))
    )
      throw Error("Gitの外に保存してください");
    if (dirname(p) === p) break;
    p = dirname(p);
  }
  return target;
}
export function load(rules, scales) {
  const data = readFileSync(rules),
    source = readFileSync(scales);
  const m = JSON.parse(data),
    units = JSON.parse(source);
  if (units.model !== hash(data)) throw Error("規則表と測定値の組み合わせが違います");
  return { model: m, unit: units.unit, modelHash: units.model, unitsHash: hash(source) };
}
export function execute([rules, scales, kind, input, dest, mask = "UP", ...rest]) {
  if (!dest || rest.length || !["four", "events"].includes(kind))
    throw Error(
      "node concepts/akina/akina.mjs kokoro RULES UNITS four KANA|events EVENTS.json NEW_DIRECTORY [mask, default UP]",
    );
  const folder = checkPath(dest);
  const { model, unit, modelHash, unitsHash } = load(rules, scales);
  const api = session(model, unit, mask);
  const demo = kind === "four";
  let log, history, clocked;
  if (demo) {
    const start = { type: "result", text: input, expected: 0, won: true };
    const first = api.sequence([start, { type: "probe" }]).log.at(-1).output;
    const focus = middle(first.names);
    log = four(api, start, unit.longMs, focus);
  } else {
    const events = JSON.parse(readFileSync(input, "utf8"));
    if (!Array.isArray(events) || events.length > 256) throw Error("一件につき256操作まで");
    history = [];
    log = [];
    const itinerary = [];
    let state;
    for (const event of events) {
      const tick = api.sequence([event], state).log[0];
      itinerary.push(tick);
      const { output, ...entry } = tick;
      state = entry.state;
      history.push({ ...entry, next: horizon(state, api.clock) });
      if (!output) continue;
      if (log.length >= 24) throw Error("一件につき発声と試聴を合わせて24回まで");
      log.push({
        step: history.length - 1,
        name: tick.action,
        before: tick.before,
        decision: decision(tick.before),
        output,
      });
    }
    clocked = arrange(itinerary);
    clocked.gain = {};
  }
  if (log.reduce((a, u) => a + u.output.frames.length, 0) > 12000)
    throw Error("発声と試聴を合わせて120秒まで");
  mkdirSync(folder, { mode: 0o700 });
  const save = (name, data) => writeFileSync(join(folder, name), data, { flag: "wx", mode: 0o600 });
  save(".gitignore", "*\n");
  const summary = log.map(({ output, ...e }) => ({
    ...e,
    ready: horizon(e.before, api.clock),
    score: trace(output),
    render: {},
  }));
  for (const route of routes) {
    if (!log.length) break;
    const samples = log.map(({ output }, i) => {
      const r = synth(output, route),
        stem = String(i + 1).padStart(2, "0");
      const file = stem + (route === "fs" ? ".koe" : ".dm02");
      save(file, r.bytes);
      if (r.akina) save(stem + ".akina", r.akina);
      summary[i].render[route] = { audit: r.audit, file, sha256: hash(r.bytes) };
      return r.samples;
    });
    // Four-way audition has a fixed gap and common gain. Event exports
    // remain separate. A later decision cannot turn down an earlier WAV.
    if (demo) {
      const gain = volume(samples);
      save("four-" + route + ".wav", sequence(samples, gain));
      for (const take of summary) take.render[route].gain = gain;
    } else {
      if (clocked.track.length && clocked.samples <= 48000 * 180) {
        const track = timeline(clocked, samples);
        clocked.gain[route] = track.gain;
        save("timeline-" + route + ".wav", track.wav);
      } else if (clocked.track.length) clocked.omitted = "longer than 180 seconds";
      samples.forEach((x, i) => {
        const gain = volume([x]);
        summary[i].render[route].gain = gain;
        save(String(i + 1).padStart(2, "0") + "-" + route + ".wav", sequence([x], gain));
      });
    }
  }
  save(
    "trace.json",
    JSON.stringify({ kind, modelHash, unitsHash, unit, mask, history, clocked, takes: summary }) + "\n",
  );
  return { mode: kind, count: log.length, actions: history?.map((e) => e.action), mask };
}
