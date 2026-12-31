// Keep the schedule fixed. Separate oral contact / resonance from the
// release spectrum, then swap just 40 ms in both directions for diagnosis.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { synthesize, stimulus, focus } from "./experiment.mjs";
import { checkCase, display, flags, load } from "./measure.mjs";

const variants = {
  tract_off: { tract: false },
  jet_off: { release: "none" },
  p_off: { release: "except-p" },
  p_only: { release: "only-p" },
};

export function release(options = {}, baseline) {
  const full = baseline ?? synthesize(stimulus, { focus });
  const runs = baseline ? [] : [checkCase("full", full, options)];
  let altered;
  for (const [id, changes] of Object.entries(variants)) {
    const take = synthesize(stimulus, { focus, ...changes });
    assert.deepEqual(take.events, full.events);
    if (id === "p_off") {
      assert.deepEqual(take.articulation.tracks, full.articulation.tracks);
      assert.deepEqual(take.articulation.commands, full.articulation.commands);
      altered = take.bytes;
    }
    runs.push(checkCase(id, take, options));
  }

  // Post hoc window selected from the original pair, not searched here.
  // checkCase validated the canonical WAV header, rate and sample width.
  const normal = full.bytes;
  const intervalMs = [790, 830];
  const [lo, hi] = intervalMs.map((ms) => 44 + ms * 48 * 2);
  assert.equal(normal.length, altered.length);
  assert.ok(hi <= normal.length);
  let total = 0,
    inside = 0;
  for (let i = 44; i < normal.length; i += 2) {
    const difference = (normal.readInt16LE(i) - altered.readInt16LE(i)) ** 2;
    total += difference;
    if (i >= lo && i < hi) inside += difference;
  }
  const window = {
    intervalMs,
    samplesInInterval: (hi - lo) / 2,
    differenceSquaredInt16: total,
    insideSquaredInt16: inside,
    fraction: inside / total,
  };
  assert.deepEqual(window, load("window"));
  assert.ok(inside / total > 0.9999);

  for (const [id, outer, inner] of [
    ["remove_40ms_cue", normal, altered],
    ["restore_40ms_cue", altered, normal],
  ]) {
    const bytes = Buffer.from(outer);
    inner.copy(bytes, lo, lo, hi);
    assert.ok(bytes.subarray(0, lo).equals(outer.subarray(0, lo)));
    assert.ok(bytes.subarray(lo, hi).equals(inner.subarray(lo, hi)));
    assert.ok(bytes.subarray(hi).equals(outer.subarray(hi)));
    assert.notDeepEqual(bytes, outer);
    runs.push(checkCase(id, { bytes }, options));
  }
  return { runs, window };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { runs, window } = release(flags());
  display(runs);
  console.log(window);
}
