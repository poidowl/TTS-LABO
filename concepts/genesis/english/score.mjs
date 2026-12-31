import { planEnglish } from "./prosody.mjs";
import { articulate } from "./instrument.mjs";
import { useEnglishLaws } from "./laws.mjs";
import { applyMovement } from "./movement.mjs";

// Shared and standalone English take the same path up to speaker projection.
export function englishScore(text, options = {}) {
  if (options.laws !== undefined && options.movement !== undefined)
    throw Error("Choose full English laws or movement only");
  const plan = planEnglish(text, options);
  const frames = articulate(plan.events, options);
  if (options.laws !== undefined) useEnglishLaws(plan.events, frames, options.laws);
  if (options.movement !== undefined) applyMovement(plan.events, frames, options.movement);
  return {...plan, frames};
}
