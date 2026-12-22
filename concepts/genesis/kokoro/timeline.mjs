// A score on a real time axis. Decoder padding is retained, never mixed
// across takes. Extra space needed for that padding is logged. No preview
// advances the story or appears in its audio.
import { sequence, volume } from "./stories.mjs";

export function arrange(history) {
  let logical = 0,
    occupied = 0,
    take = 0,
    delay = 0;
  const track = [];
  const clock = [];
  for (const [i, t] of history.entries()) {
    const event = t.event;
    const start = logical;
    if (event.type === "wait") logical += event.ms;
    if (t.action === "say") {
      const before = 80,
        after = 120;
      const span = t.output.spans.reduce((sum, v) => sum + Math.abs(v), 0);
      const total = t.output.frames.length * 10;
      if (total !== before + span + after) throw Error("発話の前後の余白を確認してください");
      const scheduled = Math.round(48 * logical);
      const offset = Math.max(occupied, scheduled + delay);
      delay = offset - scheduled;
      track.push({
        event: i,
        take,
        turn: t.state.turn,
        logical,
        span,
        offset,
        first: offset + before * 48,
        last: offset + (before + span) * 48,
        stop: offset + total * 48,
        delay,
      });
      occupied = offset + total * 48;
      logical += span;
    }
    if (t.output) take++;
    clock.push({ event: i, action: t.action, start, end: logical });
  }
  const samples = track.length ? Math.max(occupied, Math.round(logical * 48) + delay + 80 * 48) : 0;
  return {
    track,
    clock,
    logicalMs: logical,
    paddingMs: [80, 120],
    samples,
    rate: 48000,
    extraSamples: delay,
  };
}

// Indexed by all takes, including previews. Only entries for 'say' are used.
export function timeline(arrangement, sounds) {
  const { track, samples } = arrangement;
  if (!track.length) throw Error("まだ実際の発話がありません");
  if (samples > 48000 * 180) throw Error("間を含む再生は3分以内です。台本か待ち時間を短くしてください");
  const out = new Float64Array(samples);
  let end = 0;
  const gain = volume(track.map((t) => sounds[t.take]));
  for (const { take, offset, stop } of track) {
    const s = sounds[take];
    if (offset < end || offset + s.length !== stop) throw Error("発話の時刻が音声と一致しません");
    out.set(s, offset);
    end = stop;
  }
  return { gain, wav: sequence([out], gain) };
}
