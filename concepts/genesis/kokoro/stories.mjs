// Four branches of the SAME exchange. Probes have no side effects. The
// final branch also tries a real delivery, which should now choose silence.
import { decision, run } from "./mind.mjs";
import { direct, timebase } from "./voice.mjs";

export const labels = ["🍎 最初の一声", "🦍 返事がない", "🎺 聞き返された", "🐼 伝わったあと、試しに"];
export const routes = ["fs", "dm"];
export function branches(start, ms, focus) {
  const attempt = { type: "try" },
    wait = { type: "wait", ms },
    probe = { type: "probe" };
  const first = [start, attempt],
    prefix = [...first, wait];
  return [
    first,
    [...prefix, probe],
    [...prefix, { type: "ask", focus }, probe],
    [...prefix, { type: "ack" }, attempt, probe],
  ];
}
export function session(model, units, mask = "UP") {
  const c = timebase(units);
  const plan = (s) => direct(s, model, units, mask);
  return { clock: c, sequence: (events, state) => run(events, c, plan, state), plan };
}
export function four(engine, start, ms, focus) {
  return branches(start, ms, focus).map((events, k) => {
    const t = engine.sequence(events);
    const { before, output } = t.log.at(-1);
    return { name: labels[k], events, decision: decision(before), before, output };
  });
}
// Cross expectedness with a supplied personal evaluation. With no
// evaluation, an expected win and an expected loss have the same score.
export function outcomes(engine, text, { explicit = true, intensity = 1 } = {}) {
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1)
    throw Error("評価の強さを確認してください");
  const choices = [
    [1, true, "🍎 予想どおり成功"],
    [0, false, "🦍 予想どおり失敗"],
    [0, true, "🎺 予想外の成功"],
    [1, false, "🐼 予想外の失敗"],
  ];
  return choices.map(([expected, won, name]) => {
    const event = { type: "result", text, want: 0, expected, won };
    if (explicit) event.value = won ? intensity : -intensity;
    const events = [event, { type: "try" }];
    const { before, output } = engine.sequence(events).log.at(-1);
    const desc = "驚き " + before.arousal + "　評価 " + (before.valence > 0 ? "+" : "") + before.valence;
    return { name, events, before, output, desc, decision: decision(before) };
  });
}
// Every browser and Node export uses these same PCM16 codes and gain.
export function peak(x) {
  let high = 0;
  for (const v of x) high = Math.max(high, Math.abs(v));
  if (!Number.isFinite(high)) throw Error("波形に不正な値があります");
  return high;
}
export function volume(sounds) {
  const k = Math.max(...sounds.map(peak));
  if (!(k > 0)) throw Error("再生できる信号がありません");
  return Math.min(3, 0.92 / k);
}
export function sequence(sounds, gain, space = 14400) {
  if (
    !Array.isArray(sounds) ||
    !sounds.length ||
    !Number.isSafeInteger(space) ||
    space < 0 ||
    !(gain > 0) ||
    !Number.isFinite(gain)
  )
    throw Error("信号または音量を指定してください");
  const len = sounds.reduce((a, x) => a + x.length, -space) + sounds.length * space;
  if (len > 48000 * 180) throw Error("一度に保存する音声は3分以内にしてください");
  const block = new Uint8Array(44 + len * 2),
    view = new DataView(block.buffer);
  block.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0]);
  for (const [k, v] of [
    [4, 36 + 2 * len],
    [24, 48000],
    [28, 96000],
    [40, len * 2],
  ])
    view.setUint32(k, v, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  block.set([100, 97, 116, 97], 36);
  let pos = 0;
  for (const x of sounds) {
    for (const y of x) {
      const n = Math.round(gain * y * 32768);
      if (!Number.isFinite(n) || n < -32768 || n > 32767) throw Error("PCM16に収まりません");
      view.setInt16(44 + 2 * pos++, n, true);
    }
    pos += space;
  }
  return block;
}
export function trace(o) {
  const { spans, info, events, names, frames } = o;
  const lanes = frames.map((row) => (row ? [row.hz, row.row[140], row.shift, row.db] : null));
  return { spans, info, events, names, lanes, order: ["Hz", "dB", "semitones added", "dB added"] };
}
