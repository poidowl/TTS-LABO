/**
 * neon/dm/langs/ja.mjs — Japanese adapter for the DM language receptacle.
 *
 * Returns the same segment list as planJapaneseSegments. Downstream DSP is not
 * selected here: callers feed these segments into the shared DM kernel.
 */

import { planJapaneseSegments } from "../planner.mjs";

export const LANG = "ja";

export function planSegments(text, options = {}) {
  return planJapaneseSegments(text, options);
}
