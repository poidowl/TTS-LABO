// Experimental control, used only after a run has been measured.
// Keep every non-phase byte of a compiled 132 B FS01 score. Measure the
// support *after* quantisation. No level heuristic and no pitch estimate.
export function separateClocks(frames, original, encode132) {
  const count = frames.length;
  if (
    !(original instanceof Uint8Array) ||
    original.length !== 16 + 132 * count ||
    String.fromCharCode(...original.subarray(0, 4)) !== "FS01" ||
    new DataView(original.buffer, original.byteOffset).getUint32(12, true) !== count
  )
    throw Error("Expected one 132 B FS01 row per control frame");
  const missing = [],
    starts = [];
  let last = false;
  const gated = frames.map((frame, i) => {
    const offset = 16 + i * 132;
    let active = false;
    for (let k = 0; k < 24; k++) {
      const j = offset + k * 4;
      if (original[j + 2] && (original[j] || original[j + 1])) active = true;
    }
    if (active && !frame) throw Error("Atom during a rest");
    if (active && !last) starts.push(i);
    if (frame && !active) missing.push(i);
    last = active;
    return active ? frame : null;
  });
  const reset = encode132(gated),
    code = new Uint8Array(original),
    changed = [];
  let atoms = 0;
  for (let i = 0; i < count; i++) {
    if (!gated[i]) continue; // Keep the entire unpitched row, including noise.
    const j = 16 + i * 132;
    let row = false;
    for (let k = 0; k < 132; k++) {
      if (original[j + k] === reset[j + k]) continue;
      if (k >= 96 || k % 4 !== 3) throw Error("A non-phase byte changed");
      code[j + k] = reset[j + k];
      atoms++;
      row = true;
    }
    if (row) changed.push(i);
  }
  return { code, missing, starts, changed, atoms };
}
