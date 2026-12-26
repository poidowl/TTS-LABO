/**
 * Pure-JS Tokyo Japanese Phonological Wrapper for Genesis Quickstart.
 *
 * Wraps `akinaGenerate` without modifying locked modules, enforcing two
 * standard Tokyo Japanese devoicing invariants:
 *   1. No two consecutive moras devoice in a phrase (e.g. `かきくけこ` -> `kI-ku`,
 *      `うつくしく` -> `tsU-ku-shI-ku`, `すすき` -> `su-sU-ki` to avoid double sibilant hiss).
 *   2. Phrase-final / short-word (<= 2 moras) high vowels stay voiced unless
 *      preceded by `s` (polite endings `です` / `ます`).
 */

import { generate as akinaGenerate } from "../../akina/neon/algebra.mjs";

const NUCLEUS_SYMS = new Set(["a", "i", "u", "e", "o", "I", "U", "N", "cl"]);
const SIBILANT_ONSETS = new Set(["s", "sh", "ts", "ch"]);

export function generateWithPhonology(reading, voiceLaws, genOpts = {}) {
  const base = akinaGenerate(reading, voiceLaws, genOpts);
  if (!genOpts.variants) {
    return { ...base, revoicedCount: 0 };
  }

  const revoiceEventSet = new Set();
  let idx = 0;
  while (idx < base.events.length) {
    if (base.events[idx].group < 0) {
      idx++;
      continue;
    }
    let end = idx + 1;
    while (end < base.events.length && base.events[end].group === base.events[idx].group) {
      end++;
    }
    const phraseEvs = base.events.slice(idx, end);

    const nuclei = [];
    for (let k = 0; k < phraseEvs.length; k++) {
      const ev = phraseEvs[k];
      if (NUCLEUS_SYMS.has(ev.symbol)) {
        nuclei.push({
          ev,
          absIdx: idx + k,
          isDev: (ev.symbol === "I" || ev.symbol === "U") && Boolean(ev.variant),
        });
      }
    }

    // Rule 2: keep phrase-final / short-word high vowels voiced unless polite `です`/`ます` (prev === "s")
    if (nuclei.length > 0) {
      const last = nuclei.at(-1);
      if (last.isDev && last.ev.prev !== "s") {
        last.isDev = false;
        revoiceEventSet.add(last.absIdx);
      }
    }

    // Rule 1: prevent consecutive devoiced moras within a phrase
    for (let m = 1; m < nuclei.length; m++) {
      if (nuclei[m - 1].isDev && nuclei[m].isDev) {
        const prevC1 = nuclei[m - 1].ev.prev;
        const prevC2 = nuclei[m].ev.prev;
        const nextC2 = nuclei[m].ev.post;
        if (SIBILANT_ONSETS.has(prevC1) && SIBILANT_ONSETS.has(prevC2) && !SIBILANT_ONSETS.has(nextC2)) {
          // e.g. すすき (s-U-s-U-k-i) -> su-sU-ki
          nuclei[m - 1].isDev = false;
          revoiceEventSet.add(nuclei[m - 1].absIdx);
        } else {
          // Left-to-right alternating devoicing (e.g. かきくけこ -> ka-kI-ku-ke-ko)
          nuclei[m].isDev = false;
          revoiceEventSet.add(nuclei[m].absIdx);
        }
      }
    }

    idx = end;
  }

  if (revoiceEventSet.size === 0) {
    return { ...base, revoicedCount: 0 };
  }

  const voicedGen = akinaGenerate(reading, voiceLaws, { ...genOpts, variants: false });
  if (voicedGen.events.length !== base.events.length) {
    return { ...base, revoicedCount: 0 };
  }

  const newEvents = [];
  const newFrames = [];
  let cursor = 0;
  for (let eIdx = 0; eIdx < base.events.length; eIdx++) {
    const srcGen = revoiceEventSet.has(eIdx) ? voicedGen : base;
    const ev = srcGen.events[eIdx];
    const len = ev.hi - ev.lo;
    newEvents.push({ ...ev, lo: cursor, hi: cursor + len });
    for (let f = ev.lo; f < ev.hi; f++) {
      const fr = srcGen.frames[f];
      newFrames.push(fr ? { hz: fr.hz, row: fr.row.slice() } : null);
    }
    cursor += len;
  }

  return {
    events: newEvents,
    frames: newFrames,
    revoicedCount: revoiceEventSet.size,
  };
}
