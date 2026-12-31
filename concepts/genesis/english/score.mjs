import { planEnglish } from "./prosody.mjs";
import { articulate } from "./instrument.mjs";
import { useEnglishLaws } from "./laws.mjs";
import { applyContrast } from "./contrast.mjs";
import { coarticulationVersion } from "./coarticulation.mjs";
import { applyMovement } from "./movement.mjs";

// Shared and standalone English take the same path up to speaker projection.
export function englishScore(text, options = {}) {
  if (options.laws !== undefined && options.movement !== undefined)
    throw Error("Choose full English laws or movement only");
  if (options.laws !== undefined && options.contrast !== undefined)
    throw Error("Absolute English laws already include phone contrasts");
  if (options.movement !== undefined && options.contrast?.contour)
    throw Error("A contrast contour already includes spectral movement");
  if (options.contrast?.version===coarticulationVersion && options.rhythm?.release)
    throw Error("Coarticulation already models stop releases. Use a duration-only clock.");
  const plan = planEnglish(text, options);
  const frames = articulate(plan.events, options);
  if (options.laws !== undefined) useEnglishLaws(plan.events, frames, options.laws);
  if (options.movement !== undefined) applyMovement(plan.events, frames, options.movement);
  if (options.contrast !== undefined) applyContrast(plan.events, frames, options.contrast, options.tract);
  return {...plan, frames};
}
