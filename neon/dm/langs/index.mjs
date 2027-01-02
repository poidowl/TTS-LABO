/**
 * neon/dm/langs/index.mjs — language receptacle for DM upstream targets.
 *
 * Each adapter returns planJapaneseSegments-shaped rows:
 *   { sym, ms, dPitchSt, dPitchEndSt, pTarget, oqTarget }
 * Only ja is registered. Other languages are not ported yet.
 * No DSP, EQ, or renderer lives in this directory.
 */

import * as ja from "./ja.mjs";

const ADAPTERS = Object.freeze({
  ja,
});

export function listLangs() {
  return Object.keys(ADAPTERS);
}

export function planLanguageSegments(lang, text, options = {}) {
  const adapter = ADAPTERS[lang];
  if (!adapter) {
    throw new RangeError(`neon/dm/langs: unsupported language ${JSON.stringify(lang)}`);
  }
  return adapter.planSegments(text, options);
}
